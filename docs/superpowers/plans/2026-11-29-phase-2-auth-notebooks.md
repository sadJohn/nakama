# Phase 2 实施计划：BetterAuth 与笔记本 CRUD

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 接入 BetterAuth（邮箱密码 + 可选 GitHub）、补全业务表外键，并交付受保护的笔记本列表/详情工作台与完整 CRUD。

**Architecture:** 先用 `@better-auth/cli` 生成 `src/db/auth-schema.ts` 并由 `src/db/schema.ts` 统一 re-export，让 drizzle adapter 与 drizzle-kit 共用一份 schema；再补业务表外键并生成迁移。之后建立 DAL（`requireUser` / `requireNotebookAccess`），`src/proxy.ts` 只做 cookie 级乐观重定向，真正的鉴权与所有权校验都在 DAL 与 Server Action 内完成。页面按 `cacheComponents: true` 规则把读取 session 的异步子组件包进 `<Suspense>`。

**Tech Stack:** Next.js 16.4.6 / React 19.3.1 / TypeScript 7.0.2 / Biome 2.6.9 / Vitest 5.1.2 / Zod 4.6.7 / Drizzle ORM 0.45.4 + drizzle-kit 0.31.11 / @neondatabase/serverless 1.2.2 / better-auth 1.7.29 / @better-auth/cli 1.4.21 / Tailwind 4.3.5 / shadcn/ui (base-nova)

**Spec:** `/Users/wangty/Workspace/nakama/PROJECT_SPEC.md`

## Global Constraints

- 版本固定，不得改动：`better-auth@1.7.29`、`@better-auth/cli@1.4.21`；其余依赖保持 Phase 1 基线（`next@16.4.6`、`react@19.3.1`、`typescript@7.0.2`、`drizzle-orm@0.45.4`、`zod@4.6.7`、`@neondatabase/serverless@1.2.2`）。
- 数据库驱动固定 `drizzle-orm/neon-http`，**不支持事务回调**；BetterAuth 的 drizzle adapter 必须显式 `transaction: false`。
- 迁移只用 `drizzle-kit generate` + `drizzle-kit migrate`，**禁止** `drizzle-kit push`。
- `src/proxy.ts` 只做乐观重定向，**禁止**在 proxy 内查库或当作鉴权层；真正鉴权在 DAL / Route Handler / Server Action。
- 数据隔离：任何针对 `notebooks` / `chats` / `sources` / `documentChunks` / `messages` 的单条读写，必须先过 `requireNotebookAccess(notebookId)`；所有权查询条件必须同时包含 `id` 与 `userId`。
- 禁止 `any`；外部输入（表单、Server Action 入参、env）一律 Zod 解析；DB 行类型从 `$inferSelect` 推导。
- Next 16：`src/proxy.ts` 导出 `proxy`；`headers()` / `cookies()` / `params` / `searchParams` 全部 `await`；读取 session 的页面必须放在 `<Suspense>` 边界内的异步子组件中。
- `src/db/auth-schema.ts` 是 CLI 生成物，**禁止手改**；`src/db/schema.ts` 只 re-export，不复制表定义。
- `src/lib/auth.cli.ts` 只给 `@better-auth/cli generate` 读取（不能 import `server-only` / `@/lib/env`，否则 CLI 在纯 Node 下 import 即抛错）；新增 BetterAuth 插件时必须同步该文件，否则生成物会缺表。
- 本阶段**不安装** `ai`、`@ai-sdk/*`、`inngest`、`@vercel/blob`、`@upstash/*`。
- 每个 Task 结束前必须通过：`pnpm test`、`pnpm typecheck`、`pnpm biome check --write .`。
- 每个 Task 单独提交，提交信息用 `feat(phase2): ...` / `chore(phase2): ...`。

## Review Focus

- 未登录访问 `/notebooks` 或 `/notebooks/<id>` 必须被 proxy 直接跳到 `/login?next=...`，不能先渲染受保护内容再报错。→ Task 4 的单测覆盖四种路径组合。
- 已登录用户提交他人 `notebookId`（改名/删除）必须 404 且不改任何行；过滤条件只带 `notebookId` 视为隔离失效。→ Task 3 的 SQL 断言 + Task 6 强制走 `requireNotebookAccess`。
- 登录 `?next=` 传外部 URL（`https://evil.com`、`//evil.com`、`/\evil.com`）时必须回落 `/notebooks`，不得开放重定向。→ Task 5 单测覆盖。
- 笔记本标题只有空白或超过 120 字时必须返回字段错误且不写库。→ Task 6 单测覆盖。
- `auth-schema.ts` 若表名被改成复数或字段被手改，drizzle adapter（`usePlural` 默认 false）会查不到表，登录直接 500。→ Task 1 用 grep 校验四张表均为单数名。

