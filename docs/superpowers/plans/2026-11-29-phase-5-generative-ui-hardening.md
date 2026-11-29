# Phase 5 实施计划：Generative UI、限流与收尾加固

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付 `presentComparisonTable` / `presentKeyTakeaways` 两个生成式 UI 工具与四状态卡片渲染，接入 Upstash 滑动窗口限流（本地内存降级），补全 SSRF 用例与对话错误态/空态，并以 `test` / `typecheck` / `biome` / `build` 全绿收尾。

**Architecture:** 生成式工具的 `inputSchema` 与纯函数渲染辅助放在客户端安全的 `src/lib/ai/generative-tools.ts`（只依赖 `ai` 与 `zod`），服务端 `buildChatTools` 用对象展开把两个 present 工具与 `searchKnowledgeBase` 合并进同一个 `ToolSet`；前端 `normalizeGenerativePart` 把静态 `tool-*` part 与被 SDK 归一化后的 `dynamic-tool` part 统一成带 zod 校验的视图对象，两个 Client Component 按 `input-streaming` / `input-available` / `output-available` / `output-error` 四态渲染。限流由 `src/lib/rate-limit.ts` 统一提供：有 `UPSTASH_REDIS_REST_URL/TOKEN` 时用 `@upstash/ratelimit` 滑动窗口，否则降级为进程内 `MemorySlidingWindow`；三个入口（`/api/chat`、`/api/upload`、`createSource`）按“用户 id + 分类前缀”独立计数。

**Tech Stack:** Next.js 16.4.6 / React 19.3.1 / TypeScript 7.0.2 / Biome 2.6.9 / Vitest 5.1.2 / Zod 4.6.7 / ai 7.0.184 / @ai-sdk/react 4.0.189 / @upstash/ratelimit 2.2.3 / @upstash/redis 1.41.1

**Spec:** `/Users/wangty/Workspace/nakama/PROJECT_SPEC.md`（Phase 5 与 2.2/2.4/5.C/5.D 节）

## Global Constraints

- 依赖版本固定，不得降级：新增 `@upstash/ratelimit@2.2.3`、`@upstash/redis@1.41.1`；其余保持 Phase 4 基线。不安装 `react-markdown`、不引入 React 测试库。
- **AI SDK 7 写法（spec 2.4，强制）**：工具用 `tool({ description, inputSchema: z.object(...), execute })`；消息只用 `UIMessage.parts`；part 状态只有 `input-streaming` / `input-available` / `output-available` / `output-error`。禁止 `any`、禁止 `toolInvocations` / `parameters` / `maxSteps`。
- **Next 16 约束（spec 2.3，强制）**：`/api/chat`、`/api/upload` 不写 `export const runtime`；`params` / `searchParams` 一律 `await`；限流与鉴权都在 Route Handler / Server Action / DAL 内完成，`proxy.ts` 不改动。
- **数据隔离（spec 5.D.1）**：`/api/chat` 限流键必须取 `requireChatAccess` 返回的 `chat.userId`，`createSource` 取 `requireNotebookAccess` 返回的 `notebook.userId`；不得接受客户端传入的用户或租户标识。
- **限流参数（spec 5.D.4）**：`/api/chat` 20 次/分钟/用户；`/api/upload` 与创建 source 10 次/分钟/用户。Upstash 滑动窗口；`UPSTASH_REDIS_REST_URL/TOKEN` 任一缺失时降级为内存桶（仅本地有效）。
- **配置只从 `src/lib/env.ts` 读取**，禁止散落 `process.env`。`UPSTASH_*` 已存在于 `serverEnvSchema` 与 `.env.example`，本阶段不新增环境变量（`tests/unit/env.test.ts` 的键一致断言不得被破坏）。
- 生成式 UI 的 schema 与工具定义必须客户端安全（不加 `"server-only"`），因为客户端需要 `InferUITools` 推导 part 类型；服务端专属逻辑仍留在 `src/lib/ai/tools.ts`。
- 禁止 `any`：工具入参、part 输入输出一律 zod 解析；组件 props 用 `InferUITools` / `Extract<...>` 推导，不手写重复类型。
- 每个 Task 结束必须通过：`pnpm test`、`pnpm typecheck`、`pnpm biome check --write .`；Task 6 追加 `pnpm build`。
- 每个 Task 单独提交，提交信息用 `feat(phase5): ...` / `test(phase5): ...`。

## Review Focus

