package middleware

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"

	"tinyacl/internal/acl"
	"tinyacl/internal/auth"
	"tinyacl/internal/model"
)

type stubACLChecker struct {
	users   map[uint64]*model.User
	entries []model.ACLEntry
}

func (s stubACLChecker) LoadUser(_ context.Context, _ uint64, userID uint64) (*model.User, error) {
	return s.users[userID], nil
}

func (s stubACLChecker) Check(_ context.Context, _ uint64, req acl.CheckRequest) (acl.Decision, error) {
	return acl.Evaluate(s.entries, req), nil
}

func TestRequireACL_BlacklistOverrideReturns403WithTrace(t *testing.T) {
	gin.SetMode(gin.TestMode)

	checker := stubACLChecker{
		users: map[uint64]*model.User{
			4: {BaseModel: model.BaseModel{ID: 4}, TenantID: 1, Username: "lisi", BaseRole: model.RoleMember},
			5: {BaseModel: model.BaseModel{ID: 5}, TenantID: 1, Username: "wangwu", BaseRole: model.RoleMember},
		},
		entries: []model.ACLEntry{
			{
				TenantModel:   model.TenantModel{BaseModel: model.BaseModel{ID: 10}},
				ResourceType:  "doc",
				ResourceID:    2,
				PrincipalType: model.PrincipalUser,
				PrincipalID:   "4",
				Action:        "read",
				Effect:        model.EffectDeny,
				Note:          "拉黑李四",
			},
		},
	}

	loader := func(_ *gin.Context, _ uint64) (TargetMeta, int, error) {
		return TargetMeta{ResourceType: "doc", ResourceID: 2, OwnerID: 2, Visibility: model.VisibilityTeam}, http.StatusOK, nil
	}

	makeRouter := func(uid uint64) *gin.Engine {
		r := gin.New()
		r.Use(func(c *gin.Context) {
			c.Set(ContextKeyIdentity, &auth.Identity{UserID: uid, TenantID: 1, BaseRole: model.RoleMember})
			c.Set(ContextKeyTenantID, uint64(1))
			c.Next()
		})
		r.GET("/resources/:id", RequireACL(checker, "read", loader), func(c *gin.Context) {
			c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok"})
		})
		return r
	}

	// 王五（普通成员）读取团队文档 -> 200 OK
	w1 := httptest.NewRecorder()
	makeRouter(5).ServeHTTP(w1, httptest.NewRequest(http.MethodGet, "/resources/2", nil))
	if w1.Code != http.StatusOK {
		t.Fatalf("expected 200 for wangwu, got %d", w1.Code)
	}

	// 李四（被黑名单覆盖）读取同一团队文档 -> 403 Forbidden 且返回 matched_layer=user_deny
	w2 := httptest.NewRecorder()
	makeRouter(4).ServeHTTP(w2, httptest.NewRequest(http.MethodGet, "/resources/2", nil))
	if w2.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for blacklisted lisi, got %d", w2.Code)
	}
	var payload struct {
		Data struct {
			Decision acl.Decision `json:"decision"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w2.Body.Bytes(), &payload); err != nil {
		t.Fatalf("unmarshal 403 failed: %v", err)
	}
	if payload.Data.Decision.MatchedLayer != "user_deny" {
		t.Fatalf("expected matched_layer=user_deny, got %+v", payload.Data.Decision)
	}
}
