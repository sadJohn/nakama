import { describe, expect, it } from "vitest";
import { RAG_SYSTEM_PROMPT } from "@/server/ai/prompts";
import {
  comparisonTableInputSchema,
  comparisonTableToMarkdown,
  keyTakeawaysInputSchema,
  keyTakeawaysToMarkdown,
} from "@/shared/ai/generative-tools";

describe("comparisonTableInputSchema", () => {
  it("接受 2–4 列且每行长度一致的表格", () => {
    const parsed = comparisonTableInputSchema.safeParse({
      title: "方案对比",
      columns: ["A", "B"],
      rows: [["1", "2"]],
      highlight: "1",
    });
    expect(parsed.success).toBe(true);
  });

  it("拒绝 1 列或 5 列", () => {
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t",
        columns: ["A"],
        rows: [["1"]],
      }).success,
    ).toBe(false);
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t",
        columns: ["A", "B", "C", "D", "E"],
        rows: [["1", "2", "3", "4", "5"]],
      }).success,
    ).toBe(false);
  });

  it("拒绝行长与表头不一致", () => {
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t",
        columns: ["A", "B"],
        rows: [["1", "2", "3"]],
      }).success,
    ).toBe(false);
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t",
        columns: ["A", "B"],
        rows: [["1"]],
      }).success,
    ).toBe(false);
  });

  it("拒绝超过 20 行", () => {
    const rows = Array.from({ length: 21 }, () => ["1", "2"]);
    expect(
      comparisonTableInputSchema.safeParse({
        title: "t",
        columns: ["A", "B"],
        rows,
      }).success,
    ).toBe(false);
  });
});

describe("keyTakeawaysInputSchema", () => {
  it("接受 3–7 条要点", () => {
    expect(
      keyTakeawaysInputSchema.safeParse({
        title: "要点",
        takeaways: ["a", "b", "c"],
      }).success,
    ).toBe(true);
  });

  it("拒绝 2 条或 8 条", () => {
    expect(
      keyTakeawaysInputSchema.safeParse({ title: "t", takeaways: ["a", "b"] })
        .success,
    ).toBe(false);
    expect(
      keyTakeawaysInputSchema.safeParse({
        title: "t",
        takeaways: ["a", "b", "c", "d", "e", "f", "g", "h"],
      }).success,
    ).toBe(false);
  });
});

describe("Markdown 转换", () => {
  it("对比表格转换为管道表格", () => {
    expect(
      comparisonTableToMarkdown({
        title: "对比",
        columns: ["A", "B"],
        rows: [["1", "2"]],
      }),
    ).toBe("| A | B |\n| --- | --- |\n| 1 | 2 |");
  });

  it("要点转换为无序列表", () => {
    expect(
      keyTakeawaysToMarkdown({ title: "要点", takeaways: ["a", "b", "c"] }),
    ).toBe("- a\n- b\n- c");
  });
});

describe("RAG_SYSTEM_PROMPT", () => {
  it("点名两个生成式工具并禁止编造", () => {
    expect(RAG_SYSTEM_PROMPT).toContain("presentComparisonTable");
    expect(RAG_SYSTEM_PROMPT).toContain("presentKeyTakeaways");
    expect(RAG_SYSTEM_PROMPT).toContain("不得编造");
  });
});
