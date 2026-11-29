import "server-only";
import { lookup } from "node:dns/promises";
import {
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
} from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_BYTES = 10 * 1024 * 1024;

const ALLOWED_CONTENT_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "text/markdown",
]);

const blocked = new BlockList();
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
blocked.addSubnet("::", 96, "ipv6");
blocked.addAddress("::1", "ipv6");
blocked.addSubnet("64:ff9b::", 96, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");
blocked.addSubnet("fc00::", 7, "ipv6");
blocked.addSubnet("fe80::", 10, "ipv6");
blocked.addSubnet("ff00::", 8, "ipv6");

function stripBrackets(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
}

function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    return blocked.check(address, "ipv4");
  }
  if (family === 6) {
    if (blocked.check(address, "ipv6")) {
      return true;
    }
    const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    return mapped ? blocked.check(mapped[1], "ipv4") : false;
  }
  return true;
}

export function validateUrlPolicy(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("URL 格式无效");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("仅允许 http/https 协议");
  }
  if (url.username || url.password) {
    throw new Error("URL 不得包含用户信息");
  }

  const host = stripBrackets(url.hostname);
  if (isIP(host) !== 0 && isBlockedAddress(host)) {
    throw new Error(`禁止访问内网地址：${host}`);
  }

  return url;
}

export async function resolvePublicHost(hostname: string): Promise<string[]> {
  const host = stripBrackets(hostname).toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new Error("禁止访问本机地址");
  }

  const results = await lookup(host, { all: true, verbatim: true });
  if (results.length === 0) {
    throw new Error("域名解析失败");
  }

  for (const result of results) {
    if (isBlockedAddress(result.address)) {
      throw new Error(`禁止访问内网地址：${result.address}`);
    }
  }

  return results
    .map((result) => result.address)
    .sort((a, b) => (isIP(a) === 4 ? 0 : 1) - (isIP(b) === 4 ? 0 : 1));
}

export function createPinnedLookup(addresses: string[]): LookupFunction {
  return (_hostname, options, callback) => {
    const first = addresses[0];
    if (!first) {
      callback(new Error("没有可用的解析地址"), "", 4);
      return;
    }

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

interface RawResponse {
  statusCode: number;
  headers: IncomingHttpHeaders;
  contentType: string;
  body: string;
}

function requestPinned(
  url: URL,
  addresses: string[],
  signal: AbortSignal,
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const options = {
      method: "GET",
      headers: {
        "user-agent": "nakama-ingest/1.0",
        accept: "text/html,application/xhtml+xml,text/plain,text/markdown",
      },
      lookup: createPinnedLookup(addresses),
      signal,
    };

    const onResponse = (response: IncomingMessage) => {
      const statusCode = response.statusCode ?? 0;
      const contentType = String(response.headers["content-type"] ?? "")
        .split(";")[0]
        .trim()
        .toLowerCase();

      if (statusCode >= 300 && statusCode < 400) {
        response.resume();
        resolve({
          statusCode,
          headers: response.headers,
          contentType: "",
          body: "",
        });
        return;
      }

      if (statusCode < 200 || statusCode >= 300) {
        response.resume();
        resolve({
          statusCode,
          headers: response.headers,
          contentType,
          body: "",
        });
        return;
      }

      if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
        response.resume();
        reject(new Error(`不支持的内容类型：${contentType || "unknown"}`));
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;

      response.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_BYTES) {
          response.destroy(new Error("响应体超过 10MB 限制"));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => {
        resolve({
          statusCode,
          headers: response.headers,
          contentType,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
      response.on("error", reject);
    };

    const request =
      url.protocol === "https:"
        ? httpsRequest(url, options, onResponse)
        : httpRequest(url, options, onResponse);

    request.on("error", reject);
    request.setTimeout(FETCH_TIMEOUT_MS, () => {
      request.destroy(new Error("抓取超时（15s）"));
    });
    request.end();
  });
}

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
      if (signal.aborted) {
        throw error;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("抓取失败");
}

export interface FetchedPage {
  url: string;
  contentType: string;
  body: string;
}

export async function fetchUrl(rawUrl: string): Promise<FetchedPage> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    let current = validateUrlPolicy(rawUrl);

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const addresses = await resolvePublicHost(current.hostname);
      const response = await requestPublic(
        current,
        addresses,
        controller.signal,
      );

      if (response.statusCode >= 300 && response.statusCode < 400) {
        const location = response.headers.location;
        if (!location) {
          throw new Error("重定向缺少 Location");
        }
        if (hop === MAX_REDIRECTS) {
          throw new Error("重定向次数超过 3 次");
        }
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
    if (controller.signal.aborted) {
      throw new Error("抓取超时（15s）");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
