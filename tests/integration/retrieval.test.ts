// 必须最先加载 .env：retrieval.ts 静态导入 auth-guard → auth，后者在模块加载期
// 调用 getServerEnv()，vitest 默认不注入 .env，不加此行会在 import 阶段抛错。
// .env 缺失时 dotenv/config 为 no-op，CI 直接设置环境变量亦可正常运行。
import "dotenv/config";
import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { queryChunksByVector } from "@/server/ai/retrieval";
import * as schema from "@/server/db/schema";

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
    const url = process.env.TEST_DATABASE_URL;
    if (!url) {
      throw new Error("TEST_DATABASE_URL 未设置，无法运行集成测试");
    }
    db = drizzle(neon(url), { schema });
    // 若表不存在，先在此处跑迁移：依次执行 src/db/migrations/0000_*.sql ~ 0003_*.sql
    // （用 fs 读取后 db.execute(sql`...`)；多语句文件 neon 客户端可一次执行）。
    // 若 TEST_DATABASE_URL 已预先 pnpm db:migrate 过，可跳过此步。

    await db
      .insert(schema.user)
      .values({ id: userId, name: "Phase4", email: "phase4@example.com" })
      .onConflictDoNothing();
    const [a] = await db
      .insert(schema.notebooks)
      .values({ userId, title: "A" })
      .returning({ id: schema.notebooks.id });
    const [b] = await db
      .insert(schema.notebooks)
      .values({ userId, title: "B" })
      .returning({ id: schema.notebooks.id });
    nbA = a.id;
    nbB = b.id;

    const [srcA] = await db
      .insert(schema.sources)
      .values({
        notebookId: nbA,
        title: "srcA",
        type: "TEXT",
        contentHash: "a".repeat(64),
        status: "READY",
      })
      .returning({ id: schema.sources.id });
    const [srcB] = await db
      .insert(schema.sources)
      .values({
        notebookId: nbB,
        title: "srcB",
        type: "TEXT",
        contentHash: "b".repeat(64),
        status: "READY",
      })
      .returning({ id: schema.sources.id });

    // A: distance 0.0（与 query 同向）、0.2、0.6
    // B: distance 0.0（故意与 query 完全相同，验证隔离）
    await db.insert(schema.documentChunks).values([
      {
        sourceId: srcA.id,
        notebookId: nbA,
        chunkIndex: 0,
        content: "A-close",
        embedding: vec(1, 0),
      },
      {
        sourceId: srcA.id,
        notebookId: nbA,
        chunkIndex: 1,
        content: "A-mid",
        embedding: vec(0.8, 0.6),
      },
      {
        sourceId: srcA.id,
        notebookId: nbA,
        chunkIndex: 2,
        content: "A-far",
        embedding: vec(0, 1),
      },
      {
        sourceId: srcB.id,
        notebookId: nbB,
        chunkIndex: 0,
        content: "B-leak",
        embedding: vec(1, 0),
      },
    ]);
  });

  afterAll(async () => {
    await db
      .delete(schema.notebooks)
      .where(eq(schema.notebooks.userId, userId)); // CASCADE 清理 chunks/sources
    await db.delete(schema.user).where(eq(schema.user.id, userId));
  });

  it("按 cosineDistance 升序返回 Top-K", async () => {
    const results = await queryChunksByVector(db, nbA, vec(1, 0), 3);
    expect(results.map((r) => r.content)).toEqual([
      "A-close",
      "A-mid",
      "A-far",
    ]);
    expect(results.map((r) => r.score)).toEqual([1, 0.8, 0]); // 1 - distance
  });

  it("跨 notebook 隔离：B 的近邻 chunk 不出现在 A 的结果里", async () => {
    const results = await queryChunksByVector(db, nbA, vec(1, 0), 5);
    expect(
      results.every((r) => r.sourceId !== undefined && r.content !== "B-leak"),
    ).toBe(true);
    expect(results.map((r) => r.content)).not.toContain("B-leak");
  });
});
