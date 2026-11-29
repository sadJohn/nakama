# Phase 1 实施计划：骨架、版本对齐、Drizzle + Neon pgvector

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把现有 Next.js 16 空壳升级到规范基线，并落地可迁移的 Neon `pgvector` 数据库层（连接、环境校验、全量表结构与向量索引）。

**Architecture:** 分五步落地：依赖与脚本基线 → 环境变量校验（纯函数可测）→ Drizzle 连接与配置（懒加载，避免 import 期崩溃）→ Schema 与三段式迁移（扩展 → 建表 → HNSW）→ shadcn/ui 初始化并跑通 build。业务表暂不建 `user` 外键，Phase 2 生成 BetterAuth 表后补约束。

**Tech Stack:** Next.js 16.4.6 / React 19.3.1 / TypeScript 7.0.2 / Biome 2.6.9 / Vitest 5.1.2 / Zod 4.6.7 / Drizzle ORM 0.45.4 + drizzle-kit 0.31.11 / @neondatabase/serverless 1.2.2 / Tailwind 4.3.5 / shadcn/ui

**Spec:** `/Users/wangty/Workspace/nakama/PROJECT_SPEC.md`

## Global Constraints

- 版本以此为准，不得降级：`next@16.4.6`、`react@19.3.1`、`react-dom@19.3.1`、`typescript@7.0.2`（仅当 `tsc --noEmit` 与 Next 类型插件不兼容时回退 `5.9.x`）、`@biomejs/biome@2.6.9`、`vitest@5.1.2`、`zod@4.6.7`、`drizzle-orm@0.45.4`、`drizzle-kit@0.31.11`、`@neondatabase/serverless@1.2.2`、`tailwindcss@4.3.5`、`@tailwindcss/turbopack@4.3.5`。
- 数据库驱动固定 `drizzle-orm/neon-http`；**禁止** `db.transaction()` 回调；多行写入只用 `db.batch()`。
- 迁移只用 `drizzle-kit generate` + `drizzle-kit migrate`，**禁止** `drizzle-kit push`。
- Embedding 列固定 `vector(1536)`，HNSW 运算符类固定 `vector_cosine_ops`（`m = 16`、`ef_construction = 64`）。
- 禁止 `any`；外部输入（环境变量、API body、JSON 列）一律 Zod 解析，无法确定时用 `unknown` 收窄。
- Next 16 约定：中间件文件是 `src/proxy.ts`；`cookies()`/`headers()`/`params`/`searchParams` 全部 `await`；仓库已开 `cacheComponents: true`。
- 每个 Task 结束前必须通过：`pnpm test`、`pnpm typecheck`、`pnpm biome check --write .`（Task 5 追加 `pnpm build`）。
- 每个 Task 单独提交；提交信息用 `feat(phase1): ...` / `chore(phase1): ...`。
- Phase 1 **不安装** `better-auth`、`inngest`、`ai`、`@vercel/blob`（属于 Phase 2/3/4）。

## Review Focus

- `DATABASE_URL` 缺失或为空时，应用必须在启动/首次取用时给出包含变量名的明确错误，而不是在请求深处返回 500。→ Task 2 测试覆盖。
- `.env.example` 与 `src/lib/env.ts` 的键集合不允许漂移（新增变量忘记写示例）。→ Task 2 测试覆盖。
- 迁移顺序必须是 `0000 扩展` → `0001 建表` → `0002 HNSW`；扩展未启用时建表必须失败而不是静默跳过。→ Task 4 校验覆盖。
- HNSW 索引的运算符类与维度必须正确（`vector_cosine_ops`、`vector(1536)`），写错不会报错但检索结果会退化。→ Task 4 校验覆盖。
- `src/db/index.ts` 在缺少环境变量时被 import 不得抛错（必须懒加载），否则 Next build 与单元测试会连带失败。→ Task 3 测试覆盖。

---

### Task 1: 依赖升级、脚本与 Biome 基线

**Files:**
- Modify: `package.json`
- Modify: `biome.json:2`（`$schema`）

**Interfaces:**
- Consumes: 无
- Produces: `pnpm test` / `pnpm typecheck` / `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:studio` / `pnpm inngest:dev` 六个脚本；后续 Task 可直接使用 `vitest`、`zod`、`drizzle-orm`、`@neondatabase/serverless`。

- [ ] **Step 1: 升级已有依赖**

```bash
pnpm add react@19.3.1 react-dom@19.3.1
pnpm add -D typescript@7.0.2 @biomejs/biome@2.6.9 tailwindcss@4.3.5 @tailwindcss/turbopack@4.3.5
```

