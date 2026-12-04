import { z } from "zod";

/**
 * 消息级引用快照的结构。
 * 纯类型模块：客户端与服务端共享，不得引入任何 directive。
 */
export const citationSchema = z.object({
  index: z.number().int().positive(),
  chunkId: z.uuid(),
  sourceId: z.uuid(),
  sourceTitle: z.string(),
  chunkIndex: z.number().int().nonnegative(),
  snippet: z.string(),
  score: z.number(),
});

export type Citation = z.infer<typeof citationSchema>;
