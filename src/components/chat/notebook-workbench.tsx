"use client";

import { useState } from "react";
import { ChatClient } from "@/components/chat/chat-client";
import { ChatList } from "@/components/chat/chat-list";
import { CitationPreviewPanel } from "@/components/chat/citation-preview-panel";
import { getCitationsForMessage } from "@/components/chat/citation-utils";
import type { SourceListItem } from "@/components/sources/source-list";
import { SourcePanel } from "@/components/sources/source-panel";
import type { ChatMessage } from "@/lib/ai/citations";

type ActiveCitation = { messageId: string; index: number } | null;

type NotebookWorkbenchProps = {
  notebookId: string;
  chats: { id: string; title: string }[];
  activeChatId: string | null;
  messages: ChatMessage[];
  hasReadySource: boolean;
  sources: SourceListItem[];
};

/**
 * 三栏工作台：左栏知识源、中栏对话列表 + 流式对话、右栏引用预览。
 * activeCitation 状态在本层持有，点击角标时回传并驱动右栏高亮。
 */
export function NotebookWorkbench({
  notebookId,
  chats,
  activeChatId,
  messages,
  hasReadySource,
  sources,
}: NotebookWorkbenchProps) {
  const [activeCitation, setActiveCitation] = useState<ActiveCitation>(null);

  const activeMessage = activeCitation
    ? messages.find((m) => m.id === activeCitation.messageId)
    : [...messages].reverse().find((m) => m.role === "assistant");
  const activeCitations = activeMessage
    ? getCitationsForMessage(activeMessage)
    : [];

  return (
    <div className="grid min-h-[600px] grid-cols-1 gap-4 lg:h-[calc(100dvh-140px)] lg:grid-cols-[320px_1fr_360px]">
      <div className="min-h-0 overflow-y-auto">
        <SourcePanel notebookId={notebookId} sources={sources} />
      </div>

      <div className="flex min-h-0 flex-col gap-4">
        <ChatList
          chats={chats}
          activeChatId={activeChatId}
          notebookId={notebookId}
        />
        <ChatClient
          chatId={activeChatId}
          initialMessages={messages}
          hasReadySource={hasReadySource}
          onCitationClick={(messageId, index) =>
            setActiveCitation({ messageId, index })
          }
        />
      </div>

      <div className="min-h-0">
        <CitationPreviewPanel
          citations={activeCitations}
          activeIndex={activeCitation?.index ?? null}
        />
      </div>
    </div>
  );
}
