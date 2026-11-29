# Phase 3 实施计划：切片引擎与 Inngest 摄入流水线

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付可用的知识摄入链路：PDF/Markdown 直传 Blob、URL/文本导入、后台三步清洗与向量化，以及带状态与失败重试的知识源面板。

**Architecture:** 浏览器用 `@vercel/blob/client` 直传文件，`/api/upload` 只签发令牌；Server Action `createSource` 校验所有权后落库 `PENDING` 记录并只向 Inngest 发送 `sourceId`。`ingestSource` 依次执行 `mark-processing → extract → summarize → chunk-and-embed`，每步只回传 `sourceId`，正文/切片/向量全部落库；切片为纯函数，向量固定 1536 维，写入用“先删后插 + `db.batch()`”保证幂等。URL 抓取在任何一次请求与重定向跳转前都做 SSRF 校验。

**Tech Stack:** Next.js 16.4.6 / React 19.3.1 / TypeScript 7.0.2 / Biome 2.6.9 / Vitest 5.1.2 / Zod 4.6.7 / Drizzle ORM 0.45.4 + @neondatabase/serverless 1.2.2 / ai 7.0.184 / @ai-sdk/google 4.0.128 / inngest 4.27.0 / @vercel/blob 2.9.0 / unpdf 2.2.3 / @mozilla/readability 0.6.0 / jsdom 31.0.1

**Spec:** `/Users/wangty/Workspace/nakama/PROJECT_SPEC.md`（Phase 3 与 4.2/5.A/5.D 节）

## Global Constraints

- 依赖版本固定，不得降级：`ai@7.0.184`、`@ai-sdk/google@4.0.128`、`inngest@4.27.0`、`unpdf@2.2.3`、`@mozilla/readability@0.6.0`、`jsdom@31.0.1`、`@vercel/blob@2.9.0`；其余依赖保持 Phase 2 基线。本阶段不安装 `@ai-sdk/openai`。
- Embedding 固定 Gemini `gemini-embedding-2`（1536 维）：`embedMany` 必须显式传 `dimensions: 1536`，数据库列维度写死 1536；摘要与对话同样用 `@ai-sdk/google`。模型 ID 只从 `CHAT_MODEL` / `SUMMARY_MODEL` / `EMBEDDING_MODEL` 读取，默认值见 `.env.example`。
- 文件存储走对象存储：客户端 `upload()` 直传，`/api/upload` 用 `handleUpload` 只签发令牌；Inngest 事件只传 `sourceId`，**禁止**把文件二进制或正文塞进事件 payload。
- 数据库驱动固定 `drizzle-orm/neon-http`，不支持事务回调；多行写入只用 `db.batch([...])`；chunk 写入必须“先按 sourceId 删除，再批量插入”，任何 step 重试不得产生重复行。
- 迁移只用 `drizzle-kit generate` + `drizzle-kit migrate`，**禁止** `drizzle-kit push`；本阶段不新增表，不生成迁移。
- 数据隔离：任何 `sources` / `documentChunks` 的读写先过 `requireNotebookAccess(notebookId)`；后台 Inngest 只凭 `sourceId` 读取，`notebookId` 必须从库中 source 行取得。
- 上传路径必须匹配 `notebooks/<notebookId>/<单段文件名>`，拒绝 `..`、`/`、`\`；`createSource` 必须再次校验，不能只信客户端。
- 禁止 `any`；外部输入（表单、Server Action 入参、Inngest `event.data`、JSON 列、env）一律 Zod 解析；DB 行类型从 `$inferSelect` 推导。
- Next 16：`params` / `searchParams` / `headers()` / `cookies()` 全 `await`；`/api/inngest` 必须 `export const runtime = "nodejs"`；读取 session 的页面在 `<Suspense>` 异步子组件内。
- Inngest step 只返回 id 级小对象；正文、切片、向量一律落库，禁止经 step 输出传递。
- 密钥只从 `src/lib/env.ts` 读取，禁止散落 `process.env`。**本阶段决策：** 仓库 `.env` 中 `GEMINI_API_KEY` / `BLOB_READ_WRITE_TOKEN` 可能为空，为不破坏 Phase 1/2 的构建与单测，`serverEnvSchema` 继续把它们设为 optional；新增 `requireEnvValue(env, key)`，在真正调用模型/Blob 时抛出包含变量名的错误（满足“缺失立即失败”的语义，同时不阻塞无密钥环境）。
- 每个 Task 结束前必须通过：`pnpm test`、`pnpm typecheck`、`pnpm biome check --write .`。
- 每个 Task 单独提交，提交信息用 `feat(phase3): ...` / `chore(phase3): ...`。

## Review Focus

- **扫描版/空白 PDF**：`unpdf` 提取出空字符串时，必须让摄入失败并显示“PDF 未提取到文本”，而不是 `READY` + 0 个 chunk。→ Task 4 的 `ensureNonEmptyContent` 单测；Task 7 的 extract step 复用它。
- **URL 重定向到内网/元数据地址**：每一跳（含 `Location`）都必须重新做 DNS/私有地址校验，不能只校验首个 URL。→ Task 3 用注入 `fetch` 的重定向用例断言只请求首跳即被拦截。
- **跨笔记本/跨用户 `storageKey`**：伪造 `notebooks/<他人 id>/...` 或 `notebooks/<自己 id>/../...` 的 `createSource` 调用必须被拒绝，不能把别人的 Blob 挂到自己知识库。→ Task 5 的 Zod/schema 单测覆盖前缀与 `..`。
- **同一笔记本重复上传同一文件**：唯一索引 `(notebookId, contentHash)` 冲突时返回“知识源已存在”，不能 500。→ Task 5 的 `isPgUniqueViolation` 单测 + Task 5 的 action 捕获分支。
- **Embedding 维度异常/空内容**：模型返回非 1536 维或清洗后为空时必须抛错并置 `FAILED`，不能写入脏向量或空切片。→ Task 7 的 `assertEmbeddingDimensions` 单测 + Task 4 的空内容单测。

---

## File Structure

**新建：**

| 文件 | 职责 |
| --- | --- |
| `src/lib/ai/models.ts` | 从 env 惰性创建 `summary` / `embedding` 模型实例 |
| `src/lib/ai/chunk.ts` | 纯函数切片：800 字符 / 150 重叠，段落→句子→码点边界 |
| `src/lib/ai/embedding.ts` | `embedMany` 分批（免费额度保守值）+ `dimensions: 1536` + 维度校验 |
| `src/lib/hash.ts` | 服务端 SHA-256 hex（`node:crypto`） |
| `src/lib/blob.ts` | 私有 Blob 下载为 `Uint8Array` |
| `src/lib/ingest/extract.ts` | PDF/URL/文本清洗、Readability、空内容守卫 |
| `src/lib/security/url-guard.ts` | SSRF 校验 + 手动重定向抓取 |
| `src/lib/sources/upload.ts` | 上传常量、路径前缀校验、文件类型识别 |
| `src/lib/sources/validation.ts` | `createSourceInputSchema` 与共享类型 |
| `src/lib/db/errors.ts` | Postgres 唯一冲突识别 |
| `src/inngest/client.ts` | Inngest 客户端 |
| `src/inngest/functions/ingest-source.ts` | 四步摄入函数与 `onFailure` |
| `src/app/api/upload/route.ts` | Blob 客户端直传令牌签发 |
| `src/app/api/inngest/route.ts` | `serve()` 的 GET/POST/PUT |
| `src/app/(dashboard)/notebooks/source-actions.ts` | `createSource` / URL / TEXT / retry Server Actions |
| `src/components/sources/upload-source.tsx` | 文件上传（哈希 + 直传 + 建记录） |
| `src/components/sources/add-source-form.tsx` | URL 导入与文本粘贴表单 |
| `src/components/sources/source-list.tsx` | 知识源列表与状态徽标 |
| `src/components/sources/source-status-poller.tsx` | 处理中轮询 `router.refresh()` |
| `src/components/sources/source-retry-button.tsx` | 失败重试表单 |

**修改：** `package.json`、`next.config.ts`、`src/lib/env.ts`、`src/app/(dashboard)/notebooks/[notebookId]/page.tsx`、`tests/unit/env.test.ts`。

**新增测试：** `tests/unit/chunk.test.ts`、`tests/unit/url-guard.test.ts`、`tests/unit/extract.test.ts`、`tests/unit/hash.test.ts`、`tests/unit/source-validation.test.ts`、`tests/unit/db-errors.test.ts`、`tests/unit/embedding.test.ts`。

---

### Task 1: 依赖、环境助手、模型工厂与 Inngest 客户端

**Files:**
- Modify: `package.json`、`next.config.ts`、`src/lib/env.ts`、`tests/unit/env.test.ts`
- Create: `src/lib/ai/models.ts`、`src/lib/hash.ts`、`src/inngest/client.ts`
- Test: `tests/unit/hash.test.ts`、`tests/unit/env.test.ts`

**Interfaces:**
- Consumes: `getServerEnv()`（`src/lib/env.ts`）。
- Produces:
  - `requireEnvValue<K extends keyof ServerEnv>(env: ServerEnv, key: K): string`
  - `sha256Hex(value: string | Uint8Array): string`
  - `getSummaryModel()`、`getEmbeddingModel()`（返回类型由 TS 推断，不手写 `any`）
  - `export const inngest`（`Inngest` 实例，`id: "nakama"`）

- [ ] **Step 1: 安装固定版本依赖**

```bash
pnpm add ai@7.0.184 @ai-sdk/google@4.0.128 inngest@4.27.0 unpdf@2.2.3 @mozilla/readability@0.6.0 jsdom@31.0.1 @vercel/blob@2.9.0
pnpm add -D @types/jsdom@30.0.0
```

`jsdom@31.0.1` 不自带类型，`@types/jsdom` 取当前 latest（30.0.0）。`unpdf` / `jsdom` 的 optional peer（`pdfjs-dist`、`@napi-rs/canvas`）不安装。

- [ ] **Step 2: 在 `next.config.ts` 声明服务端外部包**

```ts
serverExternalPackages: ["unpdf", "jsdom"],
```

放在 `turbopack` 同级。`unpdf` 内嵌 PDF.js，`jsdom` 使用 Node 动态 require，二者不能被打包进 Turbopack 产物。

- [ ] **Step 3: 写失败测试 `tests/unit/hash.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { sha256Hex } from "@/lib/hash";

