import type { ChatMessage } from "@/shared/types/chat";
import type { Citation } from "@/shared/types/citation";

/**
 * 从 message.parts 的 searchKnowledgeBase 工具输出中提取引用快照。
 *
 * 实时流式时服务端不会把 citations 推到客户端消息顶层，但 SDK 会把
 * searchKnowledgeBase 的返回值（{ citationIndex, sourceId, ... }[]）作为
 * tool part 的 output 流式下发并持久化进 message.parts。这里兼容两种 part 形态：
 * - 静态归一化前：type === "tool-searchKnowledgeBase"
 * - 归一化/持久化后：type === "dynamic-tool" 且 toolName === "searchKnowledgeBase"
 *
 * 纯函数、客户端安全：不加 "use client" 也不加 "use server"。
 */
function extractCitationsFromParts(parts: readonly unknown[]): Citation[] {
  const result: Citation[] = [];
  for (const part of parts) {
    const p = part as Record<string, unknown> | null;
    if (!p) continue;
    const isSearch =
      p.type === "tool-searchKnowledgeBase" ||
      (p.type === "dynamic-tool" && p.toolName === "searchKnowledgeBase");
    if (!isSearch) continue;
    const output = p.output;
    if (!Array.isArray(output)) continue;
    for (const item of output) {
      const obj = item as Record<string, unknown> | null;
      if (obj && typeof obj.citationIndex === "number") {
        result.push({
          index: obj.citationIndex,
          chunkId: String(obj.chunkId ?? ""),
          sourceId: String(obj.sourceId ?? ""),
          sourceTitle: String(obj.sourceTitle ?? ""),
          chunkIndex: typeof obj.chunkIndex === "number" ? obj.chunkIndex : 0,
          snippet: String(obj.snippet ?? ""),
          score: typeof obj.score === "number" ? obj.score : 0,
        });
      }
    }
  }
  return result;
}

/**
 * 取一条消息的引用列表：刷新后由 loadChatMessages 填充的 message.citations 优先，
 * 回退到从 message.parts 的工具输出提取（覆盖实时流式场景）。
 */
export function getCitationsForMessage(message: ChatMessage): Citation[] {
  return message.citations ?? extractCitationsFromParts(message.parts);
}
