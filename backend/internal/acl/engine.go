package acl

import (
	"fmt"
	"strconv"
	"time"

	"tinyacl/internal/model"
)

// CheckRequest 描述一次具体的 ACL 鉴权请求。
type CheckRequest struct {
	UserID       uint64    `json:"user_id"`
	BaseRole     string    `json:"base_role"` // admin | member | guest
	ResourceType string    `json:"resource_type"`
	ResourceID   uint64    `json:"resource_id"`
	OwnerID      uint64    `json:"owner_id"`
	Visibility   string    `json:"visibility"` // private | team | public
	Action       string    `json:"action"`
	Now          time.Time `json:"now"`
}

// EntryTrace 记录单条相关 ACL 条目的匹配情况（包含是否因过期被跳过）。
type EntryTrace struct {
	EntryID       uint64     `json:"entry_id"`
	PrincipalType string     `json:"principal_type"`
	PrincipalID   string     `json:"principal_id"`
	PrincipalName string     `json:"principal_name"`
	Action        string     `json:"action"`
	Effect        string     `json:"effect"`
	ExpiresAt     *time.Time `json:"expires_at,omitempty"`
	Expired       bool       `json:"expired"`
	Matched       bool       `json:"matched"`
	Note          string     `json:"note"`
}

// Decision 是 ACL 引擎返回的可解释裁决结果。
type Decision struct {
	Allowed        bool            `json:"allowed"`
	MatchedLayer   string          `json:"matched_layer"` // user_deny | user_allow | owner | group_deny | group_allow | visibility | admin | default_deny
	MatchedEntry   *model.ACLEntry `json:"matched_entry,omitempty"`
	Reason         string          `json:"reason"`
	CheckedEntries []EntryTrace    `json:"checked_entries"`
}

