import { describe, expect, it } from "vitest";
import {
  assertEmbeddingDimensions,
  EMBEDDING_DIMENSIONS,
  embedTexts,
} from "@/server/ai/embedding";

describe("embedding", () => {
  it("接受 1536 维向量", () => {
    expect(() =>
      assertEmbeddingDimensions([new Array(EMBEDDING_DIMENSIONS).fill(0)]),
    ).not.toThrow();
  });

  it("拒绝非 1536 维向量", () => {
    expect(() => assertEmbeddingDimensions([new Array(768).fill(0)])).toThrow(
      /1536/,
    );
  });

  it("空输入不调用模型", async () => {
    await expect(embedTexts([])).resolves.toEqual([]);
  });
});
