import type { UIDataTypes, UIMessage } from "ai";
import type { GenerativeUITools } from "@/shared/ai/generative-tools";
import type { Citation } from "./citation";

/**
 * AI SDK 7 的 UIMessage 没有顶层 citations 字段（citations 仅存在于
 * TextUIPart，且是 provider 的 LanguageModelV4Citation，与本项目 Citation 不兼容）。
 * searchKnowledgeBase 工具的返回值由 SDK 自动流式推送到客户端并持久化进
 * message.parts（tool part 的 output），但服务端落库与前端渲染引用时需要在
 * 消息级携带本项目的 Citation[] 快照，故扩展出 ChatMessage。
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

/** 聊天列表项所需的最小字段集。 */
export type ChatSummary = {
  id: string;
  title: string;
};
