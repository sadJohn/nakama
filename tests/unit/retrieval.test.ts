// 必须最先加载 .env：retrieval.ts 静态导入 auth-guard → auth，后者在模块加载期
// 调用 getServerEnv()，vitest 默认不注入 .env，不加此行会在 import 阶段抛错。
// .env 缺失时 dotenv/config 为 no-op，CI 直接设置环境变量亦可正常运行。
import "dotenv/config";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { describe, expect, it } from "vitest";
import { queryChunksByVector } from "@/server/ai/retrieval";
import * as schema from "@/server/db/schema";

const db = drizzle(neon("postgresql://user:pass@localhost:5432/nakama"), {
  schema,
});
const vector = new Array(1536).fill(0);

describe("queryChunksByVector", () => {
  it("SQL 必须按 notebookId 过滤并用 cosineDistance 排序", () => {
    const promise = queryChunksByVector(db, "nb-1", vector, 5);
    // 不 await：只校验生成的 SQL，不实际连库
    const { sql, params } = (
      promise as unknown as {
        toSQL: () => { sql: string; params: unknown[] };
      }
    ).toSQL();
    expect(sql).toContain('"document_chunks"."notebook_id" =');
    // drizzle 0.45 把 cosineDistance(column, vector) 编译为 pgvector 的 cosine
    // distance 运算符 `<=>`（见 node_modules/drizzle-orm/sql/functions/vector.js），
    // 而非 cosine_distance() 函数调用，故此处断言 <=>。
    expect(sql).toContain("<=>");
    // score 必须写成 1 - (embedding <=> vector)：pgvector 的 `<=>` 优先级低于
    // `-`，不加括号会被解析为 (1 - embedding) <=> vector 而报错。
    expect(sql).toMatch(/1 - \([^)]*<=>/);
    expect(sql).toContain("left join");
    expect(params).toContain("nb-1");
  });
});