// Evaluate 按经典「精准度优先 + 同级显式拒绝优先」8 层优先级裁决 ACL：
//  1. User 级显式 DENY（黑名单覆盖：即使资源是 team 可见或有同级 allow，也一票否决）
//  2. User 级显式 ALLOW（白名单特例：点对点分享私有数据，或覆盖分组/默认拒绝）
//  3. Owner 资源所有者（对自己的资源默认具备 read/edit/share/delete 全权）
//  4. Group / Everyone 显式 DENY（分组黑名单）
//  5. Group / Everyone 显式 ALLOW（分组白名单 / 团队分享）
//  6. Visibility 基础可见性（public -> 全员可读；team -> 非 guest 成员可读）
//  7. Tenant Admin 兜底（空间管理员默认拥有操作权，仍受第 1 层显式黑名单测试验证）
//  8. Default Deny（默认拒绝）
func Evaluate(entries []model.ACLEntry, req CheckRequest) Decision {
	now := req.Now
	if now.IsZero() {
		now = time.Now()
	}
	userIDStr := strconv.FormatUint(req.UserID, 10)

	traces := make([]EntryTrace, 0)
	var userDeny, userAllow, groupDeny, groupAllow *model.ACLEntry

	for i := range entries {
		e := entries[i]
		if e.ResourceType != req.ResourceType || e.ResourceID != req.ResourceID {
			continue
		}
		if e.Action != "*" && e.Action != req.Action {
			continue
		}

		isUserMatch := e.PrincipalType == model.PrincipalUser && e.PrincipalID == userIDStr
		isGroupMatch := (e.PrincipalType == model.PrincipalGroup && e.PrincipalID == req.BaseRole) ||
			(e.PrincipalType == model.PrincipalEveryone && e.PrincipalID == "*")

		if !isUserMatch && !isGroupMatch {
			continue
		}

		expired := e.ExpiresAt != nil && now.After(*e.ExpiresAt)
		matched := !expired

		traces = append(traces, EntryTrace{
			EntryID:       e.ID,
			PrincipalType: e.PrincipalType,
			PrincipalID:   e.PrincipalID,
			PrincipalName: e.PrincipalName,
			Action:        e.Action,
			Effect:        e.Effect,
			ExpiresAt:     e.ExpiresAt,
			Expired:       expired,
			Matched:       matched,
			Note:          e.Note,
		})

		if expired {
			continue
		}

		if isUserMatch {
			if e.Effect == model.EffectDeny && userDeny == nil {
				copied := e
				userDeny = &copied
			} else if e.Effect == model.EffectAllow && userAllow == nil {
				copied := e
				userAllow = &copied
			}
		} else if isGroupMatch {
			if e.Effect == model.EffectDeny && groupDeny == nil {
				copied := e
				groupDeny = &copied
			} else if e.Effect == model.EffectAllow && groupAllow == nil {
				copied := e
				groupAllow = &copied
			}
		}
	}

	// 1. User-level Explicit Deny (Blacklist Override)
	if userDeny != nil {
		return Decision{
			Allowed:        false,
			MatchedLayer:   "user_deny",
			MatchedEntry:   userDeny,
			Reason:         fmt.Sprintf("命中用户黑名单覆盖 (ACL #%d)：%s", userDeny.ID, fallbackNote(userDeny.Note, "显式拒绝该用户访问")),
			CheckedEntries: traces,
		}
	}

	// 2. User-level Explicit Allow (Whitelist / Direct Share)
	if userAllow != nil {
		return Decision{
			Allowed:        true,
			MatchedLayer:   "user_allow",
			MatchedEntry:   userAllow,
			Reason:         fmt.Sprintf("命中用户白名单/点对点分享 (ACL #%d)：%s", userAllow.ID, fallbackNote(userAllow.Note, "特例授权允许")),
			CheckedEntries: traces,
		}
	}

	// 3. Owner Implicit Control
	if req.OwnerID > 0 && req.OwnerID == req.UserID && isOwnerAction(req.Action) {
		return Decision{
			Allowed:        true,
			MatchedLayer:   "owner",
			Reason:         fmt.Sprintf("当前用户是资源所有者（Owner），默认拥有 %s 权限", req.Action),
			CheckedEntries: traces,
		}
	}

	// 4. Group / Everyone Explicit Deny
	if groupDeny != nil {
		return Decision{
			Allowed:        false,
			MatchedLayer:   "group_deny",
			MatchedEntry:   groupDeny,
			Reason:         fmt.Sprintf("命中分组黑名单 (ACL #%d, %s:%s)：%s", groupDeny.ID, groupDeny.PrincipalType, groupDeny.PrincipalID, fallbackNote(groupDeny.Note, "该分组默认禁止")),
			CheckedEntries: traces,
		}
	}

	// 5. Group / Everyone Explicit Allow
	if groupAllow != nil {
		return Decision{
			Allowed:        true,
			MatchedLayer:   "group_allow",
			MatchedEntry:   groupAllow,
			Reason:         fmt.Sprintf("命中分组白名单 (ACL #%d, %s:%s)：%s", groupAllow.ID, groupAllow.PrincipalType, groupAllow.PrincipalID, fallbackNote(groupAllow.Note, "分组授权允许")),
			CheckedEntries: traces,
		}
	}

	// 6. Resource Visibility Baseline (for read)
	if req.ResourceType == "doc" && req.Action == "read" {
		if req.Visibility == model.VisibilityPublic {
			return Decision{
				Allowed:        true,
				MatchedLayer:   "visibility",
				Reason:         "资源可见性为 public（公开），允许所有已登录用户读取",
				CheckedEntries: traces,
			}
		}
		if req.Visibility == model.VisibilityTeam && (req.BaseRole == model.RoleMember || req.BaseRole == model.RoleAdmin) {
			return Decision{
				Allowed:        true,
				MatchedLayer:   "visibility",
				Reason:         "资源可见性为 team（团队可见），当前团队成员默认可读",
				CheckedEntries: traces,
			}
		}
	}

	// 7. Tenant Admin Fallback
	if req.BaseRole == model.RoleAdmin {
		return Decision{
			Allowed:        true,
			MatchedLayer:   "admin",
			Reason:         "租户空间管理员兜底放行",
			CheckedEntries: traces,
		}
	}

	// 8. Default Deny
	if hasExpiredTrace(traces) {
		return Decision{
			Allowed:        false,
			MatchedLayer:   "default_deny",
			Reason:         fmt.Sprintf("历史临时分享已过期，且无其他有效授权（默认拒绝：%s:%s）", req.ResourceType, req.Action),
			CheckedEntries: traces,
		}
	}
	return Decision{
		Allowed:        false,
		MatchedLayer:   "default_deny",
		Reason:         fmt.Sprintf("未命中任何 ACL 分享或可见性规则（默认拒绝：%s#%d:%s）", req.ResourceType, req.ResourceID, req.Action),
		CheckedEntries: traces,
	}
}

func isOwnerAction(action string) bool {
	switch action {
	case "read", "edit", "share", "delete":
		return true
	default:
		return false
	}
}

func fallbackNote(note, fallback string) string {
	if note != "" {
		return note
	}
	return fallback
}

func hasExpiredTrace(traces []EntryTrace) bool {
	for _, t := range traces {
		if t.Expired {
			return true
		}
	}
	return false
}
