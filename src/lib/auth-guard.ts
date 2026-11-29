import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db";
import { notebooks } from "@/db/schema";
import { auth } from "@/lib/auth";
import { loginPathFor } from "@/lib/auth-redirect";
import { ownedNotebookWhere } from "@/lib/notebooks/queries";

export type Notebook = typeof notebooks.$inferSelect;
export type SessionUser = { id: string; name: string; email: string };

export async function getSessionUser(): Promise<SessionUser | null> {
  // 显式等到请求期，避免预渲染阶段发起 session 查询后被 Next 的
  // fetch 守卫拒绝（HANGING_PROMISE_REJECTION）。
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    const requestHeaders = await headers();
    redirect(loginPathFor(requestHeaders.get("x-pathname")));
  }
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