若 `typescript@7.0.2` 安装或运行失败，回退 `pnpm add -D typescript@5.9.3`，并在提交信息中注明。

- [ ] **Step 2: 安装 Phase 1 运行依赖**

```bash
pnpm add drizzle-orm@0.45.4 @neondatabase/serverless@1.2.2 zod@4.6.7
pnpm add -D drizzle-kit@0.31.11 vitest@5.1.2 dotenv
```

- [ ] **Step 3: 补齐 `package.json` 脚本**

`scripts` 必须精确包含以下键（保留现有的 `dev`/`build`/`start`/`lint`/`format`）：

```json
{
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
```

- [ ] **Step 4: 更新 Biome schema 版本**

`biome.json` 第 2 行改为 `"$schema": "https://biomejs.dev/schemas/2.6.9/schema.json"`，其余配置保持不变。

- [ ] **Step 5: 验证**

Run: `pnpm install && pnpm typecheck && pnpm biome check .`
Expected: 三条命令退出码均为 0；`pnpm typecheck` 无报错。

- [ ] **Step 6: Commit**

```bash
git add package.json pnpm-lock.yaml biome.json
git commit -m "chore(phase1): 对齐依赖版本并补齐工程脚本"
```

---

### Task 2: 环境变量校验与 Vitest 基线

**Files:**
- Create: `vitest.config.ts`
- Create: `src/lib/env.ts`
- Create: `.env.example`
- Test: `tests/unit/env.test.ts`

**Interfaces:**
- Consumes: 无
- Produces: `parseServerEnv(env: NodeJS.ProcessEnv): ServerEnv`（纯函数）、`getServerEnv(): ServerEnv`（进程级缓存）、`serverEnvSchema`；`ServerEnv` 为 `z.infer<typeof serverEnvSchema>`。

- [ ] **Step 1: 创建 `vitest.config.ts`**

内容要求：`test.environment = 'node'`、`test.include = ['tests/**/*.test.ts']`、`test.passWithNoTests = false`、`resolve.alias` 把 `@` 指向 `./src`。不引入额外插件，alias 用 `node:path` 手写。

```ts
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { environment: 'node', include: ['tests/**/*.test.ts'], passWithNoTests: false },
  resolve: { alias: { '@': resolve(__dirname, 'src') } },
});
```

- [ ] **Step 2: 写失败测试**

`tests/unit/env.test.ts` 必须包含以下三个用例：

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseServerEnv, serverEnvSchema } from '@/lib/env';

