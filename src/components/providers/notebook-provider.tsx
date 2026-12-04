"use client";

import { createContext, type ReactNode, useContext } from "react";
import type { NotebookListItem } from "@/shared/types/notebook";

const NotebookContext = createContext<NotebookListItem | null>(null);

/**
 * 将当前笔记本注入客户端组件树。
 *
 * 页面按 notebook.id 加 key，切换笔记本时整体重新挂载，保证数据不串。
 */
export function NotebookProvider({
  notebook,
  children,
}: {
  notebook: NotebookListItem;
  children: ReactNode;
}) {
  return (
    <NotebookContext.Provider value={notebook}>
      {children}
    </NotebookContext.Provider>
  );
}

/** 当前笔记本对象（id / title / description）。 */
export function useNotebook(): NotebookListItem {
  const notebook = useContext(NotebookContext);
  if (!notebook) {
    throw new Error("useNotebook 必须在 NotebookProvider 内使用");
  }
  return notebook;
}

/** 当前笔记本 id。 */
export function useNotebookId(): string {
  return useNotebook().id;
}
