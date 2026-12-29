package service

import (
	"errors"
	"fmt"
	"log"
	"time"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"

	"tinyacl/internal/model"
)

// Seed 幂等初始化默认租户（default：6 类典型协作用户 + 6 份文档 + 10 条点对点分享/黑白名单/限时授权 ACL）
// 与示例租户（acme：多租户隔离验证）。
func Seed(db *gorm.DB) error {
	if err := seedDefaultTenant(db); err != nil {
		return err
	}
	return seedAcmeTenant(db)
}

func seedDefaultTenant(db *gorm.DB) error {
	var tenant model.Tenant
	err := db.Where("code = ?", "default").First(&tenant).Error
	if err == nil {
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}

	return db.Transaction(func(tx *gorm.DB) error {
		tenant = model.Tenant{
			Name:   "极光协作空间（默认租户）",
			Code:   "default",
			Status: model.StatusEnabled,
		}
		if err := tx.Create(&tenant).Error; err != nil {
			return err
		}

		seedUsers := []struct {
			username, password, nickname, email, baseRole string
		}{
			{"admin", "admin123", "空间管理员", "admin@aurora.test", model.RoleAdmin},
			{"alice", "demo123", "艾丽丝（文档所有者）", "alice@aurora.test", model.RoleMember},
			{"zhangsan", "demo123", "张三（白名单特例）", "zhangsan@aurora.test", model.RoleMember},
			{"lisi", "demo123", "李四（黑名单覆盖）", "lisi@aurora.test", model.RoleMember},
			{"wangwu", "demo123", "王五（默认对照组）", "wangwu@aurora.test", model.RoleMember},
			{"guest_ext", "demo123", "外部协作者（限时分享）", "guest@partner.test", model.RoleGuest},
		}

		userMap := make(map[string]model.User, len(seedUsers))
		for _, u := range seedUsers {
			hash, err := bcrypt.GenerateFromPassword([]byte(u.password), bcrypt.DefaultCost)
			if err != nil {
				return err
			}
			user := model.User{
				TenantID:     tenant.ID,
				Username:     u.username,
				PasswordHash: string(hash),
				Nickname:     u.nickname,
				Email:        u.email,
				Status:       model.StatusEnabled,
				BaseRole:     u.baseRole,
			}
			if err := tx.Create(&user).Error; err != nil {
				return err
			}
			userMap[u.username] = user
		}

		docs := []model.Resource{
			{
				TenantModel: model.TenantModel{TenantID: tenant.ID},
				Title:       "2026 核心产品路线图（私有文档）",
				Folder:      "产品规划",
				Visibility:  model.VisibilityPrivate,
				OwnerID:     userMap["alice"].ID,
				OwnerName:   userMap["alice"].Nickname,
				Content:     "私有文档默认仅所有者 Alice 可见；通过 ACL 白名单特例分享给张三（读+编辑）及外部访客（7天限时只读）。",
			},
			{
				TenantModel: model.TenantModel{TenantID: tenant.ID},
				Title:       "Q4 客户报价与折扣底价表（团队文档）",
				Folder:      "商务报价",
				Visibility:  model.VisibilityTeam,
				OwnerID:     userMap["alice"].ID,
				OwnerName:   userMap["alice"].Nickname,
				Content:     "团队可见文档默认所有 member 可读；但通过 ACL 黑名单覆盖，精准屏蔽李四读取此文档。",
			},
			{
				TenantModel: model.TenantModel{TenantID: tenant.ID},
				Title:       "B 轮融资尽调保密备忘录（私有文档）",
				Folder:      "财务法务",
				Visibility:  model.VisibilityPrivate,
				OwnerID:     userMap["alice"].ID,
				OwnerName:   userMap["alice"].Nickname,
				Content:     "曾临时分享给外部协作者 guest_ext，但授权已过期 2 天，用于演示过期 ACL 自动失效。",
			},
			{
				TenantModel: model.TenantModel{TenantID: tenant.ID},
				Title:       "研发周报与代码评审规范（团队文档）",
				Folder:      "工程效率",
				Visibility:  model.VisibilityTeam,
				OwnerID:     userMap["zhangsan"].ID,
				OwnerName:   userMap["zhangsan"].Nickname,
				Content:     "张三作为 Owner 拥有读/改/分享/删全权；团队成员默认可读；外部访客不可读。",
			},
			{
				TenantModel: model.TenantModel{TenantID: tenant.ID},
				Title:       "极光协作空间入职与安全指南（公开文档）",
				Folder:      "公共知识库",
				Visibility:  model.VisibilityPublic,
				OwnerID:     userMap["admin"].ID,
				OwnerName:   userMap["admin"].Nickname,
				Content:     "公开资源：包含外部协作者在内的全员均可阅读。",
			},
			{
				TenantModel: model.TenantModel{TenantID: tenant.ID},
				Title:       "华东大客户定制需求池（私有文档）",
				Folder:      "客户成功",
				Visibility:  model.VisibilityPrivate,
				OwnerID:     userMap["lisi"].ID,
				OwnerName:   userMap["lisi"].Nickname,
				Content:     "李四自己创建的私有文档（Owner 全权），并单向分享了只读权限给 Alice。",
			},
		}
		for i := range docs {
			if err := tx.Create(&docs[i]).Error; err != nil {
				return err
			}
		}

		now := time.Now()
		in7Days := now.Add(7 * 24 * time.Hour)
		expired2DaysAgo := now.Add(-48 * time.Hour)

		entries := []model.ACLEntry{
			// 1. 私有文档 #1 精准分享给张三（白名单 read + edit）
			{
				TenantModel:   model.TenantModel{TenantID: tenant.ID},
				ResourceType:  "doc",
				ResourceID:    docs[0].ID,
				ResourceName:  docs[0].Title,
				PrincipalType: model.PrincipalUser,
				PrincipalID:   fmt.Sprint(userMap["zhangsan"].ID),
				PrincipalName: userMap["zhangsan"].Nickname,
				Action:        "read",
				Effect:        model.EffectAllow,
				GrantedBy:     userMap["alice"].ID,
				GrantedByName: userMap["alice"].Nickname,
				Note:          "点对点分享：邀请张三审阅私有路线图",
			},
			{
				TenantModel:   model.TenantModel{TenantID: tenant.ID},
				ResourceType:  "doc",
				ResourceID:    docs[0].ID,
				ResourceName:  docs[0].Title,
				PrincipalType: model.PrincipalUser,
				PrincipalID:   fmt.Sprint(userMap["zhangsan"].ID),
				PrincipalName: userMap["zhangsan"].Nickname,
				Action:        "edit",
				Effect:        model.EffectAllow,
				GrantedBy:     userMap["alice"].ID,
				GrantedByName: userMap["alice"].Nickname,
				Note:          "点对点分享：允许张三协同补充技术里程碑",
			},
			// 2. 私有文档 #1 限时分享给外部访客（未过期）
			{
				TenantModel:   model.TenantModel{TenantID: tenant.ID},
				ResourceType:  "doc",
				ResourceID:    docs[0].ID,
				ResourceName:  docs[0].Title,
				PrincipalType: model.PrincipalUser,
				PrincipalID:   fmt.Sprint(userMap["guest_ext"].ID),
				PrincipalName: userMap["guest_ext"].Nickname,
				Action:        "read",
				Effect:        model.EffectAllow,
				ExpiresAt:     &in7Days,
				GrantedBy:     userMap["alice"].ID,
				GrantedByName: userMap["alice"].Nickname,
				Note:          "7 天限时只读分享给外部顾问",
			},
			// 3. 团队文档 #2 黑名单覆盖：拉黑李四
			{
				TenantModel:   model.TenantModel{TenantID: tenant.ID},
				ResourceType:  "doc",
				ResourceID:    docs[1].ID,
				ResourceName:  docs[1].Title,
				PrincipalType: model.PrincipalUser,
				PrincipalID:   fmt.Sprint(userMap["lisi"].ID),
				PrincipalName: userMap["lisi"].Nickname,
				Action:        "read",
				Effect:        model.EffectDeny,
				GrantedBy:     userMap["alice"].ID,
				GrantedByName: userMap["alice"].Nickname,
				Note:          "黑名单覆盖：因利益回避禁止李四查看 Q4 报价底价",
			},
			// 4. 私有文档 #3 曾分享给外部访客，但已过期
			{
				TenantModel:   model.TenantModel{TenantID: tenant.ID},
				ResourceType:  "doc",
				ResourceID:    docs[2].ID,
				ResourceName:  docs[2].Title,
				PrincipalType: model.PrincipalUser,
				PrincipalID:   fmt.Sprint(userMap["guest_ext"].ID),
				PrincipalName: userMap["guest_ext"].Nickname,
				Action:        "read",
				Effect:        model.EffectAllow,
				ExpiresAt:     &expired2DaysAgo,
				GrantedBy:     userMap["alice"].ID,
				GrantedByName: userMap["alice"].Nickname,
				Note:          "临时尽调查阅权限（已过期，自动失效）",
			},
			// 5. 李四的私有文档 #6 分享只读给 Alice
			{
				TenantModel:   model.TenantModel{TenantID: tenant.ID},
				ResourceType:  "doc",
				ResourceID:    docs[5].ID,
				ResourceName:  docs[5].Title,
				PrincipalType: model.PrincipalUser,
				PrincipalID:   fmt.Sprint(userMap["alice"].ID),
				PrincipalName: userMap["alice"].Nickname,
				Action:        "read",
				Effect:        model.EffectAllow,
				GrantedBy:     userMap["lisi"].ID,
				GrantedByName: userMap["lisi"].Nickname,
				Note:          "反向点对点分享：同步华东客户需求给 Alice",
			},
			// 6. 功能级黑白名单特例补丁（普通 member 默认禁止导出报表，但特例给张三开白名单！）
			{
				TenantModel:   model.TenantModel{TenantID: tenant.ID},
				ResourceType:  "feature",
				ResourceID:    0,
				ResourceName:  "全局功能：批量导出报表 (feature:export)",
				PrincipalType: model.PrincipalGroup,
				PrincipalID:   model.RoleMember,
				PrincipalName: "普通成员组 (group:member)",
				Action:        "export",
				Effect:        model.EffectDeny,
				GrantedBy:     userMap["admin"].ID,
				GrantedByName: userMap["admin"].Nickname,
				Note:          "默认策略：普通成员禁止批量导出全量报表",
			},
			{
				TenantModel:   model.TenantModel{TenantID: tenant.ID},
				ResourceType:  "feature",
				ResourceID:    0,
				ResourceName:  "全局功能：批量导出报表 (feature:export)",
				PrincipalType: model.PrincipalUser,
				PrincipalID:   fmt.Sprint(userMap["zhangsan"].ID),
				PrincipalName: userMap["zhangsan"].Nickname,
				Action:        "export",
				Effect:        model.EffectAllow,
				GrantedBy:     userMap["admin"].ID,
				GrantedByName: userMap["admin"].Nickname,
				Note:          "特例白名单补丁：单独给张三开放批量导出报表权限",
			},
		}

		for i := range entries {
			if err := tx.Create(&entries[i]).Error; err != nil {
				return err
			}
		}

		log.Println("seed completed: tenant=default (admin/admin123, alice|zhangsan|lisi|wangwu|guest_ext / demo123)")
		return nil
	})
}