describe("sha256Hex", () => {
  it("字符串与字节序列得到同一摘要", () => {
    const expected =
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    expect(sha256Hex("abc")).toBe(expected);
    expect(sha256Hex(new Uint8Array([0x61, 0x62, 0x63]))).toBe(expected);
  });
});
```

- [ ] **Step 4: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/hash.test.ts`
Expected: FAIL，`Cannot find module '@/lib/hash'` 或导出不存在。

- [ ] **Step 5: 实现 `src/lib/hash.ts`**

```ts
import "server-only";
import { createHash } from "node:crypto";

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}
```

- [ ] **Step 6: 在 `src/lib/env.ts` 增加 `requireEnvValue`**

```ts
export function requireEnvValue<K extends keyof ServerEnv>(
  env: ServerEnv,
  key: K,
): string {
  const value = env[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`缺少必需环境变量：${key}`);
  }
  return value;
}
```

在 `tests/unit/env.test.ts` 追加：

```ts
it("requireEnvValue 在空值时抛出包含变量名的错误", () => {
  const env = parseServerEnv({
    DATABASE_URL: "postgresql://u:p@h/db",
    BETTER_AUTH_SECRET: "test-secret",
  });
  expect(() => requireEnvValue(env, "GEMINI_API_KEY")).toThrow(/GEMINI_API_KEY/);
  expect(requireEnvValue(env, "CHAT_MODEL")).toBe("gemini-3.8-flash");
});
```

