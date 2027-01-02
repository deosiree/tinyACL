package service

import (
	"context"
	"errors"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"

	"tinyacl/internal/auth"
	"tinyacl/internal/model"
)

var (
	ErrInvalidCredentials = errors.New("invalid tenant, username, or password")
	ErrAccountDisabled    = errors.New("tenant or user is disabled")
)

type AuthService struct {
	db *gorm.DB
}

func NewAuthService(db *gorm.DB) *AuthService {
	return &AuthService{db: db}
}

func (s *AuthService) Login(ctx context.Context, tenantCode, username, password string) (*auth.Identity, *model.User, error) {
	var tenant model.Tenant
	if err := s.db.WithContext(ctx).Where("code = ?", tenantCode).First(&tenant).Error; err != nil {
		return nil, nil, ErrInvalidCredentials
	}
	if tenant.Status != model.StatusEnabled {
		return nil, nil, ErrAccountDisabled
	}

	var user model.User
	err := s.db.WithContext(ctx).
		Scopes(model.ScopeTenant(tenant.ID)).
		Where("username = ?", username).
		First(&user).Error
	if err != nil {
		return nil, nil, ErrInvalidCredentials
	}
	if user.Status != model.StatusEnabled {
		return nil, nil, ErrAccountDisabled
	}

	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(password)); err != nil {
		return nil, nil, ErrInvalidCredentials
	}

	id := &auth.Identity{
		UserID:   user.ID,
		TenantID: tenant.ID,
		Username: user.Username,
		BaseRole: user.BaseRole,
	}
	return id, &user, nil
}

func (s *AuthService) GetUserProfile(ctx context.Context, tenantID, userID uint64) (*model.User, error) {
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
