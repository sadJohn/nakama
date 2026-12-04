# 按运行边界重构目录结构 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `src/` 重组为 `app`（路由/Server Component）、`actions`（"use server" controller）、`server`（server-only：auth / services / dal / ai / infra / db / inngest）、`components`（按业务域）、`hooks`（客户端）、`shared`（双端纯模块）六个角色目录，并把 `notebooks` / `chats` / `sources` 三个域拆成 action → service → dal 三层。

**Architecture:** 目录只表达"粗分类"，文件首行 directive（`"use server"` / `"use client"` / `import "server-only"`）才是事实来源，构建器负责兜底。依赖严格单向：`app → actions|services`、`components|hooks → actions`、`actions → services`、`services → dal`、`dal → db`、`shared → 无内部依赖`。行为不变，只有两处显式语义变化：`prompts.ts` 加 `server-only`，`Citation` 类型从 `db/schema` 下沉到 `shared/types`。

**Tech Stack:** Next.js 16.4.6 / React 19.3.1 / TypeScript 7.0.2 / Biome 2.6.9 / Vitest 5.1.2 / Zod 4.6.7 / Drizzle ORM 0.45.4 / pnpm 12.15.0

**Spec:** 无独立 spec 文件；设计决策在 2026-12-04 的对话中确认。本文档的 Global Constraints 与 File Structure 即规范。

## Global Constraints

- **行为不变**：除 `prompts.ts` 增加 `import "server-only"`、`Citation` 类型迁移外，不改变任何函数语义、返回值、鉴权逻辑、SQL。
- **不加依赖、不升级版本**；`@/*` 别名保持指向 `src/*`。
- **directive 规则**：`src/actions/**` 每个文件首行 `"use server"`；`src/server/**` 每个运行时代码文件首行 `import "server-only"`（纯函数模块 `chunk.ts` 除外）；`src/hooks/**` 与含交互的组件首行 `"use client"`；`src/shared/**` 与 `src/components/ui/**` 不得有任何 directive。
- **`"use server"` 文件只能导出 async 函数与类型**，不得导出 schema、常量、类。
- **依赖方向（硬约束）**：`shared` 不得 import `@/server/**`、`@/actions/**`、`@/components/**`、`@/hooks/**`；`components` 与 `hooks` 不得 import `@/server/**`；`actions` 不得 import `@/components/**`、`@/hooks/**`、`@/server/dal/**`。
- **鉴权归属**：`requireUser` / `requireNotebookAccess` / `requireChatAccess` 只允许**定义**在 `server/auth`；**调用**只允许出现在 `app/`（页面）与 `server/services/`；`actions` 与 `server/dal` 不得调用。`persistChatMessages` 是唯一例外：在 `/api/chat` 的 `onEnd` 中调用，不能二次鉴权（请求上下文已结束）。
- 每个 Task 结束必须通过：`pnpm test`、`pnpm typecheck`、`pnpm lint`。最后一个 Task 追加 `pnpm build`。
- 每个 Task 单独提交。

## Review Focus

- **拆层时鉴权丢失**：action 变薄后若把 `requireNotebookAccess` 一并删掉、service 又没补，会造成越权读写。→ Task 5/6/7 各含一步 `grep` 校验 action 层不出现 `require*` 与 `@/server/dal`。
- **客户端图被服务端代码污染**：`components` / `hooks` 误 import `@/server/**`，或 `Citation` 仍从 `@/server/db/schema` 引类型。→ Task 1 更新全部 `Citation` 消费者；Task 9 的 Biome 规则 + `pnpm build`。
- **`persistChatMessages` 被误加鉴权**：它从 `onEnd` 调用，加 `requireChatAccess` 会在响应流结束后失败。→ Task 6 明确保留"不鉴权"注释与签名。
- **`"use server"` 导出非函数**：把 zod schema 或常量留在 action 文件会导致编译失败。→ Task 5/6/7 把 schema 全部放 `shared/schemas`，typecheck 兜底。
- **drizzle 路径漂移**：`db/` 移动后 `drizzle.config.ts` 未同步，`pnpm db:generate` 会读不到 schema。→ Task 2 增加配置文件路径断言与 `biome.json` 排除项同步。
- **测试 import 漏改**：测试仍在 `@/lib/...` 旧路径，`pnpm test` 直接失败。→ 每个 Task 的测试步骤覆盖对应单测文件。

---

## File Structure

最终目录（只列与本次重构相关的部分）：

