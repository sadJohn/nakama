import { describe, expect, it } from "vitest";
import {
  MemorySlidingWindow,
  RateLimitExceededError,
  rateLimitHeaders,
} from "@/server/infra/rate-limit";

describe("MemorySlidingWindow", () => {
  it("允许 limit 次，第 limit+1 次拒绝", () => {
    const now = 1_000;
    const w = new MemorySlidingWindow(2, 60_000, () => now);
    expect(w.check("u1").success).toBe(true);
    expect(w.check("u1").success).toBe(true);
    const denied = w.check("u1");
    expect(denied.success).toBe(false);
    expect(denied.remaining).toBe(0);
  });

  it("窗口滑过后恢复配额", () => {
    let now = 0;
    const w = new MemorySlidingWindow(1, 60_000, () => now);
    expect(w.check("u1").success).toBe(true);
    expect(w.check("u1").success).toBe(false);
    now = 60_001;
    expect(w.check("u1").success).toBe(true);
  });

  it("不同 identifier 互不影响", () => {
    const w = new MemorySlidingWindow(1, 60_000, () => 0);
    expect(w.check("u1").success).toBe(true);
    expect(w.check("u2").success).toBe(true);
    expect(w.check("u1").success).toBe(false);
  });

  it("remaining 递减且 reset 指向窗口尾部", () => {
    const w = new MemorySlidingWindow(3, 60_000, () => 0);
    expect(w.check("u1")).toEqual({
      success: true,
      limit: 3,
      remaining: 2,
      reset: 60_000,
    });
  });
});

describe("RateLimitExceededError", () => {
  it("携带结果并使用固定中文提示", () => {
    const result = { success: false, limit: 1, remaining: 0, reset: 5_000 };
    const error = new RateLimitExceededError(result);
    expect(error.message).toBe("请求过于频繁，请稍后再试");
    expect(error.result).toBe(result);
  });
});

describe("rateLimitHeaders", () => {
  it("输出 Retry-After 与配额头", () => {
    const headers = rateLimitHeaders({
      success: false,
      limit: 20,
      remaining: 0,
      reset: Date.now() + 2_000,
    });
    expect(headers["Retry-After"]).toBe("2");
    expect(headers["X-RateLimit-Limit"]).toBe("20");
    expect(headers["X-RateLimit-Remaining"]).toBe("0");
  });
});
