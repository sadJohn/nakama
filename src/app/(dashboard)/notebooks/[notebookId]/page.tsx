import { desc, eq } from "drizzle-orm";
import { Suspense } from "react";
import { z } from "zod";
import { NotebookWorkbench } from "@/components/chat/notebook-workbench";
import { NotebookSettings } from "@/components/notebooks/notebook-settings";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { requireNotebookAccess } from "@/lib/auth-guard";
import {
  listChatsForNotebook,
  loadChatMessages,
} from "@/lib/chats/persistence";
import { reapStaleSources } from "@/lib/sources/stale";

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

  // 先把卡住的进行中记录回收为 FAILED，避免前端无限轮询。
  await reapStaleSources(notebook.id);

  const [sourceRows, chats] = await Promise.all([
    getDb()
      .select({
        id: sources.id,
        title: sources.title,
        type: sources.type,
        status: sources.status,
        errorMessage: sources.errorMessage,
      })
      .from(sources)
      .where(eq(sources.notebookId, notebook.id))
      .orderBy(desc(sources.createdAt)),
    listChatsForNotebook(notebook.id),
  ]);

  const sp = await searchParams;
  // sp.chat 可能是 string | string[] | undefined；仅当为合法 uuid 时采用，
  // 否则回退到最新一条对话，仍为空则 null（工作台显示新建引导）。
  const chatParam = z.string().uuid().safeParse(sp.chat);
  const activeChatId = chatParam.success
    ? chatParam.data
    : (chats[0]?.id ?? null);

  const initialMessages = activeChatId
    ? await loadChatMessages(activeChatId)
    : [];

  const hasReadySource = sourceRows.some((s) => s.status === "READY");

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
        hasReadySource={hasReadySource}
        sources={sourceRows}
      />
    </div>
  );
}
