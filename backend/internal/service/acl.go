package service

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"

	"tinyacl/internal/acl"
	"tinyacl/internal/model"
)

var (
	ErrUserNotFound     = errors.New("user not found")
	ErrUsernameExists   = errors.New("username already exists")
	ErrCannotDeleteSelf = errors.New("cannot delete current login user")
	ErrResourceNotFound = errors.New("resource not found")
	ErrACLEntryNotFound = errors.New("acl entry not found")
)

type ACLService struct {
	db *gorm.DB
}

func NewACLService(db *gorm.DB) *ACLService {
	return &ACLService{db: db}
}

func (s *ACLService) LoadUser(ctx context.Context, tenantID, userID uint64) (*model.User, error) {
	var user model.User
	err := s.db.WithContext(ctx).
		Scopes(model.ScopeTenant(tenantID)).
		Where("status = ?", model.StatusEnabled).
		First(&user, userID).Error
	if err != nil {
		return nil, err
	}
	return &user, nil
}

func (s *ACLService) Check(ctx context.Context, tenantID uint64, req acl.CheckRequest) (acl.Decision, error) {
	var entries []model.ACLEntry
	err := s.db.WithContext(ctx).
		Scopes(model.ScopeTenant(tenantID)).
		Where("resource_type = ? AND resource_id = ?", req.ResourceType, req.ResourceID).
		Order("id ASC").
		Find(&entries).Error
	if err != nil {
		return acl.Decision{}, err
	}
	return acl.Evaluate(entries, req), nil
}

// GetFeatureSummary 计算当前用户的功能级特例补丁结果（如 feature:export）。
func (s *ACLService) GetFeatureSummary(ctx context.Context, tenantID uint64, user *model.User) (map[string]acl.Decision, error) {
	d, err := s.Check(ctx, tenantID, acl.CheckRequest{
		UserID:       user.ID,
		BaseRole:     user.BaseRole,
		ResourceType: "feature",
		ResourceID:   0,
		Action:       "export",
	})
	if err != nil {
		return nil, err
	}
	return map[string]acl.Decision{"export": d}, nil
}

// --- 受控资源（文档）与逐资源 ACL 判定 ---

type ResourceWithACL struct {
	model.Resource
	Readable        bool                    `json:"readable"`
	AllowedActions  []string                `json:"allowed_actions"`
	ActionDecisions map[string]acl.Decision `json:"action_decisions"`
	Entries         []model.ACLEntry        `json:"entries"`
}

type ResourceInput struct {
	Title      string `json:"title"`
	Folder     string `json:"folder"`
	Visibility string `json:"visibility"`
	Content    string `json:"content"`
}

func (s *ACLService) ListResources(ctx context.Context, tenantID uint64, user *model.User, includeDenied bool) ([]ResourceWithACL, error) {
	var docs []model.Resource
	if err := s.db.WithContext(ctx).
		Scopes(model.ScopeTenant(tenantID)).
		Order("id ASC").
		Find(&docs).Error; err != nil {
		return nil, err
	}

	var allEntries []model.ACLEntry
	if err := s.db.WithContext(ctx).
		Scopes(model.ScopeTenant(tenantID)).
		Where("resource_type = ?", "doc").
		Order("id ASC").
		Find(&allEntries).Error; err != nil {
		return nil, err
	}

	entryMap := make(map[uint64][]model.ACLEntry)
	for _, e := range allEntries {
		entryMap[e.ResourceID] = append(entryMap[e.ResourceID], e)
	}

	actions := []string{"read", "edit", "share", "delete"}
	now := time.Now()
	out := make([]ResourceWithACL, 0, len(docs))

	for _, doc := range docs {
		docEntries := entryMap[doc.ID]
		decisions := make(map[string]acl.Decision, len(actions))
		allowed := make([]string, 0, len(actions))

		for _, act := range actions {
			d := acl.Evaluate(docEntries, acl.CheckRequest{
				UserID:       user.ID,
				BaseRole:     user.BaseRole,
				ResourceType: "doc",
				ResourceID:   doc.ID,
				OwnerID:      doc.OwnerID,
				Visibility:   doc.Visibility,
				Action:       act,
				Now:          now,
			})
			decisions[act] = d
			if d.Allowed {
				allowed = append(allowed, act)
			}
		}

		readable := decisions["read"].Allowed
		if !readable && !includeDenied {
			continue
		}
		if !readable {
			doc.Content = "【ACL 访问受限：无读取权限或命中黑名单覆盖】"
		}
		if docEntries == nil {
			docEntries = []model.ACLEntry{}
		}

		out = append(out, ResourceWithACL{
			Resource:        doc,
			Readable:        readable,
			AllowedActions:  allowed,
			ActionDecisions: decisions,
			Entries:         docEntries,
		})
	}
	return out, nil
}

func (s *ACLService) GetResource(ctx context.Context, tenantID, resID uint64) (*model.Resource, error) {
	var doc model.Resource
	if err := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).First(&doc, resID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrResourceNotFound
		}
		return nil, err
	}
	return &doc, nil
}

