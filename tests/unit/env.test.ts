import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseServerEnv,
  requireEnvValue,
  serverEnvSchema,
} from "@/server/infra/env";

describe("server env", () => {
  it("缺少 DATABASE_URL 时抛出包含变量名的错误", () => {
    expect(() => parseServerEnv({})).toThrow(/DATABASE_URL/);
  });

  it("缺少 BETTER_AUTH_SECRET 时抛出包含变量名的错误", () => {
    expect(() =>
      parseServerEnv({ DATABASE_URL: "postgresql://u:p@h/db" }),
    ).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("只提供必备变量时使用规范默认值", () => {
    const env = parseServerEnv({
      DATABASE_URL: "postgresql://u:p@h/db",
      BETTER_AUTH_SECRET: "test-secret",
    });
    expect(env.CHAT_MODEL).toBe("gemini-3.8-flash");
    expect(env.SUMMARY_MODEL).toBe("gemini-3.8-flash");
    expect(env.EMBEDDING_MODEL).toBe("gemini-embedding-2");
  });

  it("requireEnvValue 在空值时抛出包含变量名的错误", () => {
    const env = parseServerEnv({
      DATABASE_URL: "postgresql://u:p@h/db",
      BETTER_AUTH_SECRET: "test-secret",
    });
    expect(() => requireEnvValue(env, "GEMINI_API_KEY")).toThrow(
      /GEMINI_API_KEY/,
    );
    expect(requireEnvValue(env, "CHAT_MODEL")).toBe("gemini-3.8-flash");
  });

  it(".env.example 的键与 schema 完全一致", () => {
    const raw = readFileSync(resolve(process.cwd(), ".env.example"), "utf8");
    const exampleKeys = raw
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"))
      .map((line) => line.split("=")[0]?.trim())
      .filter((key): key is string => Boolean(key));
    expect([...Object.keys(serverEnvSchema.shape)].sort()).toEqual(
      [...exampleKeys].sort(),
    );
  });
});
