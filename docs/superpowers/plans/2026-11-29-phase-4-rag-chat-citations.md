# Phase 4 实施计划：Agentic RAG 流式对话与引用溯源

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付端到端的私有知识库对话：`/api/chat` 流式端点 + `searchKnowledgeBase` 检索工具 + 服务端落库的引用编号（Citations）+ 三栏工作台（知识源 / 流式对话 / 引用预览），并以集成测试锁定 Top-K 顺序与跨 notebook 隔离。

**Architecture:** 客户端用 `useChat`（`@ai-sdk/react`）经 `DefaultChatTransport` 把 `{ chatId, messages }` POST 到 `/api/chat`；服务端先 `requireChatAccess` 解析出 `notebookId`（不信任客户端传入的 notebookId），创建每次请求独立的 `CitationRegistry` 闭包注入 `searchKnowledgeBase` 工具，`embed(query)` 后用 `cosineDistance` 在 `documentChunks` 上按 `notebookId` 过滤取 Top-5，工具按检索顺序分配 `[n]` 编号并去重；`streamText` 产出的 UI 消息流通过 `toUIMessageStreamResponse({ originalMessages, onEnd })` 返回，`onEnd` 中把整段对话与 assistant 的 `citations` 快照写回 `messages` 表（先删后批插，幂等）。前端只对 text part 做 `\[(\d+)\]` 解析，命中当条消息的 citations 注册表才渲染可点击徽标，未命中按纯文本展示；点击徽标驱动右侧面板滚动并高亮对应 chunk 原文。

**Tech Stack:** Next.js 16.4.6 / React 19.3.1 / TypeScript 7.0.2 / Biome 2.6.9 / Vitest 5.1.2 / Zod 4.6.7 / Drizzle ORM 0.45.4 + @neondatabase/serverless 1.2.2 / ai 7.0.184 / @ai-sdk/react 4.0.189 / @ai-sdk/google 4.0.128 / streamdown 2.8.1

**Spec:** `/Users/wangty/Workspace/nakama/PROJECT_SPEC.md`（Phase 4 与 2.3/2.4/4.2/4.3/5.B/5.D 节）

## Global Constraints

- 依赖版本固定，不得降级：`ai@7.0.184`、`@ai-sdk/react@4.0.189`（其 `dependencies.ai` 恰好锁定 `7.0.184`，无冲突）、`@ai-sdk/google@4.0.128`、`streamdown@2.8.1`、`drizzle-orm@0.45.4`；其余保持 Phase 3 基线。本阶段不安装 `@ai-sdk/openai`、不安装 `react-markdown`。
- **AI SDK 7 写法（spec 2.4，强制）**：服务端 `convertToModelMessages(messages)` → `streamText({ model, system, messages, tools, stopWhen: stepCountIs(6) })` → `result.toUIMessageStreamResponse({ originalMessages, onEnd })`；工具用 `tool({ description, inputSchema: z.object(...), execute })`（字段名是 `inputSchema`，不是 `parameters`）；流式回调用 `onEnd`（不是已废弃的 `onFinish`）。**禁止** v4 写法：`parameters`、`toolInvocations`、`maxSteps`、`toDataStreamResponse`。
- **`stepCountIs` 说明**：v7 已把 `stepCountIs` 重命名为 `isStepCount`，但仍把 `stepCountIs` 作为 `@deprecated` 别名导出（已在 `node_modules/ai/src/generate-text/index.ts` 与运行时 `require('ai').stepCountIs` 验证为 function）。本计划按 spec 2.4 与编码铁律 3 沿用 `stepCountIs(6)`；它不破坏 typecheck / build。如要消除弃用告警，可在 Phase 5 收尾时全局替换为 `isStepCount`。
- 消息结构只用 `UIMessage.parts`（`text` / `tool-${name}` 等）；**没有** `toolInvocations` 字段。`messages` 表的 `parts` 列直接存 `message.parts`，`citations` 列只写 assistant 的注册表快照。
- **Next 16 约束（spec 2.3，强制）**：`/api/chat` **禁止** `export const runtime`（开启 `cacheComponents` 后导出 runtime 会被构建拒绝；默认就是 Node.js）。`params` / `searchParams` / `headers()` / `cookies()` 一律 `await`。`proxy.ts` 只做乐观重定向，鉴权在 DAL 与路由内完成。
- **数据隔离（spec 5.D.1，强制）**：`/api/chat` 必须先 `requireChatAccess(chatId)` 拿到 `{ chat, notebook }`，`notebookId` 只能从服务端解析出的 chat 取；向量检索查询必须同时包含 `eq(documentChunks.notebookId, notebookId)`；工具 `execute` 内部再次 `requireNotebookAccess(notebookId)` 防御。仅带 `notebookId` 过滤不构成隔离。
- 数据库驱动固定 `drizzle-orm/neon-http`，不支持事务回调；消息持久化用“先按 `chatId` 删除，再 `db.batch([...])` 批量插入”保证幂等；检索排序用 `orderBy(cosineDistance(documentChunks.embedding, queryVector))`（`cosineDistance` 从 `drizzle-orm` 导入，已验证运行时存在）。
- 禁止 `any`；外部输入（`/api/chat` body、工具入参）一律 Zod 解析；DB 行类型从 `$inferSelect` 推导；无法确定时用 `unknown` + 收窄。`messages.parts` 读出时为 `unknown[]`，经 `safeValidateUIMessages({ messages, tools })` 校验后再 `convertToModelMessages`。
- Embedding 固定 Gemini `gemini-embedding-2`（1536 维）：单条 query 复用 Phase 3 的 `embedTexts([query])`（内部 `embedMany` 已显式传 `dimensions: 1536`），不新写 embedding 调用；模型 ID 只从 `CHAT_MODEL` / `EMBEDDING_MODEL` 读取，密钥只从 `src/lib/env.ts` 读，禁止散落 `process.env`。
- Markdown 流式渲染统一用 `Streamdown`（spec 2.2 第 9 条）；需在 `globals.css` 引入 `streamdown/styles.css` 并加 Tailwind v4 `@source` 声明，否则工具类不生成、样式丢失。
- 每个 Task 结束前必须通过：`pnpm test`、`pnpm typecheck`、`pnpm biome check --write .`；最后一个 Task 追加 `pnpm build`。
- 每个 Task 单独提交，提交信息用 `feat(phase4): ...` / `chore(phase4): ...`。

## Review Focus

