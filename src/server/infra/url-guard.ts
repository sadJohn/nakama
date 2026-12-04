import "server-only";

/**
 * 出站抓取的安全边界（SSRF 防护）。
 *
 * 抓取目标是用户提交的任意 URL，因此做两层防护：
 * 1. 静态策略：只允许 http/https、拒绝带 userinfo 的 URL、限制内容类型与大小；
 * 2. 连接固定：先解析并校验 DNS 结果，再强制请求连接这些已校验的 IP，
 *    避免“校验的是 A 地址、实际连接的是 B 地址”（DNS rebinding）。
 *
 * 关键不变量：校验过的地址必须就是实际连接的地址。任何在校验之后重新解析域名的
 * 做法（例如让 HTTP 客户端自动跟随重定向）都会破坏这个不变量。
 */
import { lookup } from "node:dns/promises";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, fetch } from "undici";

/** 最多 3 跳重定向；每一跳都会重新执行 URL 策略与 DNS 校验。 */
const MAX_REDIRECTS = 3;
/** 整个抓取流程（含所有重定向）的总超时。 */
const FETCH_TIMEOUT_MS = 15_000;
/** 响应体上限，防止超大响应耗尽内存。 */
const MAX_BYTES = 10 * 1024 * 1024;

/** 知识源只接受可提取正文的文本类型；其它类型直接拒绝，避免下载二进制内容。 */
const ALLOWED_CONTENT_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "text/markdown",
]);

/**
 * 禁止访问的地址段（Node 标准库 BlockList）。
 * 覆盖 IANA 特殊用途地址中与 SSRF 相关的部分：私有网、回环、链路本地
 * （含云元数据 169.254.169.254）、CGNAT、组播、保留地址，以及 IPv6 的
 * ULA、链路本地、NAT64 / 6to4 等可能内嵌 IPv4 的隧道前缀。
 */
const blocked = new BlockList();
// IPv4：保留 / 私有 / CGNAT / 回环 / 链路本地 / 文档与基准测试 / 组播 / 广播
blocked.addSubnet("0.0.0.0", 8, "ipv4");
blocked.addSubnet("10.0.0.0", 8, "ipv4");
blocked.addSubnet("100.64.0.0", 10, "ipv4");
blocked.addSubnet("127.0.0.0", 8, "ipv4");
blocked.addSubnet("169.254.0.0", 16, "ipv4");
blocked.addSubnet("172.16.0.0", 12, "ipv4");
blocked.addSubnet("192.0.0.0", 24, "ipv4");
blocked.addSubnet("192.0.2.0", 24, "ipv4");
blocked.addSubnet("192.88.99.0", 24, "ipv4");
blocked.addSubnet("192.168.0.0", 16, "ipv4");
blocked.addSubnet("198.18.0.0", 15, "ipv4");
blocked.addSubnet("198.51.100.0", 24, "ipv4");
blocked.addSubnet("203.0.113.0", 24, "ipv4");
blocked.addSubnet("224.0.0.0", 4, "ipv4");
blocked.addSubnet("240.0.0.0", 4, "ipv4");
// IPv6：未指定与回环 / NAT64 / 6to4 / ULA / 链路本地 / 组播
blocked.addSubnet("::", 96, "ipv6");
blocked.addAddress("::1", "ipv6");
blocked.addSubnet("64:ff9b::", 96, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");
blocked.addSubnet("fc00::", 7, "ipv6");
blocked.addSubnet("fe80::", 10, "ipv6");
blocked.addSubnet("ff00::", 8, "ipv6");

/**
 * 去掉 IPv6 字面量的方括号和作用域后缀：
 * `[fe80::1%25eth0]` → `fe80::1`，方便交给 isIP / BlockList 判断。
 */
function stripBrackets(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
}

/**
 * 判断 IP 是否属于禁止访问的地址段。
 *
 * - IPv4 直接查表；
 * - IPv6 先查表，再单独处理 `::ffff:a.b.c.d` 形式的 IPv4 映射地址；
 * - 传入的不是合法 IP 时返回 true（fail-closed）。
 *
 * 调用方（validateUrlPolicy / resolvePublicHost）已保证传入的是 IP，
 * 因此最后一个分支是防御性兜底：无法判断时宁可直接拒绝。
 */
function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    return blocked.check(address, "ipv4");
  }
  if (family === 6) {
    if (blocked.check(address, "ipv6")) {
      return true;
    }
    // 兼容 `::ffff:127.0.0.1` 这种把 IPv4 内嵌进 IPv6 的写法。
    // 注：Node 的 BlockList 本身已会归一化映射地址，这里是显式兜底。
    const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    return mapped ? blocked.check(mapped[1], "ipv4") : false;
  }
  return true;
}

