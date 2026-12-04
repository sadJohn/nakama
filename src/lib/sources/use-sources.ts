"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import { listSources } from "@/app/actions/source-actions";
import { sourceKeys } from "@/shared/query-keys";
import type { SourceListItem, SourceStatus } from "@/shared/types/source";

/** 仍处于后台处理中的状态：存在时保持轮询。 */
const ACTIVE_STATUSES: SourceStatus[] = ["PENDING", "PROCESSING"];

/** 轮询间隔（毫秒） */
const POLL_INTERVAL_MS = 4000;

/**
 * 知识源列表的查询配置（queryKey + queryFn）。
 *
 * 抽成独立函数后，响应式订阅（useSources / useQuery）与命令式预取
 * （queryClient.query）可以复用同一份定义，避免两处手写 key / fn 不一致。
 *
 * 注意：这里只放「基础」选项，不含 refetchInterval —— 它只对响应式 observer 有意义，
 * 预取时不需要；轮询配置在 useSources 里叠加。
 */
export function sourceListQueryOptions(notebookId: string) {
  return queryOptions<SourceListItem[]>({
    queryKey: sourceKeys.list(notebookId),
    queryFn: () => listSources(notebookId),
  });
}

/**
 * 订阅某个笔记本的知识源列表。
 *
 * 多个组件用同一个 queryKey 调用本 hook 时，React Query 会共享同一个 query，
 * 只会发起一次请求（例如 SourceList 与 ChatClient 同时订阅，也只请求一次）。
 *
 * 轮询策略：只要列表里还有 PENDING / PROCESSING 的记录，就每 4s 重新拉取；
 * 全部变为 READY / FAILED 后自动停止。
 */
export function useSources(notebookId: string) {
  return useQuery({
    ...sourceListQueryOptions(notebookId),
    refetchInterval: (query) => {
      const list = query.state.data ?? [];
      const hasActive = list.some((item) =>
        ACTIVE_STATUSES.includes(item.status),
      );
      return hasActive ? POLL_INTERVAL_MS : false;
    },
  });
}
