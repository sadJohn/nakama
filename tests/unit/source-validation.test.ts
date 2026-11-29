import { describe, expect, it } from "vitest";
import {
  createSourceInputSchema,
  defaultSourceTitle,
  MAX_UPLOAD_BYTES,
} from "@/lib/sources/validation";

const notebookId = "11111111-1111-4111-8111-111111111111";
const fileHash = "a".repeat(64);

describe("createSourceInputSchema", () => {
  it("接受合法的 PDF 入参", () => {
    const parsed = createSourceInputSchema.safeParse({
      notebookId,
      type: "PDF",
      storageKey: "notebooks/n/file.pdf",
      mimeType: "application/pdf",
      fileSize: 1024,
      contentHash: fileHash,
    });
    expect(parsed.success).toBe(true);
  });

  it("拒绝缺少 contentHash 的 PDF", () => {
    const parsed = createSourceInputSchema.safeParse({
      notebookId,
      type: "PDF",
      storageKey: "notebooks/n/file.pdf",
      mimeType: "application/pdf",
    });
    expect(parsed.success).toBe(false);
  });

  it("拒绝缺少 storageKey 的 PDF", () => {
    const parsed = createSourceInputSchema.safeParse({
      notebookId,
      type: "PDF",
      mimeType: "application/pdf",
    });
    expect(parsed.success).toBe(false);
  });

  it("拒绝空白 TEXT", () => {
    const parsed = createSourceInputSchema.safeParse({
      notebookId,
      type: "TEXT",
      content: "   ",
    });
    expect(parsed.success).toBe(false);
  });

  it("拒绝非 http(s) 的 URL", () => {
    const parsed = createSourceInputSchema.safeParse({
      notebookId,
      type: "URL",
      rawUrl: "file:///etc/passwd",
    });
    expect(parsed.success).toBe(false);
  });

  it("拒绝超长标题与非白名单 MIME", () => {
    expect(
      createSourceInputSchema.safeParse({
        notebookId,
        type: "TEXT",
        content: "hello",
        title: "x".repeat(201),
      }).success,
    ).toBe(false);
    expect(
      createSourceInputSchema.safeParse({
        notebookId,
        type: "PDF",
        storageKey: "k",
        mimeType: "image/png",
      }).success,
    ).toBe(false);
  });
});

describe("defaultSourceTitle", () => {
  it("URL 用主机名，TEXT/PDF 用固定标题", () => {
    expect(
      defaultSourceTitle({
        notebookId,
        type: "URL",
        rawUrl: "https://example.com/a",
      }),
    ).toBe("example.com");
    expect(defaultSourceTitle({ notebookId, type: "TEXT" })).toBe("粘贴文本");
    expect(defaultSourceTitle({ notebookId, type: "PDF" })).toBe("PDF 文档");
  });

  it("上限常量与 25MB 一致", () => {
    expect(MAX_UPLOAD_BYTES).toBe(25 * 1024 * 1024);
  });
});
