import { describe, expect, it } from "vitest";
import { notebookInputSchema } from "@/lib/notebooks/validation";

describe("notebookInputSchema", () => {
  it("标题去空白后入库", () => {
    expect(notebookInputSchema.parse({ title: "  研究笔记  " }).title).toBe(
      "研究笔记",
    );
  });

  it("纯空白标题被拒绝", () => {
    expect(() => notebookInputSchema.parse({ title: "   " })).toThrow();
  });

  it("标题超过 120 字被拒绝", () => {
    expect(() =>
      notebookInputSchema.parse({ title: "x".repeat(121) }),
    ).toThrow();
  });

  it("空描述归一为 undefined", () => {
    expect(
      notebookInputSchema.parse({ title: "ok", description: "   " })
        .description,
    ).toBeUndefined();
  });
});
