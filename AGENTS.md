# AGENTS.md — tinyACL 开发规范（ACL 模板库 SOP）

本文件用于约束 AI 编程工具在 `tinyACL` 仓库中的代码风格、ACL 架构边界与新增受控资源 SOP。

## 1. 核心架构原则

- **Monorepo 结构**：`backend/`（Go + Gin + GORM + 纯 Go ACL 引擎）与 `frontend/`（React + Vite + TypeScript + Zustand + TanStack Query + 内置 Mock ACL 引擎）。
- **做减法**：不引入重型权限框架，不混入复杂 RBAC 多对多角色菜单表或 ABAC 表达式语言；用户仅保留极简 `base_role`（`admin | member | guest`），一切实例级分享与黑白名单覆盖统一收敛在 `acl_entries` 表。
- **三层后端**：严格遵循 `handler -> service -> model`，外加零数据库依赖的纯函数引擎 `internal/acl/`。
- **ACL 8 层确定性优先级（严禁随意打乱）**：
  1. `user_deny`（用户显式黑名单，最高优先级）
  2. `user_allow`（用户显式白名单 / 点对点分享，可覆盖 `private` 与 `group_deny`）
  3. `owner`（资源创建者默认拥有 `read/edit/share/delete`）
  4. `group_deny`（分组黑名单）
  5. `group_allow`（分组白名单）
  6. `visibility`（资源基础可见性：`public` / `team`）
  7. `admin`（租户管理员兜底）
  8. `default_deny`（默认拒绝）

## 2. 后端规范（Go）

- **认证解耦**：只依赖 `internal/auth.Provider` 接口，同时兼容 `AUTH_MODE=jwt | session`。
- **多租户隔离**：所有业务资源表与 `acl_entries` 表必须嵌入 `model.TenantModel`，查询与写入必须叠加 `model.ScopeTenant(tenantID)`。
- **过期处理**：任何带 `expires_at` 的临时分享条目在过期后不得生效，但须在 `Decision.CheckedEntries` 中标记 `expired: true` 便于排障审计。
- **统一拦截与可解释 403**：资源级与功能级写/读端点统一使用 `middleware.RequireACL(aclSvc, action, loader)`；拒绝时必须返回 `403` 并在 `data.decision` 中透出命中层级与条目明细。

## 3. 前端规范（React）与 Mock 对齐

- **统一请求**：所有请求走 `src/api/client.ts`，支持 `VITE_ENABLE_MOCK=true` 或登录页切换零后端体验。
- **权限组件**：资源实例按钮使用 `<Can actions={doc.allowed_actions} action="share">`，功能补丁使用 `<Can feature="export">`，管理操作使用 `<Can adminOnly>`。
- **同构约定**：修改裁决优先级或种子数据时，必须同步更新 `backend/internal/acl/engine.go` 与 `frontend/src/mocks/engine.ts`，以及 `seed.go` 与 `fixtures.ts`，保证双端单测通过。

## 4. 新增 ACL 受控业务资源的标准 SOP

每次新增一个支持逐实例分享或黑白名单覆盖的资源（例如 `project` 或 `dataset`）：

1. **定义资源模型**：在 `backend/internal/model/` 新增结构体（嵌入 `TenantModel`，包含 `OwnerID` 与 `Visibility`），加入 `AutoMigrate`。
2. **接入 ACL 引擎**：在 `service` 层对列表返回逐行 `allowed_actions` / `action_decisions` / `entries`，在删除资源时于事务内清理对应 `(resource_type, resource_id)` 的 `ACLEntry`。
3. **注册 TargetLoader 与路由拦截**：在 `handler` 中编写 `TargetLoader` 返回 `middleware.TargetMeta`，并在 `cmd/server/main.go` 挂载 `middleware.RequireACL`。
4. **补充种子数据与前端 Mock**：在 `seed.go` 与 `frontend/src/mocks/` 同步添加演示资源与典型白名单/黑名单/限时分享条目。
5. **运行双端测试与单二进制构建**：执行 `make test` 与 `make build` 验证通过。