```
src/
├── app/                          # 路由层：Server Component / Route Handler
│   ├── (auth)/
│   ├── (dashboard)/
│   └── api/{auth,chat,inngest,upload}/route.ts
├── actions/                      # "use server" —— Controller
│   ├── notebooks.ts
│   ├── chats.ts
│   └── sources.ts
├── server/                       # import "server-only"
│   ├── auth/{auth.ts,auth.cli.ts,guard.ts}
│   ├── services/{notebooks.ts,chats.ts,sources.ts}
│   ├── dal/{notebooks.ts,chats.ts,sources.ts}
│   ├── ai/{prompts.ts,embedding.ts,extract.ts,models.ts,retrieval.ts,tools.ts,chunk.ts,chat-error.ts}
│   ├── infra/{env.ts,hash.ts,rate-limit.ts,blob.ts,url-guard.ts}
│   ├── db/{index.ts,schema.ts,auth-schema.ts,config.ts,errors.ts,migrations/}
│   └── inngest/{client.ts,functions/ingest-source.ts}
├── components/                   # 按业务域，directive 写在文件首行
│   ├── auth/  chat/  notebooks/  sources/  providers/
│   └── ui/
├── hooks/                        # "use client"
│   ├── use-notebooks.ts
│   └── use-sources.ts
├── shared/                       # 无 directive，双端可用
│   ├── ai/{citations.ts,generative-tools.ts,part-utils.ts}
│   ├── schemas/{notebook.ts,source.ts}
│   ├── types/{citation.ts,chat.ts,notebook.ts,source.ts}
│   ├── auth-redirect.ts
│   ├── query-keys.ts
│   ├── upload-path.ts
│   └── utils.ts
├── instrumentation.ts
└── proxy.ts
```

迁移总览：

| 现在 | 目标 | Task |
|---|---|---|
| `src/lib/ai/{citations,generative-tools,generative/part-utils}.ts` | `src/shared/ai/*` | 1 |
| `src/lib/{query/keys,utils,security/url-guard→infra,..}` | `src/shared/*` / `src/server/infra/*` | 1、2 |
| `src/lib/{notebooks,sources}/validation.ts` | `src/shared/schemas/*` | 1 |
| `src/lib/sources/types.ts` | `src/shared/types/source.ts` | 1 |
| `src/db/*` | `src/server/db/*` | 2 |
| `src/lib/{env,hash,rate-limit,blob}.ts`、`src/lib/security/url-guard.ts`、`src/lib/db/errors.ts` | `src/server/infra/*`、`src/server/db/errors.ts` | 2 |
| `src/lib/{auth,auth-guard,auth.cli}.ts` | `src/server/auth/*` | 3 |
| `src/lib/ai/{embedding,extract,models,retrieval,tools,prompts,chunk,chat-error}.ts` | `src/server/ai/*` | 4 |
| `src/app/(dashboard)/notebooks/actions.ts` | `src/actions/notebooks.ts` + `server/services/notebooks.ts` + `server/dal/notebooks.ts` | 5 |
| `src/lib/{chats/persistence,chats/queries}.ts`、`src/app/actions/chat-actions.ts` | 三层 chats | 6 |
| `src/lib/sources/*`、`src/app/actions/source-actions.ts` | 三层 sources | 7 |
| `src/lib/{notebooks,sources}/use-*.ts`、`src/lib/auth-client.ts` | `src/hooks/*`、`src/components/auth/auth-client.ts` | 8 |
| `src/lib/`（清空） | 删除 | 8 |

> `src/components/` 现状已经是按业务域组织（`auth/`、`chat/`、`notebooks/`、`sources/`、`ui/`），本次不引入 `client/` / `server/` 子目录，只把 `hooks` 与 `auth-client` 迁入对应位置。客户端与服务端的区分靠文件首行 directive。

---

### Task 1: 抽取 `shared/` 纯模块层

**Files:**
- Create: `src/shared/types/citation.ts`
- Create: `src/shared/types/chat.ts`
- Create: `src/shared/types/notebook.ts`
- Create: `src/shared/types/source.ts`
- Create: `src/shared/schemas/notebook.ts`
- Create: `src/shared/schemas/source.ts`
- Create: `src/shared/ai/citations.ts`
- Create: `src/shared/ai/generative-tools.ts`
- Create: `src/shared/ai/part-utils.ts`
- Create: `src/shared/query-keys.ts`
- Create: `src/shared/utils.ts`
- Create: `src/shared/auth-redirect.ts`
- Create: `src/shared/upload-path.ts`
- Modify: `src/db/schema.ts`（`citationSchema` / `Citation` 改为从 `@/shared/types/citation` 导入并 re-export 类型）
- Modify: 所有 `@/lib/utils`、`@/lib/query/keys`、`@/lib/auth-redirect`、`@/lib/sources/*`、`@/lib/notebooks/validation`、`@/lib/ai/{citations,generative-tools,generative/part-utils}` 的引用方
- Delete: `src/lib/ai/citations.ts`、`src/lib/ai/generative-tools.ts`、`src/lib/ai/generative/part-utils.ts`、`src/lib/query/keys.ts`、`src/lib/utils.ts`、`src/lib/auth-redirect.ts`、`src/lib/notebooks/validation.ts`、`src/lib/sources/{validation,types,upload-path}.ts`

