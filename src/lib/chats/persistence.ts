import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import {
  type Chat,
  requireChatAccess,
  requireNotebookAccess,
} from "@/server/auth/guard";
import { getDb } from "@/server/db";
import {
  type Citation,
  chats,
  type messageRole,
  messages as messagesTable,
} from "@/server/db/schema";
import type { ChatMessage } from "@/shared/types/chat";

/**
 * 列出某笔记本下的全部对话，按最近更新倒序。
 * 从 SSR 页面调用，请求上下文存活，故在此鉴权。
 */
export async function listChatsForNotebook(
  notebookId: string,
): Promise<Chat[]> {
  await requireNotebookAccess(notebookId);
  return getDb()
    .select()
    .from(chats)
    .where(eq(chats.notebookId, notebookId))
    .orderBy(desc(chats.updatedAt));
}

/**
 * 加载某对话的全部消息，按创建时间升序。
 * parts 列为 unknown[]，向已知类型断言；路由层用 safeValidateUIMessages 兜底校验。
 * 从 SSR 页面调用，请求上下文存活，故在此鉴权。
 */
export async function loadChatMessages(chatId: string): Promise<ChatMessage[]> {
  await requireChatAccess(chatId);
  const rows = await getDb()
    .select()
    .from(messagesTable)
    .where(eq(messagesTable.chatId, chatId))
    .orderBy(asc(messagesTable.createdAt));
  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    parts: row.parts as ChatMessage["parts"],
    ...(row.citations ? { citations: row.citations } : {}),
  }));
}

/**
 * 持久化整段对话（幂等：先按 chatId 删除，再 db.batch 批量插入）。
 * neon-http 驱动不支持事务回调，故用 batch 保证删与插在同一往返内执行。
 *
 * 注意：本函数只从 /api/chat 的 onEnd 回调调用，不在此二次鉴权——
 * onEnd 在响应流结束后触发，此时 Next 请求上下文（headers()/connection()）
 * 可能已不可用，再调 requireChatAccess 会失败。路由入口已完成鉴权，
 * 此处信任传入的 chatId。citations 与 model 仅写入 assistant 消息。
 */
export async function persistChatMessages(
  chatId: string,
  messages: ChatMessage[],
  citations: Map<string, Citation[]>,
  model: string,
): Promise<void> {
  const now = Date.now();
  // DB 的 message_role 枚举仅允许 "user" | "assistant"；UIMessage.role
  // 类型更宽（含 "system"），但本流程不持久化 system 消息（系统提示走 system 参数），
  // 故向列类型收窄断言。
  const rows = messages.map((m, i) => ({
    id: crypto.randomUUID(),
    chatId,
    role: m.role as (typeof messageRole.enumValues)[number],
    parts: m.parts,
    citations: m.role === "assistant" ? (citations.get(m.id) ?? null) : null,
    model: m.role === "assistant" ? model : null,
    createdAt: new Date(now + i),
  }));
  await getDb().batch([
    getDb().delete(messagesTable).where(eq(messagesTable.chatId, chatId)),
    getDb().insert(messagesTable).values(rows),
  ]);
}