---

### Task 1: BetterAuth 依赖、auth 实例、/api/auth 与 auth-schema

**Files:**
- Modify: `package.json`
- Modify: `pnpm-workspace.yaml`（`allowBuilds` 显式跳过 `better-sqlite3` 原生编译）
- Modify: `biome.json`（`files.includes` 排除生成物）
- Create: `src/lib/auth.ts`
- Create: `src/lib/auth.cli.ts`（仅 CLI 生成 schema 用，不被应用代码 import）
- Create: `src/app/api/auth/[...all]/route.ts`
- Create（CLI 生成）: `src/db/auth-schema.ts`
- Modify: `src/db/schema.ts`（re-export）

**Interfaces:**
- Consumes: `getDb()`（`@/db`）、`getServerEnv()`（`@/lib/env`）、`src/db/schema.ts` 的 schema 对象。
- Produces: `export const auth`（better-auth 实例，`auth.api.getSession({ headers })` 可用）；`src/app/api/auth/[...all]/route.ts` 导出 `GET` / `POST`；`src/db/schema.ts` 重新导出 `user` / `session` / `account` / `verification`。

- [ ] **Step 1: 安装依赖**

```bash
pnpm add better-auth@1.7.29
pnpm add -D @better-auth/cli@1.4.21
```

`@better-auth/cli` 会带入 `better-sqlite3` 原生依赖。在 `pnpm-workspace.yaml` 的 `allowBuilds` 追加 `better-sqlite3: false`（与既有 `sharp: false` 同风格），避免 pnpm 12 因 ignored build 直接报错；`generate` 不走 sqlite，跳过编译无影响。

- [ ] **Step 2: 在 `biome.json` 的 `files.includes` 追加生成物排除**

在现有 `"!src/db/migrations/meta"` 后新增一行：

```json
"!src/db/auth-schema.ts"
```

- [ ] **Step 3: 创建 `src/lib/auth.ts`**

```ts
import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { getServerEnv } from "@/lib/env";

const env = getServerEnv();

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(getDb(), {
    provider: "pg",
    schema,
    transaction: false,
  }),
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  socialProviders:
    env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
      ? {
          github: {
            clientId: env.GITHUB_CLIENT_ID,
            clientSecret: env.GITHUB_CLIENT_SECRET,
          },
        }
      : undefined,
  plugins: [nextCookies()],
});
```

此时 `src/db/schema.ts` 还没有 auth 表，这是预期的：CLI 生成 schema 不依赖 adapter 里的 drizzle schema。

- [ ] **Step 4: 创建 `src/lib/auth.cli.ts`（CLI 专用配置）**

`@better-auth/cli` 在纯 Node 下加载配置，因此该文件不得 import `@/lib/env`（它 import 了 `server-only`，纯 Node 下会抛错）或任何带 `@/` 别名的模块：

```ts
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";

// 仅用于 `better-auth generate` 推导表结构，不参与运行时。
export const auth = betterAuth({
  database: drizzleAdapter(
    drizzle(neon("postgresql://cli:cli@localhost:5432/cli")),
    { provider: "pg", transaction: false },
  ),
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  plugins: [nextCookies()],
});
```

- [ ] **Step 5: 创建 `src/app/api/auth/[...all]/route.ts`**

```ts
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

export const { GET, POST } = toNextJsHandler(auth);
```

- [ ] **Step 6: 用 CLI 生成 `src/db/auth-schema.ts`**

```bash
pnpm exec better-auth generate --config src/lib/auth.cli.ts --output src/db/auth-schema.ts -y
```

期望：生成 `src/db/auth-schema.ts`，包含 `user` / `session` / `account` / `verification` 四张表。

- [ ] **Step 7: 校验生成物表名（防止复数化/手改）**

```bash
grep -n 'pgTable("user"' src/db/auth-schema.ts
grep -n 'pgTable("session"' src/db/auth-schema.ts
grep -n 'pgTable("account"' src/db/auth-schema.ts
grep -n 'pgTable("verification"' src/db/auth-schema.ts
```

期望：四条命令均命中，表名为单数。

- [ ] **Step 8: 在 `src/db/schema.ts` 顶部 import 之后追加 re-export**

