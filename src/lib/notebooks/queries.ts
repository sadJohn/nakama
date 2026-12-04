import { and, eq, sql } from "drizzle-orm";
import { notebooks } from "@/server/db/schema";

export function ownedNotebookWhere(notebookId: string, userId: string) {
  return (
    and(eq(notebooks.id, notebookId), eq(notebooks.userId, userId)) ??
    sql`false`
  );
}
