package acl

import (
	"testing"
	"time"

	"tinyacl/internal/model"
)

func TestEvaluate_WhitelistAndBlacklistOverrides(t *testing.T) {
	now := time.Date(2026, 12, 29, 12, 0, 0, 0, time.UTC)
	future := now.Add(48 * time.Hour)
	past := now.Add(-24 * time.Hour)

	entries := []model.ACLEntry{
		// 1. 私有文档 #1 特例白名单分享给张三 (ID=3)
		{
			TenantModel:   model.TenantModel{BaseModel: model.BaseModel{ID: 1}},
			ResourceType:  "doc",
			ResourceID:    1,
			PrincipalType: model.PrincipalUser,
			PrincipalID:   "3",
			Action:        "read",
			Effect:        model.EffectAllow,
			Note:          "特例白名单分享给张三",
		},
		// 2. 团队文档 #2 黑名单拦截李四 (ID=4)
		{
			TenantModel:   model.TenantModel{BaseModel: model.BaseModel{ID: 2}},
			ResourceType:  "doc",
			ResourceID:    2,
			PrincipalType: model.PrincipalUser,
			PrincipalID:   "4",
			Action:        "read",
			Effect:        model.EffectDeny,
			Note:          "黑名单覆盖：禁止李四查看报价底价",
		},
		// 3. 功能级：默认拒绝 member 导出，但特例给张三开白名单
		{
			TenantModel:   model.TenantModel{BaseModel: model.BaseModel{ID: 3}},
			ResourceType:  "feature",
			ResourceID:    0,
			PrincipalType: model.PrincipalGroup,
			PrincipalID:   model.RoleMember,
			Action:        "export",
			Effect:        model.EffectDeny,
			Note:          "普通成员默认禁止导出报表",
		},
		{
			TenantModel:   model.TenantModel{BaseModel: model.BaseModel{ID: 4}},
			ResourceType:  "feature",
			ResourceID:    0,
			PrincipalType: model.PrincipalUser,
			PrincipalID:   "3",
			Action:        "export",
			Effect:        model.EffectAllow,
			Note:          "特例给张三开通导出白名单",
		},
		// 4. 外部访客 (ID=6) 有效限时分享 vs 已过期分享
		{
			TenantModel:   model.TenantModel{BaseModel: model.BaseModel{ID: 5}},
			ResourceType:  "doc",
			ResourceID:    1,
			PrincipalType: model.PrincipalUser,
			PrincipalID:   "6",
			Action:        "read",
			Effect:        model.EffectAllow,
			ExpiresAt:     &future,
			Note:          "有效临时分享",
		},
		{
			TenantModel:   model.TenantModel{BaseModel: model.BaseModel{ID: 6}},
			ResourceType:  "doc",
			ResourceID:    3,
			PrincipalType: model.PrincipalUser,
			PrincipalID:   "6",
			Action:        "read",
			Effect:        model.EffectAllow,
			ExpiresAt:     &past,
			Note:          "已过期分享",
		},
	}

	// Case 1: 张三读私有文档 #1 -> user_allow
	d1 := Evaluate(entries, CheckRequest{
		UserID: 3, BaseRole: model.RoleMember, ResourceType: "doc", ResourceID: 1,
		OwnerID: 2, Visibility: model.VisibilityPrivate, Action: "read", Now: now,
	})
	if !d1.Allowed || d1.MatchedLayer != "user_allow" {
		t.Fatalf("expected user_allow for zhangsan on private doc #1, got %+v", d1)
	}

	// Case 2: 李四读团队文档 #2 -> user_deny (黑名单覆盖 team 可见性)
	d2 := Evaluate(entries, CheckRequest{
		UserID: 4, BaseRole: model.RoleMember, ResourceType: "doc", ResourceID: 2,
		OwnerID: 2, Visibility: model.VisibilityTeam, Action: "read", Now: now,
	})
	if d2.Allowed || d2.MatchedLayer != "user_deny" {
		t.Fatalf("expected user_deny blacklist override for lisi on team doc #2, got %+v", d2)
	}

	// Case 3: 王五 (ID=5) 读团队文档 #2 -> visibility 放行
	d3 := Evaluate(entries, CheckRequest{
		UserID: 5, BaseRole: model.RoleMember, ResourceType: "doc", ResourceID: 2,
		OwnerID: 2, Visibility: model.VisibilityTeam, Action: "read", Now: now,
	})
	if !d3.Allowed || d3.MatchedLayer != "visibility" {
		t.Fatalf("expected visibility allow for wangwu on team doc #2, got %+v", d3)
	}

	// Case 4: 功能级白名单覆盖分组拒绝 -> 张三放行，王五被 group_deny 拒绝
	d4a := Evaluate(entries, CheckRequest{
		UserID: 3, BaseRole: model.RoleMember, ResourceType: "feature", ResourceID: 0, Action: "export", Now: now,
	})
	if !d4a.Allowed || d4a.MatchedLayer != "user_allow" {
		t.Fatalf("expected user_allow override for zhangsan feature export, got %+v", d4a)
	}
	d4b := Evaluate(entries, CheckRequest{
		UserID: 5, BaseRole: model.RoleMember, ResourceType: "feature", ResourceID: 0, Action: "export", Now: now,
	})
	if d4b.Allowed || d4b.MatchedLayer != "group_deny" {
		t.Fatalf("expected group_deny for wangwu feature export, got %+v", d4b)
	}

	// Case 5: 访客有效临时分享放行，过期分享自动拒绝并记录 expired trace
	d5a := Evaluate(entries, CheckRequest{
		UserID: 6, BaseRole: model.RoleGuest, ResourceType: "doc", ResourceID: 1,
		OwnerID: 2, Visibility: model.VisibilityPrivate, Action: "read", Now: now,
	})
	if !d5a.Allowed {
		t.Fatalf("expected active temporary share to allow guest, got %+v", d5a)
	}
	d5b := Evaluate(entries, CheckRequest{
		UserID: 6, BaseRole: model.RoleGuest, ResourceType: "doc", ResourceID: 3,
		OwnerID: 2, Visibility: model.VisibilityPrivate, Action: "read", Now: now,
	})
	if d5b.Allowed || len(d5b.CheckedEntries) != 1 || !d5b.CheckedEntries[0].Expired {
		t.Fatalf("expected expired temporary share to be denied with expired trace, got %+v", d5b)
	}
}
