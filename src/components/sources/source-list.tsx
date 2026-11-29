"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { retrySource } from "@/app/actions/source-actions";
import {
  type SourceStatus,
  SourceStatusBadge,
} from "@/components/sources/source-status-badge";

const TYPE_LABELS = {
  PDF: "PDF",
  MD: "Markdown",
  URL: "网页",
  TEXT: "文本",
} as const;

const ACTIVE_STATUSES: SourceStatus[] = ["PENDING", "PROCESSING"];

export interface SourceListItem {
  id: string;
  title: string;
  type: keyof typeof TYPE_LABELS;
  status: SourceStatus;
  errorMessage: string | null;
}

export function SourceList({ sources }: { sources: SourceListItem[] }) {
  const router = useRouter();
  const [retrying, setRetrying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasActive = sources.some((source) =>
    ACTIVE_STATUSES.includes(source.status),
  );

  useEffect(() => {
    if (!hasActive) {
      return;
    }
    const timer = setInterval(() => {
      router.refresh();
    }, 4000);
    return () => clearInterval(timer);
  }, [hasActive, router]);

  async function handleRetry(sourceId: string): Promise<void> {
    setRetrying(sourceId);
    setError(null);
    try {
      const result = await retrySource(sourceId);
      if (result.error) {
        setError(result.error);
      } else {
        router.refresh();
      }
    } catch {
      setError("无法重试该知识源");
    } finally {
      setRetrying(null);
    }
  }

  if (sources.length === 0) {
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
        {sources.map((source) => (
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
