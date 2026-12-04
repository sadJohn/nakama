import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { describe, expect, it } from "vitest";
import { ownedChatWhere } from "@/lib/chats/queries";
import { chats } from "@/server/db/schema";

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