/**
 * 校验 URL 的静态策略，不发起 DNS 查询：
 * 格式合法、协议限定 http/https、禁止 userinfo、拦截直接写死的 IP。
 *
 * 域名解析到内网的情况在这里无法判断，交给 resolvePublicHost 在解析后校验。
 */
export function validateUrlPolicy(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("URL 格式无效");
  }

  // file:、ftp: 等协议能绕过后续的网络层限制。
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("仅允许 http/https 协议");
  }
  // 带 userinfo 的 URL 容易隐藏真实目标，也常用于钓鱼。
  if (url.username || url.password) {
    throw new Error("URL 不得包含用户信息");
  }

  // 仅当 hostname 本身就是 IP 时才能在此拦截；域名留给 DNS 解析后判断。
  const host = stripBrackets(url.hostname);
  if (isIP(host) !== 0 && isBlockedAddress(host)) {
    throw new Error(`禁止访问内网地址：${host}`);
  }

  return url;
}

/**
 * 解析域名并校验所有解析结果，返回按 IPv4 优先排序的地址列表。
 *
 * 只要任意一个解析结果属于禁止段就整体拒绝，避免“部分地址合法”时
 * 客户端恰好连上内网地址。返回值随后交给 createPinnedLookup 固定使用。
 */
export async function resolvePublicHost(hostname: string): Promise<string[]> {
  const host = stripBrackets(hostname).toLowerCase();
  // 显式拦截 localhost，避免系统 hosts 把它映射到回环地址而绕过后续判断。
  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new Error("禁止访问本机地址");
  }

  const results = await lookup(host, { all: true, verbatim: true });
  if (results.length === 0) {
    throw new Error("域名解析失败");
  }

  // 任一地址被禁就整体拒绝，不做“过滤掉坏地址后继续”的降级处理。
  for (const result of results) {
    if (isBlockedAddress(result.address)) {
      throw new Error(`禁止访问内网地址：${result.address}`);
    }
  }

  // IPv4 优先，减少在 IPv6 不可达环境下的连接失败。
  return results
    .map((result) => result.address)
    .sort((a, b) => (isIP(a) === 4 ? 0 : 1) - (isIP(b) === 4 ? 0 : 1));
}

/**
 * 构造一个只返回已校验地址的 DNS lookup。
 *
 * 传给 Agent 后，socket 建连时不再做真实 DNS 查询，而是直接使用这里返回的
 * IP，确保“校验过的地址 = 实际连接的地址”。
 * 回调签名遵循 Node 的 dns.lookup：`(hostname, options, callback)`。
 */
export function createPinnedLookup(addresses: string[]): LookupFunction {
  return (_hostname, options, callback) => {
    const first = addresses[0];
    if (!first) {
      callback(new Error("没有可用的解析地址"), "", 4);
      return;
    }

    // HTTP 客户端可能用 all: true 拿到全部地址做 Happy Eyeballs 尝试。
    if (options.all) {
      callback(
        null,
        addresses.map((address) => ({
          address,
          family: isIP(address) === 6 ? 6 : 4,
        })),
      );
      return;
    }

    callback(null, first, isIP(first) === 6 ? 6 : 4);
  };
}

/** 单次 HTTP 响应的原始结果；body 已按 UTF-8 解码。 */
interface RawResponse {
  statusCode: number;
  location?: string;
  contentType: string;
  body: string;
}

/**
 * 用固定 DNS 结果的 Agent 发起一次 GET（只处理单跳）。
 *
 * - 3xx：只取出 Location 交给上层，由 fetchUrl 重新校验后再决定是否继续；
 * - 非 2xx：返回空 body，由上层统一抛错；
 * - 2xx：校验 Content-Type 白名单后流式读取，超过 MAX_BYTES 立即中断。
 *
 * Agent 在 finally 中销毁，避免连接句柄泄漏。
 */