- **模型给出的表格行列数不匹配或列数越界**：`columns` 为 1 或 5 列、某行单元格数与表头不一致时，卡片会错位或渲染出空列。→ Task 3 的 schema 单测（列数 2–4、每行长度必须等于表头长度、行数上限 20）。
- **历史消息里的工具 part 被归一化为 `dynamic-tool`**：刷新后由服务端持久化再下发的 part 可能不是 `tool-presentComparisonTable`，若只匹配静态类型，卡片会静默消失。→ Task 4 的 `normalizeGenerativePart` 单测覆盖静态与 `dynamic-tool` 两种形态。
- **`input-streaming` 阶段字段缺失导致崩溃**：流式早期只有 `{ title }`，直接读 `columns.length` 会抛错白屏。→ Task 4 的 partial 解析单测 + 卡片在 streaming/available 状态下对缺失字段用占位符渲染。
- **`output-error` 必须降级为纯文本**：工具执行失败或输出不符合 schema 时不能渲染空卡片。→ Task 4 的 normalizer 单测（`output-error` 与非法输入都返回带 `errorText` 的视图）+ 组件渲染纯文本提示。
- **限流键未按用户隔离 / 触发 429 后前端静默失败**：全局桶会让一个用户耗尽所有配额；429 若无人提示，用户会以为对话卡死。→ Task 1 的“不同 identifier 互不影响”单测 + Task 5 的 `describeChatError` 429 文案与错误横幅。
- **模型在未检索的情况下编造对比内容**：present 工具可能被模型用于生成无依据的表格。→ Task 3 的 `RAG_SYSTEM_PROMPT` 断言（必须点名两个工具并写明“不得编造”）。

---

## File Structure

**新建：**

| 文件 | 职责 |
| --- | --- |
| `src/lib/rate-limit.ts` | `RATE_LIMITS` 常量、`MemorySlidingWindow`（可注入时钟）、`enforceRateLimit`（Upstash / 内存降级）、`rateLimitHeaders`、`RateLimitExceededError` |
| `src/lib/ai/generative-tools.ts` | 两个 present 工具的 zod schema、`tool()` 定义、`generativeTools`、`GenerativeUITools` 类型、`comparisonTableToMarkdown` / `keyTakeawaysToMarkdown` 纯函数（客户端安全） |
| `src/lib/ai/prompts.ts` | `RAG_SYSTEM_PROMPT`（从 `tools.ts` 移出，客户端安全，便于单测断言） |
| `src/lib/ai/generative/part-utils.ts` | `GenerativePartView` 类型与 `normalizeGenerativePart`（静态 / dynamic-tool 统一、四态与 schema 校验） |
| `src/lib/ai/chat-error.ts` | `describeChatError(error: Error): string`（429 / 鉴权 / 兜底文案） |
| `src/components/chat/generative/generative-part.tsx` | part 分发器，`normalizeGenerativePart` 结果为 null 时渲染 null |
| `src/components/chat/generative/comparison-table-card.tsx` | 对比表格四状态卡片 + 复制 Markdown |
| `src/components/chat/generative/key-takeaways-card.tsx` | 要点卡片四状态渲染 + 复制要点 |
| `tests/unit/rate-limit.test.ts` | 内存滑动窗口、错误类型、响应头单测 |
| `tests/unit/generative-tools.test.ts` | schema 边界、Markdown 转换、系统提示词断言 |
| `tests/unit/generative-part.test.ts` | part 归一化与四态单测 |
| `tests/unit/chat-error.test.ts` | 错误文案单测 |

**修改：** `package.json`、`pnpm-lock.yaml`、`src/lib/ai/tools.ts`、`src/lib/ai/citations.ts`、`src/app/api/chat/route.ts`、`src/app/api/upload/route.ts`、`src/app/actions/source-actions.ts`、`src/components/chat/chat-message.tsx`、`src/components/chat/chat-client.tsx`、`src/components/chat/notebook-workbench.tsx`、`src/app/(dashboard)/notebooks/[notebookId]/page.tsx`、`tests/unit/url-guard.test.ts`。

---

### Task 1: 限流模块与内存降级

**Files:**
- Create: `src/lib/rate-limit.ts`、`tests/unit/rate-limit.test.ts`
- Modify: `package.json`、`pnpm-lock.yaml`

**Interfaces:**
- Consumes: `getServerEnv()`（`src/lib/env.ts`）。
- Produces:
  - `RATE_LIMITS: { chat: { limit: 20; windowMs: 60_000; prefix: "nakama:rl:chat" }, upload: { limit: 10; windowMs: 60_000; prefix: "nakama:rl:upload" }, sourceCreate: { limit: 10; windowMs: 60_000; prefix: "nakama:rl:source" } }`
  - `type RateLimitKind = keyof typeof RATE_LIMITS`
  - `type RateLimitResult = { success: boolean; limit: number; remaining: number; reset: number }`（`reset` 为 epoch 毫秒）
  - `class MemorySlidingWindow { constructor(limit: number, windowMs: number, now?: () => number); check(identifier: string): RateLimitResult }`
  - `class RateLimitExceededError extends Error { readonly result: RateLimitResult }`，`message` 固定为 `"请求过于频繁，请稍后再试"`
  - `enforceRateLimit(kind: RateLimitKind, identifier: string): Promise<RateLimitResult>`
  - `rateLimitHeaders(result: RateLimitResult): Record<string, string>`

