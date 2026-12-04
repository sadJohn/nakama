import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { chats, messages as messagesTable } from "@/server/db/schema";

/**
 * 对话 DAL：只做数据访问，不做鉴权、不触发 redirect / revalidatePath。
 */

export type ChatRow = typeof chats.$inferSelect;
export type MessageInsert = typeof messagesTable.$inferInsert;

export function ownedChatWhere(chatId: string, userId: string) {
  return and(eq(chats.id, chatId), eq(chats.userId, userId)) ?? sql`false`;
}

export async function listChatsByNotebook(
  notebookId: string,
): Promise<ChatRow[]> {
  return getDb()
    .select()
    .from(chats)
    .where(eq(chats.notebookId, notebookId))
    .orderBy(desc(chats.updatedAt));
}

export async function findChatById(
  chatId: string,
  userId: string,
): Promise<ChatRow | undefined> {
  const [row] = await getDb()
    .select()
    .from(chats)
    .where(ownedChatWhere(chatId, userId))
    .limit(1);
  return row;
}

export async function insertChat(
  notebookId: string,
  userId: string,
  title: string,
): Promise<{ id: string } | undefined> {
  const [row] = await getDb()
    .insert(chats)
    .values({ notebookId, userId, title })
    .returning({ id: chats.id });
  return row;
}

export async function listMessagesByChat(chatId: string) {
  return getDb()
    .select()
    .from(messagesTable)
    .where(eq(messagesTable.chatId, chatId))
    .orderBy(asc(messagesTable.createdAt));
}

export async function replaceMessages(
  chatId: string,
  rows: MessageInsert[],
): Promise<void> {
  await getDb().batch([
    getDb().delete(messagesTable).where(eq(messagesTable.chatId, chatId)),
    getDb().insert(messagesTable).values(rows),
  ]);
}
