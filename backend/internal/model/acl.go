package model

import (
	"time"

	"gorm.io/gorm"
)

const (
	StatusDisabled int8 = 0
	StatusEnabled  int8 = 1

	RoleAdmin  = "admin"
	RoleMember = "member"
	RoleGuest  = "guest"

	VisibilityPrivate = "private"
	VisibilityTeam    = "team"
	VisibilityPublic  = "public"

	PrincipalUser     = "user"
	PrincipalGroup    = "group"
	PrincipalEveryone = "everyone"

	EffectAllow = "allow"
	EffectDeny  = "deny"
)

// Tenant 租户表（顶层隔离单位）。
type Tenant struct {
	BaseModel
	Name   string `gorm:"size:100;not null" json:"name"`
	Code   string `gorm:"size:64;not null;uniqueIndex" json:"code"`
	Status int8   `gorm:"not null;default:1" json:"status"`
}

// User 用户表（仅保留极简基础身份分组 admin/member/guest，具体实例级授权与黑白名单特例全由 ACLEntry 控制）。
type User struct {
	BaseModel
	TenantID     uint64 `gorm:"not null;index;uniqueIndex:idx_tenant_username" json:"tenant_id"`
	Username     string `gorm:"size:64;not null;uniqueIndex:idx_tenant_username" json:"username"`
	PasswordHash string `gorm:"size:255;not null" json:"-"`
	Nickname     string `gorm:"size:64" json:"nickname"`
	Email        string `gorm:"size:128;index" json:"email"`
	Status       int8   `gorm:"not null;default:1" json:"status"`
	BaseRole     string `gorm:"size:32;not null;default:'member';index" json:"base_role"` // admin | member | guest
}

// Resource 受控协作文档/文件资源（每个具体实例均可独立挂载 ACL 分享与黑名单条目）。
type Resource struct {
	TenantModel
	Title      string `gorm:"size:200;not null" json:"title"`
	Folder     string `gorm:"size:64;not null;default:'通用空间';index" json:"folder"`
	Visibility string `gorm:"size:16;not null;default:'private';index" json:"visibility"` // private | team | public
	OwnerID    uint64 `gorm:"not null;index" json:"owner_id"`
	OwnerName  string `gorm:"size:64" json:"owner_name"`
	Content    string `gorm:"type:text" json:"content"`
}

// ACLEntry 访问控制列表条目（ACL 核心表）：
// 将「允许白名单 / 拒绝黑名单 / 限时分享」直接挂载到具体资源实例 (resource_type, resource_id) 上。
// 当 resource_type="feature" 且 resource_id=0 时，表示功能级白名单/黑名单补丁（如特例给张三开通导出特权）。
type ACLEntry struct {
	TenantModel
	ResourceType  string     `gorm:"size:32;not null;index:idx_acl_target" json:"resource_type"` // doc | feature
	ResourceID    uint64     `gorm:"not null;default:0;index:idx_acl_target" json:"resource_id"` // 具体文档 ID；feature 级填 0
	ResourceName  string     `gorm:"size:200" json:"resource_name"`
	PrincipalType string     `gorm:"size:16;not null;index" json:"principal_type"` // user | group | everyone
	PrincipalID   string     `gorm:"size:64;not null;index" json:"principal_id"`   // 用户 ID 字符串 | member/guest | *
	PrincipalName string     `gorm:"size:128" json:"principal_name"`
	Action        string     `gorm:"size:32;not null;index" json:"action"` // read | edit | share | delete | export | *
	Effect        string     `gorm:"size:16;not null;default:'allow'" json:"effect"` // allow | deny
	ExpiresAt     *time.Time `gorm:"index" json:"expires_at,omitempty"`              // 可选过期时间（限时分享）
	GrantedBy     uint64     `gorm:"not null;default:0" json:"granted_by"`
	GrantedByName string     `gorm:"size:64" json:"granted_by_name"`
	Note          string     `gorm:"size:255" json:"note"`
}

// AutoMigrate 自动迁移核心 ACL 表结构。
func AutoMigrate(db *gorm.DB) error {
	return db.AutoMigrate(
		&Tenant{},
		&User{},
		&Resource{},
		&ACLEntry{},
	)
}