同时把 `serverEnvSchema` 中的 `OPENAI_API_KEY` 替换为 `GEMINI_API_KEY`，默认值改为 `CHAT_MODEL=gemini-3.8-flash`、`SUMMARY_MODEL=gemini-3.8-flash`、`EMBEDDING_MODEL=gemini-embedding-2`；`.env.example` 与既有 `tests/unit/env.test.ts` 的默认值断言同步更新（env 单测会校验两边键集合一致，漏改必失败）。

- [ ] **Step 7: 创建 `src/lib/ai/models.ts` 与 `src/inngest/client.ts`**

`models.ts` 在函数内惰性创建 provider，避免测试/构建期因缺少密钥在模块加载阶段抛错：

```ts
import "server-only";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { getServerEnv, requireEnvValue } from "@/lib/env";

function provider() {
  const env = getServerEnv();
  return createGoogleGenerativeAI({
    apiKey: requireEnvValue(env, "GEMINI_API_KEY"),
  });
}

export function getSummaryModel() {
  return provider()(getServerEnv().SUMMARY_MODEL);
}

export function getEmbeddingModel() {
  return provider().textEmbeddingModel(getServerEnv().EMBEDDING_MODEL);
}
```

`@ai-sdk/google@4.0.128` 已确认提供 `textEmbeddingModel(modelId)` 与 `createGoogleGenerativeAI({ apiKey })`。

`src/inngest/client.ts`：

```ts
import { Inngest } from "inngest";

export const inngest = new Inngest({ id: "nakama" });
```

- [ ] **Step 8: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: 全部通过。

```bash
git add package.json pnpm-lock.yaml next.config.ts src/lib/env.ts src/lib/hash.ts src/lib/ai/models.ts src/inngest/client.ts tests/unit/env.test.ts tests/unit/hash.test.ts
git commit -m "feat(phase3): 接入摄入依赖、模型工厂与 Inngest 客户端"
```

---

### Task 2: 切片纯函数 `chunkText`

**Files:**
- Create: `src/lib/ai/chunk.ts`
- Test: `tests/unit/chunk.test.ts`

**Interfaces:**
- Consumes: 无（纯函数，不 import `server-only`）。
- Produces:
  - `export const MAX_CHUNK_CHARS = 800`
  - `export const CHUNK_OVERLAP_CHARS = 150`
  - `export function chunkText(text: string): string[]`

算法必须精确按下面规则实现（实现者可自行组织代码，但结果必须一致）：

1. 归一化：`\r\n?` → `\n`，去掉首尾空白；空串返回 `[]`。
2. 按 `/\n{2,}/` 拆段，过滤纯空白段。段落内用 `/(?<=[。！？!?；;])\s*/u` 拆句；非最后一段的最后一句末尾补 `"\n\n"`。
3. 打包：`MAX=800`，`MIN_FLUSH=400`，`OVERLAP=150`。
   - 当前累积串 `current` 加上新片段不超过 800 → 直接追加。
   - 否则若 `current.length >= 400` → 先把 `current` 作为一个 chunk 推出，再把它末尾 150 个字符（按码点回退，避免切到低代理项）作为下一段种子。
   - 若 `current` 仍装不下该片段（片段本身过长），在剩余空间处按码点安全切分；切满 800 的 chunk 推出后同样用末尾 150 字符作种子，直到剩余部分装得下。
4. 最终 `current` 非纯空白则推出；返回 `string[]`，不做逐块 trim（只对全文 trim），保证重叠字符可被断言。

- [ ] **Step 1: 写失败测试 `tests/unit/chunk.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  CHUNK_OVERLAP_CHARS,
  chunkText,
  MAX_CHUNK_CHARS,
} from "@/lib/ai/chunk";

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("chunkText", () => {
  it("空文本返回空数组", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText(" \n\n ")).toEqual([]);
  });

  it("短文本原样返回一个切片", () => {
    expect(chunkText("hello")).toEqual(["hello"]);
  });

  it("超长无标点文本按 800 切分并保留 150 重叠", () => {
    const chunks = chunkText("a".repeat(2000));
    expect(chunks.map((c) => c.length)).toEqual([800, 800, 700]);
    expect(chunks[1].startsWith(chunks[0].slice(-CHUNK_OVERLAP_CHARS))).toBe(
      true,
    );
    expect(chunks[2].startsWith(chunks[1].slice(-CHUNK_OVERLAP_CHARS))).toBe(
      true,
    );
  });

  it("优先在段落边界断开", () => {
    const paragraph = "段".repeat(400);
    const chunks = chunkText([paragraph, paragraph, paragraph].join("\n\n"));
    expect(chunks.map((c) => c.length)).toEqual([402, 552, 550]);
    expect(chunks[0].endsWith("\n\n")).toBe(true);
    expect(chunks[1].endsWith("\n\n")).toBe(true);
  });

  it("优先在中文句号处断开", () => {
    const sentence = `${"句".repeat(299)}。`;
    const chunks = chunkText(sentence.repeat(4));
    expect(chunks.map((c) => c.length)).toEqual([600, 750]);
    expect(chunks.every((c) => c.endsWith("。"))).toBe(true);
  });

  it("不会切断代理对且不超过上限", () => {
    const chunks = chunkText(`${"a".repeat(795)}${"😀".repeat(500)}`);
    expect(chunks.every((c) => !LONE_SURROGATE.test(c))).toBe(true);
    expect(chunks.every((c) => c.length <= MAX_CHUNK_CHARS)).toBe(true);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/chunk.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/lib/ai/chunk.ts`**

按上述 4 条规则实现，导出两个常量与 `chunkText`。不得引入第三方分词库，不得使用 `any`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/chunk.test.ts`
Expected: 6 个用例全部 PASS。

- [ ] **Step 5: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`

```bash
git add src/lib/ai/chunk.ts tests/unit/chunk.test.ts
git commit -m "feat(phase3): 增加 CJK 与代理对安全的切片引擎"
```

---

### Task 3: SSRF 防护与受限网页抓取

**Files:**
- Create: `src/lib/security/url-guard.ts`
- Test: `tests/unit/url-guard.test.ts`

