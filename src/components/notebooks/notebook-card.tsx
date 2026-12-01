"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { sourceListQueryOptions } from "@/lib/sources/use-sources";

/**
 * 笔记本卡片。
 *
 * 在 hover / 键盘聚焦时预取该笔记本的知识源列表：
 * 预取使用的 queryKey 与详情页 `useSources` 完全一致，因此进入详情页后
 * 会直接命中缓存，不再出现「加载知识源…」的空窗。
 *
 * 说明：路由本身的 RSC 预取由 next/link 默认行为处理，这里补的是
 * 客户端 React Query 侧的数据预取。
 */
export function NotebookCard({
  id,
  title,
  description,
}: {
  id: string;
  title: string;
  description: string | null;
}) {
  const queryClient = useQueryClient();

  function prefetch(): void {
    // 复用详情页 useSources 的同一份 query 配置（queryKey + queryFn），
    // queryClient.query 是 prefetchQuery 的替代：缓存不 stale 时直接返回，
    // 需要时才请求；预取场景通过 catch 吞掉错误，避免未处理的 rejection。
    void queryClient.query(sourceListQueryOptions(id)).catch(() => {});
  }

  return (
    <li>
      <Link
        href={`/notebooks/${id}`}
        className="block rounded-lg border p-4 hover:bg-muted/50"
        onMouseEnter={prefetch}
        onFocus={prefetch}
      >
        <p className="font-medium">{title}</p>
        {description ? (
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
      </Link>
    </li>
  );
}
