import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { notebooks } from "@/server/db/schema";
import type { NotebookInput } from "@/shared/schemas/notebook";
import type { NotebookListItem } from "@/shared/types/notebook";

/**
 * 笔记本 DAL：只做数据访问，不做鉴权、不触发 redirect / revalidatePath。
 */

export function ownedNotebookWhere(notebookId: string, userId: string) {
  return (
    and(eq(notebooks.id, notebookId), eq(notebooks.userId, userId)) ??
    sql`false`
  );
}

export async function listNotebooksByUser(
  userId: string,
): Promise<NotebookListItem[]> {
  return getDb()
    .select({
      id: notebooks.id,
      title: notebooks.title,
      description: notebooks.description,
    })
    .from(notebooks)
    .where(eq(notebooks.userId, userId))
    .orderBy(desc(notebooks.updatedAt));
}

export async function insertNotebook(
  userId: string,
  input: NotebookInput,
): Promise<{ id: string } | undefined> {
  const [row] = await getDb()
    .insert(notebooks)
    .values({
      userId,
      title: input.title,
      description: input.description ?? null,
    })
    .returning({ id: notebooks.id });
  return row;
}

export async function updateNotebookRow(
  notebookId: string,
  userId: string,
  input: NotebookInput,
): Promise<void> {
  await getDb()
    .update(notebooks)
    .set({
      title: input.title,
      description: input.description ?? null,
      updatedAt: new Date(),
    })
    .where(ownedNotebookWhere(notebookId, userId));
}

export async function deleteNotebookRow(
  notebookId: string,
  userId: string,
): Promise<void> {
  await getDb().delete(notebooks).where(ownedNotebookWhere(notebookId, userId));
}
