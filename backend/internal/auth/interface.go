package auth

import (
	"context"
	"errors"
	"net/http"
)

var (
	ErrUnauthenticated = errors.New("unauthenticated")
	ErrTokenRevoked    = errors.New("token or session revoked")
)

// Identity 表示当前登录用户的最小身份上下文。
type Identity struct {
	UserID   uint64 `json:"user_id"`
	TenantID uint64 `json:"tenant_id"`
	Username string `json:"username"`
	BaseRole string `json:"base_role"` // admin | member | guest
}

// Provider 抽象 JWT 与 Cookie-Session 两种认证策略。
type Provider interface {
	Issue(ctx context.Context, w http.ResponseWriter, id Identity) (map[string]any, error)
	Verify(ctx context.Context, r *http.Request) (*Identity, error)
	Revoke(ctx context.Context, w http.ResponseWriter, r *http.Request) error
}
