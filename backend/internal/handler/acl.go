package handler

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"tinyacl/internal/acl"
	"tinyacl/internal/middleware"
	"tinyacl/internal/model"
	"tinyacl/internal/service"
)

type ACLHandler struct {
	svc *service.ACLService
}

func NewACLHandler(svc *service.ACLService) *ACLHandler {
	return &ACLHandler{svc: svc}
}

func (h *ACLHandler) DocTargetLoader() middleware.TargetLoader {
	return func(c *gin.Context, tenantID uint64) (middleware.TargetMeta, int, error) {
		id, err := strconv.ParseUint(c.Param("id"), 10, 64)
		if err != nil {
			return middleware.TargetMeta{}, http.StatusBadRequest, errors.New("invalid resource id")
		}
		doc, err := h.svc.GetResource(c.Request.Context(), tenantID, id)
		if err != nil {
			if errors.Is(err, service.ErrResourceNotFound) {
				return middleware.TargetMeta{}, http.StatusNotFound, err
			}
			return middleware.TargetMeta{}, http.StatusInternalServerError, err
		}
		return middleware.TargetMeta{
			ResourceType: "doc",
			ResourceID:   doc.ID,
			OwnerID:      doc.OwnerID,
			Visibility:   doc.Visibility,
		}, http.StatusOK, nil
	}
}

func (h *ACLHandler) FeatureTargetLoader() middleware.TargetLoader {
	return func(_ *gin.Context, _ uint64) (middleware.TargetMeta, int, error) {
		return middleware.TargetMeta{ResourceType: "feature", ResourceID: 0}, http.StatusOK, nil
	}
}

// --- Resources ---

func (h *ACLHandler) ListResources(c *gin.Context) {
	id, ok := middleware.GetIdentity(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "unauthenticated", "data": nil})
		return
	}
	user, err := h.svc.LoadUser(c.Request.Context(), id.TenantID, id.UserID)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "user not found", "data": nil})
		return
	}
	includeDenied := c.Query("include_denied") == "true"
	items, err := h.svc.ListResources(c.Request.Context(), id.TenantID, user, includeDenied)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": http.StatusInternalServerError, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": items})
}

func (h *ACLHandler) GetResource(c *gin.Context) {
	resID, _ := strconv.ParseUint(c.Param("id"), 10, 64)
	doc, err := h.svc.GetResource(c.Request.Context(), middleware.GetTenantID(c), resID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": gin.H{"resource": doc, "decision": decision}})
}

type resourceRequest struct {
	Title      string `json:"title" binding:"required,min=2,max=200"`
	Folder     string `json:"folder"`
	Visibility string `json:"visibility"`
	Content    string `json:"content"`
}

func (h *ACLHandler) CreateResource(c *gin.Context) {
	id, ok := middleware.GetIdentity(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "unauthenticated", "data": nil})
		return
	}
	user, err := h.svc.LoadUser(c.Request.Context(), id.TenantID, id.UserID)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "user not found", "data": nil})
		return
	}
	if user.BaseRole == model.RoleGuest {
		c.JSON(http.StatusForbidden, gin.H{"code": http.StatusForbidden, "message": "外部访客不可新建文档，仅可访问被分享的资源", "data": nil})
		return
	}
	var req resourceRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	doc, err := h.svc.CreateResource(c.Request.Context(), id.TenantID, user, service.ResourceInput{
		Title:      req.Title,
		Folder:     req.Folder,
		Visibility: req.Visibility,
		Content:    req.Content,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": http.StatusInternalServerError, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"code": 0, "message": "ok", "data": doc})
}

func (h *ACLHandler) UpdateResource(c *gin.Context) {
	resID, _ := strconv.ParseUint(c.Param("id"), 10, 64)
	var req resourceRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	doc, err := h.svc.UpdateResource(c.Request.Context(), middleware.GetTenantID(c), resID, service.ResourceInput{
		Title:      req.Title,
		Folder:     req.Folder,
		Visibility: req.Visibility,
		Content:    req.Content,
	})
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": gin.H{"resource": doc, "decision": decision}})
}

func (h *ACLHandler) DeleteResource(c *gin.Context) {
	resID, _ := strconv.ParseUint(c.Param("id"), 10, 64)
	if err := h.svc.DeleteResource(c.Request.Context(), middleware.GetTenantID(c), resID); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": gin.H{"decision": decision}})
}

// ExportReport POST /api/features/export 演示功能级白名单/黑名单补丁
func (h *ACLHandler) ExportReport(c *gin.Context) {
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusOK, gin.H{
		"code":    0,
		"message": "ok",
		"data": gin.H{
			"exported_at": time.Now().Format(time.RFC3339),
			"summary":     "已成功导出全量协作空间统计报表",
			"decision":    decision,
		},
	})
}

