"use client";

import { useEffect, useRef } from "react";
import type { Citation } from "@/shared/types/citation";

type CitationPreviewPanelProps = {
  citations: Citation[];
  activeIndex?: number | null;
};

/**
 * 右栏引用预览：列出当前激活消息的全部引用。
 * activeIndex 命中项高亮并滚动到视口中央。
 */
export function CitationPreviewPanel({
  citations,
  activeIndex,
}: CitationPreviewPanelProps) {
  const itemRefs = useRef<Record<number, HTMLElement | null>>({});

  useEffect(() => {
    if (activeIndex == null) return;
    const el = itemRefs.current[activeIndex];
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeIndex]);

  return (
    <section className="flex h-full flex-col rounded-lg border p-4">
      <h2 className="mb-3 text-sm font-semibold">引用</h2>

      {citations.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          本回答暂无引用
        </p>
      ) : (
        <ul className="flex-1 space-y-2 overflow-y-auto pr-1">
          {citations.map((citation) => {
            const isActive = activeIndex === citation.index;
            return (
              <li
                key={citation.index}
                ref={(el) => {
                  itemRefs.current[citation.index] = el;
                }}
                className={[
                  "rounded-md border p-3 text-sm transition",
                  isActive ? "ring-2 ring-primary border-primary" : "",
                ].join(" ")}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-primary px-1 text-xs font-medium text-primary-foreground">
                    {citation.index}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    score {citation.score.toFixed(3)}
                  </span>
                </div>
                <p
                  className="mb-1 truncate font-medium"
                  title={citation.sourceTitle}
                >
                  {citation.sourceTitle}
                </p>
                <p className="line-clamp-4 whitespace-pre-wrap text-xs text-muted-foreground">
                  {citation.snippet}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
