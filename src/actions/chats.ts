"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createChatForUser } from "@/server/services/chats";

export type CreateChatResult = { chatId: string } | { error: string };

export async function createChat(
  notebookId: string,
): Promise<CreateChatResult> {
  const parsed = z.string().uuid().safeParse(notebookId);
  if (!parsed.success) return { error: "笔记本 ID 无效" };

  const created = await createChatForUser(parsed.data);
  if (!created) return { error: "创建对话失败" };

  revalidatePath(`/notebooks/${parsed.data}`);
  return { chatId: created.id };
}
