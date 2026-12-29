package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestJWTProvider_IssueAndVerify(t *testing.T) {
	p := NewJWTProvider("unit-test-secret", time.Hour, nil)
	ctx := context.Background()
	rec := httptest.NewRecorder()

	origin := Identity{UserID: 3, TenantID: 1, Username: "zhangsan", BaseRole: "member"}
	cred, err := p.Issue(ctx, rec, origin)
	if err != nil {
		t.Fatalf("Issue() error = %v", err)
	}
	token, _ := cred["access_token"].(string)
	if token == "" {
		t.Fatalf("expected access_token")
	}

	req := httptest.NewRequest(http.MethodGet, "/api/me", nil)
	req.Header.Set("Authorization", "Bearer "+token)

	got, err := p.Verify(ctx, req)
	if err != nil {
		t.Fatalf("Verify() error = %v", err)
	}
	if got.UserID != origin.UserID || got.TenantID != origin.TenantID || got.BaseRole != origin.BaseRole {
		t.Fatalf("identity mismatch: got %+v, want %+v", got, origin)
	}
}

func TestJWTProvider_VerifyFailures(t *testing.T) {
	p := NewJWTProvider("unit-test-secret", -time.Minute, nil)
	ctx := context.Background()

	reqNoHeader := httptest.NewRequest(http.MethodGet, "/api/me", nil)
	if _, err := p.Verify(ctx, reqNoHeader); !errors.Is(err, ErrUnauthenticated) {
		t.Fatalf("expected ErrUnauthenticated, got %v", err)
	}

	cred, _ := p.Issue(ctx, httptest.NewRecorder(), Identity{UserID: 1, TenantID: 1, BaseRole: "admin"})
	reqExpired := httptest.NewRequest(http.MethodGet, "/api/me", nil)
	reqExpired.Header.Set("Authorization", "Bearer "+cred["access_token"].(string))
	if _, err := p.Verify(ctx, reqExpired); !errors.Is(err, ErrUnauthenticated) {
		t.Fatalf("expected ErrUnauthenticated for expired token, got %v", err)
	}
}