describe('server env', () => {
  it('缺少 DATABASE_URL 时抛出包含变量名的错误', () => {
    expect(() => parseServerEnv({})).toThrow(/DATABASE_URL/);
  });

  it('只提供 DATABASE_URL 时使用规范默认值', () => {
    const env = parseServerEnv({ DATABASE_URL: 'postgresql://u:p@h/db' });
    expect(env.CHAT_MODEL).toBe('gpt-4.1-mini');
    expect(env.SUMMARY_MODEL).toBe('gpt-4.1-mini');
    expect(env.EMBEDDING_MODEL).toBe('text-embedding-3-small');
  });

  it('.env.example 的键与 schema 完全一致', () => {
    const raw = readFileSync(resolve(process.cwd(), '.env.example'), 'utf8');
    const exampleKeys = raw
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'))
      .map((line) => line.split('=')[0]?.trim())
      .filter((key): key is string => Boolean(key));
    expect([...Object.keys(serverEnvSchema.shape)].sort()).toEqual([...exampleKeys].sort());
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm test`
Expected: FAIL，报 `Failed to resolve import "@/lib/env"`。

- [ ] **Step 4: 实现 `src/lib/env.ts`**

`serverEnvSchema` 精确包含以下键：`DATABASE_URL`（`z.string().min(1)`，必填）、`DATABASE_URL_UNPOOLED`、`BETTER_AUTH_SECRET`、`BETTER_AUTH_URL`、`GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`、`OPENAI_API_KEY`、`BLOB_READ_WRITE_TOKEN`、`INNGEST_EVENT_KEY`、`INNGEST_SIGNING_KEY`、`UPSTASH_REDIS_REST_URL`、`UPSTASH_REDIS_REST_TOKEN`、`NEXT_PUBLIC_APP_URL`，均为可空字符串；`CHAT_MODEL` 默认 `gpt-4.1-mini`、`SUMMARY_MODEL` 默认 `gpt-4.1-mini`、`EMBEDDING_MODEL` 默认 `text-embedding-3-small`。

`parseServerEnv` 直接调用 `serverEnvSchema.parse(env)`；`getServerEnv` 用模块级变量缓存第一次解析结果。文件顶部加 `import 'server-only';`。

- [ ] **Step 5: 创建 `.env.example`**

内容必须与规范第 6 节逐行一致（含注释行与空行不影响键集合）；`DATABASE_URL` 用 Neon pooled 示例、`DATABASE_URL_UNPOOLED` 用直连示例。

- [ ] **Step 6: 运行测试确认通过**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: 3 个用例全部 PASS，typecheck 与 biome 退出码 0。

- [ ] **Step 7: Commit**

```bash
git add vitest.config.ts src/lib/env.ts .env.example tests/unit/env.test.ts
git commit -m "feat(phase1): 增加环境变量校验与 Vitest 基线"
```

---

### Task 3: Drizzle + Neon HTTP 连接与迁移配置

**Files:**
- Create: `src/db/index.ts`
- Create: `src/db/config.ts`
- Create: `drizzle.config.ts`
- Test: `tests/unit/db-config.test.ts`

**Interfaces:**
- Consumes: `getServerEnv()`（Task 2）
- Produces: `getDb(): NeonHttpDatabase<typeof schema>`（懒加载单例）、`resolveMigrationUrl(env: NodeJS.ProcessEnv): string`；后续 Task 4/Phase 3 一律通过 `getDb()` 访问数据库。

- [ ] **Step 1: 写失败测试**

`tests/unit/db-config.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest';
import { resolveMigrationUrl } from '@/db/config';

describe('migration url', () => {
  it('优先使用 DATABASE_URL_UNPOOLED', () => {
    expect(
      resolveMigrationUrl({ DATABASE_URL: 'pooled', DATABASE_URL_UNPOOLED: 'direct' }),
    ).toBe('direct');
  });

  it('只有 pooled 时回退 DATABASE_URL', () => {
    expect(resolveMigrationUrl({ DATABASE_URL: 'pooled' })).toBe('pooled');
  });

  it('两者都缺失时抛出包含变量名的错误', () => {
    expect(() => resolveMigrationUrl({})).toThrow(/DATABASE_URL/);
  });
});

describe('db module', () => {
  it('import 时不因缺少环境变量而抛错', async () => {
    vi.resetModules();
    delete process.env.DATABASE_URL;
    await expect(import('@/db')).resolves.toBeDefined();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm test`
Expected: FAIL，报无法解析 `@/db/config`。

- [ ] **Step 3: 实现 `src/db/config.ts`**

`resolveMigrationUrl(env)`：返回 `env.DATABASE_URL_UNPOOLED`，为空则返回 `env.DATABASE_URL`，两者都为空时抛 `new Error('DATABASE_URL_UNPOOLED 或 DATABASE_URL 未配置')`（错误信息必须包含 `DATABASE_URL`）。

- [ ] **Step 4: 实现 `src/db/index.ts`**

使用 `neon(getServerEnv().DATABASE_URL)` + `drizzle(sql, { schema })`；`getDb()` 内部用模块级变量缓存实例，**不得**在模块顶层调用 `getServerEnv()`。

- [ ] **Step 5: 创建 `drizzle.config.ts`**

```ts
import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dialect: 'postgresql',
  dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? '' },
  strict: true,
  verbose: true,
});
```

- [ ] **Step 6: 运行测试确认通过**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: 4 个用例 PASS，typecheck 与 biome 通过。此时 `src/db/schema.ts` 尚不存在，`drizzle.config.ts` 不参与 typecheck 运行即可；若 typecheck 报 schema 路径不存在，先创建一个导出 `{}` 的占位文件，Task 4 覆盖它。

- [ ] **Step 7: Commit**

```bash
git add src/db/index.ts src/db/config.ts drizzle.config.ts tests/unit/db-config.test.ts
git commit -m "feat(phase1): 接入 Neon HTTP 驱动与 Drizzle 迁移配置"
```

---

### Task 4: 数据模型、pgvector 扩展与 HNSW 索引

**Files:**
- Create: `src/db/schema.ts`
- Create: `src/db/migrations/0000_enable_pgvector.sql`（由 CLI 生成后填充）
- Create: `src/db/migrations/0002_chunks_hnsw.sql`（由 CLI 生成后填充）
- Test: `tests/unit/schema.test.ts`

**Interfaces:**
- Consumes: 无（不依赖 env）
- Produces: `notebooks`、`chats`、`sources`、`documentChunks`、`messages` 五张表，`sourceType`、`sourceStatus`、`messageRole` 三个 `pgEnum`；行类型通过 `typeof table.$inferSelect` 推导。

- [ ] **Step 1: 写失败测试**

`tests/unit/schema.test.ts`：

```ts
import { getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  chats,
  documentChunks,
  messages,
  notebooks,
  sourceStatus,
  sourceType,
  sources,
} from '@/db/schema';

describe('schema', () => {
  it('表名固定', () => {
    expect(getTableName(notebooks)).toBe('notebooks');
    expect(getTableName(chats)).toBe('chats');
    expect(getTableName(sources)).toBe('sources');
    expect(getTableName(documentChunks)).toBe('document_chunks');
    expect(getTableName(messages)).toBe('messages');
  });

  it('枚举取值固定', () => {
    expect(sourceType.enumValues).toEqual(['PDF', 'MD', 'URL', 'TEXT']);
    expect(sourceStatus.enumValues).toEqual(['PENDING', 'PROCESSING', 'READY', 'FAILED']);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm test`
Expected: FAIL，报无法解析 `@/db/schema`。

- [ ] **Step 3: 实现 `src/db/schema.ts`**

从 `drizzle-orm/pg-core` 导入 `pgTable`、`uuid`、`text`、`integer`、`timestamp`、`jsonb`、`pgEnum`、`index`、`uniqueIndex`、`vector`。列定义严格按规范 §4.2：

- `notebooks`：`id` uuid PK default random、`user_id` text NOT NULL、`title` text NOT NULL、`description` text、`created_at`/`updated_at` timestamptz NOT NULL default now；索引 `notebooks_user_updated_idx (user_id, updated_at)`。
- `chats`：`id`、`notebook_id` uuid NOT NULL、`user_id` text NOT NULL、`title` text NOT NULL default `'新对话'`、`created_at`/`updated_at`；索引 `chats_notebook_updated_idx (notebook_id, updated_at)`。
- `sources`：`id`、`notebook_id` uuid NOT NULL、`title` text NOT NULL、`type` sourceType NOT NULL、`storage_key` text、`raw_url` text、`mime_type` text、`file_size` integer、`content_hash` text NOT NULL、`content` text、`summary` text、`recommended_questions` jsonb `$type<string[]>()`、`status` sourceStatus NOT NULL default `'PENDING'`、`error_message` text、`processed_at` timestamptz、`created_at` timestamptz NOT NULL default now；唯一索引 `sources_notebook_hash_uq (notebook_id, content_hash)`；普通索引 `sources_notebook_created_idx (notebook_id, created_at)`。
- `documentChunks`：`id`、`source_id` uuid NOT NULL、`notebook_id` uuid NOT NULL、`chunk_index` integer NOT NULL、`content` text NOT NULL、`embedding` `vector('embedding', { dimensions: 1536 })` NOT NULL、`created_at` timestamptz NOT NULL default now；索引 `chunks_notebook_idx (notebook_id)`、`chunks_source_chunk_idx (source_id, chunk_index)`。
- `messages`：`id`、`chat_id` uuid NOT NULL、`role` messageRole NOT NULL、`parts` jsonb NOT NULL、`citations` jsonb `$type<Citation[]>()`、`model` text、`created_at` timestamptz NOT NULL default now；索引 `messages_chat_created_idx (chat_id, created_at)`。

Phase 1 **不声明** `user` 外键与各表间外键（BetterAuth 表在 Phase 2 才存在）；在文件顶部加一行注释说明 Phase 2 补约束。`Citation` 类型从 `src/lib/ai/citations.ts` 导入会引入循环依赖，Phase 1 先在 `schema.ts` 内用 `z.infer` 定义（与规范 §4.3 字段一致），Phase 4 再迁移到独立文件。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write .`
Expected: 全部 PASS。

- [ ] **Step 5: 生成扩展迁移并填充**

Run: `pnpm exec drizzle-kit generate --custom --name enable_pgvector`
Expected: 生成 `src/db/migrations/0000_enable_pgvector.sql` 与 `meta/_journal.json`。
向该 SQL 写入且仅写入：

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

- [ ] **Step 6: 生成建表迁移**

Run: `pnpm db:generate`
Expected: 生成 `0001_*.sql`。

校验（必须命中）：

```bash
grep -n "vector(1536)" src/db/migrations/0001_*.sql
grep -n "sources_notebook_hash_uq" src/db/migrations/0001_*.sql
```

- [ ] **Step 7: 生成 HNSW 迁移并填充**

Run: `pnpm exec drizzle-kit generate --custom --name chunks_hnsw`
向 `0002_chunks_hnsw.sql` 写入：

```sql
CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw_idx
  ON document_chunks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

校验：

```bash
grep -n "vector_cosine_ops" src/db/migrations/0002_chunks_hnsw.sql
grep -c "CREATE EXTENSION IF NOT EXISTS vector" src/db/migrations/0000_enable_pgvector.sql
```

Expected: 第一条命中 1 行；第二条输出 `1`。

- [ ] **Step 8: 执行迁移（需要真实 Neon 连接串）**

Run: `pnpm db:migrate`
Expected: 输出应用了 3 个迁移文件，退出码 0。
若本地未配置 `DATABASE_URL_UNPOOLED`：保留 Step 5–7 的生成结果，记录该步骤为待验收，并在提交信息中注明 `migrate 未在本地执行`。

- [ ] **Step 9: Commit**

```bash
git add src/db/schema.ts src/db/migrations tests/unit/schema.test.ts
git commit -m "feat(phase1): 定义核心表、pgvector 扩展与 HNSW 索引迁移"
```

---

### Task 5: shadcn/ui 初始化与整站构建验证

**Files:**
- Create: `components.json`、`src/lib/utils.ts`、`src/components/ui/button.tsx`（由 CLI 生成）
- Modify: `src/app/globals.css`
- Modify: `package.json`（CLI 自动追加 `clsx`、`tailwind-merge`、`class-variance-authority`、`lucide-react`、`tw-animate-css`）

**Interfaces:**
- Consumes: 现有 `src/app/globals.css`（Tailwind v4 + `@tailwindcss/turbopack`）
- Produces: `cn(...inputs: ClassValue[]): string`（`@/lib/utils`）、`Button` 组件（`@/components/ui/button`）；Phase 2+ 的所有 UI 复用这套基础组件。

- [ ] **Step 1: 初始化 shadcn/ui（非交互）**

Run: `pnpm dlx shadcn@latest init -d -y`
Expected: 生成 `components.json`，改写 `globals.css` 为 Tailwind v4 CSS 变量主题，安装上述依赖；不覆盖现有 `src/app/layout.tsx`。

若 CLI 因 Tailwind 4.3.5 或 TS 7 报错：手动创建 `components.json`（`style: "new-york"`、`rsc: true`、`tsx: true`、`tailwind.css: "src/app/globals.css"`、`aliases` 指向 `@/components`、`@/lib/utils`、`@/components/ui`），并手写 `src/lib/utils.ts` 中的 `cn`。

- [ ] **Step 2: 添加 Button 组件验证链路**

Run: `pnpm dlx shadcn@latest add button -y`
Expected: 生成 `src/components/ui/button.tsx`。

- [ ] **Step 3: 全量验证**

Run: `pnpm test && pnpm typecheck && pnpm biome check --write . && pnpm build`
Expected: 四条命令退出码均为 0；`pnpm build` 成功产出 `.next`，无 TypeScript 错误、无 Turbopack 报错。

- [ ] **Step 4: Commit**

```bash
git add components.json src/lib/utils.ts src/components src/app/globals.css package.json pnpm-lock.yaml
git commit -m "feat(phase1): 初始化 shadcn/ui 并跑通生产构建"
```

---

## Self-Review

- **Spec coverage：** Phase 1 四项要求均有对应 Task：版本升级（Task 1）、`package.json` 脚本 / `vitest.config.ts` / `.env.example` / `lib/env.ts`（Task 2）、`src/db/index.ts` / `drizzle.config.ts` / shadcn（Task 3、5）、pgvector 扩展 + `schema.ts` + HNSW + `generate`/`migrate`（Task 4）。
- **有意偏离：** ① `user` 外键与表间外键推迟到 Phase 2（届时 BetterAuth 表已生成）；② HNSW 的 `m`/`ef_construction` 通过自定义 SQL 迁移实现，因为 Drizzle 索引 DSL 不保证透传 `WITH` 参数；③ Phase 1 不安装 `ai`/`better-auth`/`inngest`/`@vercel/blob`，避免为未使用的模块引入配置。
- **类型一致性：** `getServerEnv`/`parseServerEnv` 在 Task 2 定义，Task 3 直接消费；`getDb`/`resolveMigrationUrl` 在 Task 3 定义，Task 4 的迁移命令不依赖它们；表名常量 `document_chunks` 在 Task 4 测试与 Task 4 的 HNSW SQL 中保持一致。
- **Review Focus 对应：** 5 条均已在 Task 2 / 3 / 4 的测试或校验步骤中落地。
- **比例：** 计划只固定接口名、列名、迁移顺序与验证命令，函数体与组件实现留给执行者。
