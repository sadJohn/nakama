# 项目开发规范：AI 私有知识库与多模态研究助手（NotebookLM / Perplexity 精简版）

## 1. 项目概述与目标
构建一个全栈 AI 驱动的个人知识库与研究助手。用户可以上传 PDF/Markdown 文档或粘贴网页 URL，系统在后台自动完成文本提取、语义切片（Chunking）与向量化（Embedding）；用户在对话界面提问时，Agent 自动检索私有知识库（RAG）、调用外部工具（生成对比表格 / 要点卡片），并以**流式界面（Generative UI）**与**带原文引用角标（Citations）**的形式实时回答。

---

## 2. 技术栈与版本基线

### 2.1 版本基线（2026-11-29 通过 `npm view` 实测的最新版本）

| 类别 | 包 | 版本 |
| --- | --- | --- |
| 框架 | `next` | 16.4.6 |
| | `react` / `react-dom` | 19.3.1 |
| 语言与工程 | `typescript` | 7.0.2 |
| | `@biomejs/biome` | 2.6.9 |
| | `vitest` | 5.1.2 |
| | `zod` | 4.6.7 |
| AI | `ai` | 7.0.184 |
| | `@ai-sdk/react` | 4.0.189 |
| | `@ai-sdk/google`（对话 / 摘要 / Embedding） | 4.0.128 |
| 数据库 | `drizzle-orm` | 0.45.4 |
| | `drizzle-kit` | 0.31.11 |
| | `@neondatabase/serverless` | 1.2.2 |
| 认证 | `better-auth` | 1.7.29 |
| | `@better-auth/cli` | 1.4.21 |
| 工作流 | `inngest` | 4.27.0 |
| 解析 | `unpdf` | 2.2.3 |
| | `@mozilla/readability` + `jsdom` | 0.6.0 / 31.0.1 |
| 存储 | `@vercel/blob` | 2.9.0 |
| UI | `tailwindcss` / `@tailwindcss/turbopack` | 4.3.5 |
| | `streamdown` | 2.8.1 |
| | `lucide-react` / `class-variance-authority` / `tailwind-merge` | 1.84.0 / 0.7.1 / 3.7.1 |
| 限流 | `@upstash/ratelimit` / `@upstash/redis` | 2.2.3 / 1.41.1 |

> **TypeScript 7 备注**：若 `tsc --noEmit` 与 Next 类型插件或 shadcn 生成代码出现不兼容，允许回退到 `typescript@5.9.x`，其余包不得降级。
>
> **免费学习基线（2026-11-29 决策）**：不接入 OpenAI，对话、摘要与 Embedding 统一使用 `@ai-sdk/google`。Embedding 用 `gemini-embedding-2` 并显式传 `dimensions: 1536`，数据库列维度保持 1536；免费额度有速率限制，批量大小需保守。
>
> **仓库现状升级项（Phase 1 执行）**：`react` 19.3.0 → 19.3.1、`@biomejs/biome` 2.4.2 → 2.6.9（同步更新 `biome.json` 的 `$schema`）、`tailwindcss` / `@tailwindcss/turbopack` 4.3.3 → 4.3.5、`typescript` ^5 → 7.0.2。

### 2.2 已定死的技术决策（不再讨论可选方案）

1. **文件存储走对象存储**：`@vercel/blob` 客户端直传，Inngest 事件只传 `sourceId`，**禁止**把文件二进制或正文塞进事件 payload。
2. **PDF 解析用 `unpdf`**：不使用 `pdf-parse`（后者依赖测试文件、Serverless 兼容性差）。
3. **Embedding 固定 Gemini `gemini-embedding-2`（1536 维）**：调用 `embedMany` 时显式传 `dimensions: 1536`，数据库列维度写死 1536；不引入 OpenAI。该条为免费学习环境对原 OpenAI 基线的替代。
4. **模型 ID 不硬编码**：统一从环境变量读取（`CHAT_MODEL` / `SUMMARY_MODEL` / `EMBEDDING_MODEL`），代码里只放默认值常量（见 6 节）。
5. **数据库驱动用 `drizzle-orm/neon-http`**（Neon HTTP，Serverless 友好）；该驱动**不支持 `db.transaction()` 回调**，所有多行写入必须用 `db.batch([...])`，流水线按"先删后批插"保证幂等。迁移另走 `DATABASE_URL_UNPOOLED` 直连。
6. **迁移用 `drizzle-kit generate` + `migrate`**，生产环境禁止 `push`。
7. **`proxy.ts` 只做乐观重定向**，真正的身份校验在 Data Access Layer 与每个 Route Handler / Server Action 内完成，禁止把 proxy 当鉴权层。
8. **引用以服务端落库的 `citations` 映射为准**，前端只按编号查表，不信任模型文本。
9. **Markdown 流式渲染用 `Streamdown`**，不再同时引入 `react-markdown`。
10. **限流用 Upstash Ratelimit**（滑动窗口），本地无 Redis 配置时降级为进程内内存桶。

