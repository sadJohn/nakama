import type { UIDataTypes, UIMessage } from "ai";
import type { Citation } from "@/db/schema";
import type { GenerativeUITools } from "./generative-tools";

/**
 * AI SDK 7 的 UIMessage 没有顶层 citations 字段（citations 仅存在于
 * TextUIPart，且是 provider 的 LanguageModelV4Citation，与本项目 Citation 不兼容）。
 * searchKnowledgeBase 工具的返回值由 SDK 自动流式推送到客户端并持久化进
 * message.parts（tool part 的 output），但服务端落库与前端渲染引用时需要在
 * 消息级携带本项目的 Citation[] 快照，故扩展出 ChatMessage。
 * 本文件无 server-only，客户端可安全引用。
 */
export type ChatMessage = UIMessage<unknown, UIDataTypes, GenerativeUITools> & {
  citations?: Citation[];
};

/**
 * 一次检索返回的 chunk 片段（引用注册表的输入）。
 * `content` 会在注册时映射到 Citation 的 `snippet` 字段。
 */
export type CitationSource = {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  chunkIndex: number;
  content: string;
  score: number;
};

/**
 * 按调用顺序为检索到的 chunk 分配引用编号 [n]。
 * 同一 chunkId 重复注册复用同一编号，避免 [1] 与 [3] 指向同一段原文。
 * 纯模块：不 import "server-only"，客户端与 Vitest 均可引用。
 */
export class CitationRegistry {
  private readonly byIndex = new Map<number, Citation>();
  private readonly byChunkId = new Map<string, number>();
  private nextIndex = 1;

  register(chunk: CitationSource): number {
    const existing = this.byChunkId.get(chunk.chunkId);
    if (existing !== undefined) {
      return existing;
    }
    const index = this.nextIndex;
    this.nextIndex += 1;
    const citation: Citation = {
      index,
      chunkId: chunk.chunkId,
      sourceId: chunk.sourceId,
      sourceTitle: chunk.sourceTitle,
      chunkIndex: chunk.chunkIndex,
      snippet: chunk.content,
      score: chunk.score,
    };
    this.byIndex.set(index, citation);
    this.byChunkId.set(chunk.chunkId, index);
    return index;
  }

  get(index: number): Citation | undefined {
    return this.byIndex.get(index);
  }

  toArray(): Citation[] {
    return [...this.byIndex.values()].sort((a, b) => a.index - b.index);
  }

  get size(): number {
    return this.byIndex.size;
  }
}

/**
 * 提取文本中的引用角标 [n]，按首次出现顺序去重。
 * 仅匹配方括号包裹的纯数字，忽略括号外的数字。
 */
export function parseCitationIndices(text: string): number[] {
  const result: number[] = [];
  const seen = new Set<number>();
  const pattern = /\[(\d+)\]/g;
  let match: RegExpExecArray | null = pattern.exec(text);
  while (match !== null) {
    const index = Number(match[1]);
    if (!seen.has(index)) {
      seen.add(index);
      result.push(index);
    }
    match = pattern.exec(text);
  }
  return result;
}

/**
 * 构建 index → Citation 的查找表。
 * Map.get 未命中时返回 undefined（模型编造的 [99] 不渲染徽标）。
 */
export function buildCitationLookup(
  citations: Citation[],
): Map<number, Citation> {
  const lookup = new Map<number, Citation>();
  for (const citation of citations) {
    lookup.set(citation.index, citation);
  }
  return lookup;
}