**Interfaces:**
- Consumes: 无（本任务是最底层）
- Produces:
  - `citationSchema: z.ZodObject`, `Citation: z.infer<typeof citationSchema>`（`@/shared/types/citation`）
  - `ChatMessage`, `CitationSource`（`@/shared/types/chat`）
  - `NotebookListItem`（`@/shared/types/notebook`）
  - `SourceStatus`, `SourceType`, `SourceListItem`（`@/shared/types/source`）
  - `notebookIdSchema`, `notebookInputSchema`, `NotebookInput`（`@/shared/schemas/notebook`）
  - `createSourceInputSchema`, `CreateSourceInput`, `SourceActionState`, `defaultSourceTitle`（`@/shared/schemas/source`）
  - `CitationRegistry`, `parseCitationIndices`, `buildCitationLookup`（`@/shared/ai/citations`）
  - `sourceKeys`, `notebookKeys`（`@/shared/query-keys`）
  - `loginPathFor`, `resolveAuthRedirect`, `safeRedirectPath`（`@/shared/auth-redirect`）
  - `isUploadPathForNotebook`（`@/shared/upload-path`）

- [ ] **Step 1: 建立基线**

Run: `pnpm test && pnpm typecheck`
Expected: 全部 PASS（记录当前测试数量，后续每步对照不减少）

- [ ] **Step 2: 新建 `shared/types` 与 `shared/schemas`**

从 `src/db/schema.ts:20-30` 原样搬出 `citationSchema` / `Citation` 到 `src/shared/types/citation.ts`；`src/db/schema.ts` 改为：

```ts
import { citationSchema, type Citation } from "@/shared/types/citation";
export { type Citation };
```

（`jsonb("citations").$type<Citation[]>()` 保持不变。）

`src/shared/types/chat.ts` 从 `src/lib/ai/citations.ts` 搬出 `ChatMessage` 与 `CitationSource` 类型，`Citation` 改从 `./citation` 导入；`src/shared/types/notebook.ts` 定义 `NotebookListItem = { id: string; title: string; description: string | null }`；`src/shared/types/source.ts` 原样搬 `src/lib/sources/types.ts`。

`src/shared/schemas/notebook.ts` 原样搬 `src/lib/notebooks/validation.ts`；`src/shared/schemas/source.ts` 原样搬 `src/lib/sources/validation.ts`。

- [ ] **Step 3: 新建 `shared/ai`**

`src/shared/ai/citations.ts` = 原 `src/lib/ai/citations.ts` 去掉 `ChatMessage` / `CitationSource` 类型定义（改为从 `@/shared/types/chat` 导入）。`src/shared/ai/generative-tools.ts`、`src/shared/ai/part-utils.ts` 原样搬移；`part-utils.ts` 的 `@/lib/ai/generative-tools` 改为 `@/shared/ai/generative-tools`。

- [ ] **Step 4: 新建 `shared` 根级纯模块**

原样搬移 `src/lib/query/keys.ts` → `src/shared/query-keys.ts`、`src/lib/utils.ts` → `src/shared/utils.ts`、`src/lib/auth-redirect.ts` → `src/shared/auth-redirect.ts`、`src/lib/sources/upload-path.ts` → `src/shared/upload-path.ts`。

- [ ] **Step 5: 批量改 import 并删除旧文件**

Run:
```bash
grep -rl '@/lib/utils\|@/lib/query/keys\|@/lib/auth-redirect\|@/lib/sources/validation\|@/lib/sources/types\|@/lib/sources/upload-path\|@/lib/notebooks/validation\|@/lib/ai/citations\|@/lib/ai/generative-tools\|@/lib/ai/generative/part-utils' src tests
```
逐个替换为新路径（`@/shared/...`）。特别注意：

- `src/components/chat/citation-utils.ts`、`src/components/chat/citation-preview-panel.tsx`、`src/app/api/chat/route.ts`、`src/lib/chats/persistence.ts` 的 `import type { Citation } from "@/db/schema"` 改为 `@/shared/types/citation`。
- `tests/unit/{citations,generative-tools,generative-part,notebook-validation,source-validation,upload-path,auth-redirect}.test.ts` 同步改路径。
- 相对 import 不会出现在上面的 grep 结果里，需手工处理两处：`src/lib/ai/tools.ts` 的 `./generative-tools` → `@/shared/ai/generative-tools`；`src/lib/ai/retrieval.ts` 的 `./citations`（若存在）→ `@/shared/ai/citations`。