- **跨 notebook 向量泄露**：检索查询若漏写 `eq(documentChunks.notebookId, notebookId)`，A 笔记本的提问会命中 B 笔记本的 chunk。→ Task 3 的 SQL 断言单测（必须包含 `notebook_id` 过滤）+ Task 3 的集成测试（在 B 笔记本插入与 query 完全相同的向量，断言 A 的检索结果不含 B 的 chunk）。
- **模型编造引用编号 `[99]`**：模型可能输出未出现在本次工具结果里的编号，前端不能渲染空徽标或崩溃。→ Task 2 单测 `buildCitationLookup` 未命中返回 `undefined` + `parseCitationIndices` 行为；Task 7 组件只对 `lookup.has(index)` 渲染徽标，未命中把 `[99]` 当纯文本展示。
- **同一 chunk 被多次检索**：连续两次 `searchKnowledgeBase` 命中同一 chunk，必须复用同一 `citationIndex`，不能出现 `[1]` 与 `[3]` 指向同一段原文。→ Task 2 单测 `CitationRegistry.register` 对同一 `chunkId` 返回相同编号。
- **越权访问他人 chat**：用他人 `chatId` 调 `/api/chat` 必须被拒绝，不能拿到他人 notebook 的检索结果。→ Task 5 单测 `ownedChatWhere` SQL（同时按 `id` + `user_id` 过滤）+ Task 6 路由在任何模型调用前先 `requireChatAccess`。
- **空知识库 / 检索无结果**：没有 READY source 或 query 无命中时，工具应返回空数组而不是抛错，模型按系统提示回答“知识库中未找到相关内容”。→ Task 3 工具返回空数组不抛错的单测（检索空结果）+ Task 4 系统提示词包含该约束 + Task 7 引用面板空态。

---

## File Structure

**新建：**

| 文件 | 职责 |
| --- | --- |
| `src/lib/ai/citations.ts` | `CitationRegistry`（按 chunkId 去重分配 `[n]`）+ `parseCitationIndices` / `buildCitationLookup` 纯函数 |
| `src/lib/ai/retrieval.ts` | `RetrievedChunk` 类型、`queryChunksByVector`（纯 DB 查询，供集成测试）、`retrieveChunksForNotebook`（鉴权 + embed + 查询） |
| `src/lib/ai/tools.ts` | `buildRagTools({ notebookId, registry })` 返回 `searchKnowledgeBase` 工具；`RAG_SYSTEM_PROMPT` 常量 |
| `src/lib/chats/queries.ts` | `ownedChatWhere(chatId, userId)` |
| `src/lib/chats/persistence.ts` | `loadChatMessages` / `persistChatMessages` / `listChatsForNotebook`（先删后批插） |
| `src/app/actions/chat-actions.ts` | `createChat(notebookId)` Server Action |
| `src/app/api/chat/route.ts` | `POST`：鉴权 → registry → tools → validate → `streamText` → `toUIMessageStreamResponse` + `onEnd` 持久化 |
| `src/components/chat/chat-client.tsx` | `useChat` 客户端：消息流、输入框、发送/停止、状态 |
| `src/components/chat/chat-message.tsx` | 渲染单条消息 parts：text 走 Streamdown + 引用徽标，非 text part 占位 |
| `src/components/chat/citation-badge.tsx` | 可点击的 `[n]` 徽标 |
| `src/components/chat/citation-preview-panel.tsx` | 右侧引用原文面板，高亮当前选中 chunk |
| `src/components/chat/chat-list.tsx` | 对话列表 + 新建对话入口 |
| `src/components/chat/notebook-workbench.tsx` | 三栏布局容器，管理 `activeCitation` 状态 |
| `tests/unit/citations.test.ts` | CitationRegistry 与角标解析单测 |
| `tests/unit/retrieval.test.ts` | `queryChunksByVector` 的 SQL 断言（无 DB） |
| `tests/unit/chat-queries.test.ts` | `ownedChatWhere` 的 SQL 断言 |
| `tests/integration/retrieval.test.ts` | 真实 Postgres：Top-K 顺序 + 跨 notebook 隔离（缺 `TEST_DATABASE_URL` 则 skip） |

**修改：** `package.json`、`pnpm-lock.yaml`、`src/app/globals.css`、`src/lib/ai/models.ts`、`src/lib/auth-guard.ts`、`src/app/(dashboard)/notebooks/[notebookId]/page.tsx`、`src/app/(dashboard)/layout.tsx`（放宽主容器最大宽度以容纳三栏）。

---

### Task 1: 依赖安装、Streamdown 样式接入与 chat 模型工厂

**Files:**
- Modify: `package.json`、`pnpm-lock.yaml`、`src/app/globals.css`、`src/lib/ai/models.ts`
- Test: 无新增（`tests/unit/env.test.ts` 已覆盖 `CHAT_MODEL` 默认值）

**Interfaces:**
- Consumes: `getServerEnv()` / `requireEnvValue()`（`src/lib/env.ts`）、`createGoogleGenerativeAI`（`@ai-sdk/google`）。
- Produces: `export function getChatModel()`（返回类型由 TS 推断，不手写 `any`），读取 `getServerEnv().CHAT_MODEL`。

- [ ] **Step 1: 安装固定版本依赖**

```bash
pnpm add @ai-sdk/react@4.0.189 streamdown@2.8.1
```

`@ai-sdk/react@4.0.189` 的 `dependencies.ai` 锁定 `7.0.184`（与已装版本完全一致），`peerDependencies.react` 为 `^19.2.1`（当前 19.3.1 满足），不会引入冲突或降级。其传递依赖（`swr`、`@ai-sdk/mcp` 等）随 pnpm 自动安装即可。

- [ ] **Step 2: 在 `src/app/globals.css` 接入 Streamdown 样式与 Tailwind 源扫描**

在文件顶部的 `@import` 区（`@import "shadcn/tailwind.css";` 之后、`@custom-variant` 之前）追加：

```css
@import "streamdown/styles.css";
```

在 `@import` 块之后、`@custom-variant` 之前追加 Tailwind v4 源声明（路径相对 `globals.css` 所在的 `src/app/`，指向根 `node_modules`）：

```css
@source "../../node_modules/streamdown/dist/*.js";
```

> Streamdown README 给出的示例路径是 `"../node_modules/streamdown/dist/*.js"`，那是 `app/globals.css` 位于项目根 `app/` 的情况；本仓库 `globals.css` 在 `src/app/`，需多一层 `../`。若 Tailwind 构建报找不到该 glob，以实际相对位置为准调整，但必须保留此行，否则 Streamdown 用到的工具类不会生成。

