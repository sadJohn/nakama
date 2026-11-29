import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db";
import { notebooks } from "@/db/schema";
import { auth } from "@/lib/auth";
import { ownedNotebookWhere } from "@/lib/notebooks/queries";

export type Notebook = typeof notebooks.$inferSelect;
export type SessionUser = { id: string; name: string; email: string };

export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function findOwnedNotebook(
  userId: string,
  notebookId: string,
): Promise<Notebook | undefined> {
  const [row] = await getDb()
    .select()
    .from(notebooks)
    .where(ownedNotebookWhere(notebookId, userId))
    .limit(1);
  return row;
}

export async function requireNotebookAccess(
  notebookId: string,
): Promise<Notebook> {
  const user = await requireUser();
  const notebook = await findOwnedNotebook(user.id, notebookId);
  if (!notebook) notFound();
  return notebook;
}
