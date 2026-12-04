import { describe, expect, it } from "vitest";
import { describeChatError } from "@/shared/ai/chat-error";

describe("describeChatError", () => {
  it("429 映射为限流提示", () => {
    expect(describeChatError(new Error("429 Too Many Requests"))).toBe(
      "请求过于频繁，请稍后再试",
    );
  });

  it("401/403 映射为登录失效提示", () => {
    expect(describeChatError(new Error("403 Forbidden"))).toBe(
      "登录已失效，请刷新页面重新登录",
    );
  });

  it("其他错误保留原始信息", () => {
    expect(describeChatError(new Error("network down"))).toBe("network down");
  });
});