// --- ACL Entries (Share / Whitelist / Blacklist) ---

func (h *ACLHandler) ListACLEntries(c *gin.Context) {
	resType := c.Query("resource_type")
	var resIDPtr *uint64
	if raw := c.Query("resource_id"); raw != "" {
		if id, err := strconv.ParseUint(raw, 10, 64); err == nil {
			resIDPtr = &id
		}
	}
	entries, err := h.svc.ListACLEntries(c.Request.Context(), middleware.GetTenantID(c), resType, resIDPtr)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": http.StatusInternalServerError, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": entries})
}

type createACLRequest struct {
	ResourceType  string     `json:"resource_type" binding:"required,oneof=doc feature"`
	ResourceID    uint64     `json:"resource_id"`
	PrincipalType string     `json:"principal_type" binding:"required,oneof=user group everyone"`
	PrincipalID   string     `json:"principal_id" binding:"required"`
	Action        string     `json:"action" binding:"required"`
	Effect        string     `json:"effect" binding:"required,oneof=allow deny"`
	ExpiresAt     *time.Time `json:"expires_at,omitempty"`
	Note          string     `json:"note"`
}

// CreateACLEntry POST /api/acl/entries
// - 对 doc 资源的分享/拉黑：要求操作者具备该资源的 share 权限（Owner 或被授 share 权限或管理员）
// - 对 feature 级黑白名单补丁：要求操作者为管理员
func (h *ACLHandler) CreateACLEntry(c *gin.Context) {
	id, ok := middleware.GetIdentity(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "unauthenticated", "data": nil})
		return
	}
	user, err := h.svc.LoadUser(c.Request.Context(), id.TenantID, id.UserID)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "user not found", "data": nil})
		return
	}

	var req createACLRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}

	if req.ResourceType == "feature" {
		if user.BaseRole != model.RoleAdmin {
			c.JSON(http.StatusForbidden, gin.H{"code": http.StatusForbidden, "message": "仅管理员可配置功能级黑白名单补丁", "data": nil})
			return
		}
	} else {
		doc, err := h.svc.GetResource(c.Request.Context(), id.TenantID, req.ResourceID)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
			return
		}
		d, err := h.svc.Check(c.Request.Context(), id.TenantID, acl.CheckRequest{
			UserID:       user.ID,
			BaseRole:     user.BaseRole,
			ResourceType: "doc",
			ResourceID:   doc.ID,
			OwnerID:      doc.OwnerID,
			Visibility:   doc.Visibility,
			Action:       "share",
		})
		if err != nil || !d.Allowed {
			c.JSON(http.StatusForbidden, gin.H{"code": http.StatusForbidden, "message": d.Reason, "data": gin.H{"decision": d}})
			return
		}
	}

	entry, err := h.svc.CreateACLEntry(c.Request.Context(), id.TenantID, user, service.CreateACLEntryInput{
		ResourceType:  req.ResourceType,
		ResourceID:    req.ResourceID,
		PrincipalType: req.PrincipalType,
		PrincipalID:   req.PrincipalID,
		Action:        req.Action,
		Effect:        req.Effect,
		ExpiresAt:     req.ExpiresAt,
		Note:          req.Note,
	})
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"code": 0, "message": "ok", "data": entry})
}

