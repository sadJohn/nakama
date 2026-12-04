import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { extractPdfTextMock } = vi.hoisted(() => ({
  extractPdfTextMock: vi.fn(),
}));

vi.mock("unpdf", () => ({ extractText: extractPdfTextMock }));

import {
  extractFromUrl,
  extractPdfText,
  extractTextFromMarkdown,
} from "@/server/ai/extract";

beforeEach(() => {
  extractPdfTextMock.mockReset();
});

describe("extractTextFromMarkdown", () => {
  it("去掉 BOM 并统一换行", () => {
    const text = extractTextFromMarkdown("\uFEFFHello\r\n\r\nWorld");
    expect(text).toBe("Hello\n\nWorld");
  });
});

describe("extractPdfText", () => {
  it("合并页文本并去除首尾空白", async () => {
    extractPdfTextMock.mockResolvedValue({
      totalPages: 2,
      text: "page1\n\npage2",
    });

    const text = await extractPdfText(new Uint8Array([1, 2, 3]));

    expect(text).toBe("page1\n\npage2");
    expect(extractPdfTextMock).toHaveBeenCalledWith(expect.any(Uint8Array), {
      mergePages: true,
    });
  });
});

describe("extractFromUrl", () => {
  it("用 Readability 提取正文并转成 Markdown", () => {
    const html = readFileSync(resolve("tests/fixtures/convert.html"), "utf8");
    const result = extractFromUrl(html, "https://example.com/a");

    expect(result.markdown).toContain("文章标题");
    expect(result.markdown).toContain("第一段");
    expect(result.markdown).toContain("第二段");
    expect(result.markdown).toContain("要点 A");
    expect(result.markdown.split("引用段落")).toHaveLength(2);
  });
});
