import { describe, expect, it } from "vitest";
import {
  buildCitationLookup,
  CitationRegistry,
  parseCitationIndices,
} from "@/shared/ai/citations";
import type { CitationSource } from "@/shared/types/chat";

function chunk(overrides: Partial<CitationSource> = {}): CitationSource {
  return {
    chunkId: "00000000-0000-0000-0000-000000000001",
    sourceId: "00000000-0000-0000-0000-00000000000a",
    sourceTitle: "文档 A",
    chunkIndex: 0,
    content: "片段一",
    score: 0.9,
    ...overrides,
  };
}

describe("CitationRegistry", () => {
  it("按调用顺序从 1 开始编号", () => {
    const registry = new CitationRegistry();
    expect(registry.register(chunk({ chunkId: "c1" }))).toBe(1);
    expect(registry.register(chunk({ chunkId: "c2" }))).toBe(2);
    expect(registry.size).toBe(2);
  });

  it("同一 chunkId 复用同一编号", () => {
    const registry = new CitationRegistry();
    expect(registry.register(chunk({ chunkId: "c1" }))).toBe(1);
    expect(registry.register(chunk({ chunkId: "c1" }))).toBe(1);
    expect(registry.size).toBe(1);
  });

  it("toArray 按 index 升序且字段完整", () => {
    const registry = new CitationRegistry();
    registry.register(
      chunk({ chunkId: "c2", sourceTitle: "B", chunkIndex: 5, score: 0.5 }),
    );
    registry.register(
      chunk({ chunkId: "c1", sourceTitle: "A", chunkIndex: 0, score: 0.9 }),
    );
    const all = registry.toArray();
    expect(all.map((c) => c.index)).toEqual([1, 2]);
    expect(all[0]).toMatchObject({
      chunkId: "c2",
      sourceTitle: "B",
      chunkIndex: 5,
      snippet: "片段一",
      score: 0.5,
    });
    expect(registry.get(2)?.chunkId).toBe("c1");
    expect(registry.get(99)).toBeUndefined();
  });
});

describe("parseCitationIndices", () => {
  it("提取编号并按首次出现去重", () => {
    expect(parseCitationIndices("见 [1] 与 [2]，再看 [1]")).toEqual([1, 2]);
  });
  it("无匹配返回空数组，忽略括号外数字", () => {
    expect(parseCitationIndices("第 3 段没有引用")).toEqual([]);
    expect(parseCitationIndices("")).toEqual([]);
  });
});

describe("buildCitationLookup", () => {
  it("未命中返回 undefined", () => {
    const registry = new CitationRegistry();
    registry.register(chunk({ chunkId: "c1" }));
    const lookup = buildCitationLookup(registry.toArray());
    expect(lookup.get(1)?.chunkId).toBe("c1");
    expect(lookup.get(2)).toBeUndefined();
  });
});