func (h *ACLHandler) DeleteACLEntry(c *gin.Context) {
	id, ok := middleware.GetIdentity(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "unauthenticated", "data": nil})
		return
	}
	user, err := h.svc.LoadUser(c.Request.Context(), id.TenantID, id.UserID)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "user not found", "data": nil})
		return
	}
	entryID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid entry id", "data": nil})
		return
	}
	entry, err := h.svc.GetACLEntry(c.Request.Context(), id.TenantID, entryID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}

	if entry.ResourceType == "feature" {
		if user.BaseRole != model.RoleAdmin {
			c.JSON(http.StatusForbidden, gin.H{"code": http.StatusForbidden, "message": "仅管理员可撤销功能级 ACL 条目", "data": nil})
			return
		}
	} else {
		doc, err := h.svc.GetResource(c.Request.Context(), id.TenantID, entry.ResourceID)
		if err == nil {
			d, _ := h.svc.Check(c.Request.Context(), id.TenantID, acl.CheckRequest{
				UserID: user.ID, BaseRole: user.BaseRole, ResourceType: "doc",
				ResourceID: doc.ID, OwnerID: doc.OwnerID, Visibility: doc.Visibility, Action: "share",
			})
			if !d.Allowed {
				c.JSON(http.StatusForbidden, gin.H{"code": http.StatusForbidden, "message": d.Reason, "data": gin.H{"decision": d}})
				return
			}
		}
	}

	if err := h.svc.DeleteACLEntry(c.Request.Context(), id.TenantID, entryID); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": nil})
}

func (h *ACLHandler) CheckLab(c *gin.Context) {
	var req service.CheckLabInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	d, err := h.svc.RunCheckLab(c.Request.Context(), middleware.GetTenantID(c), req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": d})
}

// --- Users ---

func (h *ACLHandler) ListUsers(c *gin.Context) {
	users, err := h.svc.ListUsers(c.Request.Context(), middleware.GetTenantID(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": http.StatusInternalServerError, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": users})
}

type createUserRequest struct {
	Username string `json:"username" binding:"required,min=2,max=64"`
	Password string `json:"password" binding:"required,min=6,max=64"`
	Nickname string `json:"nickname" binding:"max=64"`
	Email    string `json:"email" binding:"omitempty,email"`
	BaseRole string `json:"base_role"`
	Status   int8   `json:"status"`
}

type updateUserRequest struct {
	Nickname string `json:"nickname" binding:"max=64"`
	Email    string `json:"email" binding:"omitempty,email"`
	Password string `json:"password" binding:"omitempty,min=6,max=64"`
	BaseRole string `json:"base_role"`
	Status   int8   `json:"status" binding:"oneof=0 1"`
}

func (h *ACLHandler) CreateUser(c *gin.Context) {
	var req createUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	u, err := h.svc.CreateUser(c.Request.Context(), middleware.GetTenantID(c), service.CreateUserInput{
		Username: req.Username, Password: req.Password, Nickname: req.Nickname, Email: req.Email, BaseRole: req.BaseRole, Status: req.Status,
	})
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, service.ErrUsernameExists) {
			status = http.StatusConflict
		}
		c.JSON(status, gin.H{"code": status, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"code": 0, "message": "ok", "data": u})
}

func (h *ACLHandler) UpdateUser(c *gin.Context) {
	uid, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid user id", "data": nil})
		return
	}
	var req updateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	u, err := h.svc.UpdateUser(c.Request.Context(), middleware.GetTenantID(c), uid, service.UpdateUserInput{
		Nickname: req.Nickname, Email: req.Email, Password: req.Password, BaseRole: req.BaseRole, Status: req.Status,
	})
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": u})
}

func (h *ACLHandler) DeleteUser(c *gin.Context) {
	uid, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid user id", "data": nil})
		return
	}
	id, _ := middleware.GetIdentity(c)
	if err := h.svc.DeleteUser(c.Request.Context(), id.TenantID, id.UserID, uid); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, service.ErrCannotDeleteSelf) {
			status = http.StatusBadRequest
		} else if errors.Is(err, service.ErrUserNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"code": status, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": nil})
}
