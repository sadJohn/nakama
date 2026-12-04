"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import { listNotebooks } from "@/actions/notebooks";
import { notebookKeys } from "@/shared/query-keys";
import type { NotebookListItem } from "@/shared/types/notebook";

/**
 * 笔记本列表的查询配置（queryKey + queryFn）。
 *
 * 抽成独立函数后，响应式订阅（useNotebooks）与命令式操作
 * （queryClient.invalidateQueries / removeQueries）可以复用同一份 key 定义。
 */
export function notebookListQueryOptions() {
  return queryOptions<NotebookListItem[]>({
    queryKey: notebookKeys.list(),
    queryFn: () => listNotebooks(),
  });
}

/** 订阅当前用户的笔记本列表，缓存由全局 QueryClient 持有。 */
export function useNotebooks() {
  return useQuery(notebookListQueryOptions());
}
