import { getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  chats,
  documentChunks,
  messages,
  notebooks,
  sourceStatus,
  sources,
  sourceType,
} from "@/db/schema";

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
});
