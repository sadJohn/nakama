import { describe, expect, it } from "vitest";
import { sha256Hex } from "@/server/infra/hash";

describe("sha256Hex", () => {
  it("字符串与字节序列得到同一摘要", () => {
    const expected =
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    expect(sha256Hex("abc")).toBe(expected);
    expect(sha256Hex(new Uint8Array([0x61, 0x62, 0x63]))).toBe(expected);
  });
});
