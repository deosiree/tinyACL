package main

import (
	"context"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"

	"tinyacl/internal/auth"
	"tinyacl/internal/config"
	"tinyacl/internal/handler"
	"tinyacl/internal/middleware"
	"tinyacl/internal/model"
	"tinyacl/internal/service"
	"tinyacl/web"
)

func main() {
	cfg := config.Load()

	db, err := gorm.Open(postgres.Open(cfg.DBDSN), &gorm.Config{})
	if err != nil {
		log.Fatalf("connect postgres failed: %v", err)
	}
	if err := model.AutoMigrate(db); err != nil {
		log.Fatalf("auto migrate failed: %v", err)
	}
	if err := service.Seed(db); err != nil {
		log.Fatalf("seed failed: %v", err)
	}

	rdb := redis.NewClient(&redis.Options{
		Addr:     cfg.RedisAddr,
		Password: cfg.RedisPassword,
		DB:       cfg.RedisDB,
	})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := rdb.Ping(ctx).Err(); err != nil {
		log.Fatalf("connect redis failed: %v", err)
	}

	var authProvider auth.Provider
	switch strings.ToLower(cfg.AuthMode) {
	case "session":
		authProvider = auth.NewSessionProvider(cfg.SessionCookieName, cfg.SessionTTL, cfg.SessionCookieSecure, rdb)
	default:
		authProvider = auth.NewJWTProvider(cfg.JWTSecret, cfg.JWTAccessTTL, rdb)
	}

	authSvc := service.NewAuthService(db)
	aclSvc := service.NewACLService(db)
	authHandler := handler.NewAuthHandler(authSvc, aclSvc, authProvider)
	aclHandler := handler.NewACLHandler(aclSvc)

	if cfg.AppEnv == "production" {
		gin.SetMode(gin.ReleaseMode)
	}
	r := gin.Default()

	r.GET("/api/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"code":    0,
			"message": "ok",
			"data":    gin.H{"app": "tinyACL", "auth_mode": cfg.AuthMode},
		})
	})
	r.POST("/api/auth/login", authHandler.Login)

	docLoader := aclHandler.DocTargetLoader()
	featLoader := aclHandler.FeatureTargetLoader()

	protected := r.Group("/api", middleware.Auth(authProvider))
	{
		protected.POST("/auth/logout", authHandler.Logout)
		protected.GET("/me", authHandler.Me)

		// 受控共享文档（逐资源 ACL 拦截 + 行级过滤）
		protected.GET("/resources", aclHandler.ListResources)
		protected.POST("/resources", aclHandler.CreateResource)
		protected.GET("/resources/:id", middleware.RequireACL(aclSvc, "read", docLoader), aclHandler.GetResource)
		protected.PUT("/resources/:id", middleware.RequireACL(aclSvc, "edit", docLoader), aclHandler.UpdateResource)
		protected.DELETE("/resources/:id", middleware.RequireACL(aclSvc, "delete", docLoader), aclHandler.DeleteResource)

		// 功能级白名单/黑名单补丁演示
		protected.POST("/features/export", middleware.RequireACL(aclSvc, "export", featLoader), aclHandler.ExportReport)

		// ACL 条目管理（点对点分享、白名单特例、黑名单覆盖、限时授权）
		protected.GET("/acl/entries", aclHandler.ListACLEntries)
		protected.POST("/acl/entries", aclHandler.CreateACLEntry)
		protected.DELETE("/acl/entries/:id", aclHandler.DeleteACLEntry)
		protected.POST("/acl/check", aclHandler.CheckLab)

		// 用户列表（用于分享弹窗选人）与管理员用户管理
		protected.GET("/users", aclHandler.ListUsers)
		protected.POST("/users", middleware.RequireAdmin(aclSvc), aclHandler.CreateUser)
		protected.PUT("/users/:id", middleware.RequireAdmin(aclSvc), aclHandler.UpdateUser)
		protected.DELETE("/users/:id", middleware.RequireAdmin(aclSvc), aclHandler.DeleteUser)
	}

	web.RegisterSPA(r)

	addr := ":" + cfg.AppPort
	log.Printf("tinyACL server listening on %s (auth_mode=%s)", addr, cfg.AuthMode)
	if err := r.Run(addr); err != nil {
		log.Fatalf("server exit: %v", err)
	}
}