async function requestPinned(
  url: URL,
  addresses: string[],
  signal: AbortSignal,
): Promise<RawResponse> {
  // 固定本次请求的 DNS 结果，防止校验后重新解析（DNS rebinding）。
  const agent = new Agent({
    connect: { lookup: createPinnedLookup(addresses) },
  });

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "user-agent": "nakama-ingest/1.0",
        accept: "text/html,application/xhtml+xml,text/plain,text/markdown",
      },
      // 禁止底层自动跟随：跟随会重新解析域名，绕过我们的逐跳校验。
      redirect: "manual",
      dispatcher: agent,
      signal,
    });

    const statusCode = response.status;
    // 只取 MIME 主类型，忽略 charset 等参数。
    const contentType = (response.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();

    // 重定向交给 fetchUrl 处理，这里先释放响应体。
    if (statusCode >= 300 && statusCode < 400) {
      await response.body?.cancel();
      return {
        statusCode,
        location: response.headers.get("location") ?? undefined,
        contentType: "",
        body: "",
      };
    }

    // 4xx / 5xx 不读取正文，避免无谓下载。
    if (statusCode < 200 || statusCode >= 300) {
      await response.body?.cancel();
      return { statusCode, contentType, body: "" };
    }

    // 类型不在白名单时立刻取消下载。
    if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
      await response.body?.cancel();
      throw new Error(`不支持的内容类型：${contentType || "unknown"}`);
    }

    // 流式读取并累计字节数：超过上限立即 cancel，避免把大响应读进内存。
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = response.body?.getReader();

    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) {
          await reader.cancel();
          throw new Error("响应体超过 10MB 限制");
        }
        chunks.push(value);
      }
    }

    return {
      statusCode,
      contentType,
      body: Buffer.concat(chunks).toString("utf8"),
    };
  } finally {
    await agent.destroy();
  }
}

/**
 * 依次尝试每个已校验的 IP，直到成功。
 *
 * 同一域名可能有多个地址（某个地址连不上时换下一个）。每次尝试只固定一个
 * IP，避免客户端在多个地址之间自行选择而绕过校验。
 */
async function requestPublic(
  url: URL,
  addresses: string[],
  signal: AbortSignal,
): Promise<RawResponse> {
  let lastError: unknown;

  for (const address of addresses) {
    try {
      return await requestPinned(url, [address], signal);
    } catch (error) {
      lastError = error;
      // 超时/取消是全局状态，换地址重试没有意义。
      if (signal.aborted) {
        throw error;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("抓取失败");
}

/** 抓取成功的页面结果；url 为最终跳转后的地址。 */
export interface FetchedPage {
  url: string;
  contentType: string;
  body: string;
}

/**
 * 抓取并返回文本页面。
 *
 * 每一跳都重新执行 validateUrlPolicy + resolvePublicHost，因此重定向到内网
 * 地址会被拦截；整个流程共享一个 AbortController 控制总超时。
 */
export async function fetchUrl(rawUrl: string): Promise<FetchedPage> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    let current = validateUrlPolicy(rawUrl);

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      // 每一跳都重新解析并校验，不能复用上一跳的地址。
      const addresses = await resolvePublicHost(current.hostname);
      const response = await requestPublic(
        current,
        addresses,
        controller.signal,
      );

      if (response.statusCode >= 300 && response.statusCode < 400) {
        const location = response.location;
        if (!location) {
          throw new Error("重定向缺少 Location");
        }
        if (hop === MAX_REDIRECTS) {
          throw new Error("重定向次数超过 3 次");
        }
        // Location 可能是相对路径，基于当前 URL 解析后重新走静态策略校验。
        current = validateUrlPolicy(new URL(location, current).href);
        continue;
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new Error(`抓取失败：HTTP ${response.statusCode}`);
      }

      return {
        url: current.href,
        contentType: response.contentType,
        body: response.body,
      };
    }

    throw new Error("重定向次数超过 3 次");
  } catch (error) {
    // 控制器因总超时被中止时，统一转换成可读的错误信息。
    if (controller.signal.aborted) {
      throw new Error("抓取超时（15s）");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
