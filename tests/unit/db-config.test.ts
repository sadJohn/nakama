import { describe, expect, it, vi } from "vitest";
import { resolveMigrationUrl } from "@/server/db/config";

describe("migration url", () => {
  it("优先使用 DATABASE_URL_UNPOOLED", () => {
    expect(
      resolveMigrationUrl({
        DATABASE_URL: "pooled",
        DATABASE_URL_UNPOOLED: "direct",
      }),
    ).toBe("direct");
  });

  it("只有 pooled 时回退 DATABASE_URL", () => {
    expect(resolveMigrationUrl({ DATABASE_URL: "pooled" })).toBe("pooled");
  });

  it("两者都缺失时抛出包含变量名的错误", () => {
    expect(() => resolveMigrationUrl({})).toThrow(/DATABASE_URL/);
  });
});

describe("db module", () => {
  it("import 时不因缺少环境变量而抛错", async () => {
    vi.resetModules();
    delete process.env.DATABASE_URL;
    await expect(import("@/server/db")).resolves.toBeDefined();
  });
});