```ts
export * from "./auth-schema";
```

- [ ] **Step 9: 验证并提交**

```bash
pnpm typecheck && pnpm test && pnpm biome check --write .
git add package.json pnpm-lock.yaml pnpm-workspace.yaml biome.json src/lib/auth.ts src/lib/auth.cli.ts "src/app/api/auth" src/db/auth-schema.ts src/db/schema.ts
git commit -m "feat(phase2): 接入 BetterAuth 并生成认证表"
```

---

### Task 2: 业务表外键与迁移

**Files:**
- Modify: `src/db/schema.ts`（为主键列补 `.references()`）
- Modify: `tests/unit/schema.test.ts`
- Create（`drizzle-kit generate` 产物）: `src/db/migrations/0003_*.sql`

**Interfaces:**
- Consumes: Task 1 的 `user` 表（`./auth-schema`）。
- Produces: 7 条 `ON DELETE cascade` 外键；`getTableConfig(table).foreignKeys` 可被测试断言。

- [ ] **Step 1: 在 `tests/unit/schema.test.ts` 追加失败测试**

```ts
import { getTableConfig } from "drizzle-orm/pg-core";

it("业务表外键均级联删除", () => {
  expect(getTableConfig(notebooks).foreignKeys).toHaveLength(1);
  expect(getTableConfig(chats).foreignKeys).toHaveLength(2);
  expect(getTableConfig(sources).foreignKeys).toHaveLength(1);
  expect(getTableConfig(documentChunks).foreignKeys).toHaveLength(2);
  expect(getTableConfig(messages).foreignKeys).toHaveLength(1);

  const allForeignKeys = [
    notebooks,
    chats,
    sources,
    documentChunks,
    messages,
  ].flatMap((table) => getTableConfig(table).foreignKeys);

  for (const fk of allForeignKeys) {
    expect(fk.onDelete).toBe("cascade");
  }
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
pnpm vitest run tests/unit/schema.test.ts
```

期望：FAIL，外键数量为 0。

- [ ] **Step 3: 修改 `src/db/schema.ts` 补外键**

`import { user } from "./auth-schema";`，然后逐列改为：

```ts
// notebooks
userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),

// chats
notebookId: uuid("notebook_id").notNull().references(() => notebooks.id, { onDelete: "cascade" }),
userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),

// sources
notebookId: uuid("notebook_id").notNull().references(() => notebooks.id, { onDelete: "cascade" }),

// documentChunks
sourceId: uuid("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
notebookId: uuid("notebook_id").notNull().references(() => notebooks.id, { onDelete: "cascade" }),

// messages
chatId: uuid("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
```

- [ ] **Step 4: 运行测试确认通过**

```bash
pnpm vitest run tests/unit/schema.test.ts
```

期望：PASS。

- [ ] **Step 5: 生成并检查迁移**

```bash
pnpm db:generate
grep -n 'REFERENCES "user"("id") ON DELETE cascade' src/db/migrations/0003_*.sql
grep -n 'REFERENCES "notebooks"("id") ON DELETE cascade' src/db/migrations/0003_*.sql
```

期望：新迁移文件存在；`user` 外键 2 条，`notebooks` 外键 3 条，且包含四张 auth 建表语句。

- [ ] **Step 6: 执行迁移（有直连串时）**

```bash
pnpm db:migrate
```

若 `.env` 中没有 `DATABASE_URL_UNPOOLED` / `DATABASE_URL`，跳过并在提交信息注明“迁移待真实 Neon 连接串执行”（与 Phase 1 处理一致）。

- [ ] **Step 7: 验证并提交**

```bash
pnpm test && pnpm typecheck && pnpm biome check --write .
git add src/db/schema.ts src/db/migrations tests/unit/schema.test.ts
git commit -m "feat(phase2): 补全业务表级联外键与迁移"
```

---

### Task 3: DAL（requireUser / requireNotebookAccess）与所有权查询

**Files:**
- Create: `src/lib/notebooks/queries.ts`
- Create: `src/lib/auth-guard.ts`
- Create: `tests/unit/notebook-queries.test.ts`

**Interfaces:**
- Consumes: `auth.api.getSession`（Task 1）、`getDb()`、`notebooks` 表（Task 2）。
- Produces:
  - `ownedNotebookWhere(notebookId: string, userId: string): SQL`（`src/lib/notebooks/queries.ts`）
  - `type SessionUser = { id: string; name: string; email: string }`
  - `getSessionUser(): Promise<SessionUser | null>`
  - `requireUser(): Promise<SessionUser>`（未登录 `redirect("/login")`）
  - `findOwnedNotebook(userId: string, notebookId: string): Promise<Notebook | undefined>`
  - `requireNotebookAccess(notebookId: string): Promise<Notebook>`（不存在/不属于当前用户时 `notFound()`）
  - `type Notebook = typeof notebooks.$inferSelect`

