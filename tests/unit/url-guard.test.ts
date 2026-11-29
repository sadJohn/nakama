import { describe, expect, it } from "vitest";
import {
  createPinnedLookup,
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

  it("拒绝回环、内网、链路本地与 CGNAT 字面量", () => {
    for (const url of [
      "http://127.0.0.1/",
      "http://169.254.169.254/latest/meta-data",
      "http://10.0.0.5/",
      "http://192.168.1.1/",
      "http://172.16.0.1/",
      "http://100.64.0.1/",
      "http://224.0.0.1/",
      "http://[::1]/",
      "http://[fc00::1]/",
      "http://[fe80::1]/",
    ]) {
      expect(() => validateUrlPolicy(url)).toThrow();
    }
  });

  it("放行公网 IPv4 与公网 IPv6 字面量", () => {
    expect(validateUrlPolicy("https://1.1.1.1/a").href).toBe(
      "https://1.1.1.1/a",
    );
    expect(validateUrlPolicy("https://[2606:2800:220:1::1]/").protocol).toBe(
      "https:",
    );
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

  it("拒绝 0.0.0.0、保留网段与组播", async () => {
    await expect(resolvePublicHost("0.0.0.0")).rejects.toThrow();
    await expect(resolvePublicHost("198.18.0.1")).rejects.toThrow();
    await expect(resolvePublicHost("192.0.0.1")).rejects.toThrow();
    await expect(resolvePublicHost("2002::1")).rejects.toThrow();
    await expect(resolvePublicHost("ff02::1")).rejects.toThrow();
  });
});

describe("createPinnedLookup", () => {
  it("无论主机名如何都返回已校验的 IPv4", async () => {
    const lookup = createPinnedLookup(["93.184.216.34"]);
    const result = await new Promise<{ address: string; family?: number }>(
      (resolve, reject) => {
        lookup("attacker.example", {}, (error, address, family) => {
          if (error) {
            reject(error);
            return;
          }
          if (typeof address !== "string") {
            reject(new Error("expected string address"));
            return;
          }
          resolve({ address, family });
        });
      },
    );

    expect(result).toEqual({ address: "93.184.216.34", family: 4 });
  });

  it("all=true 时返回全部已校验地址", async () => {
    const lookup = createPinnedLookup(["93.184.216.34", "2606:2800:220:1::1"]);
    const addresses = await new Promise<unknown>((resolve, reject) => {
      lookup("attacker.example", { all: true }, (error, address) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(address);
      });
    });

    expect(addresses).toEqual([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1::1", family: 6 },
    ]);
  });

  it("没有地址时返回错误", async () => {
    const lookup = createPinnedLookup([]);
    await expect(
      new Promise((resolve, reject) => {
        lookup("attacker.example", {}, (error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve(null);
        });
      }),
    ).rejects.toThrow(/没有可用/);
  });
});

describe("fetchUrl", () => {
  it("抓取前先做 SSRF 校验", async () => {
    await expect(fetchUrl("http://localhost/")).rejects.toThrow();
  });
});