- [ ] **Step 1: 写失败的测试**

`tests/unit/rate-limit.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  MemorySlidingWindow,
  RateLimitExceededError,
  rateLimitHeaders,
} from "@/lib/rate-limit";

describe("MemorySlidingWindow", () => {
  it("允许 limit 次，第 limit+1 次拒绝", () => {
    const now = 1_000;
    const w = new MemorySlidingWindow(2, 60_000, () => now);
    expect(w.check("u1").success).toBe(true);
    expect(w.check("u1").success).toBe(true);
    const denied = w.check("u1");
    expect(denied.success).toBe(false);
    expect(denied.remaining).toBe(0);
  });

  it("窗口滑过后恢复配额", () => {
    let now = 0;
    const w = new MemorySlidingWindow(1, 60_000, () => now);
    expect(w.check("u1").success).toBe(true);
    expect(w.check("u1").success).toBe(false);
    now = 60_001;
    expect(w.check("u1").success).toBe(true);
  });

  it("不同 identifier 互不影响", () => {
    const w = new MemorySlidingWindow(1, 60_000, () => 0);
    expect(w.check("u1").success).toBe(true);
    expect(w.check("u2").success).toBe(true);
    expect(w.check("u1").success).toBe(false);
  });

  it("remaining 递减且 reset 指向窗口尾部", () => {
    const w = new MemorySlidingWindow(3, 60_000, () => 0);
    expect(w.check("u1")).toEqual({
      success: true,
      limit: 3,
      remaining: 2,
      reset: 60_000,
    });
  });
});

describe("RateLimitExceededError", () => {
  it("携带结果并使用固定中文提示", () => {
    const result = { success: false, limit: 1, remaining: 0, reset: 5_000 };
    const error = new RateLimitExceededError(result);
    expect(error.message).toBe("请求过于频繁，请稍后再试");
    expect(error.result).toBe(result);
  });
});

describe("rateLimitHeaders", () => {
  it("输出 Retry-After 与配额头", () => {
    const headers = rateLimitHeaders({
      success: false,
      limit: 20,
      remaining: 0,
      reset: Date.now() + 2_000,
    });
    expect(headers["Retry-After"]).toBe("2");
    expect(headers["X-RateLimit-Limit"]).toBe("20");
    expect(headers["X-RateLimit-Remaining"]).toBe("0");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/rate-limit.test.ts`
Expected: FAIL，报 `Failed to resolve import "@/lib/rate-limit"`。

- [ ] **Step 3: 安装依赖**

```bash
pnpm add @upstash/ratelimit@2.2.3 @upstash/redis@1.41.1
```

- [ ] **Step 4: 实现 `src/lib/rate-limit.ts`**

按 Interfaces 中的签名实现。关键约定：

- `MemorySlidingWindow.check` 先剔除 `timestamp <= now - windowMs` 的记录，再判断 `hits.length >= limit`；放行时 `reset = now + windowMs`，拒绝时 `reset = hits[0] + windowMs`（`hits` 保持升序）。
- 模块内维护 `const memory = new Map<RateLimitKind, MemorySlidingWindow>()` 与惰性 `let upstash: Map<RateLimitKind, Ratelimit> | undefined`；`getMemory(kind)` 按 `RATE_LIMITS[kind]` 构造。
- `getUpstash(kind)`：读 `getServerEnv()`，`UPSTASH_REDIS_REST_URL` 与 `UPSTASH_REDIS_REST_TOKEN` 任一为空返回 `null`；否则 `new Ratelimit({ redis: new Redis({ url, token }), limiter: Ratelimit.slidingWindow(limit, "60 s"), prefix })` 并缓存。
- `enforceRateLimit`：有 Upstash 用 `limiter.limit(identifier)` 并把 `{ success, limit, remaining, reset }` 原样返回；否则 `getMemory(kind).check(identifier)`。
- `rateLimitHeaders`：`Retry-After` 为 `Math.max(0, Math.ceil((result.reset - Date.now()) / 1000))` 的字符串，另加 `X-RateLimit-Limit` / `X-RateLimit-Remaining`。

- [ ] **Step 5: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/rate-limit.test.ts`
Expected: PASS（4 + 1 + 1 条）。

- [ ] **Step 6: 全量校验并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`

```bash
git add package.json pnpm-lock.yaml src/lib/rate-limit.ts tests/unit/rate-limit.test.ts
git commit -m "feat(phase5): 增加限流模块与内存降级"
```

---

### Task 2: 为对话、上传与创建知识源接入限流

**Files:**
- Modify: `src/app/api/chat/route.ts`、`src/app/api/upload/route.ts`、`src/app/actions/source-actions.ts`

**Interfaces:**
- Consumes: Task 1 的 `enforceRateLimit`、`rateLimitHeaders`、`RateLimitExceededError`。
- Produces: 三个入口在超限时分别返回 HTTP 429 / `{ error }`，不改变既有成功路径的返回结构。

