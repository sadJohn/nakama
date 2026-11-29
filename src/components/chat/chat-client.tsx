"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { type FormEvent, useMemo, useState } from "react";
import { ChatMessage } from "@/components/chat/chat-message";
import type { ChatMessage as ChatMessageType } from "@/lib/ai/citations";

type ChatClientProps = {
  chatId: string | null;
  initialMessages: ChatMessageType[];
  onCitationClick: (messageId: string, index: number) => void;
};

const BUSY_STATUSES = new Set(["streaming", "submitted"]);

export function ChatClient({
  chatId,
  initialMessages,
  onCitationClick,
}: ChatClientProps) {
  const [input, setInput] = useState("");

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: () => ({ chatId }),
      }),
    [chatId],
  );

  const { messages, sendMessage, status, stop } = useChat<ChatMessageType>({
    id: chatId ?? undefined,
    transport,
    messages: initialMessages,
  });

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
    const text = input;
    setInput("");
    await sendMessage({ text });
  }

  return (
    <section className="flex flex-1 flex-col rounded-lg border p-4">
      <div className="flex-1 space-y-6 overflow-y-auto pr-1">
        {messages.map((message) => (
          <ChatMessage
            key={message.id}
            message={message}
            onCitationClick={onCitationClick}
          />
        ))}
      </div>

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