- [ ] **Step 3: 在 `src/lib/ai/models.ts` 增加 `getChatModel`**

在现有 `provider()` 工厂基础上追加：

```ts
export function getChatModel() {
  return provider()(getServerEnv().CHAT_MODEL);
}
```

保持惰性创建（provider 在函数内 `getServerEnv()` + `requireEnvValue`），避免测试/构建期缺密钥在模块加载阶段抛错——与 `getSummaryModel` / `getEmbeddingModel` 一致。

- [ ] **Step 4: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: 全部通过（`CHAT_MODEL` 默认值 `gemini-3.8-flash` 已在 `env.test.ts` 断言，不会回归）。

```bash
git add package.json pnpm-lock.yaml src/app/globals.css src/lib/ai/models.ts
git commit -m "feat(phase4): 接入 @ai-sdk/react 与 streamdown，增加 chat 模型工厂"
```

---

### Task 2: CitationRegistry 与引用角标解析（纯函数 + 单测）

**Files:**
- Create: `src/lib/ai/citations.ts`
- Test: `tests/unit/citations.test.ts`

**Interfaces:**
- Consumes: 无（纯模块，不 `import "server-only"`，不依赖 DB / `@/db/schema` 的运行时值）。
- Produces:
  - `export type CitationSource = { chunkId: string; sourceId: string; sourceTitle: string; chunkIndex: number; content: string; score: number }`
  - `export class CitationRegistry { register(chunk: CitationSource): number; get(index: number): Citation | undefined; toArray(): Citation[]; readonly size: number }`
  - `export function parseCitationIndices(text: string): number[]`
  - `export function buildCitationLookup(citations: Citation[]): Map<number, Citation>`

`Citation` 类型从 `@/db/schema` 以 `import type` 引入（仅类型，无运行时耦合）。`register` 按调用顺序从 1 开始分配 `index`；同一 `chunkId` 重复注册返回已分配的同一编号；`toArray()` 按 `index` 升序返回 `Citation[]`（`snippet` 取 `chunk.content`，`score` 取 `chunk.score`）。`parseCitationIndices` 用 `/\[(\d+)\]/g` 全局匹配，返回**首次出现顺序去重**后的数字数组。`buildCitationLookup` 返回 `index → Citation` 的 Map，未命中时 `get` 返回 `undefined`。

- [ ] **Step 1: 写失败测试 `tests/unit/citations.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  buildCitationLookup,
  CitationRegistry,
  parseCitationIndices,
  type CitationSource,
} from "@/lib/ai/citations";

function chunk(overrides: Partial<CitationSource> = {}): CitationSource {
  return {
    chunkId: "00000000-0000-0000-0000-000000000001",
    sourceId: "00000000-0000-0000-0000-00000000000a",
    sourceTitle: "文档 A",
    chunkIndex: 0,
    content: "片段一",
    score: 0.9,
    ...overrides,
  };
}

describe("CitationRegistry", () => {
  it("按调用顺序从 1 开始编号", () => {
    const registry = new CitationRegistry();
    expect(registry.register(chunk({ chunkId: "c1" }))).toBe(1);
    expect(registry.register(chunk({ chunkId: "c2" }))).toBe(2);
    expect(registry.size).toBe(2);
  });

  it("同一 chunkId 复用同一编号", () => {
    const registry = new CitationRegistry();
    expect(registry.register(chunk({ chunkId: "c1" }))).toBe(1);
    expect(registry.register(chunk({ chunkId: "c1" }))).toBe(1);
    expect(registry.size).toBe(1);
  });

  it("toArray 按 index 升序且字段完整", () => {
    const registry = new CitationRegistry();
    registry.register(chunk({ chunkId: "c2", sourceTitle: "B", chunkIndex: 5, score: 0.5 }));
    registry.register(chunk({ chunkId: "c1", sourceTitle: "A", chunkIndex: 0, score: 0.9 }));
    const all = registry.toArray();
    expect(all.map((c) => c.index)).toEqual([1, 2]);
    expect(all[0]).toMatchObject({ chunkId: "c2", sourceTitle: "B", chunkIndex: 5, snippet: "片段一", score: 0.5 });
    expect(registry.get(2)?.chunkId).toBe("c1");
    expect(registry.get(99)).toBeUndefined();
  });
});

describe("parseCitationIndices", () => {
  it("提取编号并按首次出现去重", () => {
    expect(parseCitationIndices("见 [1] 与 [2]，再看 [1]")).toEqual([1, 2]);
  });
  it("无匹配返回空数组，忽略括号外数字", () => {
    expect(parseCitationIndices("第 3 段没有引用")).toEqual([]);
    expect(parseCitationIndices("")).toEqual([]);
  });
});

describe("buildCitationLookup", () => {
  it("未命中返回 undefined", () => {
    const registry = new CitationRegistry();
    registry.register(chunk({ chunkId: "c1" }));
    const lookup = buildCitationLookup(registry.toArray());
    expect(lookup.get(1)?.chunkId).toBe("c1");
    expect(lookup.get(2)).toBeUndefined();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/citations.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/lib/ai/citations.ts`**

首行不写 `import "server-only"`（纯函数，Vitest 与客户端均可引用）。`Citation` 用 `import type { Citation } from "@/db/schema"`。不得使用 `any` 与非空断言 `!`；`Map.get` 未命中走 `undefined` 分支。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/citations.test.ts`
Expected: 全部 PASS。

- [ ] **Step 5: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`

```bash
git add src/lib/ai/citations.ts tests/unit/citations.test.ts
git commit -m "feat(phase4): 增加 CitationRegistry 与引用角标解析"
```

---

### Task 3: 向量检索函数 + 集成测试（Top-K 顺序与跨 notebook 隔离）

**Files:**
- Create: `src/lib/ai/retrieval.ts`
- Test: `tests/unit/retrieval.test.ts`、`tests/integration/retrieval.test.ts`

**Interfaces:**
- Consumes: `requireNotebookAccess`（`src/lib/auth-guard.ts`）、`getDb()`、`documentChunks` / `sources` 表、`embedTexts`（`src/lib/ai/embedding.ts`）、`cosineDistance` / `eq` / `asc` / `leftJoin`（`drizzle-orm`）。
- Produces:
  - `export const RETRIEVAL_LIMIT = 5`
  - `export type RetrievedChunk = { chunkId: string; sourceId: string; sourceTitle: string; chunkIndex: number; content: string; score: number }`
  - `export async function queryChunksByVector(db: ReturnType<typeof getDb>, notebookId: string, vector: number[], limit: number = RETRIEVAL_LIMIT): Promise<RetrievedChunk[]>`
  - `export async function retrieveChunksForNotebook(notebookId: string, query: string, limit: number = RETRIEVAL_LIMIT): Promise<RetrievedChunk[]>`