**Interfaces:**
- Consumes: 无。
- Produces:
  - `export class UnsafeUrlError extends Error`
  - `export function isPrivateAddress(address: string): boolean`
  - `export type LookupFn = (hostname: string) => Promise<{ address: string; family: number }[]>`
  - `export type UrlGuardDeps = { lookup?: LookupFn; fetch?: typeof fetch }`
  - `export async function assertSafeHttpUrl(raw: string, deps?: UrlGuardDeps): Promise<URL>`
  - `export async function fetchSafePage(raw: string, deps?: UrlGuardDeps): Promise<{ finalUrl: string; html: string; contentType: string }>`

规则：
- 仅允许 `http:` / `https:`；其余协议抛 `UnsafeUrlError`。
- 主机是 IP 字面量时直接校验；否则默认 `dns.lookup(hostname, { all: true, verbatim: true })`，任一解析结果为私有/保留地址即拒绝。
- 私有/保留 IPv4：`0.0.0.0/8`、`10/8`、`100.64/10`、`127/8`、`169.254/16`、`172.16/12`、`192.0.0/24`、`192.0.2/24`、`192.168/16`、`198.18/15`、`198.51.100/24`、`203.0.113/24`、`224/4`、`240/4`。
- 私有/保留 IPv6：`::1`、`::`、`fc00::/7`、`fe80::/10`、`ff00::/8`、`::ffff:` 映射地址递归校验。
- `fetchSafePage`：每跳先 `assertSafeHttpUrl`；`redirect: "manual"`；最多跟随 3 次重定向，第 4 次抛错；`AbortSignal.timeout(15_000)`；响应体流式累计超过 10MB 抛错；`content-type` 主类型只允许 `text/html`、`application/xhtml+xml`、`text/plain`。

- [ ] **Step 1: 写失败测试 `tests/unit/url-guard.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  assertSafeHttpUrl,
  fetchSafePage,
  isPrivateAddress,
  UnsafeUrlError,
} from "@/lib/security/url-guard";

describe("url guard", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "::1",
    "fe80::1",
    "fc00::1",
    "::ffff:127.0.0.1",
  ])("识别内网/保留地址 %s", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it("公网地址不被标记", () => {
    expect(isPrivateAddress("93.184.216.34")).toBe(false);
    expect(isPrivateAddress("2001:4860:4860::8888")).toBe(false);
  });

  it.each(["file:///etc/passwd", "ftp://example.com", "javascript:alert(1)"])(
    "拒绝非 http(s) 协议 %s",
    async (url) => {
      await expect(assertSafeHttpUrl(url)).rejects.toBeInstanceOf(UnsafeUrlError);
    },
  );

  it.each([
    "http://127.0.0.1/",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/",
  ])("拒绝指向内网的 URL %s", async (url) => {
    await expect(assertSafeHttpUrl(url)).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it("放行公网 IP 字面量", async () => {
    await expect(assertSafeHttpUrl("http://93.184.216.34/")).resolves.toBeInstanceOf(URL);
  });

  it("每一跳重定向都重新校验", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      calls.push(String(input));
      return new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data" },
      });
    };
    await expect(
      fetchSafePage("http://93.184.216.34/", { fetch: fetchImpl }),
    ).rejects.toBeInstanceOf(UnsafeUrlError);
    expect(calls).toEqual(["http://93.184.216.34/"]);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/url-guard.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/lib/security/url-guard.ts`**

首行 `import "server-only"`，使用 `node:dns` / `node:net`。IP 判断用整数区间，IPv6 用前缀；`::ffff:` 取出后半段递归。`fetchSafePage` 的默认 `fetch` 为全局 `fetch`，默认 `lookup` 包装 `dns.lookup`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/url-guard.test.ts`
Expected: 全部 PASS，重定向用例证明内网跳转没有被请求。

- [ ] **Step 5: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`

```bash
git add src/lib/security/url-guard.ts tests/unit/url-guard.test.ts
git commit -m "feat(phase3): 增加 SSRF 防护与受限网页抓取"
```

---

### Task 4: Blob 下载与内容提取

**Files:**
- Create: `src/lib/blob.ts`、`src/lib/ingest/extract.ts`
- Test: `tests/unit/extract.test.ts`

**Interfaces:**
- Consumes: `requireEnvValue`（Task 1）；`fetchSafePage`（Task 3）。
- Produces:
  - `export async function downloadBlobBytes(pathname: string): Promise<Uint8Array>`
  - `export class EmptyContentError extends Error`
  - `export function normalizeExtractedText(raw: string): string`
  - `export function ensureNonEmptyContent(text: string): string`
  - `export function extractReadableText(html: string, url: string): { title: string | null; text: string }`
  - `export async function extractPdfText(bytes: Uint8Array): Promise<string>`

实现决策：
- `downloadBlobBytes` 用 `get(pathname, { access: "private", token: requireEnvValue(getServerEnv(), "BLOB_READ_WRITE_TOKEN") })`；结果为 `null` 或 `statusCode !== 200` 时抛错；`new Response(result.stream).arrayBuffer()` 转 `Uint8Array`。
- `normalizeExtractedText`：`\r\n?` → `\n`，去行尾空格，`\n{3,}` → `\n\n`，`trim()`。
- `ensureNonEmptyContent`：先 `trim()`，为空抛 `EmptyContentError("未提取到文本内容")`。
- `extractReadableText`：`new JSDOM(html, { url })` → `new Readability(document).parse()`；优先返回 `article.textContent`，为 `null` 时回退 `document.body?.textContent`；`title` 为 `article.title ?? null`。
- `extractPdfText`：`extractText(bytes, { mergePages: true })` → `ensureNonEmptyContent(normalizeExtractedText(text))`。
- 内容统一存清洗后的纯文本（保留段落换行），不引入 Markdown 转换依赖。

- [ ] **Step 1: 写失败测试 `tests/unit/extract.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  EmptyContentError,
  ensureNonEmptyContent,
  extractReadableText,
  normalizeExtractedText,
} from "@/lib/ingest/extract";

const html = `<!doctype html><html><head><title>示例页</title></head><body>
  <nav>导航不该出现</nav>
  <article><h1>文章标题</h1><p>第一段正文。</p><p>第二段正文。</p></article>
