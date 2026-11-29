import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { CreateNotebookForm } from "@/components/notebooks/create-notebook-form";
import { getDb } from "@/db";
import { notebooks } from "@/db/schema";
import { requireUser } from "@/lib/auth-guard";

export default function NotebooksPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">我的笔记本</h1>
      <CreateNotebookForm />
      <Suspense fallback={<div className="h-40" />}>
        <NotebookList />
      </Suspense>
    </div>
  );
}

async function NotebookList() {
  const user = await requireUser();
  const rows = await getDb()
    .select()
    .from(notebooks)
    .where(eq(notebooks.userId, user.id))
    .orderBy(desc(notebooks.updatedAt));

  if (rows.length === 0) {
    return <p className="text-muted-foreground">还没有笔记本，先创建一个。</p>;
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map((row) => (
        <li key={row.id}>
          <Link
            href={`/notebooks/${row.id}`}
            className="block rounded-lg border p-4 hover:bg-muted/50"
          >
            <p className="font-medium">{row.title}</p>
            {row.description ? (
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                {row.description}
              </p>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