- [ ] **Step 1: 写失败测试 `tests/unit/notebook-queries.test.ts`**

```ts
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { describe, expect, it } from "vitest";
import { notebooks } from "@/db/schema";
import { ownedNotebookWhere } from "@/lib/notebooks/queries";

const db = drizzle(neon("postgresql://user:pass@localhost:5432/nakama"));

describe("ownedNotebookWhere", () => {
  it("同时按 id 与 user_id 过滤", () => {
    const { sql, params } = db
      .select()
      .from(notebooks)
      .where(ownedNotebookWhere("nb-1", "user-1"))
      .toSQL();

    expect(sql).toContain('"notebooks"."id" =');
    expect(sql).toContain('"notebooks"."user_id" =');
    expect(params).toEqual(["nb-1", "user-1"]);
  });
});
```

- [ ] **Step 2: 运行确认失败**

```bash
pnpm vitest run tests/unit/notebook-queries.test.ts
```

期望：FAIL（模块不存在）。

- [ ] **Step 3: 实现 `src/lib/notebooks/queries.ts`**

```ts
import { and, eq, sql } from "drizzle-orm";
import { notebooks } from "@/db/schema";

export function ownedNotebookWhere(notebookId: string, userId: string) {
  return (
    and(eq(notebooks.id, notebookId), eq(notebooks.userId, userId)) ??
    sql`false`
  );
}
```

- [ ] **Step 4: 运行确认通过**

```bash
pnpm vitest run tests/unit/notebook-queries.test.ts
```

期望：PASS。

- [ ] **Step 5: 实现 `src/lib/auth-guard.ts`**

```ts
import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db";
import { notebooks } from "@/db/schema";
import { auth } from "@/lib/auth";
import { ownedNotebookWhere } from "@/lib/notebooks/queries";

export type Notebook = typeof notebooks.$inferSelect;
export type SessionUser = { id: string; name: string; email: string };

export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function findOwnedNotebook(
  userId: string,
  notebookId: string,
): Promise<Notebook | undefined> {
  const [row] = await getDb()
    .select()
    .from(notebooks)
    .where(ownedNotebookWhere(notebookId, userId))
    .limit(1);
  return row;
}

export async function requireNotebookAccess(
  notebookId: string,
): Promise<Notebook> {
  const user = await requireUser();
  const notebook = await findOwnedNotebook(user.id, notebookId);
  if (!notebook) notFound();
  return notebook;
}
```

- [ ] **Step 6: 验证并提交**

```bash
pnpm test && pnpm typecheck && pnpm biome check --write .
git add src/lib/notebooks/queries.ts src/lib/auth-guard.ts tests/unit/notebook-queries.test.ts
git commit -m "feat(phase2): 增加会话与笔记本所有权 DAL"
```

---

### Task 4: proxy 乐观重定向

**Files:**
- Create: `src/lib/auth-redirect.ts`
- Create: `src/proxy.ts`
- Create: `tests/unit/auth-redirect.test.ts`

**Interfaces:**
- Consumes: `getSessionCookie(request)`（`better-auth/cookies`）。
- Produces: `resolveAuthRedirect({ pathname, hasSession }): string | null`（返回相对跳转目标或 `null`）。

- [ ] **Step 1: 写失败测试 `tests/unit/auth-redirect.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { resolveAuthRedirect } from "@/lib/auth-redirect";

describe("resolveAuthRedirect", () => {
  it.each([
    ["/notebooks", false, "/login?next=%2Fnotebooks"],
    ["/notebooks/abc", false, "/login?next=%2Fnotebooks%2Fabc"],
    ["/login", true, "/notebooks"],
    ["/register", true, "/notebooks"],
    ["/notebooks", true, null],
    ["/login", false, null],
  ] as const)("%s (session=%s) -> %s", (pathname, hasSession, expected) => {
    expect(resolveAuthRedirect({ pathname, hasSession })).toBe(expected);
  });
});
```

- [ ] **Step 2: 运行确认失败**

```bash
pnpm vitest run tests/unit/auth-redirect.test.ts
```

期望：FAIL（模块不存在）。