func seedAcmeTenant(db *gorm.DB) error {
	var tenant model.Tenant
	err := db.Where("code = ?", "acme").First(&tenant).Error
	if err == nil {
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}

	return db.Transaction(func(tx *gorm.DB) error {
		tenant = model.Tenant{Name: "Acme 示例租户", Code: "acme", Status: model.StatusEnabled}
		if err := tx.Create(&tenant).Error; err != nil {
			return err
		}
		hash, err := bcrypt.GenerateFromPassword([]byte("admin123"), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		user := model.User{
			TenantID:     tenant.ID,
			Username:     "acme_admin",
			PasswordHash: string(hash),
			Nickname:     "Acme 空间管理员",
			Email:        "admin@acme.test",
			Status:       model.StatusEnabled,
			BaseRole:     model.RoleAdmin,
		}
		if err := tx.Create(&user).Error; err != nil {
			return err
		}
		doc := model.Resource{
			TenantModel: model.TenantModel{TenantID: tenant.ID},
			Title:       "Acme 独立租户保密档案 #ACME-DOC-1",
			Folder:      "Acme 空间",
			Visibility:  model.VisibilityPrivate,
			OwnerID:     user.ID,
			OwnerName:   user.Nickname,
			Content:     "多租户隔离验证：default 租户的任何用户与 ACL 条目均不可见此资源。",
		}
		if err := tx.Create(&doc).Error; err != nil {
			return err
		}
		log.Println("seed completed: tenant=acme (acme_admin/admin123)")
		return nil
	})
}
