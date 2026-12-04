import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { ownedChatWhere } from "@/lib/chats/queries";
import { ownedNotebookWhere } from "@/lib/notebooks/queries";
import { auth } from "@/server/auth/auth";
import { getDb } from "@/server/db";
import { chats, notebooks } from "@/server/db/schema";
import { loginPathFor } from "@/shared/auth-redirect";

export type Notebook = typeof notebooks.$inferSelect;
export type Chat = typeof chats.$inferSelect;
export type SessionUser = { id: string; name: string; email: string };

// 用 cache() 让同一次请求内的多处调用（导航栏、页面、action）复用同一结果，
// 避免重复查询 session。
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  // 显式等到请求期，避免预渲染阶段发起 session 查询后被 Next 的
  // fetch 守卫拒绝（HANGING_PROMISE_REJECTION）。
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    const requestHeaders = await headers();
    redirect(loginPathFor(requestHeaders.get("x-pathname")));
  }
  return user;
}

const findOwnedNotebookUncached = async (
  userId: string,
  notebookId: string,
): Promise<Notebook | undefined> => {
  const [row] = await getDb()
    .select()
    .from(notebooks)
    .where(ownedNotebookWhere(notebookId, userId))
    .limit(1);
  return row;
};

// 用 cache() 让同一请求内的多处鉴权（页面、listChatsForNotebook、requireChatAccess）
// 复用同一次查询，避免重复查同一个笔记本。
export const findOwnedNotebook = cache(findOwnedNotebookUncached);

export async function requireNotebookAccess(
  notebookId: string,
): Promise<Notebook> {
  const user = await requireUser();
  const notebook = await findOwnedNotebook(user.id, notebookId);
  if (!notebook) notFound();
  return notebook;
}

/**
 * 校验当前用户对 chat 的所有权，并返回 chat 与其所属 notebook。
 * 双重校验：先按 id + user_id 过滤 chats 表，再校验 notebook 归属，
 * 防止越权访问他人 chat 或拿到他人 notebook 的检索结果。
 */
export async function requireChatAccess(
  chatId: string,
): Promise<{ chat: Chat; notebook: Notebook }> {
  const user = await requireUser();
  const [chat] = await getDb()
    .select()
    .from(chats)
    .where(ownedChatWhere(chatId, user.id))
    .limit(1);
  if (!chat) notFound();
  const notebook = await findOwnedNotebook(user.id, chat.notebookId);
  if (!notebook) notFound();
  return { chat, notebook };
}