- [ ] **Step 3: 实现 `src/lib/auth-redirect.ts`**

```ts
const AUTH_PAGES = new Set(["/login", "/register"]);

export function resolveAuthRedirect({
  pathname,
  hasSession,
}: {
  pathname: string;
  hasSession: boolean;
}): string | null {
  const isProtected =
    pathname === "/notebooks" || pathname.startsWith("/notebooks/");

  if (!hasSession && isProtected) {
    return `/login?next=${encodeURIComponent(pathname)}`;
  }
  if (hasSession && AUTH_PAGES.has(pathname)) {
    return "/notebooks";
  }
  return null;
}
```

- [ ] **Step 4: 运行确认通过**

```bash
pnpm vitest run tests/unit/auth-redirect.test.ts
```

期望：PASS。

- [ ] **Step 5: 创建 `src/proxy.ts`**

```ts
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { resolveAuthRedirect } from "@/lib/auth-redirect";

export function proxy(request: NextRequest) {
  const target = resolveAuthRedirect({
    pathname: request.nextUrl.pathname,
    hasSession: Boolean(getSessionCookie(request)),
  });
  if (!target) return NextResponse.next();
  return NextResponse.redirect(new URL(target, request.url));
}

export const config = {
  matcher: ["/notebooks/:path*", "/login", "/register"],
};
```

- [ ] **Step 6: 验证并提交**

```bash
pnpm test && pnpm typecheck && pnpm biome check --write .
git add src/lib/auth-redirect.ts src/proxy.ts tests/unit/auth-redirect.test.ts
git commit -m "feat(phase2): 增加 proxy 乐观重定向"
```

可选人工验证（需 `.env.local` 有 `DATABASE_URL`）：`pnpm dev` 后 `curl -sI http://localhost:3000/notebooks`，期望 307 且 `location` 为 `/login?next=%2Fnotebooks`。

---

### Task 5: 登录 / 注册页

**Files:**
- Create: `src/lib/auth-client.ts`
- Create: `src/app/(auth)/layout.tsx`
- Create: `src/app/(auth)/login/page.tsx`
- Create: `src/app/(auth)/register/page.tsx`
- Create: `src/components/auth/login-form.tsx`
- Create: `src/components/auth/register-form.tsx`
- Modify: `src/app/page.tsx`
- Modify: `src/lib/auth-redirect.ts`（追加 `safeRedirectPath`）
- Modify: `tests/unit/auth-redirect.test.ts`

**Interfaces:**
- Consumes: `/api/auth/[...all]`（Task 1）、`resolveAuthRedirect`（Task 4）。
- Produces:
  - `authClient`（`createAuthClient()`，默认同源 `/api/auth`）
  - `safeRedirectPath(value: string | null | undefined, fallback?: string): string`
  - 登录成功跳转 `safeRedirectPath(next)`，注册成功跳转 `/notebooks`

- [ ] **Step 1: 在 `tests/unit/auth-redirect.test.ts` 追加失败测试**

```ts
import { safeRedirectPath } from "@/lib/auth-redirect";

describe("safeRedirectPath", () => {
  it.each([
    ["https://evil.com", "/notebooks"],
    ["//evil.com", "/notebooks"],
    ["/\\evil.com", "/notebooks"],
    [null, "/notebooks"],
    ["/notebooks/abc?tab=sources", "/notebooks/abc?tab=sources"],
  ] as const)("%s -> %s", (value, expected) => {
    expect(safeRedirectPath(value)).toBe(expected);
  });
});
```

- [ ] **Step 2: 运行确认失败**

```bash
pnpm vitest run tests/unit/auth-redirect.test.ts
```

期望：FAIL（`safeRedirectPath` 未导出）。

- [ ] **Step 3: 在 `src/lib/auth-redirect.ts` 追加实现**

```ts
export function safeRedirectPath(
  value: string | null | undefined,
  fallback = "/notebooks",
): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return fallback;
  }
  if (value.startsWith("/\\")) return fallback;

  try {
    const url = new URL(value, "http://localhost");
    if (url.origin !== "http://localhost") return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
```

- [ ] **Step 4: 运行确认通过**

```bash
pnpm vitest run tests/unit/auth-redirect.test.ts
```

期望：PASS。

- [ ] **Step 5: 创建 `src/lib/auth-client.ts`**

```ts
"use client";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();
```

- [ ] **Step 6: 创建 `src/app/(auth)/layout.tsx`**

