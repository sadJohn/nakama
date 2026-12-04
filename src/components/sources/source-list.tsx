"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { retrySource } from "@/actions/sources";
import { useNotebookId } from "@/components/providers/notebook-provider";
import { SourceStatusBadge } from "@/components/sources/source-status-badge";
import { useSources } from "@/hooks/use-sources";
import { sourceKeys } from "@/shared/query-keys";
import type { SourceType } from "@/shared/types/source";

const TYPE_LABELS: Record<SourceType, string> = {
  PDF: "PDF",
  MD: "Markdown",
  URL: "网页",
  TEXT: "文本",
};

export function SourceList() {
  const notebookId = useNotebookId();
  const queryClient = useQueryClient();
  const [retrying, setRetrying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /**
   * 直接在本组件订阅知识源列表。
   * 与 ChatClient 使用的是同一个 queryKey，因此共享缓存、只发一次请求；
   * 轮询与「何时停止」的逻辑都封装在 useSources 内。
   */
  const { data: items = [], isPending } = useSources(notebookId);

  async function handleRetry(sourceId: string): Promise<void> {
    setRetrying(sourceId);
    setError(null);
    try {
      const result = await retrySource(sourceId);
      if (result.error) {
        setError(result.error);
      } else {
        // 重试后列表状态变为 PENDING，主动失效以立即拉取一次新数据
        await queryClient.invalidateQueries({
          queryKey: sourceKeys.list(notebookId),
        });
      }
    } catch {
      setError("无法重试该知识源");
    } finally {
      setRetrying(null);
    }
  }

  if (isPending) {
    return (
      <ul
        className="divide-y rounded-lg border"
        aria-busy="true"
        aria-live="polite"
      >
        {[0, 1, 2].map((index) => (
          <li
            key={index}
            className="flex items-center justify-between gap-3 p-3"
          >
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
            </div>
            <div className="h-5 w-12 animate-pulse rounded-full bg-muted" />
          </li>
        ))}
      </ul>
    );
  }

  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
        还没有知识源，先上传文件、粘贴文本或导入网页。
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <ul className="divide-y rounded-lg border">
        {items.map((source) => (
          <li
            key={source.id}
            className="flex items-start justify-between gap-3 p-3"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{source.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {TYPE_LABELS[source.type]}
              </p>
              {source.status === "FAILED" && source.errorMessage ? (
                <p className="mt-1 text-xs text-destructive">
                  {source.errorMessage}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <SourceStatusBadge status={source.status} />
              {source.status === "FAILED" ? (
                <button
                  type="button"
                  className="rounded-md border px-2 py-1 text-xs transition hover:bg-muted disabled:opacity-50"
                  disabled={retrying === source.id}
                  onClick={() => {
                    void handleRetry(source.id);
                  }}
                >
                  {retrying === source.id ? "重试中…" : "重试"}
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