### 2.3 Next.js 16 强制约束

- 中间件文件为 **`src/proxy.ts`**（Next 16 已把 middleware 改名为 proxy），导出 `proxy` 函数或默认导出；仅用 `getSessionCookie()` 做未登录跳转。
- 请求期 API 全部异步：`await cookies()`、`await headers()`、`params: Promise<{...}>`、`searchParams: Promise<{...}>`。
- 仓库已开启 `cacheComponents: true`、`partialPrefetching: true`、`reactCompiler: true`：读取 session 的页面必须包在 `<Suspense>` 边界内（异步子组件），或在页面导出 `export const instant = false`。
- Turbopack 默认启用；如需把 `unpdf` 排除出打包，在 `next.config.ts` 的 `serverExternalPackages: ['unpdf']` 声明。
- Server Action 请求体默认 1MB，上传不走 Server Action；如需调大，配置 `experimental.serverActions.bodySizeLimit`。
- `next lint` 已移除，统一用 Biome。
- 开启 `cacheComponents` 后**禁止**导出 `runtime`（包括 `runtime = 'nodejs'`）：默认就是 Node.js，导出会被构建拒绝。`/api/chat`、`/api/inngest`、`/api/upload` 均不写该导出。

### 2.4 Vercel AI SDK 7 强制约束（与 v4/v5 写法不同）

- 前端：`useChat({ transport: new DefaultChatTransport({ api: '/api/chat', body: { chatId } }) })`，发送用 `sendMessage()`，状态用 `status`。
- 消息结构：`UIMessage.parts`（`text` / `tool-${name}` 等 part）；**没有** `toolInvocations` 字段。
- 服务端：`convertToModelMessages(messages)` → `streamText({ model, system, messages, tools, stopWhen: stepCountIs(6) })` → `result.toUIMessageStreamResponse({ originalMessages, onEnd })`。
- 工具定义：`tool({ description, inputSchema: z.object(...), execute })`（字段名是 `inputSchema`，不是 `parameters`）。
- 流式回调中 `onFinish` 已废弃，使用 `onEnd`（入参含 `messages` / `isContinuation`）。
- 工具 UI part 状态只有四种：`input-streaming`、`input-available`、`output-available`、`output-error`。
- 摘要与结构化输出：`generateObject({ model, schema, prompt })`；批量向量：`embedMany({ model, values })`。
- `@ai-sdk/react@4` 要求 React `^19.2.1`，当前 19.3.1 满足。

---

## 3. 项目目录结构规范

