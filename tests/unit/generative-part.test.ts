import { describe, expect, it } from "vitest";
import { normalizeGenerativePart } from "@/lib/ai/generative/part-utils";

const validTable = { title: "T", columns: ["A", "B"], rows: [["1", "2"]] };

describe("normalizeGenerativePart", () => {
  it("识别静态 tool part 的 output-available", () => {
    const view = normalizeGenerativePart({
      type: "tool-presentComparisonTable",
      state: "output-available",
      input: validTable,
      output: validTable,
    });
    expect(view).toMatchObject({
      kind: "comparison",
      state: "output-available",
    });
  });

  it("识别被归一化的 dynamic-tool", () => {
    const view = normalizeGenerativePart({
      type: "dynamic-tool",
      toolName: "presentKeyTakeaways",
      state: "output-available",
      input: { title: "T", takeaways: ["a", "b", "c"] },
    });
    expect(view?.kind).toBe("takeaways");
  });

  it("input-streaming 保留部分字段", () => {
    const view = normalizeGenerativePart({
      type: "tool-presentComparisonTable",
      state: "input-streaming",
      input: { title: "T" },
    });
    expect(view).toMatchObject({
      kind: "comparison",
      state: "input-streaming",
    });
    if (view?.state === "input-streaming") {
      expect(view.partial.title).toBe("T");
    }
  });

  it("output-error 保留错误文本", () => {
    const view = normalizeGenerativePart({
      type: "tool-presentKeyTakeaways",
      state: "output-error",
      errorText: "模型中断",
    });
    expect(view).toMatchObject({
      state: "output-error",
      errorText: "模型中断",
    });
  });

  it("非法输出降级为 output-error", () => {
    const view = normalizeGenerativePart({
      type: "tool-presentComparisonTable",
      state: "output-available",
      input: { title: "T", columns: ["A"], rows: [["1"]] },
    });
    expect(view?.state).toBe("output-error");
  });

  it("无关 part 返回 null", () => {
    expect(normalizeGenerativePart({ type: "text", text: "hi" })).toBeNull();
    expect(
      normalizeGenerativePart({
        type: "dynamic-tool",
        toolName: "searchKnowledgeBase",
      }),
    ).toBeNull();
  });
});
