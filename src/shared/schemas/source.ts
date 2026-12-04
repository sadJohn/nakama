import { z } from "zod";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export const ALLOWED_UPLOAD_MIME_TYPES = [
  "application/pdf",
  "text/markdown",
  "text/plain",
] as const;

export const createSourceInputSchema = z
  .object({
    notebookId: z.uuid(),
    title: z.string().trim().min(1).max(200).optional(),
    type: z.enum(["PDF", "MD", "URL", "TEXT"]),
    content: z.string().max(200_000).optional(),
    rawUrl: z.url().optional(),
    storageKey: z.string().min(1).max(500).optional(),
    mimeType: z.enum(ALLOWED_UPLOAD_MIME_TYPES).optional(),
    fileSize: z.number().int().positive().max(MAX_UPLOAD_BYTES).optional(),
    contentHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/, "contentHash 必须是 sha256 十六进制")
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.storageKey && /[:\\\s]/.test(value.storageKey)) {
      ctx.addIssue({
        code: "custom",
        message: "storageKey 不能包含协议、反斜杠或空白",
        path: ["storageKey"],
      });
    }

    if (value.type === "PDF" || value.type === "MD") {
      if (!value.storageKey) {
        ctx.addIssue({
          code: "custom",
          message: "文件类知识源必须提供 storageKey",
          path: ["storageKey"],
        });
      }
      if (!value.mimeType) {
        ctx.addIssue({
          code: "custom",
          message: "文件类知识源必须提供 mimeType",
          path: ["mimeType"],
        });
      }
      if (!value.contentHash) {
        ctx.addIssue({
          code: "custom",
          message: "文件类知识源必须提供内容哈希",
          path: ["contentHash"],
        });
      }
    }

    if (value.type === "TEXT" && !value.content?.trim()) {
      ctx.addIssue({
        code: "custom",
        message: "文本知识源内容不能为空",
        path: ["content"],
      });
    }

    if (value.type === "URL") {
      if (!value.rawUrl) {
        ctx.addIssue({
          code: "custom",
          message: "URL 知识源必须提供 rawUrl",
          path: ["rawUrl"],
        });
      } else {
        const protocol = new URL(value.rawUrl).protocol;
        if (protocol !== "http:" && protocol !== "https:") {
          ctx.addIssue({
            code: "custom",
            message: "仅允许 http/https URL",
            path: ["rawUrl"],
          });
        }
      }
    }
  });

export type CreateSourceInput = z.infer<typeof createSourceInputSchema>;

export interface SourceActionState {
  error?: string;
  sourceId?: string;
}

export function defaultSourceTitle(
  input: Pick<CreateSourceInput, "notebookId" | "type" | "rawUrl">,
): string {
  if (input.type === "URL" && input.rawUrl) {
    try {
      return new URL(input.rawUrl).hostname || "网页";
    } catch {
      return "网页";
    }
  }
  if (input.type === "TEXT") {
    return "粘贴文本";
  }
  if (input.type === "PDF") {
    return "PDF 文档";
  }
  return "Markdown 文档";
}
