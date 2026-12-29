package middleware

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"tinyacl/internal/auth"
)

const (
	ContextKeyIdentity = "auth_identity"
	ContextKeyTenantID = "tenant_id"
)

func Auth(provider auth.Provider) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, err := provider.Verify(c.Request.Context(), c.Request)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"code":    http.StatusUnauthorized,
				"message": err.Error(),
				"data":    nil,
			})
			return
		}
		c.Set(ContextKeyIdentity, id)
		c.Set(ContextKeyTenantID, id.TenantID)
		c.Next()
	}
}

func GetIdentity(c *gin.Context) (*auth.Identity, bool) {
	v, exists := c.Get(ContextKeyIdentity)
	if !exists {
		return nil, false
	}
	id, ok := v.(*auth.Identity)
	return id, ok
}

func GetTenantID(c *gin.Context) uint64 {
	if v, exists := c.Get(ContextKeyTenantID); exists {
		if tid, ok := v.(uint64); ok {
			return tid
		}
	}
	return 0
}
