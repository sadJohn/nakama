import "server-only";
import { asc, cosineDistance, eq, sql } from "drizzle-orm";
import { embedTexts } from "@/server/ai/embedding";
import { requireNotebookAccess } from "@/server/auth/guard";
import { getDb } from "@/server/db";
import { documentChunks, sources } from "@/server/db/schema";

/** 单次检索默认返回的 Top-K 数量。 */
export const RETRIEVAL_LIMIT = 5;

/** 检索返回的 chunk 片段，score = 1 - cosineDistance（越大越相似）。 */
export type RetrievedChunk = {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  chunkIndex: number;
  content: string;
  score: number;
};

/**
 * 纯 DB 向量检索：不鉴权、不 embed，直接返回 drizzle query（thenable）。
 *
 * 必须直接返回 query 对象、不在内部 await：这样调用方 `await` 时拿到结果数组，
 * 同时 query 保留 `.toSQL()` 供单测断言生成的 SQL（若内部 await 会退化为普通
 * Promise，`.toSQL()` 为 undefined 导致单测失败）。
 *
 * `score` 在 SQL 侧用 `1 - (embedding <=> vector)` 算出（drizzle 的
 * cosineDistance 编译为 pgvector 的 `<=>` 运算符），避免先查出 distance 再在
 * JS 侧映射（那样需要 await，破坏上面的契约）。select 字段显式写出，不读入
 * embedding 大向量。
 */
export function queryChunksByVector(
  db: ReturnType<typeof getDb>,
  notebookId: string,
  vector: number[],
  limit: number = RETRIEVAL_LIMIT,
) {
  const distance = cosineDistance(documentChunks.embedding, vector);
  return db
    .select({
      chunkId: documentChunks.id,
      sourceId: sources.id,
      sourceTitle: sources.title,
      chunkIndex: documentChunks.chunkIndex,
      content: documentChunks.content,
      // 显式括号：pgvector 的 `<=>` 优先级低于 `-`，
      // 必须写成 1 - (embedding <=> vector)，否则会被解析为 (1 - embedding) <=> vector 而报错。
      score: sql<number>`1 - (${distance})`,
    })
    .from(documentChunks)
    .leftJoin(sources, eq(documentChunks.sourceId, sources.id))
    .where(eq(documentChunks.notebookId, notebookId))
    .orderBy(asc(distance))
    .limit(limit);
}

/**
 * 鉴权 + embed + 检索的完整链路。空结果返回 []，不抛错。
 */
export async function retrieveChunksForNotebook(
  notebookId: string,
  query: string,
  limit: number = RETRIEVAL_LIMIT,
): Promise<RetrievedChunk[]> {
  await requireNotebookAccess(notebookId);
  const embeddings = await embedTexts([query]);
  const embedding = embeddings[0];
  if (!embedding) {
    return [];
  }
  const rows = await queryChunksByVector(getDb(), notebookId, embedding, limit);
  // leftJoin 在类型上使 sourceId/sourceTitle 可为 null，但每个 chunk 必有
  // source（NOT NULL FK），此处用 ?? "" 做类型安全兜底，实际不会触发。
  return rows.map((row) => ({
    chunkId: row.chunkId,
    sourceId: row.sourceId ?? "",
    sourceTitle: row.sourceTitle ?? "",
    chunkIndex: row.chunkIndex,
    content: row.content,
    score: row.score,
  }));
}