- [ ] **Step 1: `/api/chat` 在鉴权后、模型调用前限流**

在 `requireChatAccess` 之后、创建 `CitationRegistry` 之前插入：

```ts
const rate = await enforceRateLimit("chat", chat.userId);
if (!rate.success) {
  return NextResponse.json(
    { error: "请求过于频繁，请稍后再试" },
    { status: 429, headers: rateLimitHeaders(rate) },
  );
}
```

限流键只用服务端解析出的 `chat.userId`。

- [ ] **Step 2: `/api/upload` 在 `onBeforeGenerateToken` 内限流**

在 `getSessionUser()` 判空之后、解析 `clientPayload` 之前插入：

```ts
const rate = await enforceRateLimit("upload", user.id);
if (!rate.success) throw new RateLimitExceededError(rate);
```

外层 `catch` 前置一个分支（在现有 400 分支之前）：

```ts
if (error instanceof RateLimitExceededError) {
  return NextResponse.json(
    { error: error.message },
    { status: 429, headers: rateLimitHeaders(error.result) },
  );
}
```

- [ ] **Step 3: `createSource` 在 `requireNotebookAccess` 之后限流**

```ts
const rate = await enforceRateLimit("sourceCreate", notebook.userId);
if (!rate.success) return { error: "请求过于频繁，请稍后再试" };
```

注意保持位置在 storageKey 校验与插入之前，避免超限请求占用去重哈希逻辑。

- [ ] **Step 4: 校验并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: 全部通过（限流逻辑本身已由 Task 1 单测覆盖；本任务验证类型与既有测试不回归）。

```bash
git add src/app/api/chat/route.ts src/app/api/upload/route.ts src/app/actions/source-actions.ts
git commit -m "feat(phase5): 为对话、上传与创建知识源接入限流"
```

---

### Task 3: 生成式工具定义与系统提示词

**Files:**
- Create: `src/lib/ai/generative-tools.ts`、`src/lib/ai/prompts.ts`、`tests/unit/generative-tools.test.ts`
- Modify: `src/lib/ai/tools.ts`、`src/lib/ai/citations.ts`

**Interfaces:**
- Consumes: `tool`（`ai`）、`z`（`zod`）、`Citation`（`src/db/schema.ts`）。
- Produces:
  - `comparisonTableInputSchema` / `type ComparisonTableInput`：`{ title: string; columns: string[]; rows: string[][]; highlight?: string }`
  - `keyTakeawaysInputSchema` / `type KeyTakeawaysInput`：`{ title: string; takeaways: string[] }`
  - `presentComparisonTable`、`presentKeyTakeaways`（`tool({ description, inputSchema, execute: async (input) => input })`）
  - `generativeTools = { presentComparisonTable, presentKeyTakeaways }`
  - `type GenerativeUITools = InferUITools<typeof generativeTools>`
  - `comparisonTableToMarkdown(input: ComparisonTableInput): string`、`keyTakeawaysToMarkdown(input: KeyTakeawaysInput): string`
  - `buildChatTools({ notebookId, registry }): { searchKnowledgeBase; presentComparisonTable; presentKeyTakeaways }`（由 `buildRagTools` 更名）
  - `type ChatTools = ReturnType<typeof buildChatTools>`
  - `ChatMessage = UIMessage<unknown, UIDataTypes, GenerativeUITools> & { citations?: Citation[] }`

- [ ] **Step 1: 写失败的测试**