```text
nakama/
├── src/
│   ├── app/
│   │   ├── (auth)/                     # 登录 / 注册路由组
│   │   │   ├── login/page.tsx
│   │   │   └── register/page.tsx
│   │   ├── (dashboard)/                # 受保护工作区
│   │   │   ├── layout.tsx              # requireUser + 导航骨架
│   │   │   └── notebooks/
│   │   │       ├── page.tsx            # 笔记本列表
│   │   │       └── [notebookId]/page.tsx
│   │   ├── api/
│   │   │   ├── auth/[...all]/route.ts  # BetterAuth 处理器
│   │   │   ├── chat/route.ts           # streamText 流式端点
│   │   │   ├── upload/route.ts         # Vercel Blob 直传签名
│   │   │   └── inngest/route.ts        # Inngest serve（GET/POST/PUT）
│   │   ├── layout.tsx
│   │   └── globals.css
│   ├── proxy.ts                        # 仅乐观重定向
│   ├── db/
│   │   ├── index.ts                    # drizzle(neon(url)) 实例
│   │   ├── schema.ts                   # 业务表定义（re-export auth-schema）
│   │   ├── auth-schema.ts              # @better-auth/cli 生成，勿手改
│   │   └── migrations/                 # 0000_enable_pgvector.sql + 后续迁移
│   ├── inngest/
│   │   ├── client.ts
│   │   └── functions/ingest-source.ts
│   ├── lib/
│   │   ├── ai/
│   │   │   ├── models.ts               # 从 env 解析模型实例
│   │   │   ├── chunk.ts                # 纯函数切片（可单测）
│   │   │   ├── embedding.ts            # embedMany + 批量入库
│   │   │   ├── citations.ts            # CitationRegistry + 角标解析
│   │   │   └── tools.ts                # searchKnowledgeBase / present*
│   │   ├── auth.ts                     # BetterAuth 服务端配置
│   │   ├── auth-guard.ts               # requireUser / requireNotebookAccess（DAL）
│   │   ├── blob.ts                     # Blob 上传/下载封装
│   │   ├── env.ts                      # Zod 校验环境变量，仅服务端
│   │   ├── rate-limit.ts               # Upstash + 内存降级
│   │   └── security/url-guard.ts       # SSRF 校验
│   └── components/
│       ├── chat/                       # 对话区、引用抽屉、Generative UI 卡片
│       ├── sources/                    # 上传、URL 导入、状态徽标
│       └── ui/                         # shadcn/ui
├── tests/
│   ├── unit/chunk.test.ts
│   ├── unit/citations.test.ts
│   ├── unit/url-guard.test.ts
│   └── integration/retrieval.test.ts   # 需 TEST_DATABASE_URL，缺失则 skip
├── biome.json
├── drizzle.config.ts
├── next.config.ts
├── vitest.config.ts
├── .env.example
└── package.json
```