</body></html>`;

describe("extract", () => {
  it("归一化换行并压缩空行", () => {
    expect(normalizeExtractedText("a\r\n\r\n\r\nb  ")).toBe("a\n\nb");
    expect(normalizeExtractedText("  \n \n ")).toBe("");
  });

  it("空内容抛出 EmptyContentError", () => {
    expect(() => ensureNonEmptyContent(" \n ")).toThrow(EmptyContentError);
    expect(ensureNonEmptyContent(" x ")).toBe("x");
  });

  it("用 Readability 提取正文并忽略导航", () => {
    const result = extractReadableText(html, "https://example.com/post");
    expect(result.text).toContain("第一段正文");
    expect(result.text).not.toContain("导航不该出现");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/extract.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/lib/blob.ts` 与 `src/lib/ingest/extract.ts`**

两个文件首行 `import "server-only"`（Vitest 已把 `server-only` 别名到 `tests/stubs/server-only.ts`）。不得使用非空断言 `!`；缺字段时抛明确错误。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/extract.test.ts`
Expected: 全部 PASS。

- [ ] **Step 5: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`

```bash
git add src/lib/blob.ts src/lib/ingest/extract.ts tests/unit/extract.test.ts
git commit -m "feat(phase3): 增加 Blob 下载与 PDF/网页内容提取"
```

---

### Task 5: 知识源校验、建记录与重试 Server Actions

**Files:**
- Create: `src/lib/sources/upload.ts`、`src/lib/sources/validation.ts`、`src/lib/db/errors.ts`、`src/app/(dashboard)/notebooks/source-actions.ts`
- Test: `tests/unit/source-validation.test.ts`、`tests/unit/db-errors.test.ts`

**Interfaces:**
- Consumes: `requireNotebookAccess`（`src/lib/auth-guard.ts`）、`getDb()`、`sources` 表、`sha256Hex`（Task 1）、`inngest`（Task 1）。
- Produces:
  - `export const ALLOWED_UPLOAD_CONTENT_TYPES = ["application/pdf", "text/markdown", "text/plain"]`
  - `export const MAX_UPLOAD_BYTES = 26_214_400`（25MB）
  - `export function isUploadPathForNotebook(pathname: string, notebookId: string): boolean`
  - `export function resolveUploadFileType(fileName: string, mimeType: string): { type: "PDF" | "MD"; mimeType: string } | null`
  - `export const createSourceInputSchema`、`export type CreateSourceInput`
  - `export type SourceActionState = { error?: string; success?: boolean }`
  - `export function defaultSourceTitle(input: CreateSourceInput): string`
  - `export function isPgUniqueViolation(error: unknown): boolean`
  - `createSource(input: CreateSourceInput): Promise<{ sourceId: string } | { error: string }>`
  - `createUrlSource(prev: SourceActionState, formData: FormData): Promise<SourceActionState>`
  - `createTextSource(prev: SourceActionState, formData: FormData): Promise<SourceActionState>`
  - `retrySource(prev: SourceActionState, formData: FormData): Promise<SourceActionState>`

校验规则（`createSourceInputSchema`，`superRefine` 按 `type` 分支）：
- `notebookId`：`z.uuid()`；`title`：trim 后 1–200 可选。
- `PDF` / `MD`：必须有 `storageKey` 且 `isUploadPathForNotebook(storageKey, notebookId)` 为真；`mimeType` 在 `ALLOWED_UPLOAD_CONTENT_TYPES` 内；`fileSize` 为正整数且 ≤ `MAX_UPLOAD_BYTES`；`contentHash` 匹配 `/^[a-f0-9]{64}$/`。
- `URL`：必须有 `rawUrl`，且协议为 `http:` / `https:`（只校验协议，DNS/私网校验在 Task 3 的后台步骤执行）。
- `TEXT`：`content` trim 后非空，长度 ≤ 200_000；`notebookId` 外的字段可空。

Action 行为：
- `createSource`：Zod 解析 → `requireNotebookAccess(notebookId)` → 计算 `title`/`contentHash`（URL 用 `new URL(rawUrl).toString()` 的 SHA-256；TEXT 用正文 SHA-256；PDF/MD 用客户端传入值）→ insert `status: "PENDING"`，TEXT 同时写入 `content`（事件不携带正文）→ `inngest.send({ name: "source/uploaded", data: { sourceId } })`。唯一冲突返回 `{ error: "该知识源已存在" }`；事件发送失败时把该 source 置 `FAILED` 并返回错误 → `revalidatePath`。
- `createUrlSource` / `createTextSource`：从 `FormData` 取 `notebookId` / `url` / `title` / `content`，组对象后复用 `createSource`，成功后返回 `{ success: true }`。
- `retrySource`：`requireNotebookAccess(notebookId)` → `update sources set status='PENDING', errorMessage=null, processedAt=null where id=sourceId and notebookId=...` → 无行返回 `{ error: "知识源不存在" }` → 重发事件 → `revalidatePath`。

