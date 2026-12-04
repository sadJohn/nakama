import { describe, expect, it } from "vitest";
import {
  CHUNK_OVERLAP_CHARS,
  chunkText,
  MAX_CHUNK_CHARS,
} from "@/server/ai/chunk";

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("chunkText", () => {
  it("空文本返回空数组", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText(" \n\n ")).toEqual([]);
  });

  it("短文本原样返回一个切片", () => {
    expect(chunkText("hello")).toEqual(["hello"]);
  });

  it("超长无标点文本按 800 切分并保留 150 重叠", () => {
    const chunks = chunkText("a".repeat(2000));
    expect(chunks.map((c) => c.length)).toEqual([800, 800, 700]);
    expect(chunks[1].startsWith(chunks[0].slice(-CHUNK_OVERLAP_CHARS))).toBe(
      true,
    );
    expect(chunks[2].startsWith(chunks[1].slice(-CHUNK_OVERLAP_CHARS))).toBe(
      true,
    );
  });

  it("优先在段落边界断开", () => {
    const paragraph = "段".repeat(400);
    const chunks = chunkText([paragraph, paragraph, paragraph].join("\n\n"));
    expect(chunks.map((c) => c.length)).toEqual([402, 552, 550]);
    expect(chunks[0].endsWith("\n\n")).toBe(true);
    expect(chunks[1].endsWith("\n\n")).toBe(true);
  });

  it("优先在中文句号处断开", () => {
    const sentence = `${"句".repeat(299)}。`;
    const chunks = chunkText(sentence.repeat(4));
    expect(chunks.map((c) => c.length)).toEqual([600, 750]);
    expect(chunks.every((c) => c.endsWith("。"))).toBe(true);
  });

  it("不会切断代理对且不超过上限", () => {
    const chunks = chunkText(`${"a".repeat(795)}${"😀".repeat(500)}`);
    expect(chunks.every((c) => !LONE_SURROGATE.test(c))).toBe(true);
    expect(chunks.every((c) => c.length <= MAX_CHUNK_CHARS)).toBe(true);
  });
});