### 3.1 `package.json` 必备脚本

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "biome check .",
    "format": "biome check --write .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "drizzle-kit migrate",
    "db:studio": "drizzle-kit studio",
    "inngest:dev": "npx inngest-cli@latest dev -u http://localhost:3000/api/inngest"
  }
}
```

---

## 4. 核心数据模型（`src/db/schema.ts`）

### 4.1 扩展与迁移顺序

1. 手写迁移 `0000_enable_pgvector.sql`：`CREATE EXTENSION IF NOT EXISTS vector;`，必须排在所有建表语句之前。
2. 之后由 `drizzle-kit generate` 生成建表迁移，`drizzle-kit migrate` 执行（`drizzle.config.ts` 使用 `DATABASE_URL_UNPOOLED`）。
3. HNSW 索引随建表迁移一起创建，使用 `vector_cosine_ops`。

### 4.2 表定义

**BetterAuth 基础表**：`user`、`session`、`account`、`verification`，由 `pnpm dlx @better-auth/cli generate` 生成到 `src/db/auth-schema.ts`，主键 `id` 为 `text`。**禁止手写或改成复数表名**；如需复数需在 BetterAuth 配置里显式开启 `usePlural`。

**`notebooks`**
- `id` uuid PK default random
- `userId` text NOT NULL → `user.id` ON DELETE CASCADE
- `title` text NOT NULL、`description` text
- `createdAt` / `updatedAt` timestamptz NOT NULL
- 索引：`(userId, updatedAt)`

**`chats`**（一个笔记本多个对话）
- `id` uuid PK
- `notebookId` uuid NOT NULL → `notebooks.id` CASCADE
- `userId` text NOT NULL → `user.id` CASCADE
- `title` text NOT NULL default `新对话`
- `createdAt` / `updatedAt`
- 索引：`(notebookId, updatedAt)`

**`sources`**
- `id` uuid PK、`notebookId` uuid NOT NULL → CASCADE
- `title` text NOT NULL
- `type` enum：`PDF` | `MD` | `URL` | `TEXT`
- `storageKey` text（Blob 路径，URL/TEXT 为空）、`rawUrl` text
- `mimeType` text、`fileSize` integer
- `contentHash` text NOT NULL（sha256，去重用）
- `content` text（清洗后的 Markdown，Phase 3 写入；重切片/重试依赖此字段）
- `summary` text、`recommendedQuestions` jsonb `$type<string[]>`
- `status` enum：`PENDING` | `PROCESSING` | `READY` | `FAILED`
- `errorMessage` text、`processedAt` timestamptz
- `createdAt` timestamptz
- 唯一索引：`(notebookId, contentHash)`；普通索引：`(notebookId, createdAt)`

**`documentChunks`**（核心 RAG 表）
- `id` uuid PK
- `sourceId` uuid NOT NULL → `sources.id` CASCADE
- `notebookId` uuid NOT NULL → `notebooks.id` CASCADE（冗余，用于检索隔离）
- `chunkIndex` integer NOT NULL
- `content` text NOT NULL
- `embedding` `vector('embedding', { dimensions: 1536 })` NOT NULL
- `createdAt` timestamptz
- 普通索引：`(notebookId)`、`(sourceId, chunkIndex)`
- HNSW 索引：`embedding`，`vector_cosine_ops`（`m = 16`、`ef_construction = 64`）

**`messages`**
- `id` uuid PK
- `chatId` uuid NOT NULL → `chats.id` CASCADE
- `role` enum：`user` | `assistant`
- `parts` jsonb NOT NULL（`UIMessage.parts`，用 Zod 校验后读写，**不使用** `toolInvocations`）
- `citations` jsonb `$type<Citation[]>`（仅 assistant，服务端写入）
- `model` text（assistant 记录实际模型）
- `createdAt` timestamptz
- 索引：`(chatId, createdAt)`

### 4.3 共享类型

```ts
// 引用映射：前端点击 [n] 时按 index 精确查表
export const citationSchema = z.object({
  index: z.number().int().positive(),   // 对应正文里的 [n]
  chunkId: z.string().uuid(),
  sourceId: z.string().uuid(),
  sourceTitle: z.string(),
  chunkIndex: z.number().int().nonnegative(),
  snippet: z.string(),
  score: z.number(),
});
export type Citation = z.infer<typeof citationSchema>;
```

所有 DB 行类型从 `typeof table.$inferSelect` 推导，Zod 只用于边界（工具入参、JSON 列、API body、环境变量）。

---

## 5. 核心功能与 AI 架构

### A. 知识摄入流水线（Blob + Inngest）

1. **上传**：客户端调用 `upload()`（`@vercel/blob/client`），`/api/upload` 的 `handleUpload` 校验 session 与 MIME 白名单后签发令牌；文件不经过 Server Action，绕开 1MB 限制。
2. **建记录**：Server Action `createSource` 先 `requireNotebookAccess(notebookId)`，再写入 `status: 'PENDING'` 的 source，随后 `inngest.send({ name: 'source/uploaded', data: { sourceId } })`。URL/TEXT 类型也只传 `sourceId`，正文在后台写入。
3. **后台函数** `ingestSource`（`concurrency: [{ key: 'event.data.sourceId', limit: 1 }]`，`retries: 2`）：
   - `step.run('mark-processing')` → `PROCESSING`
   - `step.run('extract')`：PDF 从 Blob 下载后 `unpdf` 提取；URL 先过 SSRF 校验再 fetch + Readability（jsdom）清洗；TEXT 直接用正文。产出 Markdown 写入 `sources.content` 与 `contentHash`，**该 step 只返回 `{ sourceId }`**（Inngest step 输出有体积上限，禁止回传全文）。
   - `step.run('summarize')`：回库读 `content`，`generateObject`（Zod：`summary: string`、`recommendedQuestions: string[3]`）写回字段。
   - `step.run('chunk-and-embed')`：读 `content` → 切片 → `embedMany` 分批（每批 ≤ 100）→ 删除该 source 旧 chunks → `db.batch()` 批量插入 → 置 `READY` 并写 `processedAt`。
   - `onFailure`：置 `FAILED` + `errorMessage`。
4. **幂等**：任何 step 重试都必须可重入；chunk 写入采用"先删后插"，不依赖事务。
5. **前端**：知识源列表轮询（或 `revalidatePath` 触发刷新）展示 `PENDING/PROCESSING/READY/FAILED` 徽标，失败可重试（重发事件）。

### B. Agentic RAG 与引用溯源（Citations）

1. `/api/chat` 收到 `{ chatId, messages }`：`requireUser` → 校验 chat 属于当前用户 → 校验其 notebook 归属。
2. `searchKnowledgeBase` 工具：
   - 入参 `z.object({ query: z.string().min(2) })`
   - 内部先 `requireNotebookAccess(notebookId)`，再 `embed(query)`，然后：
     `eq(documentChunks.notebookId, notebookId)` + `orderBy(cosineDistance(documentChunks.embedding, queryVector))` + `limit(5)`
   - **不得**接受客户端传入的 `notebookId`，只能使用服务端从 chat 解析出的值。
3. **编号分配**：每次请求创建 `CitationRegistry`（闭包注入工具），按检索结果顺序分配 `citationIndex`，返回 `{ citationIndex, chunkId, sourceId, sourceTitle, chunkIndex, content, score }`。同一 chunk 复用同一编号。
4. **System Prompt 强约束**：只允许引用本次工具结果中出现过的编号，格式 `[1]`、`[2]`；无依据时明确回答"知识库中未找到相关内容"，禁止编造编号。
5. **落库**：`toUIMessageStreamResponse({ originalMessages: history, onEnd: ({ messages }) => persist(...) })` 中保存 assistant 的 `parts` 与 `CitationRegistry` 快照到 `messages.citations`。
6. **前端**：仅对 text part 做 `\[(\d+)\]` 解析，命中 registry 才渲染徽标；未命中按普通文本展示。点击徽标 → 右侧面板滚动并高亮对应 `chunkId` 原文。

### C. 生成式界面（Generative UI）

- 工具：`presentComparisonTable`（title、columns 2–4、rows、可选 highlight）与 `presentKeyTakeaways`（title、3–7 个要点）。
- 前端按 `part.type === 'tool-presentComparisonTable'` 分发，四种状态分别渲染：
  - `input-streaming`：骨架屏
  - `input-available`：表格边框 + 字段逐列出现
  - `output-available`：完整交互卡片
  - `output-error`：降级为纯文本提示
- 渲染组件为 Client Component，props 类型通过 `InferUITools` / `UIMessagePart` 推导，禁止 `any` 与手写重复类型。

### D. 安全与数据隔离

1. **所有权先于查询**：新增 `requireNotebookAccess(notebookId)`（DAL），返回 `notebook` 或抛 404；所有 RAG、source、chat 操作必须先过此函数。仅带 `notebookId` 过滤**不构成**隔离。
2. **SSRF 防护**（`lib/security/url-guard.ts`）：仅允许 `http/https`；`dns.lookup` 解析后拒绝 loopback、私有网段、链路本地、CGNAT、组播地址；手动跟随重定向（≤ 3 次，每次重新校验）；15s 超时；响应体上限 10MB；`content-type` 白名单。
3. **上传约束**：MIME 白名单（`application/pdf`、`text/markdown`、`text/plain`），单文件 ≤ 25MB，按用户配额限流。
4. **限流**：`/api/chat` 20 次/分钟/用户，`/api/upload` 与创建 source 10 次/分钟/用户，Upstash 滑动窗口；无 Redis 配置时使用内存桶（仅本地）。
5. **密钥边界**：`GEMINI_API_KEY`、`INNGEST_*`、`BLOB_READ_WRITE_TOKEN`、`UPSTASH_*` 只在服务端读取；客户端只暴露 `NEXT_PUBLIC_APP_URL`。
6. **环境变量校验**：`lib/env.ts` 用 Zod 在启动时校验，缺失立即失败。

---

## 6. 环境变量（`.env.example`）

```bash
# 数据库（应用运行时，Neon pooled / HTTP 驱动）
DATABASE_URL=postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require
# 迁移专用（直连，非 pooler）
DATABASE_URL_UNPOOLED=postgresql://user:pass@ep-xxx.region.aws.neon.tech/neondb?sslmode=require

