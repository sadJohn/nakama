"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createChat } from "@/actions/chats";
import { useNotebookId } from "@/components/providers/notebook-provider";

type ChatListItem = {
  id: string;
  title: string;
};

type ChatListProps = {
  chats: ChatListItem[];
  activeChatId: string | null;
};

export function ChatList({ chats, activeChatId }: ChatListProps) {
  const notebookId = useNotebookId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function selectChat(id: string) {
    router.push(`?chat=${id}`);
  }

  async function handleCreate() {
    setBusy(true);
    setError(null);
    const result = await createChat(notebookId);
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    router.push(`?chat=${result.chatId}`);
  }

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">对话</h2>
        <button
          type="button"
          onClick={() => {
            void handleCreate();
          }}
          disabled={busy}
          className="rounded-md border px-3 py-1.5 text-xs transition hover:bg-muted disabled:opacity-50"
        >
          {busy ? "创建中…" : "新建对话"}
        </button>
      </div>

      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      {chats.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          还没有对话，点击「新建对话」开始提问。
        </p>
      ) : (
        <ul className="space-y-1">
          {chats.map((chat) => {
            const isActive = chat.id === activeChatId;
            return (
              <li key={chat.id}>
                <button
                  type="button"
                  onClick={() => selectChat(chat.id)}
                  className={[
                    "block w-full truncate rounded-md px-3 py-2 text-left text-sm transition",
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "hover:bg-muted",
                  ].join(" ")}
                  title={chat.title}
                >
                  {chat.title}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