`queryChunksByVector` 是纯 DB 查询（不鉴权、不 embed），供集成测试直接调用：`leftJoin(sources, eq(documentChunks.sourceId, sources.id))`，`where(eq(documentChunks.notebookId, notebookId))`，`orderBy(asc(cosineDistance(documentChunks.embedding, vector)))`，`.limit(limit)`；`score = 1 - distance`（`cosineDistance ∈ [0,2]`，故 `score ∈ [-1,1]`，越大越相似）。`retrieveChunksForNotebook` 先 `requireNotebookAccess(notebookId)`，再 `embedTexts([query])` 取 `[0]`，最后调 `queryChunksByVector(getDb(), notebookId, embedding, limit)`；空结果返回 `[]`，不抛错。

- [ ] **Step 1: 写失败测试 `tests/unit/retrieval.test.ts`（SQL 断言，无 DB）**

```ts
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { queryChunksByVector } from "@/lib/ai/retrieval";

const db = drizzle(neon("postgresql://user:pass@localhost:5432/nakama"), { schema });
const vector = new Array(1536).fill(0);

describe("queryChunksByVector", () => {
  it("SQL 必须按 notebookId 过滤并用 cosineDistance 排序", () => {
    const promise = queryChunksByVector(db, "nb-1", vector, 5);
    // 不 await：只校验生成的 SQL，不实际连库
    const { sql, params } = (promise as unknown as { toSQL: () => { sql: string; params: unknown[] } }).toSQL();
    expect(sql).toContain('"document_chunks"."notebook_id" =');
    expect(sql).toContain("cosine_distance");
    expect(sql).toContain("left join");
    expect(params).toContain("nb-1");
  });
});
```

> 说明：drizzle 的 query 是 lazy 的，`queryChunksByVector` 返回的 Promise 在 `await` 前可对其内部 query 调 `toSQL()`。若实现里直接 `return db.select(...).from(...).where(...).orderBy(...).limit(...)`（未 `await`），则返回的是 query 对象而非 Promise——为让调用方 `await` 且可单测 SQL，函数应 `return db.select(...).from(...)....` 并标注返回 `Promise<RetrievedChunk[]>`（drizzle query 是 thenable），单测用 `(promise as unknown as { toSQL }).toSQL()` 取 SQL。若类型上不便，可在实现里先构造 `const query = db.select(...).from(...)...;` 再 `return query`，单测对 `query` 调 `toSQL`。实现者择一，只要单测能断言 SQL 且运行时 `await` 正常。

- [ ] **Step 2: 运行单测确认失败**

Run: `pnpm vitest run tests/unit/retrieval.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/lib/ai/retrieval.ts`**

首行 `import "server-only"`。`leftJoin` 取 `sources.title` 作为 `sourceTitle`，`sources.id` 作为 `sourceId`；select 字段显式写出，不用 `select()` 全量（避免把 embedding 大向量读进内存）。`score` 在 JS 侧计算 `1 - row.distance`。`retrieveChunksForNotebook` 中 `embedTexts([query])` 返回空时抛错（不应发生），否则取 `embeddings[0]`。不得使用 `any`。

**关键约束**：`queryChunksByVector` 必须直接 `return db.select(...).from(...).leftJoin(...).where(...).orderBy(...).limit(...)`，**不要**在函数内 `await` 后再返回数组。drizzle query 是 thenable：运行时调用方 `await queryChunksByVector(...)` 仍得到 `RetrievedChunk[]`，同时 query 对象保留 `.toSQL()` 供 Step 1 单测断言生成的 SQL。若内部 `await`，返回的是普通 `Promise`，单测的 `.toSQL()` 会是 `undefined` 而失败。`retrieveChunksForNotebook` 则正常 `await queryChunksByVector(...)` 取结果数组。

- [ ] **Step 4: 运行单测确认通过**

Run: `pnpm vitest run tests/unit/retrieval.test.ts`
Expected: PASS（不连真实 DB）。

- [ ] **Step 5: 写集成测试 `tests/integration/retrieval.test.ts`（真实 Postgres，缺 env 则 skip）**

```ts
import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { queryChunksByVector } from "@/lib/ai/retrieval";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const run = TEST_DATABASE_URL ? describe : describe.skip;

// 构造 1536 维向量：前两维由 (x, y) 决定，其余补 0，便于手算 cosineDistance
function vec(x: number, y: number): number[] {
  const v = new Array(1536).fill(0);
  v[0] = x;
  v[1] = y;
  return v;
}

run("retrieval integration", () => {
  let db: NeonHttpDatabase<typeof schema>;
  const userId = "phase4-test-user";
  let nbA: string;
  let nbB: string;

  beforeAll(async () => {
    db = drizzle(neon(TEST_DATABASE_URL!), { schema });
    // 若表不存在，先在此处跑迁移：依次执行 src/db/migrations/0000_*.sql ~ 0003_*.sql
    // （用 fs 读取后 db.execute(sql\`...\`)；多语句文件 neon 客户端可一次执行）。
    // 若 TEST_DATABASE_URL 已预先 pnpm db:migrate 过，可跳过此步。

    await db.insert(schema.user).values({ id: userId, name: "Phase4", email: "phase4@example.com" }).onConflictDoNothing();
    const [a] = await db.insert(schema.notebooks).values({ userId, title: "A" }).returning({ id: schema.notebooks.id });
    const [b] = await db.insert(schema.notebooks).values({ userId, title: "B" }).returning({ id: schema.notebooks.id });
    nbA = a.id;
    nbB = b.id;

    const [srcA] = await db.insert(schema.sources).values({ notebookId: nbA, title: "srcA", type: "TEXT", contentHash: "a".repeat(64), status: "READY" }).returning({ id: schema.sources.id });
    const [srcB] = await db.insert(schema.sources).values({ notebookId: nbB, title: "srcB", type: "TEXT", contentHash: "b".repeat(64), status: "READY" }).returning({ id: schema.sources.id });

    // A: distance 0.0（与 query 同向）、0.2、0.6
    // B: distance 0.0（故意与 query 完全相同，验证隔离）
    await db.insert(schema.documentChunks).values([
      { sourceId: srcA.id, notebookId: nbA, chunkIndex: 0, content: "A-close", embedding: vec(1, 0) },
      { sourceId: srcA.id, notebookId: nbA, chunkIndex: 1, content: "A-mid", embedding: vec(0.8, 0.6) },
      { sourceId: srcA.id, notebookId: nbA, chunkIndex: 2, content: "A-far", embedding: vec(0, 1) },
      { sourceId: srcB.id, notebookId: nbB, chunkIndex: 0, content: "B-leak", embedding: vec(1, 0) },
    ]);
  });

  afterAll(async () => {
    await db.delete(schema.notebooks).where(eq(schema.notebooks.userId, userId)); // CASCADE 清理 chunks/sources
    await db.delete(schema.user).where(eq(schema.user.id, userId));
  });

  it("按 cosineDistance 升序返回 Top-K", async () => {
    const results = await queryChunksByVector(db, nbA, vec(1, 0), 3);
    expect(results.map((r) => r.content)).toEqual(["A-close", "A-mid", "A-far"]);
    expect(results.map((r) => r.score)).toEqual([1, 0.8, 0]); // 1 - distance
  });

  it("跨 notebook 隔离：B 的近邻 chunk 不出现在 A 的结果里", async () => {
    const results = await queryChunksByVector(db, nbA, vec(1, 0), 5);
    expect(results.every((r) => r.sourceId !== undefined && r.content !== "B-leak")).toBe(true);
    expect(results.map((r) => r.content)).not.toContain("B-leak");
  });
});
```

