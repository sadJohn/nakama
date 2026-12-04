"use client";

import type { JSX } from "react";
import { Streamdown } from "streamdown";
import { CitationBadge } from "@/components/chat/citation-badge";
import { getCitationsForMessage } from "@/components/chat/citation-utils";
import { GenerativeUIPart } from "@/components/chat/generative/generative-part";
import { buildCitationLookup } from "@/shared/ai/citations";
import type { ChatMessage as ChatMessageType } from "@/shared/types/chat";

const ROLE_LABELS = {
  user: "你",
  assistant: "助手",
  system: "系统",
} as const;

/** 从 fallback/component props 中解析 sd-citation 节点的 index 属性。 */
function resolveCitationIndex(props: Record<string, unknown>): number | null {
  const node = props.node;
  if (!node || typeof node !== "object") return null;
  const properties = (node as { properties?: unknown }).properties;
  if (!properties || typeof properties !== "object") return null;
  const rawIndex = (properties as { index?: unknown }).index;
  if (typeof rawIndex === "string" || typeof rawIndex === "number") {
    const n = Number(rawIndex);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

type ChatMessageProps = {
  message: ChatMessageType;
  onCitationClick: (messageId: string, index: number) => void;
};

/**
 * 渲染单条消息：文本 part 用 Streamdown 渲染，并把命中的 [n] 角标替换为
 * 可点击的 CitationBadge（保持与正文同行）。其他 part 交给 GenerativeUIPart，
 * 非生成式卡片（如 reasoning / 检索工具）由其实例内部渲染 null。
 */
export function ChatMessage({ message, onCitationClick }: ChatMessageProps) {
  const citations = getCitationsForMessage(message);
  const lookup = buildCitationLookup(citations);

  const renderCitation = (
    props: Record<string, unknown>,
  ): JSX.Element | null => {
    const index = resolveCitationIndex(props);
    if (index == null || !lookup.has(index)) return null;
    return (
      <CitationBadge
        index={index}
        onClick={() => onCitationClick(message.id, index)}
      />
    );
  };

  return (
    <article className="space-y-2">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {ROLE_LABELS[message.role as keyof typeof ROLE_LABELS] ?? message.role}
      </p>
      <div className="space-y-3 text-sm leading-relaxed">
        {message.parts.map((part, i) => {
          switch (part.type) {
            case "text": {
              const processed = part.text.replace(
                /\[(\d+)\]/g,
                (match, digits) => {
                  const n = Number(digits);
                  if (!lookup.has(n)) return match;
                  return `<sd-citation index="${n}">${n}</sd-citation>`;
                },
              );
              return (
                <Streamdown
                  // biome-ignore lint/suspicious/noArrayIndexKey: parts 在单条消息内顺序稳定，流式只原地更新文本不重排
                  key={i}
                  allowedTags={{ "sd-citation": ["index"] }}
                  components={{ "sd-citation": renderCitation }}
                >
                  {processed}
                </Streamdown>
              );
            }
            default:
              return (
                <GenerativeUIPart
                  // biome-ignore lint/suspicious/noArrayIndexKey: parts 在单条消息内顺序稳定，流式只原地更新文本不重排
                  key={i}
                  part={part}
                />
              );
          }
        })}
      </div>
    </article>
  );
}
