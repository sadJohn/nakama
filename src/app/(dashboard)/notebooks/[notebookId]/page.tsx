import { Suspense } from "react";
import { z } from "zod";
import { NotebookWorkbench } from "@/components/chat/notebook-workbench";
import { NotebookSettings } from "@/components/notebooks/notebook-settings";
import { requireNotebookAccess } from "@/lib/auth-guard";
import {
  listChatsForNotebook,
  loadChatMessages,
} from "@/lib/chats/persistence";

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
  const { notebookId } = await params;
  const notebook = await requireNotebookAccess(notebookId);

  // 知识源列表改由客户端 React Query 获取（SourceList / ChatClient 共享同一 query），
  // 服务端这里只加载对话相关数据。
  const chats = await listChatsForNotebook(notebook.id);

  const sp = await searchParams;
  // sp.chat 可能是 string | string[] | undefined；仅当为合法 uuid 时采用，
  // 否则回退到最新一条对话，仍为空则 null（工作台显示新建引导）。
  const chatParam = z.uuid().safeParse(sp.chat);
  const activeChatId = chatParam.success
    ? chatParam.data
    : (chats[0]?.id ?? null);

  const initialMessages = activeChatId
    ? await loadChatMessages(activeChatId)
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{notebook.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {notebook.description ?? "暂无描述"}
        </p>
      </div>
      <NotebookSettings
        notebookId={notebook.id}
        title={notebook.title}
        description={notebook.description ?? ""}
      />
      <NotebookWorkbench
        notebookId={notebook.id}
        chats={chats.map((c) => ({ id: c.id, title: c.title }))}
        activeChatId={activeChatId}
        messages={initialMessages}
      />
    </div>
  );
}