一个居中卡片容器（`min-h-dvh flex items-center justify-center bg-muted/30`，内部 `w-full max-w-sm rounded-xl border bg-card p-6`），接收 `{ children }: { children: React.ReactNode }`。

- [ ] **Step 7: 创建 `src/components/auth/login-form.tsx`（Client Component）**

必须实现的行为：
- `useState` 保存 `error: string | null` 与 `pending: boolean`。
- 字段：`email`（`type="email"`，required）、`password`（`type="password"`，`required`，`minLength={8}`）。
- 提交时 `await authClient.signIn.email({ email, password })`；`error` 存在则 `setError(error.message ?? "登录失败")`；成功则 `router.replace(safeRedirectPath(searchParams.get("next")))` 后 `router.refresh()`。
- 使用 `useSearchParams()`，因此宿主页面必须包 `<Suspense>`。
- 底部链接到 `/register`。

- [ ] **Step 8: 创建 `src/components/auth/register-form.tsx`（Client Component）**

字段：`name`、`email`、`password`（`minLength={8}`）。提交 `await authClient.signUp.email({ name, email, password })`，成功后 `router.replace("/notebooks")` + `router.refresh()`；错误展示同登录表单。底部链接到 `/login`。

- [ ] **Step 9: 创建登录 / 注册页**

`login/page.tsx`（Server Component）：

```tsx
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

export default function LoginPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">登录</h1>
      <Suspense fallback={<div className="h-56" />}>
        <LoginForm />
      </Suspense>
    </>
  );
}
```

`register/page.tsx` 同理渲染 `<RegisterForm />`（无 `useSearchParams`，可不包 Suspense）。

- [ ] **Step 10: 把 `src/app/page.tsx` 改为跳转**

```tsx
import { redirect } from "next/navigation";

export default function Home() {
  redirect("/notebooks");
}
```

- [ ] **Step 11: 验证并提交**

```bash
pnpm test && pnpm typecheck && pnpm biome check --write .
git add src/lib/auth-client.ts "src/app/(auth)" src/components/auth src/app/page.tsx src/lib/auth-redirect.ts tests/unit/auth-redirect.test.ts
git commit -m "feat(phase2): 增加登录注册页"
```

---

### Task 6: 笔记本工作台与 CRUD

**Files:**
- Create: `src/lib/notebooks/validation.ts`
- Create: `src/app/(dashboard)/layout.tsx`
- Create: `src/app/(dashboard)/notebooks/actions.ts`
- Create: `src/app/(dashboard)/notebooks/page.tsx`
- Create: `src/app/(dashboard)/notebooks/[notebookId]/page.tsx`
- Create: `src/components/notebooks/create-notebook-form.tsx`
- Create: `src/components/notebooks/notebook-settings.tsx`
- Create: `src/components/auth/sign-out-button.tsx`
- Create: `tests/unit/notebook-validation.test.ts`

**Interfaces:**
- Consumes: `requireUser` / `requireNotebookAccess`（Task 3）、`authClient`（Task 5）。
- Produces:
  - `notebookInputSchema`：`{ title: string(trim, 1..120), description?: string(trim, ≤500, 空串转 undefined) }`
  - `type NotebookActionState = { error?: string; fieldErrors?: Partial<Record<"title" | "description", string>>; success?: boolean }`
  - Server Actions：`createNotebook`、`updateNotebook`、`deleteNotebook`，签名均为 `(prev: NotebookActionState, formData: FormData) => Promise<NotebookActionState>`

- [ ] **Step 1: 写失败测试 `tests/unit/notebook-validation.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { notebookInputSchema } from "@/lib/notebooks/validation";

describe("notebookInputSchema", () => {
  it("标题去空白后入库", () => {
    expect(notebookInputSchema.parse({ title: "  研究笔记  " }).title).toBe(
      "研究笔记",
    );
  });

  it("纯空白标题被拒绝", () => {
    expect(() => notebookInputSchema.parse({ title: "   " })).toThrow();
  });

  it("标题超过 120 字被拒绝", () => {
    expect(() => notebookInputSchema.parse({ title: "x".repeat(121) })).toThrow();
  });

  it("空描述归一为 undefined", () => {
    expect(
      notebookInputSchema.parse({ title: "ok", description: "   " }).description,
    ).toBeUndefined();
  });
});
```

- [ ] **Step 2: 运行确认失败**

```bash
pnpm vitest run tests/unit/notebook-validation.test.ts
```

期望：FAIL（模块不存在）。

- [ ] **Step 3: 实现 `src/lib/notebooks/validation.ts`**

