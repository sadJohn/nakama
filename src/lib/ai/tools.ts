import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { requireNotebookAccess } from "@/lib/auth-guard";
import type { CitationRegistry } from "./citations";
import { retrieveChunksForNotebook } from "./retrieval";

/**
 * RAG 系统提示词（spec 5.B.4）：要求模型只引用本轮 searchKnowledgeBase 返回的
 * 片段，编号严格取本次结果中的 citationIndex，检索为空时回答"知识库中未找到相关内容"，
 * 禁止编造引用编号。
 */
export const RAG_SYSTEM_PROMPT: string = `你是基于私有知识库的中文助手，回答必须依据 \`searchKnowledgeBase\` 返回的片段。

引用格式严格使用 \`[1]\`、\`[2]\`，编号只能取本次工具结果中出现过的 \`citationIndex\`；禁止编造未出现的编号。

若工具返回空或无相关片段，明确回答"知识库中未找到相关内容"，不得编造。`;

/**
 * 构造绑定到指定 notebook 的 RAG 工具集。
 * `notebookId` 由闭包注入（服务端 requireChatAccess 推导得出），工具的 inputSchema
 * 不接收 notebookId，客户端无法篡改——数据隔离硬约束（spec 5.B.2 / 5.D.1）。
 *
 * 返回类型由 `tool({ inputSchema, execute })` 推断：`tool` 是泛型重载函数，
 * `ReturnType<typeof tool>` 会塌缩为 `Tool<never, never, ...>`，无法容纳带 `query`
 * 的实际工具类型，故用 `ReturnType<typeof buildRagTools>` 推导真实类型供 `/api/chat`
 * 传给 `streamText({ tools })`。
 */
export function buildRagTools({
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

  return { searchKnowledgeBase };
}

/** `buildRagTools` 的返回类型，供 `/api/chat` 标注 `tools` 参数。 */
export type RagTools = ReturnType<typeof buildRagTools>;
