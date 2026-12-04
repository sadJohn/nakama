import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { notebooks, sources } from "@/server/db/schema";
import type { SourceListItem, SourceStatus } from "@/shared/types/source";

/**
 * 知识源 DAL：只做数据访问，不做鉴权、不触发 rate limit / revalidatePath。
 */

export type SourceInsert = typeof sources.$inferInsert;

export type SourceStatusPatch = {
  status: SourceStatus;
  errorMessage: string | null;
  processedAt?: Date;
};

export async function insertSource(
  values: SourceInsert,
): Promise<{ id: string } | undefined> {
  const [row] = await getDb()
    .insert(sources)
    .values(values)
    .returning({ id: sources.id });
  return row;
}

export async function findSourceWithNotebook(sourceId: string, userId: string) {
  const [source] = await getDb()
    .select({
      id: sources.id,
      notebookId: sources.notebookId,
      status: sources.status,
    })
    .from(sources)
    .innerJoin(notebooks, eq(sources.notebookId, notebooks.id))
    .where(and(eq(sources.id, sourceId), eq(notebooks.userId, userId)))
    .limit(1);
  return source;
}

export async function listSourcesByNotebook(
  notebookId: string,
): Promise<SourceListItem[]> {
  return getDb()
    .select({
      id: sources.id,
      title: sources.title,
      type: sources.type,
      status: sources.status,
      errorMessage: sources.errorMessage,
    })
    .from(sources)
    .where(eq(sources.notebookId, notebookId))
    .orderBy(desc(sources.createdAt));
}

export async function updateSourceStatus(
  sourceId: string,
  patch: SourceStatusPatch,
): Promise<void> {
  await getDb().update(sources).set(patch).where(eq(sources.id, sourceId));
}

/**
 * 兜底回收「卡住」的知识源：以 `processed_at`（最近一次尝试时间）优先、
 * `created_at` 兜底判断是否早于 `before`，命中的 PENDING / PROCESSING 记录
 * 置为 FAILED，让前端停止轮询并出现「重试」入口。
 */
export async function markStaleSourcesFailed(
  notebookId: string,
  before: Date,
  errorMessage: string,
): Promise<void> {
  await getDb()
    .update(sources)
    .set({ status: "FAILED", errorMessage })
    .where(
      and(
        eq(sources.notebookId, notebookId),
        inArray(sources.status, ["PENDING", "PROCESSING"]),
        sql`coalesce(${sources.processedAt}, ${sources.createdAt}) < ${before}`,
      ),
    );
}