`tests/unit/generative-tools.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  comparisonTableInputSchema,
  comparisonTableToMarkdown,
  keyTakeawaysInputSchema,
  keyTakeawaysToMarkdown,
} from "@/lib/ai/generative-tools";
import { RAG_SYSTEM_PROMPT } from "@/lib/ai/prompts";

describe("comparisonTableInputSchema", () => {
  it("接受 2–4 列且每行长度一致的表格", () => {
    const parsed = comparisonTableInputSchema.safeParse({
      title: "方案对比",
      columns: ["A", "B"],
      rows: [["1", "2"]],
      highlight: "1",
    });
    expect(parsed.success).toBe(true);
  });

  it("拒绝 1 列或 5 列", () => {
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t", columns: ["A"], rows: [["1"]],
      }).success,
    ).toBe(false);
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t", columns: ["A", "B", "C", "D", "E"],
        rows: [["1", "2", "3", "4", "5"]],
      }).success,
    ).toBe(false);
  });

  it("拒绝行长与表头不一致", () => {
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t", columns: ["A", "B"], rows: [["1", "2", "3"]],
      }).success,
    ).toBe(false);
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t", columns: ["A", "B"], rows: [["1"]],
      }).success,
    ).toBe(false);
  });

  it("拒绝超过 20 行", () => {
    const rows = Array.from({ length: 21 }, () => ["1", "2"]);
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t", columns: ["A", "B"], rows,
      }).success,
    ).toBe(false);
  });
});

describe("keyTakeawaysInputSchema", () => {
  it("接受 3–7 条要点", () => {
    expect(
      keyTakeawaysInputSchema.safeParse({
        title: "要点", takeaways: ["a", "b", "c"],
      }).success,
    ).toBe(true);
  });

  it("拒绝 2 条或 8 条", () => {
    expect(
      keyTakeawaysInputSchema.safeParse({ title: "t", takeaways: ["a", "b"] })
        .success,
    ).toBe(false);
    expect(
      keyTakeawaysInputSchema.safeParse({
        title: "t", takeaways: ["a", "b", "c", "d", "e", "f", "g", "h"],
      }).success,
    ).toBe(false);
  });
});

describe("Markdown 转换", () => {
  it("对比表格转换为管道表格", () => {
    expect(
      comparisonTableToMarkdown({
        title: "对比", columns: ["A", "B"], rows: [["1", "2"]],
      }),
    ).toBe("| A | B |\n| --- | --- |\n| 1 | 2 |");
  });

  it("要点转换为无序列表", () => {
    expect(
      keyTakeawaysToMarkdown({ title: "要点", takeaways: ["a", "b", "c"] }),
    ).toBe("- a\n- b\n- c");
  });
});

describe("RAG_SYSTEM_PROMPT", () => {
  it("点名两个生成式工具并禁止编造", () => {
    expect(RAG_SYSTEM_PROMPT).toContain("presentComparisonTable");
    expect(RAG_SYSTEM_PROMPT).toContain("presentKeyTakeaways");
    expect(RAG_SYSTEM_PROMPT).toContain("不得编造");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/generative-tools.test.ts`
Expected: FAIL，报找不到 `@/lib/ai/generative-tools`。

- [ ] **Step 3: 实现 `src/lib/ai/generative-tools.ts`**

按 Interfaces 实现，约束如下：

- `comparisonRowSchema = z.array(z.string().min(1).max(200)).min(2).max(4)`。
- `comparisonTableInputSchema = z.object({ title: z.string().min(1).max(120), columns: z.array(z.string().min(1).max(60)).min(2).max(4), rows: z.array(comparisonRowSchema).min(1).max(20), highlight: z.string().min(1).max(200).optional() }).superRefine(...)`，`superRefine` 对每个 `row` 断言 `row.length === columns.length`，否则 `ctx.addIssue({ code: "custom", message: \`第 ${i + 1} 行应为 ${columns.length} 列\`, path: ["rows", i] })`。
- `keyTakeawaysInputSchema = z.object({ title: z.string().min(1).max(120), takeaways: z.array(z.string().min(1).max(500)).min(3).max(7) })`。
- 工具 `description` 必须写明“只能使用 searchKnowledgeBase 返回的片段，不得编造”；`execute` 直接返回 `input`（让 `output-available` 有稳定输出）。
- `comparisonTableToMarkdown`：首行 `| ${columns.join(" | ")} |`，第二行 `| ${columns.map(() => "---").join(" | ")} |`，之后每行 `| ${row.join(" | ")} |`，用 `\n` 连接。
- `keyTakeawaysToMarkdown`：`takeaways.map((t) => \`- ${t}\`).join("\n")`。
- 文件不加 `"use server"` / `"server-only"`；`export type GenerativeUITools = InferUITools<typeof generativeTools>`。

- [ ] **Step 4: 新建 `src/lib/ai/prompts.ts` 并迁移系统提示词**

内容为 Phase 4 的 `RAG_SYSTEM_PROMPT` 原文，追加一段：

```text
需要横向对比 2–4 个对象时调用 presentComparisonTable；需要 3–7 条要点时调用 presentKeyTakeaways。
卡片内容只能来自 searchKnowledgeBase 的片段，不得编造。
```

- [ ] **Step 5: 修改 `src/lib/ai/tools.ts`**

- 删除原 `RAG_SYSTEM_PROMPT` 定义，改为 `export { RAG_SYSTEM_PROMPT } from "./prompts";`。
- 将 `buildRagTools` 更名为 `buildChatTools`，返回 `{ ...generativeTools, searchKnowledgeBase }`；`export type ChatTools = ReturnType<typeof buildChatTools>`（删除 `RagTools`）。
- 保留 `searchKnowledgeBase` 内部逻辑（`requireNotebookAccess` → 检索 → `registry.register`）不变。

- [ ] **Step 6: 修改 `src/lib/ai/citations.ts` 的消息类型**

```ts
import type { UIDataTypes, UIMessage } from "ai";
import type { Citation } from "@/db/schema";
import type { GenerativeUITools } from "./generative-tools";

export type ChatMessage = UIMessage<unknown, UIDataTypes, GenerativeUITools> & {
  citations?: Citation[];
};
```

- [ ] **Step 7: 更新 `/api/chat` 的引用**

`buildRagTools` → `buildChatTools`（导入与调用各一处）；`safeValidateUIMessages<ChatMessage>` 与 `persistChatMessages` 签名不变。