```ts
import { z } from "zod";

export const notebookInputSchema = z.object({
  title: z.string().trim().min(1, "标题不能为空").max(120, "标题最多 120 字"),
  description: z
    .string()
    .trim()
    .max(500, "描述最多 500 字")
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export type NotebookInput = z.infer<typeof notebookInputSchema>;
```

- [ ] **Step 4: 运行确认通过**

```bash
pnpm vitest run tests/unit/notebook-validation.test.ts
```

期望：PASS。

- [ ] **Step 5: 实现 `src/app/(dashboard)/notebooks/actions.ts`**

文件顶部 `"use server";`。三个 action 都必须重新校验身份，更新/删除必须走 `requireNotebookAccess`。

```ts
"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { notebooks } from "@/db/schema";
import { requireNotebookAccess, requireUser } from "@/lib/auth-guard";
import { notebookInputSchema } from "@/lib/notebooks/validation";
import type { z } from "zod";

export type NotebookActionState = {
  error?: string;
  fieldErrors?: Partial<Record<"title" | "description", string>>;
  success?: boolean;
};

function parseForm(formData: FormData) {
  return notebookInputSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") ?? undefined,
  });
}

function fieldErrorsOf(
  error: z.ZodError | undefined,
): NotebookActionState["fieldErrors"] {
  if (!error) return undefined;
  const flat = error.flatten().fieldErrors;
  return {
    title: flat.title?.[0],
    description: flat.description?.[0],
  };
}

export async function createNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const user = await requireUser();
  const parsed = parseForm(formData);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsOf(parsed.error), error: "请检查输入" };
  }
  const [row] = await getDb()
    .insert(notebooks)
    .values({
      userId: user.id,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
    })
    .returning({ id: notebooks.id });
  revalidatePath("/notebooks");
  redirect(`/notebooks/${row.id}`);
}

export async function updateNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const notebookId = String(formData.get("notebookId") ?? "");
  await requireNotebookAccess(notebookId);
  const parsed = parseForm(formData);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsOf(parsed.error), error: "请检查输入" };
  }
  await getDb()
    .update(notebooks)
    .set({
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      updatedAt: new Date(),
    })
    .where(eq(notebooks.id, notebookId));
  revalidatePath("/notebooks");
  revalidatePath(`/notebooks/${notebookId}`);
  return { success: true };
}

export async function deleteNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const notebookId = String(formData.get("notebookId") ?? "");
  await requireNotebookAccess(notebookId);
  await getDb().delete(notebooks).where(eq(notebooks.id, notebookId));
  revalidatePath("/notebooks");
  redirect("/notebooks");
}
```

- [ ] **Step 6: 创建 `src/app/(dashboard)/layout.tsx`**

结构：外层 `<div className="min-h-dvh">`，把导航放进 Suspense：

```tsx
import { Suspense } from "react";
import Link from "next/link";
import { requireUser } from "@/lib/auth-guard";
import { SignOutButton } from "@/components/auth/sign-out-button";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <Suspense fallback={<div className="h-14 border-b" />}>
        <DashboardNav />
      </Suspense>
      <main className="mx-auto w-full max-w-5xl p-6">{children}</main>
    </div>
  );
}

async function DashboardNav() {
  const user = await requireUser();
  return (
    <header className="flex h-14 items-center justify-between border-b px-6">
      <Link href="/notebooks" className="font-semibold">
        Nakama
      </Link>
      <div className="flex items-center gap-3 text-sm">
        <span className="text-muted-foreground">{user.email}</span>
        <SignOutButton />
      </div>
    </header>
  );
}
```

- [ ] **Step 7: 创建 `src/components/auth/sign-out-button.tsx`（Client Component）**

`authClient.signOut()` 成功后 `router.replace("/login")` + `router.refresh()`；按钮使用 `Button`（`variant="outline"`, `size="sm"`）。

- [ ] **Step 8: 创建 `src/app/(dashboard)/notebooks/page.tsx`**