删除 Step 2-4 列出的旧文件。

- [ ] **Step 6: 验证**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: 全部 PASS；`grep -rn 'from "@/lib/ai/citations"' src tests` 无输出。

- [ ] **Step 7: 提交**

```bash
git add -A src tests
git commit -m "refactor(structure): extract shared layer"
```

---

### Task 2: 迁移 `server/db` 与 `server/infra`

**Files:**
- Move: `src/db/index.ts` → `src/server/db/index.ts`（首行加 `import "server-only";`）
- Move: `src/db/{schema.ts,auth-schema.ts,config.ts}` → `src/server/db/`
- Move: `src/db/migrations/` → `src/server/db/migrations/`
- Move: `src/lib/db/errors.ts` → `src/server/db/errors.ts`
- Move: `src/lib/env.ts` → `src/server/infra/env.ts`
- Move: `src/lib/hash.ts` → `src/server/infra/hash.ts`
- Move: `src/lib/rate-limit.ts` → `src/server/infra/rate-limit.ts`
- Move: `src/lib/blob.ts` → `src/server/infra/blob.ts`
- Move: `src/lib/security/url-guard.ts` → `src/server/infra/url-guard.ts`
- Modify: `drizzle.config.ts`、`biome.json`、全部引用方、6 个相关单测

**Interfaces:**
- Consumes: Task 1 的 `@/shared/*`
- Produces:
  - `getDb()`（`@/server/db`）
  - schema 表与类型（`@/server/db/schema`）
  - `isUniqueViolation(error: unknown): boolean`（`@/server/db/errors`）
  - `getServerEnv()`（`@/server/infra/env`）
  - `sha256Hex(value: string): string`（`@/server/infra/hash`）
  - `enforceRateLimit(...)`、blob 客户端、`assertSafeUrl(...)`（`@/server/infra/*`）

- [ ] **Step 1: 移动文件并改配置**

移动上述文件；`drizzle.config.ts` 改为 `schema: "./src/server/db/schema.ts"`、`out: "./src/server/db/migrations"`；`biome.json` 的 `files.includes` 中 `!src/db/auth-schema.ts` 改为 `!src/server/db/auth-schema.ts`、`!src/db/migrations/meta` 改为 `!src/server/db/migrations/meta`。

- [ ] **Step 2: 批量替换旧路径**

Run:
```bash
grep -rl '@/db\|@/lib/env\|@/lib/hash\|@/lib/rate-limit\|@/lib/blob\|@/lib/security/url-guard\|@/lib/db/errors' src tests
```
替换规则：`@/db` → `@/server/db`，`@/db/schema` → `@/server/db/schema`，其余 `@/lib/xxx` → `@/server/infra/xxx`（`@/lib/db/errors` → `@/server/db/errors`）。

- [ ] **Step 3: 验证路径与类型**

Run:
```bash
test -f src/server/db/schema.ts && test -d src/server/db/migrations && echo OK
pnpm test && pnpm typecheck && pnpm lint
```
Expected: 打印 `OK`；测试全绿（含 `db-config` / `schema` / `env` / `hash` / `rate-limit` / `url-guard`）。

- [ ] **Step 4: 提交**

```bash
git add -A
git commit -m "refactor(structure): move db and infra under server"
```

---

### Task 3: 迁移 `server/auth`

**Files:**
- Move: `src/lib/auth.ts` → `src/server/auth/auth.ts`
- Move: `src/lib/auth-guard.ts` → `src/server/auth/guard.ts`
- Move: `src/lib/auth.cli.ts` → `src/server/auth/auth.cli.ts`
- Modify: `src/app/api/auth/[...all]/route.ts`、`src/app/api/chat/route.ts`、`src/app/api/upload/route.ts`、`src/inngest/functions/ingest-source.ts`、`src/app/actions/{chat,source}-actions.ts`、`src/app/(dashboard)/notebooks/actions.ts`

**Interfaces:**
- Consumes: `@/server/db`、`@/server/infra/env`、`@/server/dal`（Task 5/6 后替换内部 where helper 引用）
- Produces:
  - `auth`（BetterAuth 实例，`@/server/auth/auth`）
  - `getSessionUser()`, `requireUser(): Promise<SessionUser>`, `findOwnedNotebook()`, `requireNotebookAccess(notebookId): Promise<Notebook>`, `requireChatAccess(chatId): Promise<{ chat; notebook }>`（`@/server/auth/guard`）
  - `SessionUser`, `Notebook`, `Chat` 类型（同上）

- [ ] **Step 1: 移动并替换 import**