- [ ] **Step 8: 运行测试与类型检查**

Run: `pnpm vitest run tests/unit/generative-tools.test.ts && pnpm test && pnpm typecheck`
Expected: PASS；`pnpm typecheck` 无 `buildRagTools` 残留引用。

- [ ] **Step 9: 格式化并提交**

```bash
pnpm biome check --write .
git add src/lib/ai/generative-tools.ts src/lib/ai/prompts.ts src/lib/ai/tools.ts src/lib/ai/citations.ts src/app/api/chat/route.ts tests/unit/generative-tools.test.ts
git commit -m "feat(phase5): 增加对比表格与要点卡片工具"
```

---

### Task 4: 生成式卡片的四状态渲染

**Files:**
- Create: `src/lib/ai/generative/part-utils.ts`、`src/components/chat/generative/generative-part.tsx`、`src/components/chat/generative/comparison-table-card.tsx`、`src/components/chat/generative/key-takeaways-card.tsx`、`tests/unit/generative-part.test.ts`
- Modify: `src/components/chat/chat-message.tsx`

**Interfaces:**
- Consumes: Task 3 的 `comparisonTableInputSchema`、`keyTakeawaysInputSchema`、`ComparisonTableInput`、`KeyTakeawaysInput`、`comparisonTableToMarkdown`、`keyTakeawaysToMarkdown`；`ChatMessage`。
- Produces:
  - `type GenerativePartView = { kind: "comparison"; state: "input-streaming"; partial: Partial<ComparisonTableInput> } | { kind: "comparison"; state: "input-available" | "output-available"; input: ComparisonTableInput } | { kind: "comparison"; state: "output-error"; errorText: string } | { kind: "takeaways"; state: "input-streaming"; partial: Partial<KeyTakeawaysInput> } | { kind: "takeaways"; state: "input-available" | "output-available"; input: KeyTakeawaysInput } | { kind: "takeaways"; state: "output-error"; errorText: string }`
  - `normalizeGenerativePart(part: unknown): GenerativePartView | null`
  - `GenerativeUIPart({ part }: { part: ChatMessage["parts"][number] }): JSX.Element | null`

- [ ] **Step 1: 写失败的测试**

`tests/unit/generative-part.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { normalizeGenerativePart } from "@/lib/ai/generative/part-utils";

const validTable = { title: "T", columns: ["A", "B"], rows: [["1", "2"]] };

describe("normalizeGenerativePart", () => {
  it("识别静态 tool part 的 output-available", () => {
    const view = normalizeGenerativePart({
      type: "tool-presentComparisonTable",
      state: "output-available",
      input: validTable,
      output: validTable,
    });
    expect(view).toMatchObject({ kind: "comparison", state: "output-available" });
  });

  it("识别被归一化的 dynamic-tool", () => {
    const view = normalizeGenerativePart({
      type: "dynamic-tool",
      toolName: "presentKeyTakeaways",
      state: "output-available",
      input: { title: "T", takeaways: ["a", "b", "c"] },
    });
    expect(view?.kind).toBe("takeaways");
  });

  it("input-streaming 保留部分字段", () => {
    const view = normalizeGenerativePart({
      type: "tool-presentComparisonTable",
      state: "input-streaming",
      input: { title: "T" },
    });
    expect(view).toMatchObject({ kind: "comparison", state: "input-streaming" });
    if (view?.state === "input-streaming") {
      expect(view.partial.title).toBe("T");
    }
  });

  it("output-error 保留错误文本", () => {
    const view = normalizeGenerativePart({
      type: "tool-presentKeyTakeaways",
      state: "output-error",
      errorText: "模型中断",
    });
    expect(view).toMatchObject({ state: "output-error", errorText: "模型中断" });
  });

  it("非法输出降级为 output-error", () => {
    const view = normalizeGenerativePart({
      type: "tool-presentComparisonTable",
      state: "output-available",
      input: { title: "T", columns: ["A"], rows: [["1"]] },
    });
    expect(view?.state).toBe("output-error");
  });

  it("无关 part 返回 null", () => {
    expect(normalizeGenerativePart({ type: "text", text: "hi" })).toBeNull();
    expect(
      normalizeGenerativePart({ type: "dynamic-tool", toolName: "searchKnowledgeBase" }),
    ).toBeNull();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/generative-part.test.ts`
Expected: FAIL，报找不到 `@/lib/ai/generative/part-utils`。

- [ ] **Step 3: 实现 `src/lib/ai/generative/part-utils.ts`**

要点：

- 从 `part.type` 判定 kind：`tool-presentComparisonTable` / `tool-presentKeyTakeaways`，或在 `type === "dynamic-tool"` 时按 `toolName` 判定；其余返回 `null`。
- `state === "input-streaming"`：`input` 为对象时返回 `partial`（浅拷贝），否则 `{}`。
- `state === "input-available"` / `"output-available"`：`output-available` 优先取 `part.output`，缺失时回退 `part.input`；用对应 zod schema `safeParse`，失败返回 `{ kind, state: "output-error", errorText: "卡片数据无效" }`。
- `state === "output-error"`：`errorText` 取非空字符串，否则 `"卡片生成失败"`。
- 其他状态（如 `approval-*`）返回 `null`。

