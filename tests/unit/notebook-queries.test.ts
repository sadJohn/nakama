import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { describe, expect, it } from "vitest";
import { ownedNotebookWhere } from "@/lib/notebooks/queries";
import { notebooks } from "@/server/db/schema";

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