> 实现者注意：drizzle 对 `vector` 列插入 `number[]` 需经驱动序列化；`@neondatabase/serverless` + drizzle-orm 的 pgvector 支持会把 `number[]` 正确转为 `vector` 字面量，与 Phase 3 摄入流水线写入方式一致。`contentHash` 唯一索引是 `(notebookId, contentHash)`，A/B 不同 notebook 故 `a`/`b` 重复 hash 不冲突。若运行报向量维度错误，确认 `vec` 补足 1536 维。

- [ ] **Step 6: 跑集成测试（具备 TEST_DATABASE_URL 时）**

Run: `TEST_DATABASE_URL=postgresql://... pnpm vitest run tests/integration/retrieval.test.ts`
Expected: 有 DB 时 2 个用例 PASS；无 `TEST_DATABASE_URL` 时套件 skip（不报错、不阻塞 `pnpm test`）。

> 本地无 Postgres / pgvector 时此步跳过，不影响 Task 验收，但 Task 8 全量验证时 `pnpm test` 必须不因此失败（skip 计为通过）。

- [ ] **Step 7: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`

```bash
git add src/lib/ai/retrieval.ts tests/unit/retrieval.test.ts tests/integration/retrieval.test.ts
git commit -m "feat(phase4): 增加向量检索与 Top-K/隔离集成测试"
```

---

### Task 4: searchKnowledgeBase 工具与 RAG 系统提示词

**Files:**
- Create: `src/lib/ai/tools.ts`
- Test: 无独立单测（工具 `execute` 依赖 session/DB，逻辑已由 Task 2/3 覆盖；本 Task 以 typecheck + Task 6 联调验证）

**Interfaces:**
- Consumes: `tool`（`ai`）、`z`、`retrieveChunksForNotebook`（Task 3）、`CitationRegistry`（Task 2）、`requireNotebookAccess`（`src/lib/auth-guard.ts`）。
- Produces:
  - `export const RAG_SYSTEM_PROMPT: string`
  - `export type RagTools = { searchKnowledgeBase: ReturnType<typeof tool> }`
  - `export function buildRagTools(options: { notebookId: string; registry: CitationRegistry }): RagTools`

工具行为（spec 5.B.2 / 5.B.3）：
- `searchKnowledgeBase` 的 `inputSchema` 为 `z.object({ query: z.string().min(2) })`，`description` 说明“检索当前笔记本私有知识库，返回带引用编号的片段”。
- `execute`：先 `await requireNotebookAccess(notebookId)`（防御性二次鉴权），再 `const chunks = await retrieveChunksForNotebook(notebookId, input.query)`，对每个 chunk 调 `registry.register(chunk)` 拿到 `citationIndex`，返回数组：`{ citationIndex, sourceId, sourceTitle, chunkIndex, snippet: chunk.content, score }`。空结果返回 `[]`（模型据此回答“未找到”）。
- 工具**不接受** `notebookId` 入参；`notebookId` 由闭包注入（spec 5.B.2：“不得接受客户端传入的 notebookId”）。

`RAG_SYSTEM_PROMPT` 必须包含（spec 5.B.4）：
- 你是基于私有知识库的中文助手，回答必须依据 `searchKnowledgeBase` 返回的片段。
- 引用格式严格使用 `[1]`、`[2]`，编号只能取本次工具结果中出现过的 `citationIndex`；禁止编造未出现的编号。
- 若工具返回空或无相关片段，明确回答“知识库中未找到相关内容”，不得编造。

- [ ] **Step 1: 实现 `src/lib/ai/tools.ts`**

首行 `import "server-only"`。`tool` 从 `ai` 导入，`inputSchema` 字段名不得写成 `parameters`。`execute` 返回值类型由 `tool` 推断；不要手写返回类型或 `any`。`RagTools` 类型用 `ReturnType<typeof tool>` 推导，供 `/api/chat` 传给 `validateUIMessages` / `streamText` 的 `tools` 参数。

- [ ] **Step 2: 验证类型与格式**

Run: `pnpm typecheck && pnpm biome check --write .`
Expected: 零错误。重点确认 `buildRagTools` 返回的对象能直接作为 `streamText({ tools })` 的 `tools` 入参（键名即工具名 `searchKnowledgeBase`，前端 part 类型为 `tool-searchKnowledgeBase`）。

- [ ] **Step 3: 提交**

```bash
git add src/lib/ai/tools.ts
git commit -m "feat(phase4): 增加 searchKnowledgeBase 工具与 RAG 系统提示词"
```

---

### Task 5: 聊天所有权 DAL、chat CRUD 与消息持久化

**Files:**
- Modify: `src/lib/auth-guard.ts`
- Create: `src/lib/chats/queries.ts`、`src/lib/chats/persistence.ts`、`src/app/actions/chat-actions.ts`
- Test: `tests/unit/chat-queries.test.ts`

**Interfaces:**
- Consumes: `requireUser`（`auth-guard.ts`）、`getDb()`、`chats` / `messages` / `notebooks` 表、`UIMessage`（`ai`，仅类型）。
- Produces:
  - `export function ownedChatWhere(chatId: string, userId: string)`（`src/lib/chats/queries.ts`，SQL 片段，同时按 `id` + `user_id` 过滤）
  - `export type ChatRow = typeof chats.$inferSelect`、`export type MessageRow = typeof messages.$inferSelect`
  - `export async function requireChatAccess(chatId: string): Promise<{ chat: ChatRow; notebook: Notebook }>`（`auth-guard.ts`，未找到/非本人抛 404）
  - `export async function listChatsForNotebook(notebookId: string): Promise<ChatRow[]>`（`persistence.ts`，`orderBy(desc(updatedAt))`）
  - `export async function loadChatMessages(chatId: string): Promise<UIMessage[]>`
  - `export async function persistChatMessages(chatId: string, messages: UIMessage[], citations: Map<string, import("@/db/schema").Citation[]>, model: string): Promise<void>`
  - Server Action `createChat(notebookId: string): Promise<{ chatId: string } | { error: string }>`（`"use server"`，`requireNotebookAccess` 后 insert，默认标题 `新对话`）

`persistChatMessages` 幂等策略（spec 2.2 第 5 条 + 编码铁律 6）：`db.batch([db.delete(messages).where(eq(messages.chatId, chatId)), db.insert(messages).values(rows)])`。`rows` 由 `messages.map((m, i) => ({ id: crypto.randomUUID(), chatId, role: m.role, parts: m.parts, citations: citations.get(m.id) ?? null, model: m.role === "assistant" ? model : null, createdAt: new Date(Date.now() + i) }))`。`createdAt` 加 `i` 是为了在同毫秒内仍保持对话顺序（`loadChatMessages` 按 `createdAt` 升序读回）。`loadChatMessages` 把行映射为 `{ id: row.id, role: row.role, parts: row.parts } as UIMessage`，`parts` 为 `unknown[]`，**不**在此处强校验——校验交给路由里的 `safeValidateUIMessages`。

- [ ] **Step 1: 写失败测试 `tests/unit/chat-queries.test.ts`**

```ts
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { describe, expect, it } from "vitest";
import { chats } from "@/db/schema";
import { ownedChatWhere } from "@/lib/chats/queries";

