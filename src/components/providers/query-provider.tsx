"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

/**
 * React Query 根 Provider。
 *
 * 在根布局包裹整个应用，保证所有客户端组件共享同一个 QueryClient。
 * QueryClient 通过 useState 惰性创建一次，避免每次渲染都新建（否则缓存会失效）。
 */
export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // 短时间内重复挂载不重复请求；轮询由各查询自己通过 refetchInterval 控制
            staleTime: 5_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
