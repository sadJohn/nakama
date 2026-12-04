"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireNotebookAccess, requireUser } from "@/server/auth/guard";
import { getDb } from "@/server/db";
import { chats } from "@/server/db/schema";

export type CreateChatResult = { chatId: string } | { error: string };

export async function createChat(
  notebookId: string,
): Promise<CreateChatResult> {
  const parsed = z.string().uuid().safeParse(notebookId);
  if (!parsed.success) return { error: "笔记本 ID 无效" };
  const notebook = await requireNotebookAccess(parsed.data);
  const user = await requireUser();
  const [created] = await getDb()
    .insert(chats)
    .values({
      notebookId: notebook.id,
      userId: user.id,
      title: "新对话",
    })
    .returning({ id: chats.id });
  if (!created) return { error: "创建对话失败" };
  revalidatePath(`/notebooks/${notebook.id}`);
  return { chatId: created.id };
}
