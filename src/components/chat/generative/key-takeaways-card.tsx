"use client";

import { useState } from "react";
import type { GenerativePartView } from "@/lib/ai/generative/part-utils";
import {
  type KeyTakeawaysInput,
  keyTakeawaysToMarkdown,
} from "@/lib/ai/generative-tools";

type KeyTakeawaysCardProps = {
  view: Extract<GenerativePartView, { kind: "takeaways" }>;
};

const SKELETON_ROWS = [0, 1, 2];
const MISSING_ITEM = "…";

/** streaming 阶段：标题占位条 + 3 行脉冲骨架，不渲染任何文本。 */
function KeyTakeawaysSkeleton() {
  return (
    <div className="rounded-lg border p-3" aria-busy="true">
      <div
        className="h-4 w-32 animate-pulse rounded bg-muted"
        aria-hidden="true"
      />
      <div className="mt-3 space-y-2" aria-hidden="true">
        {SKELETON_ROWS.map((row) => (
          <div
            key={`skeleton-row-${row}`}
            className="h-3 w-full animate-pulse rounded bg-muted"
          />
        ))}
      </div>
    </div>
  );
}

/** 要点卡片的四状态渲染：骨架、部分列表、完整列表 + 复制、错误降级。 */
export function KeyTakeawaysCard({ view }: KeyTakeawaysCardProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy(input: KeyTakeawaysInput) {
    await navigator.clipboard.writeText(keyTakeawaysToMarkdown(input));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  if (view.state === "input-streaming") {
    return <KeyTakeawaysSkeleton />;
  }

  if (view.state === "output-error") {
    return (
      <p className="text-xs text-destructive">卡片不可用：{view.errorText}</p>
    );
  }

  if (view.state === "input-available") {
    const takeaways = view.input.takeaways;
    return (
      <div className="rounded-lg border p-3" aria-busy="true">
        <p className="mb-2 text-sm font-medium">{view.input.title}</p>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {takeaways.map((takeaway, index) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: 列表在流式阶段只追加不重排，index 作为 key 稳定
              key={`partial-takeaway-${index}`}
              className="transition-opacity"
            >
              {takeaway || MISSING_ITEM}
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <div className="rounded-lg border p-3">
      <div className="mb-2 flex items-start justify-between gap-2">
        <p className="text-sm font-medium">{view.input.title}</p>
        <button
          type="button"
          onClick={() => void handleCopy(view.input)}
          className="shrink-0 rounded-md border px-2 py-1 text-xs transition hover:bg-muted"
        >
          {copied ? "已复制" : "复制要点"}
        </button>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        {view.input.takeaways.map((takeaway, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: 列表在流式阶段只追加不重排，index 作为 key 稳定
            key={`takeaway-${index}`}
            className="transition-opacity"
          >
            {takeaway}
          </li>
        ))}
      </ol>
    </div>
  );
}
