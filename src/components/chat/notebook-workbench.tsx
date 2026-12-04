"use client";

import { type ReactNode, Suspense, use, useState } from "react";
import {
  ChatClient,
  type ChatClientProps,
} from "@/components/chat/chat-client";
import { CitationPreviewPanel } from "@/components/chat/citation-preview-panel";
import { getCitationsForMessage } from "@/components/chat/citation-utils";
import type { ChatMessage } from "@/shared/types/chat";

type ActiveCitation = { messageId: string; index: number } | null;

type NotebookWorkbenchProps = {
  /** 服务端渲染的对话列表插槽，自带独立 Suspense。 */
  chatList: ReactNode;
  /** 服务端创建的当前对话 id promise。 */
  activeChatIdPromise: Promise<string | null>;
  /** 服务端创建的消息加载 promise。 */
  messagesPromise: Promise<ChatMessage[]>;
};

/**
 * 工作台中右栏：对话列表 + 流式对话、引用预览。
 * 左栏知识源由页面并行渲染。
 * 对话列表与消息各在自己的 Suspense 中解析，谁先好谁先出。
 */
export function NotebookWorkbench({
  chatList,
  activeChatIdPromise,
  messagesPromise,
}: NotebookWorkbenchProps) {
  const [activeCitation, setActiveCitation] = useState<ActiveCitation>(null);
  // 流式对话期间消息只存在于 ChatClient 的 useChat 中；这里持有其实时副本，
  // 右栏引用面板才能随工具输出立即更新，而不是等页面刷新从数据库加载。
  const [liveMessages, setLiveMessages] = useState<ChatMessage[]>([]);

  const activeMessage = activeCitation
    ? liveMessages.find((m) => m.id === activeCitation.messageId)
    : [...liveMessages].reverse().find((m) => m.role === "assistant");
  const activeCitations = activeMessage
    ? getCitationsForMessage(activeMessage)
    : [];

  function handleCitationClick(messageId: string, index: number) {
    setActiveCitation({ messageId, index });
  }

  return (
    <div className="flex min-h-0 flex-col gap-4 lg:col-span-2 lg:grid lg:grid-cols-[1fr_360px]">
      <div className="flex min-h-0 flex-col gap-4">
        {chatList}
        <Suspense fallback={<ChatSkeleton />}>
          <ChatClientWithMessages
            activeChatIdPromise={activeChatIdPromise}
            messagesPromise={messagesPromise}
            onMessagesChange={setLiveMessages}
            onCitationClick={handleCitationClick}
          />
        </Suspense>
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

/** 读取服务端下发的当前对话与消息 promise；挂起时由外层 Suspense 显示骨架。 */
function ChatClientWithMessages({
  activeChatIdPromise,
  messagesPromise,
  ...props
}: Omit<ChatClientProps, "initialMessages" | "chatId"> & {
  activeChatIdPromise: Promise<string | null>;
  messagesPromise: Promise<ChatMessage[]>;
}) {
  const chatId = use(activeChatIdPromise);
  const initialMessages = use(messagesPromise);
  return (
    <ChatClient chatId={chatId} initialMessages={initialMessages} {...props} />
  );
}

function ChatSkeleton() {
  return (
    <section className="flex flex-1 items-center justify-center rounded-lg border border-dashed p-10 text-sm text-muted-foreground">
      对话加载中…
    </section>
  );
}
