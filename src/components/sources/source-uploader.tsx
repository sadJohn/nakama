"use client";

import { useQueryClient } from "@tanstack/react-query";
import { upload } from "@vercel/blob/client";
import { useRef, useState } from "react";
import { createSource } from "@/actions/sources";
import { useNotebookId } from "@/components/providers/notebook-provider";
import { sourceKeys } from "@/shared/query-keys";

type UploadFileType = {
  type: "PDF" | "MD";
  mimeType: "application/pdf" | "text/markdown" | "text/plain";
};

const MIME_BY_EXTENSION: Record<string, UploadFileType> = {
  pdf: { type: "PDF", mimeType: "application/pdf" },
  md: { type: "MD", mimeType: "text/markdown" },
  markdown: { type: "MD", mimeType: "text/markdown" },
  txt: { type: "MD", mimeType: "text/plain" },
};

function resolveFileType(name: string): UploadFileType | null {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension] ?? null;
}

function safeFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const extension =
    dot >= 0
      ? name
          .slice(dot)
          .replace(/[^.\w]/g, "")
          .slice(0, 10)
      : "";
  const stem =
    dot >= 0
      ? name
          .slice(0, dot)
          .replace(/[^\w.-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 80)
      : name
          .replace(/[^\w.-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 80);

  return `${stem || "upload"}${extension}`;
}

async function sha256HexOfFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function SourceUploader() {
  const notebookId = useNotebookId();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File): Promise<void> {
    const resolved = resolveFileType(file.name);
    if (!resolved) {
      setError("仅支持 PDF / Markdown / TXT 文件");
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const blob = await upload(
        `notebooks/${notebookId}/${safeFileName(file.name)}`,
        file,
        {
          access: "private",
          handleUploadUrl: "/api/upload",
          clientPayload: JSON.stringify({ notebookId }),
        },
      );

      const result = await createSource({
        notebookId,
        type: resolved.type,
        title: file.name,
        storageKey: blob.pathname,
        mimeType: resolved.mimeType,
        fileSize: file.size,
        contentHash: await sha256HexOfFile(file),
      });

      if (result.error) {
        setError(result.error);
      } else {
        setMessage("已上传，后台处理中");
        await queryClient.invalidateQueries({
          queryKey: sourceKeys.list(notebookId),
        });
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "上传失败");
    } finally {
      setBusy(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label className="flex cursor-pointer items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 px-4 py-6 text-sm text-muted-foreground transition hover:border-primary/60 hover:text-foreground">
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.md,.markdown,.txt"
          className="sr-only"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) {
              void handleFile(file);
            }
          }}
        />
        {busy ? "上传中…" : "点击选择 PDF / Markdown / TXT（≤ 25MB）"}
      </label>

      {message ? <p className="text-xs text-emerald-600">{message}</p> : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
