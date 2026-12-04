import { and, eq, sql } from "drizzle-orm";
import { chats } from "@/server/db/schema";

export function ownedChatWhere(chatId: string, userId: string) {
  return and(eq(chats.id, chatId), eq(chats.userId, userId)) ?? sql`false`;
}
