# tinyACL (极简全栈 ACL 资源分享与黑白名单权限底座)

> 只要你的系统涉及到“把某个具体数据分享给某个人”，或者做白名单/黑名单覆盖（比如普通用户默认没权限，但特例给张三开一个），ACL 是最简单直接的补丁。

一个面向个人与小团队的极简 Monorepo 全栈模板（React + Vite + Go + Gin + GORM），用于快速冷启动带**多租户 ACL（访问控制列表）**的文档协作、数据分享与黑白名单覆盖应用。

## 与 tinyRBAC / tinyABAC 的核心差异

| 维度 | tinyRBAC | tinyABAC | tinyACL |
| :--- | :--- | :--- | :--- |
| **核心问题** | 一类角色能访问哪些菜单与按钮 | 按主体/资源/环境属性公式动态裁决 | **把具体某条数据分享给某个人，或做黑白名单特例覆盖** |
| **授权挂载点** | 角色（`Role -> Menu/Perm`） | 声明式规则（`Policy`） | **具体资源实例（`Resource#ID -> ACLEntry[]`）** |
| **特例覆盖能力** | 必须新建临时角色（污染角色体系） | 适合泛化规则，不适合大量零散个例 | **精准点对点 `user_allow` 白名单 / `user_deny` 黑名单** |
| **限时分享** | 不原生支持 | 依赖全局时间窗策略 | **每条 ACL 原生带 `expires_at`，到期自动失效并保留溯源** |

## 8 层确定性裁决优先级

1. **`user_deny`（用户黑名单覆盖）**：最高优先级，一票否决（即使资源是 `team` 可见或分组允许，也能精准拉黑某人）
2. **`user_allow`（用户白名单 / 点对点分享）**：覆盖 `private` 私有不可见与 `group_deny` 分组默认禁止（特例给张三开权限）
3. **`owner`（资源所有者）**：创建者默认拥有 `read / edit / share / delete`
4. **`group_deny`（分组黑名单）**
5. **`group_allow`（分组白名单）**
6. **`visibility`（资源可见性基线）**：`public` 全员可读、`team` 团队成员可读
7. **`admin`（租户管理员兜底）**
8. **`default_deny`（默认拒绝）**

## 快速开始

### 方式一：零后端秒级体验（内置前端 Mock 引擎）

```bash
cd frontend && pnpm install
make dev-mock
```

### 方式二：完整全栈开发（Go + PostgreSQL + Redis + React）

```bash
# 1. 启动本地 PostgreSQL + Redis
make infra

# 2. 并行启动 Go 热重载 (Air) 与 React 开发服 (Vite)
make dev

# 3. 运行前后端单元测试
make test

# 4. 打包前端并编译为 Go 单二进制文件 (输出至 ./bin/app)
make build
```

## 预置种子账号一览

后端启动自动幂等初始化（与前端 Mock 模式完全对齐）：

| 租户 | 账号 / 密码 | 基础分组 | 典型 ACL 体验点 |
| :--- | :--- | :--- | :--- |
| `default` | `admin` / `admin123` | `admin` | 空间管理员，可配置全局功能级黑白名单补丁与成员管理 |
| `default` | `alice` / `demo123` | `member` | 文档所有者，可对自己的私有/团队文档打开「分享 / 黑白名单」弹窗实时增删授权 |
| `default` | `zhangsan` / `demo123` | `member` | **白名单特例主角**：可读/改 Alice 的私有路线图，且拥有「批量导出报表」个人白名单补丁 |
| `default` | `lisi` / `demo123` | `member` | **黑名单覆盖主角**：被单条 `user_deny` 黑名单精准拦截读取团队文档「Q4 报价底价表」 |
| `default` | `wangwu` / `demo123` | `member` | **对照组**：无任何特例，体现纯默认成员权限 |
| `default` | `guest_ext` / `demo123` | `guest` | **限时分享主角**：拥有 1 份未过期的 7 天限时分享 + 1 份已过期自动失效的分享 |
| `acme` | `acme_admin` / `admin123` | `admin` | 多租户资源与 ACL 隔离验证 |

## 目录约定

- `backend/internal/acl/`：纯 Go 8 层 ACL 裁决引擎（支持过期判断、精准度优先与可解释 `Decision` 追踪）
- `backend/internal/model/`：多租户核心模型（`Tenant`、`User`、`Resource`、`ACLEntry`）
- `backend/internal/middleware/`：双模式认证中间件 + `RequireACL` 实例级/功能级拦截中间件
- `backend/internal/service/`：业务逻辑、逐资源权限计算与幂等种子数据（`seed.go`）
- `backend/internal/handler/`：统一 JSON 响应 HTTP 处理器（403 自动透出 `decision`）
- `frontend/src/mocks/`：与 Go 引擎 1:1 对齐的 TypeScript ACL 引擎、种子 Fixtures 与状态化 Mock 服务
- `AGENTS.md`：给 AI 编程工具看的 ACL 模板库开发 SOP 与新增受控资源标准步骤