func (s *ACLService) CreateResource(ctx context.Context, tenantID uint64, owner *model.User, in ResourceInput) (*model.Resource, error) {
	vis := normalizeVisibility(in.Visibility)
	folder := strings.TrimSpace(in.Folder)
	if folder == "" {
		folder = "通用空间"
	}
	doc := model.Resource{
		TenantModel: model.TenantModel{TenantID: tenantID},
		Title:       strings.TrimSpace(in.Title),
		Folder:      folder,
		Visibility:  vis,
		OwnerID:     owner.ID,
		OwnerName:   owner.Nickname,
		Content:     strings.TrimSpace(in.Content),
	}
	if err := s.db.WithContext(ctx).Create(&doc).Error; err != nil {
		return nil, err
	}
	return &doc, nil
}

func (s *ACLService) UpdateResource(ctx context.Context, tenantID, resID uint64, in ResourceInput) (*model.Resource, error) {
	doc, err := s.GetResource(ctx, tenantID, resID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.Title) != "" {
		doc.Title = strings.TrimSpace(in.Title)
	}
	if strings.TrimSpace(in.Folder) != "" {
		doc.Folder = strings.TrimSpace(in.Folder)
	}
	if strings.TrimSpace(in.Visibility) != "" {
		doc.Visibility = normalizeVisibility(in.Visibility)
	}
	doc.Content = strings.TrimSpace(in.Content)
	if err := s.db.WithContext(ctx).Save(doc).Error; err != nil {
		return nil, err
	}
	return doc, nil
}

func (s *ACLService) DeleteResource(ctx context.Context, tenantID, resID uint64) error {
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		res := tx.Scopes(model.ScopeTenant(tenantID)).Delete(&model.Resource{}, resID)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return ErrResourceNotFound
		}
		return tx.Scopes(model.ScopeTenant(tenantID)).
			Where("resource_type = ? AND resource_id = ?", "doc", resID).
			Delete(&model.ACLEntry{}).Error
	})
}

// --- ACL 条目管理（分享 / 白名单 / 黑名单 / 限时授权）---

type CreateACLEntryInput struct {
	ResourceType  string     `json:"resource_type"`
	ResourceID    uint64     `json:"resource_id"`
	PrincipalType string     `json:"principal_type"`
	PrincipalID   string     `json:"principal_id"`
	Action        string     `json:"action"`
	Effect        string     `json:"effect"`
	ExpiresAt     *time.Time `json:"expires_at,omitempty"`
	Note          string     `json:"note"`
}

func (s *ACLService) ListACLEntries(ctx context.Context, tenantID uint64, resourceType string, resourceID *uint64) ([]model.ACLEntry, error) {
	q := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID))
	if resourceType != "" {
		q = q.Where("resource_type = ?", resourceType)
	}
	if resourceID != nil {
		q = q.Where("resource_id = ?", *resourceID)
	}
	var entries []model.ACLEntry
	err := q.Order("id DESC").Find(&entries).Error
	return entries, err
}

func (s *ACLService) CreateACLEntry(ctx context.Context, tenantID uint64, operator *model.User, in CreateACLEntryInput) (*model.ACLEntry, error) {
	resType := strings.TrimSpace(in.ResourceType)
	if resType == "" {
		resType = "doc"
	}

	resName := fmt.Sprintf("全局功能 (%s)", in.Action)
	if resType == "doc" {
		doc, err := s.GetResource(ctx, tenantID, in.ResourceID)
		if err != nil {
			return nil, err
		}
		resName = doc.Title
	}

	principalName := in.PrincipalID
	switch in.PrincipalType {
	case model.PrincipalUser:
		uid, err := strconv.ParseUint(in.PrincipalID, 10, 64)
		if err != nil {
			return nil, ErrUserNotFound
		}
		u, err := s.GetUser(ctx, tenantID, uid)
		if err != nil {
			return nil, err
		}
		principalName = u.Nickname
	case model.PrincipalGroup:
		principalName = fmt.Sprintf("分组 (%s)", in.PrincipalID)
	case model.PrincipalEveryone:
		in.PrincipalID = "*"
		principalName = "全员 (*)"
	}

	effect := model.EffectAllow
	if strings.ToLower(strings.TrimSpace(in.Effect)) == model.EffectDeny {
		effect = model.EffectDeny
	}

	entry := model.ACLEntry{
		TenantModel:   model.TenantModel{TenantID: tenantID},
		ResourceType:  resType,
		ResourceID:    in.ResourceID,
		ResourceName:  resName,
		PrincipalType: in.PrincipalType,
		PrincipalID:   strings.TrimSpace(in.PrincipalID),
		PrincipalName: principalName,
		Action:        strings.TrimSpace(in.Action),
		Effect:        effect,
		ExpiresAt:     in.ExpiresAt,
		GrantedBy:     operator.ID,
		GrantedByName: operator.Nickname,
		Note:          strings.TrimSpace(in.Note),
	}
	if err := s.db.WithContext(ctx).Create(&entry).Error; err != nil {
		return nil, err
	}
	return &entry, nil
}

