"use client";

import { useEffect, useState } from "react";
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
  // 流式对话期间消息只存在于 ChatClient 的 useChat 中；这里持有其实时副本，
  // 右栏引用面板才能随工具输出立即更新，而不是等页面刷新从数据库加载。
  const [liveMessages, setLiveMessages] = useState<ChatMessage[]>(messages);
  const [trackedChatId, setTrackedChatId] = useState(activeChatId);

  // 只在切换对话时用 SSR 快照重置；路由刷新（如知识源轮询）不重置，避免打断进行中的流。
  useEffect(() => {
    if (trackedChatId === activeChatId) return;
    setTrackedChatId(activeChatId);
    setLiveMessages(messages);
    setActiveCitation(null);
  }, [activeChatId, messages, trackedChatId]);

  const activeMessage = activeCitation
    ? liveMessages.find((m) => m.id === activeCitation.messageId)
    : [...liveMessages].reverse().find((m) => m.role === "assistant");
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
          // 切换对话时重建 useChat，避免沿用上一条对话的流式状态
          key={activeChatId ?? "none"}
          chatId={activeChatId}
          initialMessages={messages}
          hasReadySource={hasReadySource}
          onMessagesChange={setLiveMessages}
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
