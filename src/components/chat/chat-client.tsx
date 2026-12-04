"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { ChatMessage } from "@/components/chat/chat-message";
import { useNotebookId } from "@/components/providers/notebook-provider";
import { useSources } from "@/hooks/use-sources";
import { describeChatError } from "@/shared/ai/chat-error";
import type { ChatMessage as ChatMessageType } from "@/shared/types/chat";

export type ChatClientProps = {
  chatId: string | null;
  initialMessages: ChatMessageType[];
  onCitationClick: (messageId: string, index: number) => void;
  onMessagesChange: (messages: ChatMessageType[]) => void;
};

const BUSY_STATUSES = new Set(["streaming", "submitted"]);

export function ChatClient({
  chatId,
  initialMessages,
  onCitationClick,
  onMessagesChange,
}: ChatClientProps) {
  const notebookId = useNotebookId();
  const [input, setInput] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);

  // 与 SourceList 共用同一个 queryKey，因此不会额外发起请求，仅读取共享缓存。
  const { data: sources } = useSources(notebookId);
  const hasReadySource = (sources ?? []).some(
    (source) => source.status === "READY",
  );

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: () => ({ chatId }),
      }),
    [chatId],
  );

  const { messages, sendMessage, status, stop, regenerate } =
    useChat<ChatMessageType>({
      id: chatId ?? undefined,
      transport,
      messages: initialMessages,
      onError: (error) => setErrorText(describeChatError(error)),
    });

  // 流式消息只存在于 useChat 内部状态；把它同步给工作台，右栏引用面板才能实时更新。
  useEffect(() => {
    onMessagesChange(messages);
  }, [messages, onMessagesChange]);

  if (chatId == null) {
    return (
      <section className="flex flex-1 items-center justify-center rounded-lg border border-dashed p-10 text-sm text-muted-foreground">
        选择或新建对话开始提问
      </section>
    );
  }

  const isBusy = BUSY_STATUSES.has(status);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.trim() || status !== "ready") return;
    setErrorText(null);
    const text = input;
    setInput("");
    await sendMessage({ text });
  }

  return (
    <section className="flex flex-1 flex-col rounded-lg border p-4">
      <div className="flex-1 space-y-6 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <div className="space-y-1 text-sm text-muted-foreground">
            <p>输入问题开始提问，回答会标注 [n] 引用。</p>
            {hasReadySource ? null : (
              <p>当前还没有处理完成的知识源，检索结果可能为空。</p>
            )}
          </div>
        ) : (
          messages.map((message) => (
            <ChatMessage
              key={message.id}
              message={message}
              onCitationClick={onCitationClick}
            />
          ))
        )}
      </div>

      {errorText ? (
        <div className="mt-4 flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <span>{errorText}</span>
          <button
            type="button"
            onClick={() => {
              setErrorText(null);
              void regenerate();
            }}
            disabled={status !== "ready"}
            className="rounded-md border border-destructive/40 px-2 py-1 transition hover:bg-destructive/10 disabled:opacity-50"
          >
            重试
          </button>
        </div>
      ) : null}

      <form className="mt-4 space-y-2 border-t pt-4" onSubmit={handleSubmit}>
        <textarea
          className="min-h-20 w-full resize-none rounded-md border bg-transparent p-2 text-sm"
          placeholder="输入问题，引用会以 [n] 角标标注…"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          disabled={status !== "ready"}
        />
        <div className="flex items-center justify-end gap-2">
          {isBusy ? (
            <button
              type="button"
              onClick={() => stop()}
              className="rounded-md border px-3 py-1.5 text-xs transition hover:bg-muted"
            >
              停止
            </button>
          ) : null}
          <button
            type="submit"
            disabled={status !== "ready" || !input.trim()}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
          >
            发送
          </button>
        </div>
      </form>
    </section>
  );
}
