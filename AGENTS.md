<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 目录与依赖规范（必须遵守）

`src/` 按运行边界分层。目录只表达粗分类，**文件首行 directive 是事实来源**：

- `src/app/`：路由层（Server Component / Route Handler），只做取数与组装，不写业务逻辑。
- `src/actions/`：`"use server"`，Controller。每个文件首行 `"use server";`，只导出 async 函数与 type。
- `src/server/`：`import "server-only";` 的服务端运行时。
  - `auth/` 鉴权、`services/` 业务编排、`dal/` 数据访问、`ai/`、`infra/`、`db/`、`inngest/`。
- `src/components/`：按业务域组织（`auth/ chat/ notebooks/ sources/ providers/ ui/`）；含交互的文件首行 `"use client";`。
- `src/hooks/`：客户端 hooks，首行 `"use client";`。
- `src/shared/`：双端纯模块，不得有任何 directive。

依赖方向（严格单向）：

- `app → actions | server/services`
- `components | hooks → actions | shared`
- `actions → server/services | shared`
- `services → dal | shared`
- `dal → db`
- `shared → 仅 shared 内部`

硬约束：

- `shared` 不得 import `@/server/**`、`@/actions/**`、`@/components/**`、`@/hooks/**`。
- `components`、`hooks` 不得 import `@/server/**`（访问服务端只能经 `@/actions`）。
- `actions` 不得 import `@/server/dal/**`、`@/components/**`、`@/hooks/**`。
- `src/server/**` 每个运行时代码文件首行 `import "server-only";`。例外：纯函数 / 纯声明模块（`ai/chunk.ts`、`db/schema.ts`、`db/auth-schema.ts`、`db/config.ts`、`db/errors.ts`），以及纯 Node CLI 的 `auth/auth.cli.ts`（后者不得引入 server-only）。
- `requireUser` / `requireNotebookAccess` / `requireChatAccess` 只在 `server/auth` **定义**；只在 `app/`、`server/services/`、`server/ai`（工具执行时的防御性二次鉴权）**调用**；`actions` 与 `server/dal` 不得调用。
- `persistChatMessages` 是唯一例外：只从 `/api/chat` 的 `onEnd` 调用，请求上下文已结束，不得二次鉴权。
- `"use server"` 文件只能导出 async 函数与 type，不得导出 schema、常量、类。
- 类型与校验 schema 统一放 `shared/types`、`shared/schemas`，供双端引用。
- 依赖约束由 `biome.json` 的 `noRestrictedImports` 兜底，违反时 `pnpm lint` 直接报错。

新增功能时的落点：

1. 纯类型 / 校验 / 无副作用工具 → `shared/`
2. 需要 DB / 鉴权 / 密钥的逻辑 → `server/services`（编排）+ `server/dal`（SQL）
3. 客户端可调用的服务端入口 → `actions/`（薄封装：解析 → service → revalidate/redirect）
4. 路由与页面 → `app/`

提交前必须通过：`pnpm test && pnpm typecheck && pnpm lint`（涉及构建配置时追加 `pnpm build`）。