func (s *ACLService) GetACLEntry(ctx context.Context, tenantID, entryID uint64) (*model.ACLEntry, error) {
	var e model.ACLEntry
	if err := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).First(&e, entryID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrACLEntryNotFound
		}
		return nil, err
	}
	return &e, nil
}

func (s *ACLService) DeleteACLEntry(ctx context.Context, tenantID, entryID uint64) error {
	res := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).Delete(&model.ACLEntry{}, entryID)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrACLEntryNotFound
	}
	return nil
}

// --- ACL 决策检查实验室 ---

type CheckLabInput struct {
	UserID       uint64 `json:"user_id"`
	ResourceType string `json:"resource_type"`
	ResourceID   uint64 `json:"resource_id"`
	Action       string `json:"action"`
}

func (s *ACLService) RunCheckLab(ctx context.Context, tenantID uint64, in CheckLabInput) (acl.Decision, error) {
	u, err := s.GetUser(ctx, tenantID, in.UserID)
	if err != nil {
		return acl.Decision{}, err
	}
	req := acl.CheckRequest{
		UserID:       u.ID,
		BaseRole:     u.BaseRole,
		ResourceType: in.ResourceType,
		ResourceID:   in.ResourceID,
		Action:       in.Action,
	}
	if in.ResourceType == "doc" {
		doc, err := s.GetResource(ctx, tenantID, in.ResourceID)
		if err != nil {
			return acl.Decision{}, err
		}
		req.OwnerID = doc.OwnerID
		req.Visibility = doc.Visibility
	}
	return s.Check(ctx, tenantID, req)
}

// --- 用户管理 ---

type CreateUserInput struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Nickname string `json:"nickname"`
	Email    string `json:"email"`
	BaseRole string `json:"base_role"`
	Status   int8   `json:"status"`
}

type UpdateUserInput struct {
	Nickname string `json:"nickname"`
	Email    string `json:"email"`
	Password string `json:"password"`
	BaseRole string `json:"base_role"`
	Status   int8   `json:"status"`
}

func (s *ACLService) ListUsers(ctx context.Context, tenantID uint64) ([]model.User, error) {
	var users []model.User
	err := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).Order("id ASC").Find(&users).Error
	return users, err
}

func (s *ACLService) GetUser(ctx context.Context, tenantID, userID uint64) (*model.User, error) {
	var u model.User
	if err := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).First(&u, userID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrUserNotFound
		}
		return nil, err
	}
	return &u, nil
}

func (s *ACLService) CreateUser(ctx context.Context, tenantID uint64, in CreateUserInput) (*model.User, error) {
	username := strings.TrimSpace(in.Username)
	var exists int64
	if err := s.db.WithContext(ctx).Model(&model.User{}).Scopes(model.ScopeTenant(tenantID)).Where("username = ?", username).Count(&exists).Error; err != nil {
		return nil, err
	}
	if exists > 0 {
		return nil, ErrUsernameExists
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}
	status := in.Status
	if status == 0 {
		status = model.StatusEnabled
	}
	u := model.User{
		TenantID:     tenantID,
		Username:     username,
		PasswordHash: string(hash),
		Nickname:     strings.TrimSpace(in.Nickname),
		Email:        strings.TrimSpace(in.Email),
		BaseRole:     normalizeRole(in.BaseRole),
		Status:       status,
	}
	if err := s.db.WithContext(ctx).Create(&u).Error; err != nil {
		return nil, err
	}
	return &u, nil
}

func (s *ACLService) UpdateUser(ctx context.Context, tenantID, userID uint64, in UpdateUserInput) (*model.User, error) {
	u, err := s.GetUser(ctx, tenantID, userID)
	if err != nil {
		return nil, err
	}
	u.Nickname = strings.TrimSpace(in.Nickname)
	u.Email = strings.TrimSpace(in.Email)
	u.BaseRole = normalizeRole(in.BaseRole)
	u.Status = in.Status
	if strings.TrimSpace(in.Password) != "" {
		hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
		if err != nil {
			return nil, err
		}
		u.PasswordHash = string(hash)
	}
	if err := s.db.WithContext(ctx).Save(u).Error; err != nil {
		return nil, err
	}
	return u, nil
}

func (s *ACLService) DeleteUser(ctx context.Context, tenantID, operatorID, userID uint64) error {
	if operatorID == userID {
		return ErrCannotDeleteSelf
	}
	res := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).Delete(&model.User{}, userID)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrUserNotFound
	}
	return nil
}

func normalizeVisibility(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case model.VisibilityPublic:
		return model.VisibilityPublic
	case model.VisibilityTeam:
		return model.VisibilityTeam
	default:
		return model.VisibilityPrivate
	}
}

func normalizeRole(r string) string {
	switch strings.ToLower(strings.TrimSpace(r)) {
	case model.RoleAdmin:
		return model.RoleAdmin
	case model.RoleGuest:
		return model.RoleGuest
	default:
		return model.RoleMember
	}
}
