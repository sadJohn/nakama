"use client";

import { useState } from "react";
import type { GenerativePartView } from "@/lib/ai/generative/part-utils";
import {
  type ComparisonTableInput,
  comparisonTableToMarkdown,
} from "@/lib/ai/generative-tools";

type ComparisonTableCardProps = {
  view: Extract<GenerativePartView, { kind: "comparison" }>;
};

const SKELETON_ROWS = [0, 1, 2];
const MISSING_CELL = "…";

/** streaming 阶段：标题占位条 + 3 行脉冲骨架，不渲染任何文本。 */
function ComparisonTableSkeleton() {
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

/** 对比表格的四状态卡片：流式骨架、部分表格、完整表格 + 复制、错误降级。 */
export function ComparisonTableCard({ view }: ComparisonTableCardProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy(input: ComparisonTableInput) {
    await navigator.clipboard.writeText(comparisonTableToMarkdown(input));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  if (view.state === "input-streaming") {
    return <ComparisonTableSkeleton />;
  }

  if (view.state === "output-error") {
    return (
      <p className="text-xs text-destructive">卡片不可用：{view.errorText}</p>
    );
  }

  if (view.state === "input-available") {
    const columns = view.input.columns;
    const rows = view.input.rows;
    return (
      <div className="rounded-lg border p-3" aria-busy="true">
        <p className="mb-2 text-sm font-medium">{view.input.title}</p>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr>
              {columns.map((column, columnIndex) => (
                <th
                  // biome-ignore lint/suspicious/noArrayIndexKey: 表格行列在流式阶段只追加不重排，index 作为 key 稳定
                  key={`partial-head-${columnIndex}`}
                  className="border-b px-2 py-1 font-medium transition-opacity"
                >
                  {column || MISSING_CELL}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 表格行列在流式阶段只追加不重排，index 作为 key 稳定
              <tr key={`partial-row-${rowIndex}`}>
                {columns.map((_, cellIndex) => (
                  <td
                    // biome-ignore lint/suspicious/noArrayIndexKey: 表格行列在流式阶段只追加不重排，index 作为 key 稳定
                    key={`partial-cell-${rowIndex}-${cellIndex}`}
                    className="border-b px-2 py-1 transition-opacity"
                  >
                    {row[cellIndex] ?? MISSING_CELL}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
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
          {copied ? "已复制" : "复制表格"}
        </button>
      </div>
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr>
            {view.input.columns.map((column, columnIndex) => (
              <th
                // biome-ignore lint/suspicious/noArrayIndexKey: 表格行列在流式阶段只追加不重排，index 作为 key 稳定
                key={`head-${columnIndex}`}
                className="border-b px-2 py-1 font-medium transition-opacity"
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.input.rows.map((row, rowIndex) => (
            <tr
              // biome-ignore lint/suspicious/noArrayIndexKey: 表格行列在流式阶段只追加不重排，index 作为 key 稳定
              key={`row-${rowIndex}`}
              className={
                view.input.highlight === row[0] ? "ring-1 ring-primary" : ""
              }
            >
              {row.map((cell, cellIndex) => (
                <td
                  // biome-ignore lint/suspicious/noArrayIndexKey: 表格行列在流式阶段只追加不重排，index 作为 key 稳定
                  key={`cell-${rowIndex}-${cellIndex}`}
                  className="border-b px-2 py-1 transition-opacity"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
