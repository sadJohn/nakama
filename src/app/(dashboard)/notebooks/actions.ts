"use server";
import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import type { z } from "zod";
import { ownedNotebookWhere } from "@/lib/notebooks/queries";
import { requireNotebookAccess, requireUser } from "@/server/auth/guard";
import { getDb } from "@/server/db";
import { notebooks } from "@/server/db/schema";
import {
  notebookIdSchema,
  notebookInputSchema,
} from "@/shared/schemas/notebook";

export type NotebookActionState = {
  error?: string;
  fieldErrors?: Partial<Record<"title" | "description", string>>;
  success?: boolean;
};

export type NotebookListItem = {
  id: string;
  title: string;
  description: string | null;
};

/** 当前用户的笔记本列表，供客户端 React Query 调用。 */
export async function listNotebooks(): Promise<NotebookListItem[]> {
  const user = await requireUser();
  return getDb()
    .select({
      id: notebooks.id,
      title: notebooks.title,
      description: notebooks.description,
    })
    .from(notebooks)
    .where(eq(notebooks.userId, user.id))
    .orderBy(desc(notebooks.updatedAt));
}

function parseForm(formData: FormData) {
  return notebookInputSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") ?? undefined,
  });
}

function parseNotebookId(formData: FormData): string {
  const parsed = notebookIdSchema.safeParse(
    String(formData.get("notebookId") ?? ""),
  );
  if (!parsed.success) notFound();
  return parsed.data;
}

function fieldErrorsOf(
  error: z.ZodError | undefined,
): NotebookActionState["fieldErrors"] {
  if (!error) return undefined;
  const fieldErrors: NotebookActionState["fieldErrors"] = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if ((key === "title" || key === "description") && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

export async function createNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const user = await requireUser();
  const parsed = parseForm(formData);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsOf(parsed.error), error: "请检查输入" };
  }

  const [row] = await getDb()
    .insert(notebooks)
    .values({
      userId: user.id,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
    })
    .returning({ id: notebooks.id });

  redirect(`/notebooks/${row.id}`);
}

export async function updateNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const notebookId = parseNotebookId(formData);
  const notebook = await requireNotebookAccess(notebookId);

  const parsed = parseForm(formData);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsOf(parsed.error), error: "请检查输入" };
  }

  await getDb()
    .update(notebooks)
    .set({
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      updatedAt: new Date(),
    })
    .where(ownedNotebookWhere(notebookId, notebook.userId));

  revalidatePath(`/notebooks/${notebookId}`);
  return { success: true };
}

export async function deleteNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const notebookId = parseNotebookId(formData);
  const notebook = await requireNotebookAccess(notebookId);

  await getDb()
    .delete(notebooks)
    .where(ownedNotebookWhere(notebookId, notebook.userId));

  redirect("/notebooks");
}