- [ ] **Step 1: 写失败测试 `tests/unit/source-validation.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  createSourceInputSchema,
  defaultSourceTitle,
} from "@/lib/sources/validation";
import { resolveUploadFileType } from "@/lib/sources/upload";

const notebookId = "3f0a4d0e-5b6c-4a7d-8e9f-0a1b2c3d4e5f";
const contentHash = "a".repeat(64);
const pdfInput = {
  notebookId,
  type: "PDF" as const,
  storageKey: `notebooks/${notebookId}/doc.pdf`,
  mimeType: "application/pdf",
  fileSize: 1024,
  contentHash,
};

describe("createSourceInputSchema", () => {
  it("接受合法 PDF 上传", () => {
    expect(createSourceInputSchema.safeParse(pdfInput).success).toBe(true);
  });

  it("拒绝其他笔记本的 storageKey", () => {
    expect(
      createSourceInputSchema.safeParse({
        ...pdfInput,
        storageKey: "notebooks/other/doc.pdf",
      }).success,
    ).toBe(false);
  });

  it("拒绝路径穿越", () => {
    expect(
      createSourceInputSchema.safeParse({
        ...pdfInput,
        storageKey: `notebooks/${notebookId}/../doc.pdf`,
      }).success,
    ).toBe(false);
  });

  it("URL 只接受 http/https", () => {
    expect(
      createSourceInputSchema.safeParse({
        notebookId,
        type: "URL",
        rawUrl: "file:///etc/passwd",
      }).success,
    ).toBe(false);
    expect(
      createSourceInputSchema.safeParse({
        notebookId,
        type: "URL",
        rawUrl: "https://example.com/a",
      }).success,
    ).toBe(true);
  });

  it("TEXT 不能为空白", () => {
    expect(
      createSourceInputSchema.safeParse({
        notebookId,
        type: "TEXT",
        content: "   ",
      }).success,
    ).toBe(false);
  });
});

describe("defaultSourceTitle", () => {
  it("URL 缺省标题取 hostname", () => {
    expect(
      defaultSourceTitle({
        notebookId,
        type: "URL",
        rawUrl: "https://example.com/a",
      }),
    ).toBe("example.com");
  });
});

describe("resolveUploadFileType", () => {
  it("按扩展名与 MIME 识别 PDF/Markdown", () => {
    expect(resolveUploadFileType("a.pdf", "application/pdf")).toEqual({
      type: "PDF",
      mimeType: "application/pdf",
    });
    expect(resolveUploadFileType("a.md", "")).toEqual({
      type: "MD",
      mimeType: "text/markdown",
    });
    expect(resolveUploadFileType("a.exe", "application/octet-stream")).toBeNull();
  });
});
```

- [ ] **Step 2: 写失败测试 `tests/unit/db-errors.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { isPgUniqueViolation } from "@/lib/db/errors";

describe("isPgUniqueViolation", () => {
  it("识别 23505", () => {
    expect(isPgUniqueViolation({ code: "23505" })).toBe(true);
    expect(isPgUniqueViolation(new Error("boom"))).toBe(false);
    expect(isPgUniqueViolation(null)).toBe(false);
  });
});
```

- [ ] **Step 3: 运行两个测试确认失败**

Run: `pnpm vitest run tests/unit/source-validation.test.ts tests/unit/db-errors.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 4: 实现三个纯模块**

`src/lib/sources/upload.ts`：常量 + `isUploadPathForNotebook`（前缀正确、剩余部分非空、不含 `/`、`..`、`\`）+ `resolveUploadFileType`（`.pdf`/`application/pdf` → PDF；`.md`/`.markdown`/`.txt`/`text/markdown`/`text/plain` → MD，空 MIME 按扩展名补 `text/markdown` 或 `text/plain`；其余 → `null`）。

`src/lib/sources/validation.ts`：上述 schema、`CreateSourceInput = z.infer<...>`、`SourceActionState`、`defaultSourceTitle`。

`src/lib/db/errors.ts`：`isPgUniqueViolation` 用 `unknown` 收窄，禁止 `any`。

- [ ] **Step 5: 运行纯模块测试**

Run: `pnpm vitest run tests/unit/source-validation.test.ts tests/unit/db-errors.test.ts`
Expected: 全部 PASS。

- [ ] **Step 6: 实现 `src/app/(dashboard)/notebooks/source-actions.ts`**

首行 `"use server"`；该文件只导出 async 函数，类型从 `@/lib/sources/validation` 以 `import type` 引入。`createSource` 中唯一冲突用 `isPgUniqueViolation` 捕获并返回中文错误；事件发送失败时更新 `status: "FAILED"`。

- [ ] **Step 7: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`

```bash
git add src/lib/sources src/lib/db/errors.ts "src/app/(dashboard)/notebooks/source-actions.ts" tests/unit/source-validation.test.ts tests/unit/db-errors.test.ts
git commit -m "feat(phase3): 增加知识源校验、建记录与重试动作"
```

---

### Task 6: Blob 直传令牌路由与上传组件

**Files:**
- Create: `src/app/api/upload/route.ts`、`src/components/sources/upload-source.tsx`
- Test: 复用 Task 5 的 `isUploadPathForNotebook` / `resolveUploadFileType` 单测

**Interfaces:**
- Consumes: `handleUpload` / `HandleUploadBody`（`@vercel/blob/client`）、`auth.api.getSession`、`findOwnedNotebook`、`createSource`（Task 5）、上传常量（Task 5）。
- Produces: `POST(request: Request)`；`<UploadSource notebookId: string />`。

路由行为：
- `const body = (await request.json()) as HandleUploadBody`（SDK 自带类型，不需要 Zod）。
- `onBeforeGenerateToken(pathname, clientPayload)`：`auth.api.getSession({ headers: request.headers })` 未登录抛错；`clientPayload` 用 `z.object({ notebookId: z.uuid() })` 解析；`findOwnedNotebook(session.user.id, notebookId)` 不存在抛错；`isUploadPathForNotebook(pathname, notebookId)` 为假抛错；返回：
  ```ts
  {
    allowedContentTypes: [...ALLOWED_UPLOAD_CONTENT_TYPES],
    maximumSizeInBytes: MAX_UPLOAD_BYTES,
    addRandomSuffix: true,
    tokenPayload: JSON.stringify({ userId: session.user.id, notebookId }),
  }
  ```
- 不实现 `onUploadCompleted`（Vercel Blob 无法回调 localhost；建记录由客户端随后调用 `createSource` 完成）。
- 捕获错误返回 `NextResponse.json({ error: message }, { status: 400 })`；成功返回 `NextResponse.json(json)`。

组件行为（`"use client"`）：
- 文件 input `accept=".pdf,.md,.markdown,.txt,application/pdf,text/markdown,text/plain"`。
- 提交时：`resolveUploadFileType(file.name, file.type)` 为空则报错；`file.size > MAX_UPLOAD_BYTES` 报错；用 `crypto.subtle.digest("SHA-256", await file.arrayBuffer())` 计算小写 hex；`upload(`notebooks/${notebookId}/${safeName}`, file, { access: "private", handleUploadUrl: "/api/upload", clientPayload: JSON.stringify({ notebookId }) })`；`safeName` 为文件名单段清洗（非 `[a-zA-Z0-9._-]` 替换为 `_`，空则 `file`）。
- 直传成功后调用 `createSource({ notebookId, type, title: file.name, storageKey: blob.pathname, mimeType, fileSize: file.size, contentHash })`；成功后 `router.refresh()` 并清空 input，失败展示返回的 `error`。
- 按钮与提示用中文：`上传文档`、`PDF / Markdown / TXT，单文件 ≤ 25MB`。

