/**
 * Next.js 服务端启动钩子：按需为全局 fetch 挂上 HTTP 代理。
 *
 * Node 的全局 fetch 不读 macOS 系统代理，而 Gemini 等境外服务在本地需要代理。
 * 仅当设置了 HTTPS_PROXY / HTTP_PROXY 时启用；NO_PROXY（localhost、*.neon.tech 等）
 * 由 undici 的 EnvHttpProxyAgent 负责匹配，未配置时完全不改动全局 dispatcher。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  const proxy = process.env.HTTPS_PROXY ?? process.env.HTTP_PROXY;
  if (!proxy) {
    return;
  }

  const { EnvHttpProxyAgent, setGlobalDispatcher } = await import("undici");
  setGlobalDispatcher(new EnvHttpProxyAgent());
  console.info(`[instrumentation] 已启用 HTTP 代理：${proxy}`);
}
