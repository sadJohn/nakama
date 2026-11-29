import { Suspense } from "react";
import { NotebookSettings } from "@/components/notebooks/notebook-settings";
import { requireNotebookAccess } from "@/lib/auth-guard";

export default async function NotebookDetailPage({
  params,
}: {
  params: Promise<{ notebookId: string }>;
}) {
  const { notebookId } = await params;
  return (
    <Suspense fallback={<div className="h-60" />}>
      <NotebookDetail notebookId={notebookId} />
    </Suspense>
  );
}

async function NotebookDetail({ notebookId }: { notebookId: string }) {
  const notebook = await requireNotebookAccess(notebookId);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{notebook.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {notebook.description ?? "暂无描述"}
        </p>
      </div>
      <NotebookSettings
        notebookId={notebook.id}
        title={notebook.title}
        description={notebook.description ?? ""}
      />
      <section className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
        知识源与对话将在 Phase 3 / Phase 4 接入。
      </section>
    </div>
  );
}
