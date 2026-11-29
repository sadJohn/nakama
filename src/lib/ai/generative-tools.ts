import { type InferUITools, tool } from "ai";
import { z } from "zod";

/**
 * 生成式 UI 工具的 schema、tool 定义与 Markdown 纯函数。
 * 本文件不加 "server-only"：客户端需要 `InferUITools` 推导 part 类型（spec 2.4）。
 */

/** 对比表格的一行：2–4 个单元格，单元格 1–200 字符。 */
const comparisonRowSchema = z.array(z.string().min(1).max(200)).min(2).max(4);

/** `presentComparisonTable` 的入参 schema：列 2–4、行 1–20，且每行长度等于表头长度。 */
export const comparisonTableInputSchema = z
  .object({
    title: z.string().min(1).max(120),
    columns: z.array(z.string().min(1).max(60)).min(2).max(4),
    rows: z.array(comparisonRowSchema).min(1).max(20),
    highlight: z.string().min(1).max(200).optional(),
  })
  .superRefine((value, ctx) => {
    value.rows.forEach((row, i) => {
      if (row.length !== value.columns.length) {
        ctx.addIssue({
          code: "custom",
          message: `第 ${i + 1} 行应为 ${value.columns.length} 列`,
          path: ["rows", i],
        });
      }
    });
  });

export type ComparisonTableInput = z.infer<typeof comparisonTableInputSchema>;

/** `presentKeyTakeaways` 的入参 schema：3–7 条要点，每条 1–500 字符。 */
export const keyTakeawaysInputSchema = z.object({
  title: z.string().min(1).max(120),
  takeaways: z.array(z.string().min(1).max(500)).min(3).max(7),
});

export type KeyTakeawaysInput = z.infer<typeof keyTakeawaysInputSchema>;

export const presentComparisonTable = tool({
  description:
    "仅基于 searchKnowledgeBase 返回的片段展示 2–4 列对比表格：columns 为表头（2–4 列），rows 每行长度必须与表头一致（1–20 行），可用 highlight 标注重点行。只能使用 searchKnowledgeBase 返回的片段，不得编造。",
  inputSchema: comparisonTableInputSchema,
  execute: async (input) => input,
});

export const presentKeyTakeaways = tool({
  description:
    "仅基于 searchKnowledgeBase 返回的片段展示 3–7 条要点卡片。只能使用 searchKnowledgeBase 返回的片段，不得编造。",
  inputSchema: keyTakeawaysInputSchema,
  execute: async (input) => input,
});

export const generativeTools = {
  presentComparisonTable,
  presentKeyTakeaways,
};

export type GenerativeUITools = InferUITools<typeof generativeTools>;

/** 把对比表格转换为 Markdown 管道表格，供“复制表格”使用。 */
export function comparisonTableToMarkdown(input: ComparisonTableInput): string {
  const header = `| ${input.columns.join(" | ")} |`;
  const divider = `| ${input.columns.map(() => "---").join(" | ")} |`;
  const body = input.rows.map((row) => `| ${row.join(" | ")} |`);
  return [header, divider, ...body].join("\n");
}

/** 把要点转换为 Markdown 无序列表，供“复制要点”使用。 */
export function keyTakeawaysToMarkdown(input: KeyTakeawaysInput): string {
  return input.takeaways.map((takeaway) => `- ${takeaway}`).join("\n");
}