- [ ] **Step 1: 实现 `/api/upload` 路由**

按上述行为实现。`handleUpload` 从 `@vercel/blob/client` 导入；Blob 读写令牌由 SDK 从 `BLOB_READ_WRITE_TOKEN` 读取（这是 SDK 内部行为，业务代码仍不直接访问 `process.env`）。

- [ ] **Step 2: 实现 `src/components/sources/upload-source.tsx`**

不得使用 `any`；错误统一用 `unknown` + `instanceof Error` 收窄。文件大小/MIME 在直传前先校验，失败不发起上传。

- [ ] **Step 3: 验证**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: 全部通过（上传路径与文件类型的逻辑已在 Task 5 单测覆盖）。

- [ ] **Step 4: 提交**

```bash
git add src/app/api/upload/route.ts src/components/sources/upload-source.tsx
git commit -m "feat(phase3): 增加 Blob 直传令牌路由与上传组件"
```

---

### Task 7: Embedding 批处理与 Inngest 摄入流水线

**Files:**
- Create: `src/lib/ai/embedding.ts`、`src/inngest/functions/ingest-source.ts`、`src/app/api/inngest/route.ts`
- Test: `tests/unit/embedding.test.ts`

**Interfaces:**
- Consumes: `embedMany`（`ai`）、`getEmbeddingModel` / `getSummaryModel`（Task 1）、`chunkText`（Task 2）、`downloadBlobBytes` / `extractPdfText` / `extractReadableText` / `ensureNonEmptyContent` / `normalizeExtractedText`（Task 4）、`fetchSafePage`（Task 3）、`getDb` / `sources` / `documentChunks`。
- Produces:
  - `export const EMBEDDING_DIMENSIONS = 1536`
  - `export const EMBED_BATCH_SIZE = 10`
  - `export function assertEmbeddingDimensions(vectors: number[][]): void`
  - `export async function embedTexts(values: string[]): Promise<number[][]>`
  - `export const ingestSource`（Inngest 函数）
  - `/api/inngest` 导出 `GET` / `POST` / `PUT`

`embedTexts`：按 `EMBED_BATCH_SIZE` 切片调用 `embedMany({ model: getEmbeddingModel(), values: group, dimensions: EMBEDDING_DIMENSIONS })`，每批 `assertEmbeddingDimensions`，按顺序拼接。空输入返回 `[]`。`EMBED_BATCH_SIZE = 10` 是为免费额度（速率限制与 8192 输入上限）取的保守值；`dimensions` 会被 `@ai-sdk/google` 映射为 `outputDimensionality`。

`ingestSource` 配置与步骤：
```ts
export const ingestSource = inngest.createFunction(
  {
    id: "ingest-source",
    retries: 2,
    concurrency: [{ key: "event.data.sourceId", limit: 1 }],
    onFailure: async ({ event, error }) => { /* 置 FAILED + errorMessage，按 sourceId 更新 */ },
  },
  { event: "source/uploaded" },
  async ({ event, step }) => {
    const sourceId = z.uuid().parse(event.data?.sourceId);
    await step.run("mark-processing", async () => { /* PROCESSING, errorMessage=null */ });
    await step.run("extract", async () => { /* 写 sources.content，返回 { sourceId } */ });
    await step.run("summarize", async () => { /* 回库读 content，generateObject 写 summary/recommendedQuestions，返回 { sourceId } */ });
    await step.run("chunk-and-embed", async () => { /* 先删后插，READY + processedAt，返回 { sourceId } */ });
  },
);
```

各步骤决策：
- `extract`：回库取 source；按 `type` 分支：`PDF` → `extractPdfText(await downloadBlobBytes(storageKey))`；`MD` → `TextDecoder` 解码后 `ensureNonEmptyContent(normalizeExtractedText(...))`；`URL` → `fetchSafePage(rawUrl)` → `extractReadableText(html, finalUrl)` → 清洗；`TEXT` → 复用库中 `content` 清洗。缺 `storageKey` / `rawUrl` 时抛明确错误。只把 `content` 写回 `sources`，step 返回 `{ sourceId }`。
- `summarize`：`summarySchema = z.object({ summary: z.string().min(1).max(1000), recommendedQuestions: z.array(z.string().min(2).max(200)).length(3) })`；`generateObject({ model: getSummaryModel(), schema: summarySchema, prompt })`；prompt 含标题与 `content.slice(0, 12_000)` 节选；写回 `summary` / `recommendedQuestions`。
- `chunk-and-embed`：读 `content` → `chunkText` → 非空校验 → `delete from documentChunks where sourceId = ...` → 每 `EMBED_BATCH_SIZE`（10）个 chunk 一组：`embedTexts(group)`（单次 `embedMany`，`dimensions: 1536`）→ `db.batch([db.insert(documentChunks).values(rows)])`，`chunkIndex` 用全局递增序号，`notebookId` 取 source 行 → 最后 `status: "READY"`、`processedAt: new Date()`、`errorMessage: null`。
- `onFailure`：`error.message` 截断到 1000 字符写入；`status: "FAILED"`；`event.data` 非法时静默返回。

- [ ] **Step 1: 写失败测试 `tests/unit/embedding.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  assertEmbeddingDimensions,
  EMBEDDING_DIMENSIONS,
} from "@/lib/ai/embedding";

describe("assertEmbeddingDimensions", () => {
  it("接受 1536 维", () => {
    expect(EMBEDDING_DIMENSIONS).toBe(1536);
    expect(() =>
      assertEmbeddingDimensions([new Array(1536).fill(0)]),
    ).not.toThrow();
  });

  it("拒绝错误维度与空输入", () => {
    expect(() => assertEmbeddingDimensions([new Array(1535).fill(0)])).toThrow(
      /1536/,
    );
    expect(() => assertEmbeddingDimensions([])).toThrow(/空/);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/embedding.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/lib/ai/embedding.ts`**

