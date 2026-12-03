"use client";

import { NotebookCard } from "@/components/notebooks/notebook-card";
import { useNotebooks } from "@/lib/notebooks/use-notebooks";

function NotebookListSkeleton() {
  return (
    <ul className="grid gap-3 sm:grid-cols-2" aria-busy="true">
      {[0, 1, 2, 3].map((index) => (
        <li key={index} className="rounded-lg border p-4">
          <div className="h-4 w-1/3 animate-pulse rounded bg-muted" />
          <div className="mt-2 h-3 w-2/3 animate-pulse rounded bg-muted" />
        </li>
      ))}
    </ul>
  );
}

export function NotebookList() {
  const { data: rows = [], isPending, isError } = useNotebooks();

  if (isPending) {
    return <NotebookListSkeleton />;
  }

  if (isError) {
    return (
      <p className="text-sm text-destructive">加载笔记本失败，请刷新重试。</p>
    );
  }

  if (rows.length === 0) {
    return <p className="text-muted-foreground">还没有笔记本，先创建一个。</p>;
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map((row) => (
        <NotebookCard
          key={row.id}
          id={row.id}
          title={row.title}
          description={row.description}
        />
      ))}
    </ul>
  );
}
