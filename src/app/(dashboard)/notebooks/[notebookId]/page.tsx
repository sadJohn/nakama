import { Suspense } from "react";
import { z } from "zod";
import { NotebookWorkbench } from "@/components/chat/notebook-workbench";
import { NotebookSettings } from "@/components/notebooks/notebook-settings";
import { NotebookProvider } from "@/components/providers/notebook-provider";
import { requireNotebookAccess } from "@/server/auth/guard";
import {
  listChatsForNotebook,
  loadChatMessages,
} from "@/server/services/chats";

type NotebookDetailParams = Promise<{ notebookId: string }>;
type NotebookDetailSearchParams = Promise<{
  chat?: string | string[] | undefined;
}>;

export default function NotebookDetailPage({
  params,
  searchParams,
}: {
  params: NotebookDetailParams;
  searchParams: NotebookDetailSearchParams;
}) {
  return (
    <Suspense fallback={<div className="h-60" />}>
      <NotebookDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function NotebookDetail({
  params,
  searchParams,
}: {
  params: NotebookDetailParams;
  searchParams: NotebookDetailSearchParams;
}) {
  const [{ notebookId }, sp] = await Promise.all([params, searchParams]);
  // sp.chat 可能是 string | string[] | undefined；仅当为合法 uuid 时采用，
  // 否则回退到最新一条对话，仍为空则 null（工作台显示新建引导）。
  const chatParam = z.uuid().safeParse(sp.chat);
  const chatIdFromUrl = chatParam.success ? chatParam.data : null;

  // 知识源列表由客户端 React Query 获取，服务端只加载对话相关数据。
  // 三项查询彼此不依赖，并行执行；内部重复的笔记本所有权查询由
  // findOwnedNotebook 的 React cache() 去重，只会真正查一次库。
  const [notebook, chats, messagesFromUrl] = await Promise.all([
    requireNotebookAccess(notebookId),
    listChatsForNotebook(notebookId),
    chatIdFromUrl ? loadChatMessages(chatIdFromUrl) : null,
  ]);

  const activeChatId = chatIdFromUrl ?? chats[0]?.id ?? null;
  const initialMessages =
    messagesFromUrl ??
    (activeChatId ? await loadChatMessages(activeChatId) : []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{notebook.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {notebook.description ?? "暂无描述"}
        </p>
      </div>
      <NotebookProvider
        key={notebook.id}
        notebook={{
          id: notebook.id,
          title: notebook.title,
          description: notebook.description,
        }}
      >
        <NotebookSettings />
        <NotebookWorkbench
          chats={chats.map((c) => ({ id: c.id, title: c.title }))}
          activeChatId={activeChatId}
          messages={initialMessages}
        />
      </NotebookProvider>
    </div>
  );
}
