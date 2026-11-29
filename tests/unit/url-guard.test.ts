import { describe, expect, it } from "vitest";
import {
  fetchUrl,
  resolvePublicHost,
  validateUrlPolicy,
} from "@/lib/security/url-guard";

describe("validateUrlPolicy", () => {
  it("拒绝非 http(s) 协议", () => {
    expect(() => validateUrlPolicy("file:///etc/passwd")).toThrow();
    expect(() => validateUrlPolicy("ftp://example.com/a.txt")).toThrow();
  });

  it("拒绝带用户信息的 URL", () => {
    expect(() => validateUrlPolicy("https://user:pass@example.com/")).toThrow();
  });

  it("放行普通公网 URL", () => {
    const url = validateUrlPolicy("https://example.com/article?a=1");
    expect(url.href).toBe("https://example.com/article?a=1");
  });
});

describe("resolvePublicHost", () => {
  it("拒绝 localhost", async () => {
    await expect(resolvePublicHost("localhost")).rejects.toThrow();
  });

  it("拒绝回环与内网 IPv4 字面量", async () => {
    await expect(resolvePublicHost("127.0.0.1")).rejects.toThrow();
    await expect(resolvePublicHost("10.0.0.5")).rejects.toThrow();
    await expect(resolvePublicHost("169.254.169.254")).rejects.toThrow();
    await expect(resolvePublicHost("192.0.2.1")).rejects.toThrow();
  });

  it("拒绝 IPv6 回环、链路本地与 NAT64 映射", async () => {
    await expect(resolvePublicHost("::1")).rejects.toThrow();
    await expect(resolvePublicHost("fe80::1")).rejects.toThrow();
    await expect(resolvePublicHost("::7f00:1")).rejects.toThrow();
    await expect(resolvePublicHost("64:ff9b::a9fe:a9fe")).rejects.toThrow();
  });
});

describe("fetchUrl", () => {
  it("抓取前先做 SSRF 校验", async () => {
    await expect(fetchUrl("http://localhost/")).rejects.toThrow();
  });
});