Run:
```bash
grep -rl '@/lib/auth"\|@/lib/auth-guard\|@/lib/auth.cli' src tests
```
按 `@/lib/auth` → `@/server/auth/auth`、`@/lib/auth-guard` → `@/server/auth/guard`、`@/lib/auth.cli` → `@/server/auth/auth.cli` 替换。`guard.ts` 暂保留 `@/lib/chats/queries`、`@/lib/notebooks/queries` 引用（Task 5/6 再改）。

- [ ] **Step 2: 验证**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: 全部 PASS。

- [ ] **Step 3: 提交**

```bash
git add -A
git commit -m "refactor(structure): move auth modules under server"
```

---

### Task 4: 迁移 `server/ai` 并锁定 prompts

**Files:**
- Move: `src/lib/ai/{embedding,extract,models,retrieval,tools,prompts,chunk,chat-error}.ts` → `src/server/ai/`
- Modify: `src/server/ai/prompts.ts`（首行新增 `import "server-only";`）
- Modify: `src/app/api/chat/route.ts`、`src/app/api/{upload,inngest}/route.ts`、`src/inngest/functions/ingest-source.ts`
- Modify: `tests/unit/{retrieval,embedding,extract,chunk,chat-error,generative-tools}.test.ts`、`tests/integration/retrieval.test.ts`

**Interfaces:**
- Consumes: `@/server/auth/guard`、`@/server/db`、`@/server/infra/*`、`@/shared/ai/*`
- Produces:
  - `embedTexts`, `embedQuery`（`@/server/ai/embedding`）
  - `retrieveChunksForNotebook`, `queryChunksByVector`（`@/server/ai/retrieval`）
  - `buildChatTools({ notebookId, registry })`（`@/server/ai/tools`）
  - `RAG_SYSTEM_PROMPT`（`@/server/ai/prompts`，server-only）
  - `chunkText`、错误映射工具（`@/server/ai/*`）

- [ ] **Step 1: 移动文件**

移动后，`tools.ts` 中 `export { RAG_SYSTEM_PROMPT } from "./prompts";` 保持相对路径不变；`tools.ts` / `retrieval.ts` 内的 `@/shared/ai/generative-tools`、`@/shared/ai/citations` 引用已在 Task 1 就位。

- [ ] **Step 2: 给 prompts 加锁**

`src/server/ai/prompts.ts` 第一行插入 `import "server-only";`，并删除注释中"本文件无 server-only"的表述（改为"系统提示词不得进入客户端包"）。

- [ ] **Step 3: 批量替换旧路径**

Run:
```bash
grep -rl '@/lib/ai/' src tests
```
替换 `@/lib/ai/<name>` → `@/server/ai/<name>`（`citations` / `generative-tools` / `generative/part-utils` 已在 Task 1 指向 `@/shared/ai/*`，不再出现）。

- [ ] **Step 4: 验证 prompts 隔离**