- [ ] **Step 4: 实现两个卡片组件**

`src/components/chat/generative/comparison-table-card.tsx`（`"use client"`）：

- Props：`{ view: Extract<GenerativePartView, { kind: "comparison" }> }`。
- `input-streaming`：渲染标题占位条 + 3 行 `animate-pulse` 骨架（`aria-hidden`）。
- `input-available`：渲染带边框的 `<table>`，表头取 `view.partial.columns ?? []`，行取 `view.partial.rows ?? []`；缺失单元格渲染 `…`，每列用 `transition-opacity` 逐列出现。
- `output-available`：完整表格；`view.input.highlight` 与某行 `row[0]` 相等时给该行加 `ring-1 ring-primary`；右上角 `复制表格` 按钮，用 `comparisonTableToMarkdown` + `navigator.clipboard.writeText`，点击后 1.5s 内文案变 `已复制`（`useState`）。
- `output-error`：`<p className="text-xs text-destructive">卡片不可用：{view.errorText}</p>`。

`src/components/chat/generative/key-takeaways-card.tsx`（`"use client"`）：

- Props：`{ view: Extract<GenerativePartView, { kind: "takeaways" }> }`。
- 四态同上：streaming 三行骨架；available 用 `<ol>` 渲染已有 `takeaways`（缺失项 `…`）；output-available 渲染有序列表 + `复制要点` 按钮（`keyTakeawaysToMarkdown`）；error 纯文本。

- [ ] **Step 5: 实现分发器并接入消息渲染**

`src/components/chat/generative/generative-part.tsx`（`"use client"`）：调用 `normalizeGenerativePart(part)`，`null` 返回 `null`，`comparison` 渲染 `ComparisonTableCard`，`takeaways` 渲染 `KeyTakeawaysCard`。

修改 `src/components/chat/chat-message.tsx`：

- 保留 text 分支现状（Streamdown + 引用徽标）。
- `message.parts` 的 `default` 分支改为 `return <GenerativeUIPart key={i} part={part} />;`，删除“Phase 4 暂渲染 null”的注释。
- 移除对 `part` 的 `Record<string, unknown>` 强转（改用 `part.type` / `part.text` 的联合类型收窄），保持 Biome 无 `any`。

- [ ] **Step 6: 运行测试与全量校验**

Run: `pnpm vitest run tests/unit/generative-part.test.ts && pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: PASS；`pnpm typecheck` 证明 `ChatMessage["parts"]` 的工具 part 能收窄到 `GenerativeUIPart` 的 props。

- [ ] **Step 7: 提交**

```bash
git add src/lib/ai/generative/part-utils.ts src/components/chat/generative src/components/chat/chat-message.tsx tests/unit/generative-part.test.ts
git commit -m "feat(phase5): 增加生成式卡片四状态渲染"
```

---

### Task 5: 对话错误态与空态

**Files:**
- Create: `src/lib/ai/chat-error.ts`、`tests/unit/chat-error.test.ts`
- Modify: `src/components/chat/chat-client.tsx`、`src/components/chat/notebook-workbench.tsx`、`src/app/(dashboard)/notebooks/[notebookId]/page.tsx`

**Interfaces:**
- Consumes: `useChat` 的 `status` / `messages` / `sendMessage` / `stop` / `regenerate`。
- Produces:
  - `describeChatError(error: Error): string`
  - `ChatClient` 新增 `hasReadySource: boolean` prop；`NotebookWorkbench` 透传同名 prop；页面以 `sourceRows.some((s) => s.status === "READY")` 计算。

- [ ] **Step 1: 写失败的测试**

`tests/unit/chat-error.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { describeChatError } from "@/lib/ai/chat-error";

