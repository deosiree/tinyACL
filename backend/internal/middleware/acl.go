package middleware

import (
	"context"
	"net/http"

	"github.com/gin-gonic/gin"

	"tinyacl/internal/acl"
	"tinyacl/internal/model"
)

const (
	ContextKeyUser     = "acl_user"
	ContextKeyDecision = "acl_decision"
)

// TargetMeta 描述待鉴权资源实例的基础元信息（供 ACL 引擎结合 Owner 与 Visibility 判定）。
type TargetMeta struct {
	ResourceType string
	ResourceID   uint64
	OwnerID      uint64
	Visibility   string
}

type ACLChecker interface {
	LoadUser(ctx context.Context, tenantID, userID uint64) (*model.User, error)
	Check(ctx context.Context, tenantID uint64, req acl.CheckRequest) (acl.Decision, error)
}

type TargetLoader func(c *gin.Context, tenantID uint64) (TargetMeta, int, error)

// RequireACL 是 ACL 拦截中间件：按具体资源实例（或功能点）实时查表评估黑白名单、所有者与可见性。
// 拒绝时返回 403 并附带完整 ACL Decision（命中层级 + 条目明细）。
func RequireACL(checker ACLChecker, action string, loader TargetLoader) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := GetIdentity(c)
		if !ok {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "unauthenticated", "data": nil})
			return
		}

		user, err := checker.LoadUser(c.Request.Context(), id.TenantID, id.UserID)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "user not found or disabled", "data": nil})
			return
		}

		meta, statusCode, err := loader(c, id.TenantID)
		if err != nil {
			if statusCode == 0 {
				statusCode = http.StatusBadRequest
			}
			c.AbortWithStatusJSON(statusCode, gin.H{"code": statusCode, "message": err.Error(), "data": nil})
			return
		}

		decision, err := checker.Check(c.Request.Context(), id.TenantID, acl.CheckRequest{
			UserID:       user.ID,
			BaseRole:     user.BaseRole,
			ResourceType: meta.ResourceType,
			ResourceID:   meta.ResourceID,
			OwnerID:      meta.OwnerID,
			Visibility:   meta.Visibility,
			Action:       action,
		})
		if err != nil {
			c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"code": http.StatusInternalServerError, "message": "acl check failed", "data": nil})
			return
		}

		c.Set(ContextKeyUser, user)
		c.Set(ContextKeyDecision, decision)

		if !decision.Allowed {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"code":    http.StatusForbidden,
				"message": decision.Reason,
				"data":    gin.H{"decision": decision},
			})
			return
		}
		c.Next()
	}
}

// RequireAdmin 限制仅租户管理员可访问的管理类接口。
func RequireAdmin(checker ACLChecker) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := GetIdentity(c)
		if !ok {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "unauthenticated", "data": nil})
			return
		}
		user, err := checker.LoadUser(c.Request.Context(), id.TenantID, id.UserID)
		if err != nil || user.BaseRole != model.RoleAdmin {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"code": http.StatusForbidden, "message": "forbidden: admin required", "data": nil})
			return
		}
		c.Set(ContextKeyUser, user)
		c.Next()
	}
}

func GetUser(c *gin.Context) (*model.User, bool) {
	v, ok := c.Get(ContextKeyUser)
	if !ok {
		return nil, false
	}
	u, ok := v.(*model.User)
	return u, ok
}

func GetDecision(c *gin.Context) (acl.Decision, bool) {
	v, ok := c.Get(ContextKeyDecision)
	if !ok {
		return acl.Decision{}, false
	}
	d, ok := v.(acl.Decision)
	return d, ok
}
