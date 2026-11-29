import { desc, eq } from "drizzle-orm";
import { Suspense } from "react";
import { NotebookSettings } from "@/components/notebooks/notebook-settings";
import { SourcePanel } from "@/components/sources/source-panel";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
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
  const sourceRows = await getDb()
    .select({
      id: sources.id,
      title: sources.title,
      type: sources.type,
      status: sources.status,
      errorMessage: sources.errorMessage,
    })
    .from(sources)
    .where(eq(sources.notebookId, notebook.id))
    .orderBy(desc(sources.createdAt));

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
      <SourcePanel notebookId={notebook.id} sources={sourceRows} />
    </div>
  );
}