describe("describeChatError", () => {
  it("429 映射为限流提示", () => {
    expect(describeChatError(new Error("429 Too Many Requests"))).toBe(
      "请求过于频繁，请稍后再试",
    );
  });

  it("401/403 映射为登录失效提示", () => {
    expect(describeChatError(new Error("403 Forbidden"))).toBe(
      "登录已失效，请刷新页面重新登录",
    );
  });

  it("其他错误保留原始信息", () => {
    expect(describeChatError(new Error("network down"))).toBe("network down");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/chat-error.test.ts`
Expected: FAIL，报找不到 `@/lib/ai/chat-error`。

- [ ] **Step 3: 实现 `src/lib/ai/chat-error.ts`**

`describeChatError`：`error.message` 匹配 `/429|请求过于频繁/` → `"请求过于频繁，请稍后再试"`；匹配 `/401|403/` → `"登录已失效，请刷新页面重新登录"`；否则返回 `error.message || "对话失败，请重试"`。

- [ ] **Step 4: 改造 `chat-client.tsx`**

- 新增 `hasReadySource: boolean` prop，新增本地 `const [errorText, setErrorText] = useState<string | null>(null)`。
- `useChat` 增加 `onError: (error) => setErrorText(describeChatError(error))`；`handleSubmit` 发消息前 `setErrorText(null)`。
- 消息区为空（`messages.length === 0`）时渲染空态：`输入问题开始提问，回答会标注 [n] 引用。`；当 `!hasReadySource` 追加一行：`当前还没有处理完成的知识源，检索结果可能为空。`
- 表单上方渲染错误横幅：`errorText` 非空时显示文案 + `重试` 按钮（`onClick={() => { setErrorText(null); void regenerate(); }}`，`disabled={status !== "ready"}`）。
- 保留现有 `停止` / `发送` 逻辑；`status === "error"` 时发送按钮仍按 `status !== "ready"` 禁用。

- [ ] **Step 5: 透传 `hasReadySource`**

- `notebook-workbench.tsx`：props 增加 `hasReadySource: boolean` 并传给 `ChatClient`。
- `[notebookId]/page.tsx`：计算 `const hasReadySource = sourceRows.some((s) => s.status === "READY");`，传给 `NotebookWorkbench`。

- [ ] **Step 6: 运行测试与全量校验**

Run: `pnpm vitest run tests/unit/chat-error.test.ts && pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add src/lib/ai/chat-error.ts src/components/chat/chat-client.tsx src/components/chat/notebook-workbench.tsx "src/app/(dashboard)/notebooks/[notebookId]/page.tsx" tests/unit/chat-error.test.ts
git commit -m "feat(phase5): 完善对话错误态与空态"
```

---

### Task 6: SSRF 用例补全与全量收尾

**Files:**
- Modify: `tests/unit/url-guard.test.ts`

**Interfaces:**
- Consumes: 现有 `validateUrlPolicy` / `resolvePublicHost`（不改变实现）。
- Produces: 无新导出；仅补充测试覆盖。

- [ ] **Step 1: 补充失败用例**

在 `describe("validateUrlPolicy")` 中追加：

```ts
it("拒绝回环、内网、链路本地与 CGNAT 字面量", () => {
  for (const url of [
    "http://127.0.0.1/",
    "http://169.254.169.254/latest/meta-data",
    "http://10.0.0.5/",
    "http://192.168.1.1/",
    "http://172.16.0.1/",
    "http://100.64.0.1/",
    "http://224.0.0.1/",
    "http://[::1]/",
    "http://[fc00::1]/",
    "http://[fe80::1]/",
  ]) {
    expect(() => validateUrlPolicy(url)).toThrow();
  }
});

it("放行公网 IPv4 与公网 IPv6 字面量", () => {
  expect(validateUrlPolicy("https://1.1.1.1/a").href).toBe("https://1.1.1.1/a");
  expect(validateUrlPolicy("https://[2606:2800:220:1::1]/").protocol).toBe(
    "https:",
  );
});
```

在 `describe("resolvePublicHost")` 中追加：

```ts
it("拒绝 0.0.0.0、保留网段与组播", async () => {
  await expect(resolvePublicHost("0.0.0.0")).rejects.toThrow();
  await expect(resolvePublicHost("198.18.0.1")).rejects.toThrow();
  await expect(resolvePublicHost("192.0.0.1")).rejects.toThrow();
  await expect(resolvePublicHost("2002::1")).rejects.toThrow();
  await expect(resolvePublicHost("ff02::1")).rejects.toThrow();
});
```

- [ ] **Step 2: 运行该测试**

Run: `pnpm vitest run tests/unit/url-guard.test.ts`
Expected: PASS。若某条 IPv6 字面量在 `new URL` 解析上表现不同，按实际抛错行为调整为 `expect(() => validateUrlPolicy(url)).toThrow()`，不得放宽实现。

- [ ] **Step 3: 全量收尾验证**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write . && pnpm build`
Expected: 四条命令全部成功。`pnpm build` 若因缺少运行时密钥失败，将报错原文记录到提交说明，不得通过写死密钥或跳过构建规避。

- [ ] **Step 4: 提交**

```bash
git add tests/unit/url-guard.test.ts
git commit -m "test(phase5): 补全 SSRF 用例并全量校验"
```

---

## 执行完成标准

- `presentComparisonTable` / `presentKeyTakeaways` 在流式对话中按四状态渲染；刷新后历史消息仍能渲染（`dynamic-tool` 兼容）。
- 三个入口按用户独立限流，超限分别返回 429（HTTP）与中文错误（Server Action）。
- `pnpm test`、`pnpm typecheck`、`pnpm biome check --write .`、`pnpm build` 全绿。
- 未引入 `any`、未改动 `proxy.ts`、未新增环境变量、未破坏 `tests/unit/env.test.ts`。
