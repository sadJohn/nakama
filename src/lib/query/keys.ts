/**
 * React Query 查询键集中管理。
 *
 * 统一在这里构造 key，避免各处手写字符串导致「失效/刷新」时 key 对不上。
 */
export const sourceKeys = {
  /** 某个笔记本下的知识源列表 */
  list: (notebookId: string) => ["sources", notebookId] as const,
};