```tsx
import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { CreateNotebookForm } from "@/components/notebooks/create-notebook-form";
import { getDb } from "@/db";
import { notebooks } from "@/db/schema";
import { requireUser } from "@/lib/auth-guard";

export default function NotebooksPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">我的笔记本</h1>
      <CreateNotebookForm />
      <Suspense fallback={<div className="h-40" />}>
        <NotebookList />
      </Suspense>
    </div>
  );
}

async function NotebookList() {
  const user = await requireUser();
  const rows = await getDb()
    .select()
    .from(notebooks)
    .where(eq(notebooks.userId, user.id))
    .orderBy(desc(notebooks.updatedAt));

  if (rows.length === 0) {
    return <p className="text-muted-foreground">还没有笔记本，先创建一个。</p>;
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map((row) => (
        <li key={row.id}>
          <Link
            href={`/notebooks/${row.id}`}
            className="block rounded-lg border p-4 hover:bg-muted/50"
          >
            <p className="font-medium">{row.title}</p>
            {row.description ? (
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                {row.description}
              </p>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 9: 创建 `src/components/notebooks/create-notebook-form.tsx`（Client Component）**

`useActionState(createNotebook, {})`，字段 `title` + `description`，展示 `fieldErrors.title` / `fieldErrors.description`，提交中禁用按钮。`Button` 使用 `type="submit"`。

- [ ] **Step 10: 创建 `src/app/(dashboard)/notebooks/[notebookId]/page.tsx`**

```tsx
import { Suspense } from "react";
import { NotebookSettings } from "@/components/notebooks/notebook-settings";
import { requireNotebookAccess } from "@/lib/auth-guard";

export default async function NotebookDetailPage({
  params,
}: {
  params: Promise<{ notebookId: string }>;
}) {
  const { notebookId } = await params;
  return (
    <Suspense fallback={<div className="h-60" />}>
      <NotebookDetail notebookId={notebookId} />
    </Suspense>
  );
}

async function NotebookDetail({ notebookId }: { notebookId: string }) {
  const notebook = await requireNotebookAccess(notebookId);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{notebook.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {notebook.description ?? "暂无描述"}
        </p>
      </div>
      <NotebookSettings
        notebookId={notebook.id}
        title={notebook.title}
        description={notebook.description ?? ""}
      />
      <section className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
        知识源与对话将在 Phase 3 / Phase 4 接入。
      </section>
    </div>
  );
}
```

- [ ] **Step 11: 创建 `src/components/notebooks/notebook-settings.tsx`（Client Component）**

Props：`{ notebookId: string; title: string; description: string }`。两个 `useActionState`：`updateNotebook`（隐藏 `notebookId`，`title` / `description` 可编辑，成功后显示“已保存”）与 `deleteNotebook`（隐藏 `notebookId`，按钮 `variant="destructive"`，点击提交）。

- [ ] **Step 12: 验证并提交**

```bash
pnpm test && pnpm typecheck && pnpm biome check --write .
git add "src/app/(dashboard)" src/components/notebooks src/components/auth/sign-out-button.tsx src/lib/notebooks/validation.ts tests/unit/notebook-validation.test.ts
git commit -m "feat(phase2): 增加笔记本工作台与 CRUD"
```

---

### Task 7: 阶段验收

**Files:** 无新增（仅验证）。

- [ ] **Step 1: 全量静态与单测**

```bash
pnpm test && pnpm typecheck && pnpm biome check --write .
```

期望：测试全绿、typecheck 退出码 0、Biome 零报错。

- [ ] **Step 2: 生产构建（用占位连接串，避免本地无 `.env`）**

```bash
DATABASE_URL="postgresql://user:pass@localhost:5432/nakama" \
BETTER_AUTH_SECRET="phase2-build-secret" \
pnpm build
```

期望：构建成功，路由表包含 `/login`、`/register`、`/notebooks`、`/notebooks/[notebookId]`、`/api/auth/[...all]`。

- [ ] **Step 3: 人工冒烟（有可用 Neon 连接串时）**

在 `.env.local` 填入真实 `DATABASE_URL` / `DATABASE_URL_UNPOOLED` / `BETTER_AUTH_SECRET`，先 `pnpm db:migrate`，再 `pnpm dev`：

1. 访问 `/notebooks` 未登录 → 跳 `/login?next=%2Fnotebooks`。
2. 注册新账号 → 进入 `/notebooks`；刷新后仍为登录态。
3. 新建笔记本 → 跳到详情页；改名 → 提示已保存；删除 → 回列表且该条消失。
4. 退出登录 → 回 `/login`；再访问 `/notebooks` 被拦截。
5. 用第二个账号访问第一个账号的 `/notebooks/<id>` → 404。

无可用连接串时，第 3 步与人工冒烟标注为“待真实 Neon 连接串验收”，与 Phase 1 的迁移状态一致。

- [ ] **Step 4: 汇总提交**

确认工作区干净（`git status` 无未提交改动）；如验收中有修正，单独提交 `fix(phase2): ...`。
