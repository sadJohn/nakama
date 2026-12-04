import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { sources } from "@/server/db/schema";

/** 超过该时长仍未完成的 PENDING / PROCESSING 知识源会被判定为超时失败。 */
export const STALE_SOURCE_MINUTES = 10;

/**
 * 兜底回收「卡住」的知识源：本地 Inngest dev server 是内存态，应用重启或任务
 * 中断会留下永远停在进行中的记录，前端会因此无限轮询。
 *
 * 以 `processed_at`（最近一次尝试时间）优先、`created_at` 兜底判断是否超时，
 * 命中的记录置为 FAILED，让页面停止轮询并出现「重试」入口。
 */
export async function reapStaleSources(notebookId: string): Promise<void> {
  await getDb()
    .update(sources)
    .set({
      status: "FAILED",
      errorMessage: `处理超时（超过 ${STALE_SOURCE_MINUTES} 分钟未完成），请重试`,
    })
    .where(
      and(
        eq(sources.notebookId, notebookId),
        inArray(sources.status, ["PENDING", "PROCESSING"]),
        sql`coalesce(${sources.processedAt}, ${sources.createdAt}) < now() - interval '${sql.raw(
          String(STALE_SOURCE_MINUTES),
        )} minutes'`,
      ),
    );
}