Run:
```bash
pnpm test && pnpm typecheck && pnpm lint
```
Expected: 全部 PASS（`generative-tools.test.ts` 能 import `RAG_SYSTEM_PROMPT`，因为 `vitest.config.ts` 已把 `server-only` alias 到 `tests/stubs/server-only.ts`）。

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "refactor(structure): move ai modules under server and lock prompts"
```

---

### Task 5: notebooks 拆成 action / service / dal

**Files:**
- Create: `src/server/dal/notebooks.ts`
- Create: `src/server/services/notebooks.ts`
- Create: `src/actions/notebooks.ts`
- Modify: `src/server/auth/guard.ts`（`ownedNotebookWhere` 改为从 `@/server/dal/notebooks` 导入）
- Modify: `src/components/notebooks/{create-notebook-form,notebook-settings}.tsx`、`src/lib/notebooks/use-notebooks.ts`
- Delete: `src/app/(dashboard)/notebooks/actions.ts`、`src/lib/notebooks/queries.ts`
- Test: `tests/unit/notebook-queries.test.ts`（改 import 路径）

**Interfaces:**
- Consumes: `@/server/db`、`@/server/auth/guard`、`@/shared/schemas/notebook`、`@/shared/types/notebook`
- Produces:
  - DAL：`ownedNotebookWhere(notebookId, userId)`、`listNotebooksByUser(userId): Promise<NotebookListItem[]>`、`insertNotebook(userId, input): Promise<{ id: string } | undefined>`、`updateNotebookRow(notebookId, userId, input): Promise<void>`、`deleteNotebookRow(notebookId, userId): Promise<void>`
  - Service：`listNotebooksForUser(): Promise<NotebookListItem[]>`、`createNotebookForUser(input: NotebookInput): Promise<Notebook>`、`updateNotebookForUser(notebookId, input): Promise<Notebook>`、`deleteNotebookForUser(notebookId): Promise<void>`
  - Action：`NotebookActionState`、`listNotebooks()`、`createNotebook(prev, formData)`、`updateNotebook(prev, formData)`、`deleteNotebook(prev, formData)`

- [ ] **Step 1: 写 dal 层**

`src/server/dal/notebooks.ts` 首行 `import "server-only";`。把原 `src/lib/notebooks/queries.ts` 的 `ownedNotebookWhere` 与 [actions.ts](file:///Users/wangty/Workspace/nakama/src/app/(dashboard)/notebooks/actions.ts) 中的 Drizzle 语句搬入，签名如上。DAL 内**不出现** `requireUser` / `notFound` / `revalidatePath`。

- [ ] **Step 2: 写 service 层**

`src/server/services/notebooks.ts` 首行 `import "server-only";`。每个写函数先 `requireUser()`，更新/删除再用 `requireNotebookAccess()`；读函数 `listNotebooksForUser()` 只 `requireUser()` 后调 `listNotebooksByUser`。返回 DTO（`NotebookListItem`）或 `Notebook`，不返回 UI 文案。

- [ ] **Step 3: 写 action 层**

`src/actions/notebooks.ts` 首行 `"use server";`。保留 `parseForm` / `parseNotebookId` / `fieldErrorsOf` 辅助函数（校验 schema 从 `@/shared/schemas/notebook` 导入），只做：解析 FormData → 调 service → `redirect` / `revalidatePath` → 返回 `NotebookActionState`。

- [ ] **Step 4: 更新消费方并删除旧文件**

- `create-notebook-form.tsx`：`createNotebook` / `NotebookActionState` 改从 `@/actions/notebooks` 导入。
- `notebook-settings.tsx`：同上。
- `use-notebooks.ts`：`listNotebooks` / `NotebookListItem` 改从 `@/actions/notebooks` 与 `@/shared/types/notebook` 导入。
- `guard.ts`：`ownedNotebookWhere` 改从 `@/server/dal/notebooks` 导入。
- 删除 `src/app/(dashboard)/notebooks/actions.ts`、`src/lib/notebooks/queries.ts`。
- `tests/unit/notebook-queries.test.ts` 改 import 至 `@/server/dal/notebooks`。

- [ ] **Step 5: 校验分层约束**

Run:
```bash
grep -rn 'requireUser\|requireNotebookAccess\|notFound' src/actions || echo "action clean"
grep -rn 'server/dal' src/actions || echo "no direct dal"
pnpm test && pnpm typecheck && pnpm lint
```
Expected: 打印 `action clean` 与 `no direct dal`；测试、类型、lint 全绿。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "refactor(structure): split notebooks into action/service/dal"
```

---

### Task 6: chats 拆成 action / service / dal

**Files:**
- Create: `src/server/dal/chats.ts`
- Create: `src/server/services/chats.ts`
- Create: `src/actions/chats.ts`
- Modify: `src/server/auth/guard.ts`（`ownedChatWhere` 改从 `@/server/dal/chats` 导入）
- Modify: `src/app/api/chat/route.ts`、`src/app/(dashboard)/notebooks/[notebookId]/page.tsx`、`src/components/chat/chat-list.tsx`
- Modify: `src/shared/types/chat.ts`（新增 `ChatSummary` 类型）
- Delete: `src/lib/chats/persistence.ts`、`src/lib/chats/queries.ts`、`src/app/actions/chat-actions.ts`
- Test: `tests/unit/chat-queries.test.ts`（改 import 路径）

**Interfaces:**
- Consumes: `@/server/db`、`@/server/auth/guard`、`@/shared/types/{chat,citation}`、`@/shared/ai/citations`
- Produces:
  - DAL：`ownedChatWhere(chatId, userId)`、`listChatsByNotebook(notebookId): Promise<Chat[]>`、`findChatById(chatId, userId): Promise<Chat | undefined>`、`insertChat(notebookId, userId, title): Promise<{ id: string } | undefined>`、`listMessagesByChat(chatId)`、`replaceMessages(chatId, rows): Promise<void>`
  - Service：`listChatsForNotebook(notebookId): Promise<ChatSummary[]>`、`loadChatMessages(chatId): Promise<ChatMessage[]>`、`createChatForUser(notebookId): Promise<{ id: string }>`、`persistChatMessages(chatId, messages, citations, model): Promise<void>`
  - Action：`createChat(notebookId): Promise<{ chatId: string } | { error: string }>`
  - Type：`ChatSummary = { id: string; title: string }`（`@/shared/types/chat`）

- [ ] **Step 1: 写 dal 层**