const db = drizzle(neon("postgresql://user:pass@localhost:5432/nakama"));

describe("ownedChatWhere", () => {
  it("同时按 id 与 user_id 过滤", () => {
    const { sql, params } = db
      .select()
      .from(chats)
      .where(ownedChatWhere("chat-1", "user-1"))
      .toSQL();
    expect(sql).toContain('"chats"."id" =');
    expect(sql).toContain('"chats"."user_id" =');
    expect(params).toEqual(["chat-1", "user-1"]);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/chat-queries.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/lib/chats/queries.ts`**

镜像 `src/lib/notebooks/queries.ts` 的 `ownedNotebookWhere` 写法：`and(eq(chats.id, chatId), eq(chats.userId, userId)) ?? sql\`false\``。从 `drizzle-orm` 导入 `and` / `eq` / `sql`，从 `@/db/schema` 导入 `chats`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/chat-queries.test.ts`
Expected: PASS。

- [ ] **Step 5: 在 `src/lib/auth-guard.ts` 增加 `requireChatAccess`**

查询 `chats` 表，用 `ownedChatWhere(chatId, user.id)` 过滤，`.limit(1)`；无结果 `notFound()`。返回 `{ chat, notebook }`——`notebook` 可由 `findOwnedNotebook(user.id, chat.notebookId)` 再取一次（或 join），确保后续 `notebook.id` 可用。先 `requireUser()` 拿 `user`。导出类型 `Chat = typeof chats.$inferSelect` 可加在文件顶部，与现有 `Notebook` 并列。

- [ ] **Step 6: 实现 `src/lib/chats/persistence.ts`**

首行 `import "server-only"`。`UIMessage` 以 `import type { UIMessage } from "ai"` 引入。`persistChatMessages` 用 `getDb().batch([...])`；`crypto.randomUUID()` 是 Node 18+ 全局可用。`loadChatMessages` 的 `parts` 映射用 `as UIMessage` 断言（非 `any`），并在注释中说明“路由层用 safeValidateUIMessages 兜底校验”。

- [ ] **Step 7: 实现 `src/app/actions/chat-actions.ts` 的 `createChat`**

首行 `"use server"`。`requireNotebookAccess(notebookId)` 后 `insert(chats).values({ notebookId, userId: user.id, title: "新对话" }).returning({ id: chats.id })`，返回 `{ chatId }`。捕获异常返回 `{ error: "创建对话失败" }`。不需要 `revalidatePath`（由前端切换选中态即可；若用 URL searchParam 则 `redirect` 到 `?chat=<id>`，实现者择一并在 Task 7 对齐）。

- [ ] **Step 8: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`

```bash
git add src/lib/chats src/lib/auth-guard.ts "src/app/actions/chat-actions.ts" tests/unit/chat-queries.test.ts
git commit -m "feat(phase4): 增加聊天所有权校验与消息持久化"
```

---

### Task 6: `/api/chat` 流式端点

**Files:**
- Create: `src/app/api/chat/route.ts`
- Test: 无单测（运行时需 Gemini + DB；以 typecheck / build + Task 8 手动冒烟验证）

**Interfaces:**
- Consumes: `requireChatAccess`（Task 5）、`buildRagTools` / `RAG_SYSTEM_PROMPT`（Task 4）、`getChatModel`（Task 1）、`persistChatMessages`（Task 5）、`CitationRegistry`（Task 2）、`convertToModelMessages` / `streamText` / `stepCountIs` / `toUIMessageStreamResponse` / `safeValidateUIMessages`（`ai`）、`z`。
- Produces: `POST(request: Request): Promise<Response>`

路由行为（spec 5.B.1 / 2.4）：
1. **不写 `export const runtime`**（spec 2.3：开启 `cacheComponents` 后禁止导出 runtime，默认即 Node.js）。
2. `const body = chatRequestSchema.parse(await request.json())`，schema 为 `z.object({ chatId: z.uuid(), messages: z.array(z.unknown()) })`（`messages` 结构交给 SDK 校验）。
3. `const { chat, notebook } = await requireChatAccess(body.chatId)`——在此完成用户→chat→notebook 三级归属校验，任何模型调用前执行。
4. `const registry = new CitationRegistry()`；`const tools = buildRagTools({ notebookId: notebook.id, registry })`。
5. 把 `body.messages` 断言为 `UIMessage[]`（`as UIMessage[]`），调 `safeValidateUIMessages({ messages, tools })`：`success` 为真用其 `messages`，否则回退原始 `messages`（spec 文档建议的降级策略，避免历史消息 schema 漂移导致整轮失败）。
6. `const result = streamText({ model: getChatModel(), system: RAG_SYSTEM_PROMPT, messages: await convertToModelMessages(validatedMessages), tools, stopWhen: stepCountIs(6) })`。
7. `return result.toUIMessageStreamResponse({ originalMessages: messages, onEnd: ({ messages: updated }) => { ... persist ... } })`。
8. `onEnd` 内构造 `citationsByMessageId: Map<string, Citation[]>`：取 `updated` 中最后一条 `role === "assistant"` 的消息 id，写入 `registry.toArray()`；其余消息不写 citations。然后 `await persistChatMessages(chat.id, updated, citationsByMessageId, getServerEnv().CHAT_MODEL)`。
9. 错误处理：Zod 解析失败 / `requireChatAccess` 抛 404 → 捕获后 `return NextResponse.json({ error: ... }, { status })`；流式错误由 `toUIMessageStreamResponse` 的默认 `onError` 处理（无需额外配置）。

- [ ] **Step 1: 实现 `src/app/api/chat/route.ts`**

只导出 `POST`。`stepCountIs` 从 `ai` 导入（spec 2.4 写法；它是 `isStepCount` 的 deprecated 别名，运行时已验证存在，见 Global Constraints）。`originalMessages` 传校验/回退后的 `messages` 数组（即本轮发送给模型的完整对话）。`onEnd` 是异步也可（`toUIMessageStreamResponse` 接受返回 `PromiseLike<void>`）。不得使用 `onFinish`。

- [ ] **Step 2: 验证编译与格式**

Run: `pnpm typecheck && pnpm biome check --write .`
Expected: 零错误。重点确认无 `export const runtime`、无 `parameters` / `toolInvocations` / `maxSteps` / `toDataStreamResponse` / `onFinish` 字样。

- [ ] **Step 3: 提交**

```bash
git add src/app/api/chat/route.ts
git commit -m "feat(phase4): 增加 /api/chat 流式对话端点"
```

---

### Task 7: 三栏工作台前端（流式对话 + 引用角标 + 引用预览）

**Files:**
- Create: `src/components/chat/chat-client.tsx`、`chat-message.tsx`、`citation-badge.tsx`、`citation-preview-panel.tsx`、`chat-list.tsx`、`notebook-workbench.tsx`
- Modify: `src/app/(dashboard)/notebooks/[notebookId]/page.tsx`、`src/app/(dashboard)/layout.tsx`
- Test: 无单测（前端组件以 typecheck / build + Task 8 浏览器冒烟验证）

**Interfaces（props 固定，供相邻任务/组件对接）:**
- `<NotebookWorkbench notebookId, chats, activeChatId, messages, sources />`（Client Component）：内部持 `activeCitation: { messageId: string; index: number } | null` 状态；三栏分别渲染 `<SourcePanel>`（左）、`<ChatClient>`（中）、`<CitationPreviewPanel>`（右）。
- `<ChatClient chatId, initialMessages, onCitationClick(messageId, index) />`（Client）：`useChat({ id: chatId, transport: new DefaultChatTransport({ api: "/api/chat", body: { chatId } }), initialMessages })`；渲染 `messages.map(m => <ChatMessage message={m} onCitationClick={...} />)` + 输入表单；`status` 为 `streaming`/`submitted` 时显示停止按钮（`stop()`）与禁用发送。
- `<ChatMessage message, onCitationClick />`（Client）：`message.parts` 遍历；`part.type === "text"` 时按 `/(\[\d+\])/g` 切段，文本段用 `<Streamdown>{text}</Streamdown>` 渲染，`[n]` 段用 `lookup.get(n)` 命中则 `<CitationBadge index={n} onClick={...} />`，未命中渲染纯文本 `[n]`；其他 part 类型（如 `tool-searchKnowledgeBase`）在 Phase 4 渲染 `null`（Phase 5 再接 Generative UI 卡片，此处留 `switch` 分发点并加注释）。`lookup` 由 `buildCitationLookup(message.citations ?? [])` 构建。
- `<CitationBadge index, onClick />`：渲染 `[n]` 样式的可点击 chip。
- `<CitationPreviewPanel citations, activeIndex />`（Client）：列出每条 citation（`[index]` 徽标 + `sourceTitle` + `snippet` + `score`），`activeIndex` 命中项加高亮（`ring` / 背景色）并 `scrollIntoView`；空态文案“本回答暂无引用”。
- `<ChatList chats, activeChatId, onCreateChat />`（Client）：列出对话标题，点击切换；“新建对话”按钮触发 `createChat` action。

页面改造：
- `src/app/(dashboard)/notebooks/[notebookId]/page.tsx`：`requireNotebookAccess` 后加载 `chats`（`listChatsForNotebook`）与 `sources`；`activeChatId` 取 `searchParams.chat`（uuid 校验）否则取最新 chat 的 id；若 `chats` 为空则 `activeChatId` 为 `null`，工作台中栏显示“新建对话”引导。加载选中 chat 的 `messages`（`loadChatMessages`）作为 `initialMessages` 传给 `<NotebookWorkbench>`。保持外层 `<Suspense>` 包裹异步子组件（spec 2.3：读 session 的页面必须包 Suspense）。
- `src/app/(dashboard)/layout.tsx`：把 `<main>` 的 `max-w-5xl` 放宽到 `max-w-[1600px]`（或 `max-w-7xl`），为三栏留出横向空间；不影响列表页可读性。

- [ ] **Step 1: 实现基础展示组件 `citation-badge.tsx` 与 `citation-preview-panel.tsx`**

`citation-preview-panel.tsx` 中高亮用 `useEffect` + `ref` 调 `scrollIntoView({ behavior: "smooth", block: "center" })`；`activeIndex` 变化时触发。`score` 保留 3 位小数展示。禁止 `any`，`citations` 类型用 `Citation[]`。

- [ ] **Step 2: 实现 `chat-message.tsx`**

`import { Streamdown } from "streamdown";` 与 `import "streamdown/styles.css";`（样式已在 `globals.css` 全局引入，组件内可不重复导入；若出现样式丢失再补）。切段逻辑：`text.split(/(\[\d+\])/g)`，偶数索引为文本段、奇数索引为 `[n]` 段；`[n]` 段用 `parseCitationIndices` 或直接 `Number(segment.slice(1, -1))` 取编号。Streamdown 渲染短文本段时若产生多余 `<p>` 导致纵向堆叠，用 `inline` 容器包裹或对文本段用 `Streamdown` 的行内模式——实现者以不破坏阅读为准，优先保证 `[n]` 徽标与文字同行。

- [ ] **Step 3: 实现 `chat-client.tsx`**

`useChat` 从 `@ai-sdk/react` 导入，`DefaultChatTransport` 从 `ai` 导入。`transport` 用 `useMemo` 或模块外常量构造（`body: { chatId }` 随 chatId 变化，故在组件内按 chatId 构造或用函数式 `body: () => ({ chatId })`——`DefaultChatTransport` 支持 `body` 为函数，见 transport 文档）。输入框 `onSubmit` 调 `sendMessage({ text: input })` 后清空。`status` 不是 `ready` 时禁用输入。

- [ ] **Step 4: 实现 `chat-list.tsx` 与 `notebook-workbench.tsx`**

`notebook-workbench.tsx` 是三栏容器：`grid grid-cols-1 lg:grid-cols-[320px_1fr_360px] gap-4`（响应式：窄屏单列）。左栏 `<SourcePanel notebookId sources />`，中栏 `<ChatClient />` + 顶部 `<ChatList />`，右栏 `<CitationPreviewPanel />`。`activeCitation` 状态在 workbench 层，`ChatClient` 通过 `onCitationClick(messageId, index)` 回传；右栏展示“当前激活消息”的 citations——即 `messages` 中 `id === activeCitation.messageId` 的那条的 `citations`，并把 `activeCitation.index` 传给面板高亮。若 `activeCitation` 为 null，默认展示最后一条 assistant 消息的 citations。

- [ ] **Step 5: 改造 notebook 详情页与 dashboard 布局**

按上述“页面改造”实现。`searchParams` 为 `Promise<{ chat?: string }>`，需 `await` 后用 `z.uuid().catch(undefined).safeParse` 校验 `chat`。`chats` 为空时不调用 `loadChatMessages`，传 `initialMessages={[]}`。

- [ ] **Step 6: 验证编译、类型与构建**

Run: `pnpm typecheck && pnpm biome check --write . && pnpm build`
Expected: 全部通过。重点确认无 `any`、无 `export const runtime`、`@ai-sdk/react` 与 `streamdown` 正确解析、三栏在构建期无类型错误。

- [ ] **Step 7: 提交**

```bash
git add src/components/chat "src/app/(dashboard)/notebooks/[notebookId]/page.tsx" "src/app/(dashboard)/layout.tsx"
git commit -m "feat(phase4): 增加三栏工作台、流式对话与引用预览面板"
```

---

### Task 8: 全量验证与端到端联调收尾

**Files:** 无新建（仅可能的 fixup）。

- [ ] **Step 1: 全量命令通过**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write . && pnpm build`
Expected: 全部通过。`tests/integration/retrieval.test.ts` 在无 `TEST_DATABASE_URL` 时 skip，不报错。

- [ ] **Step 2: 代码审查自查清单**

逐项确认（不符则在本 Task 修复后重新跑 Step 1）：
1. `/api/chat` 无 `export const runtime`，无 `parameters` / `toolInvocations` / `maxSteps` / `toDataStreamResponse` / `onFinish`。
2. 所有 `documentChunks` 检索都带 `eq(documentChunks.notebookId, notebookId)`，且 `notebookId` 来自服务端 `requireChatAccess`，工具不接受客户端 `notebookId`。
3. `persistChatMessages` 用“先删后 `db.batch` 批插”，无 `db.transaction()` 回调。
4. `messages.citations` 只写 assistant 消息的 `registry.toArray()` 快照；前端 `[n]` 仅在 `buildCitationLookup` 命中时渲染徽标。
5. 无 `any`；`/api/chat` body 与工具入参经 Zod；模型 ID 只从 `env.ts` 读。
6. `globals.css` 含 `@import "streamdown/styles.css"` 与正确的 `@source` 路径。

- [ ] **Step 3（具备数据库、Gemini 密钥、已摄入 READY 知识源时）：浏览器端到端冒烟**

```bash
# 终端 1
pnpm dev
# 终端 2（若需新摄入知识源）
pnpm inngest:dev
```

打开 `/notebooks/<id>`：
1. 中栏输入一个知识库覆盖的问题 → 回答流式输出，text part 经 Streamdown 渲染，命中的 `[n]` 渲染为可点击徽标。
2. 点击某个 `[n]` → 右栏引用面板滚动并高亮对应 chunk 原文，显示 `sourceTitle` / `snippet` / `score`。
3. 提问知识库未覆盖的内容 → 模型回答“知识库中未找到相关内容”，右栏空态，不出现编造的 `[n]` 徽标。
4. 刷新页面 → 历史消息从 DB 加载并正确回显（含 citations）。
5. 把 `GEMINI_API_KEY` 置空再提问 → 前端显示错误态，不白屏。

> 免费额度可能返回 429，属预期；本步为可选手动验证，无密钥/无 DB 时跳过，不阻塞 Task 验收。

- [ ] **Step 4: 提交 fixup（若有）**

```bash
git add -A
git commit -m "chore(phase4): 全量验证与联调收尾"
```

---

## Phase 4 完成标准

- `pnpm test`：新增 `citations` / `retrieval`（SQL 断言）/ `chat-queries` 单测全部通过；`tests/integration/retrieval.test.ts` 在有 `TEST_DATABASE_URL` 时通过、无则 skip；既有测试不回归。
- `pnpm typecheck` 零错误；`pnpm biome check --write .` 零报错；`pnpm build` 成功。
- 代码审查确认：`/api/chat` 先 `requireChatAccess` 再调模型；检索查询必带 `notebookId` 过滤；`notebookId` 不来自客户端；`onEnd` 持久化用先删后批插且只给 assistant 写 citations；前端 `[n]` 未命中不渲染徽标。
- 三栏工作台在浏览器中可完成“提问 → 流式回答 → 点击引用 → 右栏高亮原文”的闭环（具备密钥与 DB 时）。
