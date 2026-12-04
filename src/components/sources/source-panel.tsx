"use client";

import { useQueryClient } from "@tanstack/react-query";
import { type SubmitEvent, useState } from "react";
import { createTextSource, createUrlSource } from "@/actions/sources";
import { useNotebookId } from "@/components/providers/notebook-provider";
import { SourceList } from "@/components/sources/source-list";
import { SourceUploader } from "@/components/sources/source-uploader";
import { sourceKeys } from "@/shared/query-keys";

export function SourcePanel() {
  const notebookId = useNotebookId();
  const queryClient = useQueryClient();

  const [text, setText] = useState("");
  const [textBusy, setTextBusy] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);

  const [url, setUrl] = useState("");
  const [urlBusy, setUrlBusy] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  async function submitText(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) {
      setTextError("请输入文本内容");
      return;
    }
    setTextBusy(true);
    setTextError(null);
    const result = await createTextSource(notebookId, text);
    setTextBusy(false);
    if (result.error) {
      setTextError(result.error);
    } else {
      setText("");
      await queryClient.invalidateQueries({
        queryKey: sourceKeys.list(notebookId),
      });
    }
  }

  async function submitUrl(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setUrlBusy(true);
    setUrlError(null);
    const result = await createUrlSource(notebookId, url);
    setUrlBusy(false);
    if (result.error) {
      setUrlError(result.error);
    } else {
      setUrl("");
      await queryClient.invalidateQueries({
        queryKey: sourceKeys.list(notebookId),
      });
    }
  }

  return (
    <section className="space-y-4 rounded-lg border p-4">
      <h2 className="text-sm font-semibold">知识源</h2>

      <SourceUploader />

      <form className="space-y-2" onSubmit={submitText}>
        <textarea
          className="min-h-24 w-full rounded-md border bg-transparent p-2 text-sm"
          placeholder="粘贴 Markdown / 纯文本…"
          value={text}
          onChange={(event) => setText(event.target.value)}
          disabled={textBusy}
        />
        <div className="flex items-center gap-2">
          <button
            type="submit"
            className="rounded-md border px-3 py-1.5 text-xs transition hover:bg-muted disabled:opacity-50"
            disabled={textBusy}
          >
            {textBusy ? "添加中…" : "添加文本"}
          </button>
          {textError ? (
            <span className="text-xs text-destructive">{textError}</span>
          ) : null}
        </div>
      </form>

      <form className="space-y-2" onSubmit={submitUrl}>
        <div className="flex gap-2">
          <input
            type="url"
            required
            className="min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1.5 text-sm"
            placeholder="https://example.com/article"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            disabled={urlBusy}
          />
          <button
            type="submit"
            className="rounded-md border px-3 py-1.5 text-xs transition hover:bg-muted disabled:opacity-50"
            disabled={urlBusy}
          >
            {urlBusy ? "导入中…" : "导入网页"}
          </button>
        </div>
        {urlError ? (
          <p className="text-xs text-destructive">{urlError}</p>
        ) : null}
      </form>

      <SourceList />
    </section>
  );
}