# BetterAuth
BETTER_AUTH_SECRET=
BETTER_AUTH_URL=http://localhost:3000
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=

# AI（模型 ID 与密钥分离，免费学习基线用 Gemini）
GEMINI_API_KEY=
CHAT_MODEL=gemini-3.8-flash
SUMMARY_MODEL=gemini-3.8-flash
EMBEDDING_MODEL=gemini-embedding-2

# Blob
BLOB_READ_WRITE_TOKEN=

# Inngest
INNGEST_EVENT_KEY=
INNGEST_SIGNING_KEY=

# Upstash 限流（本地可留空，自动降级内存桶）
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

NEXT_PUBLIC_APP_URL=http://localhost:3000
```

---

## 7. Agent 分阶段执行计划（Strict Step-by-Step）

每个阶段结束必须通过：`pnpm test`、`pnpm typecheck`、`pnpm biome check --write .`（Phase 5 追加 `pnpm build`）。

**Phase 1：骨架、版本对齐、Drizzle + Neon pgvector**
- 升级 2.1 节列出的现有依赖，更新 `biome.json` 的 `$schema` 到 2.6.9。
- 补齐 `package.json` 脚本、`vitest.config.ts`、`.env.example`、`lib/env.ts`。
- 初始化 shadcn/ui（Tailwind v4 + CSS 变量模式）、`src/db/index.ts`、`drizzle.config.ts`。
- 写 `0000_enable_pgvector.sql`，定义 `schema.ts` 全表与 HNSW 索引，`generate` + `migrate` 验证通过。

**Phase 2：BetterAuth 与笔记本 CRUD**
- `@better-auth/cli generate` 生成 auth schema 并接入 `/api/auth/[...all]`。
- 实现 `src/proxy.ts` 乐观重定向 + `requireUser` / `requireNotebookAccess`。
- 登录/注册页、笔记本列表与详情布局；读取 session 的页面按 `cacheComponents` 规则包 Suspense。

**Phase 3：切片引擎与 Inngest 摄入流水线**
- `lib/ai/chunk.ts` 纯函数（800 字符 / 150 重叠，优先段落与句子边界，CJK 与代理对安全）+ Vitest 边界用例。
- Vercel Blob 直传、`createSource`、`ingestSource` 三步流水线、状态展示与失败重试。
- `pnpm inngest:dev` 本地联调。

**Phase 4：Agentic RAG 流式对话与引用溯源**
- `/api/chat`（Node runtime）、`searchKnowledgeBase`、`CitationRegistry`、历史消息持久化。
- 三栏工作台：知识源列表 / 流式对话 / 引用预览面板，点击 `[n]` 高亮原文。
- 集成测试：写入两个 notebook 的向量，断言 Top-K 顺序与跨 notebook 隔离。

**Phase 5：Generative UI 与收尾**
- `presentComparisonTable` / `presentKeyTakeaways` 工具与四状态渲染。
- 限流、SSRF 用例、错误态与空态完善。
- 全量 `test` / `typecheck` / `biome check --write` / `build`。

---

## 8. Agent 编码铁律（Coding Rules）

1. **禁止 `any`**：DB 类型从 `$inferSelect` 推导；外部输入（API body、工具入参、JSON 列、env）一律 Zod 解析；无法确定时用 `unknown` + 收窄。
2. **数据隔离**：任何涉及 `notebooks` / `sources` / `documentChunks` / `chats` / `messages` 的读写，必须先通过 `requireNotebookAccess()`；向量检索查询必须同时包含 `eq(documentChunks.notebookId, notebookId)`。
3. **AI SDK 7 写法**：`inputSchema`、`parts`、`stopWhen: stepCountIs(n)`、`toUIMessageStreamResponse`、`onEnd`；禁止使用 v4 的 `parameters` / `toolInvocations` / `maxSteps` / `toDataStreamResponse`。
4. **Next 16 写法**：`proxy.ts`、异步请求 API、Server Action 大文件不走 body、Node runtime 显式声明。
5. **Inngest step 只传 id**：正文、切片、向量等大数据一律落库，step 返回值保持为 id 级小对象。
6. **写入幂等**：流水线任何重试不得产生重复 chunks；批量写入只用 `db.batch()`。
7. **密钥与配置**：只从 `lib/env.ts` 读取，禁止散落 `process.env`。
8. **提交前**：`pnpm biome check --write .` 必须零报错。
