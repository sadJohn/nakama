import { getTableName } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  chats,
  documentChunks,
  messages,
  notebooks,
  sourceStatus,
  sources,
  sourceType,
} from "@/server/db/schema";

describe("schema", () => {
  it("表名固定", () => {
    expect(getTableName(notebooks)).toBe("notebooks");
    expect(getTableName(chats)).toBe("chats");
    expect(getTableName(sources)).toBe("sources");
    expect(getTableName(documentChunks)).toBe("document_chunks");
    expect(getTableName(messages)).toBe("messages");
  });

  it("枚举取值固定", () => {
    expect(sourceType.enumValues).toEqual(["PDF", "MD", "URL", "TEXT"]);
    expect(sourceStatus.enumValues).toEqual([
      "PENDING",
      "PROCESSING",
      "READY",
      "FAILED",
    ]);
  });

  it("业务表外键均级联删除", () => {
    expect(getTableConfig(notebooks).foreignKeys).toHaveLength(1);
    expect(getTableConfig(chats).foreignKeys).toHaveLength(2);
    expect(getTableConfig(sources).foreignKeys).toHaveLength(1);
    expect(getTableConfig(documentChunks).foreignKeys).toHaveLength(2);
    expect(getTableConfig(messages).foreignKeys).toHaveLength(1);

    const allForeignKeys = [
      notebooks,
      chats,
      sources,
      documentChunks,
      messages,
    ].flatMap((table) => getTableConfig(table).foreignKeys);

    for (const fk of allForeignKeys) {
      expect(fk.onDelete).toBe("cascade");
    }
  });
});
