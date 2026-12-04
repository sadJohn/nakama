import { z } from "zod";

export const notebookIdSchema = z.uuid();

export const notebookInputSchema = z.object({
  title: z.string().trim().min(1, "标题不能为空").max(120, "标题最多 120 字"),
  description: z
    .string()
    .trim()
    .max(500, "描述最多 500 字")
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export type NotebookInput = z.infer<typeof notebookInputSchema>;
