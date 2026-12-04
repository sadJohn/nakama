import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { requireNotebookAccess } from "@/server/auth/guard";
import type { CitationRegistry } from "@/shared/ai/citations";
import { generativeTools } from "@/shared/ai/generative-tools";
import { retrieveChunksForNotebook } from "./retrieval";

// 系统提示词已移出至客户端安全的 prompts.ts，便于单测断言。
export { RAG_SYSTEM_PROMPT } from "./prompts";

/**
 * 构造绑定到指定 notebook 的对话工具集：检索工具 + 两个生成式 UI 工具。
 * `notebookId` 由闭包注入（服务端 requireChatAccess 推导得出），工具的 inputSchema
 * 不接收 notebookId，客户端无法篡改——数据隔离硬约束（spec 5.B.2 / 5.D.1）。
 *
 * 返回类型由 `tool({ inputSchema, execute })` 推断：`tool` 是泛型重载函数，
 * `ReturnType<typeof tool>` 会塌缩为 `Tool<never, never, ...>`，无法容纳带 `query`
 * 的实际工具类型，故用 `ReturnType<typeof buildChatTools>` 推导真实类型供 `/api/chat`
 * 传给 `streamText({ tools })`。
 */
export function buildChatTools({
  notebookId,
  registry,
}: {
  notebookId: string;
  registry: CitationRegistry;
}) {
  const searchKnowledgeBase = tool({
    description:
      "在当前笔记本的私有知识库中检索与查询相关的片段，返回带 [n] 引用编号的结果。回答时只能引用本次返回的编号。",
    inputSchema: z.object({ query: z.string().min(2) }),
    execute: async ({ query }) => {
      // 防御性二次鉴权：工具不从客户端接收 notebookId。
      await requireNotebookAccess(notebookId);
      const chunks = await retrieveChunksForNotebook(notebookId, query);
      return chunks.map((chunk) => {
        // RetrievedChunk 与 CitationSource 字段一致，可直接注册。
        const citationIndex = registry.register(chunk);
        return {
          citationIndex,
          sourceId: chunk.sourceId,
          sourceTitle: chunk.sourceTitle,
          chunkIndex: chunk.chunkIndex,
          snippet: chunk.content,
          score: chunk.score,
        };
      });
    },
  });

  return { ...generativeTools, searchKnowledgeBase };
}

/** `buildChatTools` 的返回类型，供 `/api/chat` 标注 `tools` 参数。 */
export type ChatTools = ReturnType<typeof buildChatTools>;
