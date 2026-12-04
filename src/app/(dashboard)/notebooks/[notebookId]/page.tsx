import { Suspense } from "react";
import { z } from "zod";
import { ChatList } from "@/components/chat/chat-list";
import { NotebookWorkbench } from "@/components/chat/notebook-workbench";
import { NotebookSettings } from "@/components/notebooks/notebook-settings";
import { NotebookProvider } from "@/components/providers/notebook-provider";
import { SourcePanel } from "@/components/sources/source-panel";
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

  // 页面壳只等待笔记本鉴权这一条快查询；对话数据下沉到 Suspense 内，
  // 先让标题、设置与知识源出现，中右栏再流式补齐。
  // 知识源列表仍由客户端 React Query 获取。
  const notebook = await requireNotebookAccess(notebookId);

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
        <div className="grid min-h-[600px] grid-cols-1 gap-4 lg:h-[calc(100dvh-140px)] lg:grid-cols-[320px_1fr_360px]">
          <div className="min-h-0 overflow-y-auto">
            <SourcePanel />
          </div>
          <Suspense
            fallback={
              <div className="min-h-60 rounded-lg border border-dashed lg:col-span-2" />
            }
          >
            <NotebookChatSection
              notebookId={notebook.id}
              chatIdFromUrl={chatIdFromUrl}
            />
          </Suspense>
        </div>
      </NotebookProvider>
    </div>
  );
}

/**
 * 中右栏。对话列表与消息都各自带 Suspense：
 * - ChatListSection 是服务端组件，自己 await 列表，作为 chatList 插槽传入工作台；
 * - 消息以 promise 形式下发，由客户端在独立 Suspense 中读取。
 */
function NotebookChatSection({
  notebookId,
  chatIdFromUrl,
}: {
  notebookId: string;
  chatIdFromUrl: string | null;
}) {
  // 有 URL chatId 时无需等列表就能确定当前对话；否则要等列表取最新一条。
  const activeChatIdPromise = chatIdFromUrl
    ? Promise.resolve(chatIdFromUrl)
    : listChatsForNotebook(notebookId).then((chats) => chats[0]?.id ?? null);
  const messagesPromise = activeChatIdPromise.then((chatId) =>
    chatId ? loadChatMessages(chatId) : [],
  );

  return (
    <NotebookWorkbench
      key={chatIdFromUrl ?? "none"}
      chatList={
        <Suspense
          fallback={<div className="h-24 rounded-lg border border-dashed" />}
        >
          <ChatListSection
            notebookId={notebookId}
            chatIdFromUrl={chatIdFromUrl}
          />
        </Suspense>
      }
      activeChatIdPromise={activeChatIdPromise}
      messagesPromise={messagesPromise}
    />
  );
}

async function ChatListSection({
  notebookId,
  chatIdFromUrl,
}: {
  notebookId: string;
  chatIdFromUrl: string | null;
}) {
  const chats = await listChatsForNotebook(notebookId);
  const activeChatId = chatIdFromUrl ?? chats[0]?.id ?? null;
  return <ChatList chats={chats} activeChatId={activeChatId} />;
}