`import "server-only"`；维度错误消息包含 `1536`，空输入消息包含 `空`；不得使用 `any`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/embedding.test.ts`
Expected: 全部 PASS。

- [ ] **Step 5: 实现 `src/inngest/functions/ingest-source.ts` 与 `/api/inngest`**

`src/app/api/inngest/route.ts`：

```ts
import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { ingestSource } from "@/inngest/functions/ingest-source";

export const runtime = "nodejs";
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [ingestSource],
});
```

`ingest-source.ts` 首行 `import "server-only"`（后台函数只在服务端运行）。每次查 source 必须 `eq(sources.id, sourceId)`；写 chunks 必须带从 source 行取得的 `notebookId`。

- [ ] **Step 6: 全量验证并提交**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`

```bash
git add src/lib/ai/embedding.ts src/inngest src/app/api/inngest/route.ts tests/unit/embedding.test.ts
git commit -m "feat(phase3): 增加向量化批处理与 Inngest 摄入流水线"
```

- [ ] **Step 7（可选，具备数据库与 Gemini 密钥时）：本地联调**

```bash
# 终端 1
pnpm dev
# 终端 2
pnpm inngest:dev
```

打开 `http://localhost:8288`，手动发送 `source/uploaded`，data 为 `{ "sourceId": "<已存在的 source uuid>" }`，确认状态依次 `PENDING → PROCESSING → READY`，并在 `document_chunks` 看到 1536 维记录；把 `GEMINI_API_KEY` 置空再重试一次，确认进入 `FAILED` 且有错误信息。免费额度可能返回 429，`retries: 2` 会退避重试，仍失败则按 `FAILED` 处理；无密钥时跳过此步，不影响本 Task 验收。

---

### Task 8: 知识源面板、状态轮询与失败重试

**Files:**
- Create: `src/components/sources/source-list.tsx`、`src/components/sources/source-status-poller.tsx`、`src/components/sources/source-retry-button.tsx`、`src/components/sources/add-source-form.tsx`
- Modify: `src/app/(dashboard)/notebooks/[notebookId]/page.tsx`

**Interfaces:**
- Consumes: `createUrlSource` / `createTextSource` / `retrySource`（Task 5）、`UploadSource`（Task 6）、`sources` 行类型。
- Produces: 上述四个组件，props 固定为：
  - `<SourceList sources={SourceRow[]} />`
  - `<SourceStatusPoller active={boolean} />`
  - `<SourceRetryButton notebookId={string} sourceId={string} />`
  - `<AddSourceForm notebookId={string} />`

界面行为：
- `SourceList`：标题“知识源”+ 数量；空态“还没有知识源，先上传文档或导入网页。”；每项显示类型徽标（PDF/MD/URL/TEXT）、标题、创建时间、状态徽标（`PENDING 等待处理` / `PROCESSING 处理中` / `READY 已就绪` / `FAILED 处理失败`）；`FAILED` 显示 `errorMessage` 与 `<SourceRetryButton />`。
- `SourceStatusPoller`：`active` 为真时每 3 秒 `router.refresh()`，组件卸载或 `active` 变假时清除定时器。
- `AddSourceForm`：URL 表单（`url` + 可选 `title`）与文本表单（`content` textarea + 可选 `title`），均 `useActionState` 调用对应 action；`success` 时 reset 表单。
- 页面：`NotebookDetail` 在 `requireNotebookAccess` 之后查询 `sources`（`eq(sources.notebookId, notebook.id)`，`orderBy desc(sources.createdAt)`），把原来的“Phase 3 接入”占位替换为：`<UploadSource />`、`<AddSourceForm />`、`<SourceList />`、`<SourceStatusPoller active={hasPending} />`。
- 状态映射用 `Record<SourceStatus, { label: string; className: string }>` 保证四个枚举值编译期全覆盖；禁止 `any`。

- [ ] **Step 1: 实现三个展示/交互组件**

`source-list.tsx` 为 Server Component（无 `"use client"`）；`source-status-poller.tsx` 与 `source-retry-button.tsx` 为 Client Component。重试表单隐藏字段 `notebookId`、`sourceId`。

- [ ] **Step 2: 实现 `add-source-form.tsx` 并接入页面**

`useActionState` 的初始状态为 `{}`；提交中禁用按钮；错误用 `text-destructive` 展示。

- [ ] **Step 3: 全量验证**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: 全部通过。

- [ ] **Step 4（具备密钥与数据库时）：浏览器冒烟**

`pnpm dev` 后打开 `/notebooks/<id>`：上传一个 PDF 与一个 Markdown，页面出现 `PENDING`；启动 `pnpm inngest:dev` 后状态自动轮询到 `READY`；导入 `https://example.com` 成功；导入 `http://127.0.0.1` 最终显示 `FAILED` 且错误信息指向非法地址。

- [ ] **Step 5: 提交**

```bash
git add src/components/sources "src/app/(dashboard)/notebooks/[notebookId]/page.tsx"
git commit -m "feat(phase3): 增加知识源面板、状态轮询与失败重试"
```

---

## Phase 3 完成标准

- `pnpm test`：新增 7 个单测文件全部通过，既有测试不回归。
- `pnpm typecheck`：零错误；`pnpm biome check --write .`：零报错。
- 代码审查确认：事件 payload 只有 `{ sourceId }`；所有 `sources` / `documentChunks` 写入路径都先过所有权校验（后台以库中 `notebookId` 为准）；`chunk-and-embed` 先删后插；`/api/inngest` 为 Node runtime 且导出 GET/POST/PUT。
- 无密钥/无 Inngest Dev Server 时 Task 7/8 的可选手动步骤可跳过，但 Task 7 的 `pnpm inngest:dev` 命令与验证路径已写入文档，供 Phase 4 联调复用。
