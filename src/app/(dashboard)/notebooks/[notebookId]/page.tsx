import { Suspense } from "react";
import { NotebookSettings } from "@/components/notebooks/notebook-settings";
import { requireNotebookAccess } from "@/lib/auth-guard";

type NotebookDetailParams = Promise<{ notebookId: string }>;

export default function NotebookDetailPage({
  params,
}: {
  params: NotebookDetailParams;
}) {
  return (
    <Suspense fallback={<div className="h-60" />}>
      <NotebookDetail params={params} />
    </Suspense>
  );
}

async function NotebookDetail({ params }: { params: NotebookDetailParams }) {
  const { notebookId } = await params;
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
