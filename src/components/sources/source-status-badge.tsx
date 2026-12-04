import type { SourceStatus } from "@/shared/types/source";

const STATUS_LABELS = {
  PENDING: "排队中",
  PROCESSING: "处理中",
  READY: "就绪",
  FAILED: "失败",
} as const;

const STATUS_STYLES = {
  PENDING: "bg-amber-100 text-amber-700",
  PROCESSING: "bg-sky-100 text-sky-700",
  READY: "bg-emerald-100 text-emerald-700",
  FAILED: "bg-red-100 text-red-700",
} as const;

export function SourceStatusBadge({ status }: { status: SourceStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
