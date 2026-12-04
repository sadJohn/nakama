import "server-only";
import { cache } from "react";
import {
  requireChatAccess,
  requireNotebookAccess,
  requireUser,
} from "@/server/auth/guard";
import {
  insertChat,
  listChatsByNotebook,
  listMessagesByChat,
  type MessageInsert,
  replaceMessages,
} from "@/server/dal/chats";
import type { messageRole } from "@/server/db/schema";
import type { ChatMessage, ChatSummary } from "@/shared/types/chat";
import type { Citation } from "@/shared/types/citation";

/**
 * 对话 service：负责鉴权与业务编排，返回 DTO；不写 UI 文案。
 */

// 用 cache() 让同一请求内的多处调用（对话列表、activeChatId 推导）只查一次库。
export const listChatsForNotebook = cache(
  async (notebookId: string): Promise<ChatSummary[]> => {
    await requireNotebookAccess(notebookId);
    const rows = await listChatsByNotebook(notebookId);
    return rows.map((row) => ({ id: row.id, title: row.title }));
  },
);

/**
 * 加载某对话的全部消息，按创建时间升序。
 * parts 列为 unknown[]，向已知类型断言；路由层用 safeValidateUIMessages 兜底校验。
 */
export async function loadChatMessages(chatId: string): Promise<ChatMessage[]> {
  await requireChatAccess(chatId);
  const rows = await listMessagesByChat(chatId);
  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    parts: row.parts as ChatMessage["parts"],
    ...(row.citations ? { citations: row.citations } : {}),
  }));
}

export async function createChatForUser(
  notebookId: string,
): Promise<{ id: string } | undefined> {
  const notebook = await requireNotebookAccess(notebookId);
  const user = await requireUser();
  return insertChat(notebook.id, user.id, "新对话");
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
  const rows: MessageInsert[] = messages.map((m, i) => ({
    id: crypto.randomUUID(),
    chatId,
    role: m.role as (typeof messageRole.enumValues)[number],
    parts: m.parts,
    citations: m.role === "assistant" ? (citations.get(m.id) ?? null) : null,
    model: m.role === "assistant" ? model : null,
    createdAt: new Date(now + i),
  }));
  await replaceMessages(chatId, rows);
}