把 [persistence.ts](file:///Users/wangty/Workspace/nakama/src/lib/chats/persistence.ts) 的 SQL 与 `src/lib/chats/queries.ts` 的 `ownedChatWhere` 搬入 `src/server/dal/chats.ts`（首行 `import "server-only";`）。`replaceMessages` 保持原 `db.batch([delete, insert])` 的"先删后插"实现，不引入事务回调。

- [ ] **Step 2: 写 service 层**

`src/server/services/chats.ts`（首行 `import "server-only";`）：
- `listChatsForNotebook` / `loadChatMessages`：先 `requireNotebookAccess` / `requireChatAccess`，再调 dal，最后映射 DTO。
- `createChatForUser`：`requireNotebookAccess` + `requireUser`，再 `insertChat`。
- `persistChatMessages`：**保持不鉴权**，首行注释写明"仅从 `/api/chat` 的 `onEnd` 调用，此时请求上下文已失效，鉴权由路由入口完成"。

- [ ] **Step 3: 写 action 层**

`src/actions/chats.ts`（首行 `"use server";`）：`createChat` 保留 zod uuid 校验、`revalidatePath`、`{ chatId } | { error }` 返回结构，业务调用改为 `createChatForUser`。

- [ ] **Step 4: 更新消费方并删除旧文件**

- `src/app/api/chat/route.ts`：`loadChatMessages` / `persistChatMessages` 改从 `@/server/services/chats` 导入。
- `[notebookId]/page.tsx`：`listChatsForNotebook` / `loadChatMessages` 改从 `@/server/services/chats` 导入。
- `chat-list.tsx`：`createChat` 改从 `@/actions/chats` 导入。
- `guard.ts`：`ownedChatWhere` 改从 `@/server/dal/chats` 导入。
- 删除旧文件；`tests/unit/chat-queries.test.ts` 改 import 至 `@/server/dal/chats`。

- [ ] **Step 5: 校验分层与 onEnd 例外**

Run:
```bash
grep -n 'requireChatAccess' src/server/services/chats.ts
grep -rn 'server/dal' src/actions || echo "no direct dal"
pnpm test && pnpm typecheck && pnpm lint
```
Expected: `requireChatAccess` 只出现在 `loadChatMessages`；`no direct dal`；全绿。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "refactor(structure): split chats into action/service/dal"
```

---

### Task 7: sources 拆成 action / service / dal

**Files:**
- Create: `src/server/dal/sources.ts`
- Create: `src/server/services/sources.ts`
- Create: `src/actions/sources.ts`
- Modify: `src/components/sources/{source-panel,source-list,source-uploader}.tsx`、`src/lib/sources/use-sources.ts`
- Delete: `src/app/actions/source-actions.ts`、`src/lib/sources/stale.ts`
- Test: 无新增（现有 `source-validation` / `upload-path` 单测在 Task 1 已迁移）

**Interfaces:**
- Consumes: `@/server/db`、`@/server/auth/guard`、`@/server/infra/{hash,rate-limit}`、`@/shared/schemas/source`、`@/shared/types/source`、`@/shared/upload-path`
- Produces:
  - DAL：`insertSource(values): Promise<{ id: string } | undefined>`、`findSourceWithNotebook(sourceId, userId)`、`listSourcesByNotebook(notebookId): Promise<SourceListItem[]>`、`updateSourceStatus(sourceId, patch)`、`markStaleSourcesFailed(notebookId, before): Promise<void>`
  - Service：`listSources(notebookId): Promise<SourceListItem[]>`、`createSource(input: CreateSourceInput): Promise<SourceActionState>`、`retrySource(sourceId): Promise<SourceActionState>`
  - Action：`createSource`、`createTextSource`、`createUrlSource`、`retrySource`、`listSources`（均为薄封装）

- [ ] **Step 1: 写 dal 层**

把 [source-actions.ts](file:///Users/wangty/Workspace/nakama/src/app/actions/source-actions.ts) 中的 Drizzle 语句与 [stale.ts](file:///Users/wangty/Workspace/nakama/src/lib/sources/stale.ts) 的超时回收 SQL 搬入 `src/server/dal/sources.ts`（首行 `import "server-only";`）。`STALE_SOURCE_MINUTES` 常量留在 service 层。

- [ ] **Step 2: 写 service 层**

`src/server/services/sources.ts`（首行 `import "server-only";`）搬入现有业务逻辑：`requireNotebookAccess`、`enforceRateLimit`、storageKey 校验、`sha256Hex`、唯一键冲突映射、`inngest.send` 与投递失败回写。`listSources` 先 `requireNotebookAccess` 再 `markStaleSourcesFailed(notebook.id, 超时阈值)` 后查列表。

- [ ] **Step 3: 写 action 层**

`src/actions/sources.ts`（首行 `"use server";`）保留 zod 校验与 `revalidatePath`，把业务实现改为调用 service。`createTextSource` / `createUrlSource` 保持原签名，内部委托 `createSource`。

- [ ] **Step 4: 更新消费方并删除旧文件**

Run:
```bash
grep -rl '@/app/actions/source-actions\|@/lib/sources/stale' src tests
```
全部改为 `@/actions/sources` / `@/server/services/sources`。删除 `src/app/actions/source-actions.ts`、`src/lib/sources/stale.ts`。

- [ ] **Step 5: 校验**

Run:
```bash
grep -rn 'requireUser\|requireNotebookAccess\|getDb' src/actions || echo "action clean"
pnpm test && pnpm typecheck && pnpm lint
```
Expected: `action clean`；全绿。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "refactor(structure): split sources into action/service/dal"
```

---

### Task 8: hooks 与 auth-client 归位，清空 `lib/`

**Files:**
- Move: `src/lib/notebooks/use-notebooks.ts` → `src/hooks/use-notebooks.ts`
- Move: `src/lib/sources/use-sources.ts` → `src/hooks/use-sources.ts`
- Move: `src/lib/auth-client.ts` → `src/components/auth/auth-client.ts`
- Modify: `src/components/notebooks/notebook-list.tsx`、`src/components/sources/{source-list,source-panel}.tsx`、`src/components/auth/{login-form,register-form,sign-out-button}.tsx`
- Delete: 空的 `src/lib/` 及其子目录

**Interfaces:**
- Consumes: `@/actions/*`、`@/shared/*`
- Produces: `useNotebooks()`、`notebookListQueryOptions()`、`useSources(notebookId)`、`sourceListQueryOptions(notebookId)`、`authClient`

- [ ] **Step 1: 移动 hooks 与 auth-client**

`use-notebooks.ts` 的 `listNotebooks` 改从 `@/actions/notebooks` 导入；`use-sources.ts` 的 `listSources` 改从 `@/actions/sources` 导入；`auth-client.ts` 内容不变，路径改为 `@/components/auth/auth-client`。

- [ ] **Step 2: 更新引用并删除 `src/lib`**

Run:
```bash
grep -rl '@/lib/notebooks/use-notebooks\|@/lib/sources/use-sources\|@/lib/auth-client' src tests
```
逐个替换。确认 `src/lib` 下无文件后删除整个目录：
```bash
find src/lib -type f
```
Expected: 无输出；随后 `rm -rf src/lib`。

- [ ] **Step 3: 验证**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: 全绿；`grep -rn '@/lib/' src tests` 无输出。

- [ ] **Step 4: 提交**

```bash
git add -A
git commit -m "refactor(structure): colocate hooks and auth client"
```

---

### Task 9: 固化边界规则并全量验证

**Files:**
- Modify: `biome.json`

**Interfaces:**
- Consumes: Task 1-8 的最终目录
- Produces: 三条 `noRestrictedImports` 规则

- [ ] **Step 1: 增加 Biome 边界规则**

在 `biome.json` 顶层加入 `overrides`（与现有 `linter` 同级）：

```json
{
  "overrides": [
    {
      "includes": ["src/components/**", "src/hooks/**"],
      "linter": { "rules": { "style": { "noRestrictedImports": {
        "level": "error",
        "options": { "patterns": [
          { "group": ["@/server/**"],
            "message": "客户端模块只能通过 @/actions 访问服务端" }
        ] }
      } } } }
    },
    {
      "includes": ["src/shared/**"],
      "linter": { "rules": { "style": { "noRestrictedImports": {
        "level": "error",
        "options": { "patterns": [
          { "group": ["@/server/**", "@/actions/**", "@/components/**", "@/hooks/**"],
            "message": "shared 必须保持双端可用" }
        ] }
      } } } }
    },
    {
      "includes": ["src/actions/**"],
      "linter": { "rules": { "style": { "noRestrictedImports": {
        "level": "error",
        "options": { "patterns": [
          { "group": ["@/server/dal/**", "@/components/**", "@/hooks/**"],
            "message": "action 只能调用 service，不得直连 dal 或 UI" }
        ] }
      } } } }
    }
  ]
}
```

- [ ] **Step 2: 跑规则确认无违规**

Run: `pnpm lint`
Expected: PASS；若报 `noRestrictedImports`，按提示改回 `@/actions` 或 `@/shared` 的导入。

- [ ] **Step 3: 全量验证**

Run:
```bash
pnpm test && pnpm typecheck && pnpm format && pnpm build
```
Expected: 测试全绿、类型无错、构建成功（构建期会验证客户端图不含 `server-only` 模块）。

- [ ] **Step 4: 提交**

```bash
git add -A
git commit -m "chore(structure): enforce import boundaries"
```