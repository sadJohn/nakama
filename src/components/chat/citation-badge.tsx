type CitationBadgeProps = {
  index: number;
  onClick?: () => void;
  active?: boolean;
};

/**
 * 内联可点击的引用角标 [n]。渲染为行内 chip，与正文同行。
 * active 时高亮（用于右栏预览联动）。
 */
export function CitationBadge({ index, onClick, active }: CitationBadgeProps) {
  return (
    <button
      type="button"
      aria-label={`引用 ${index}`}
      onClick={onClick}
      className={[
        "mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-md border px-1 align-0.01 text-xs font-medium transition",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "hover:bg-muted",
      ].join(" ")}
    >
      {index}
    </button>
  );
}
