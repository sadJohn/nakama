"use server";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import type { z } from "zod";
import {
  createNotebookForUser,
  deleteNotebookForUser,
  listNotebooksForUser,
  updateNotebookForUser,
} from "@/server/services/notebooks";
import {
  notebookIdSchema,
  notebookInputSchema,
} from "@/shared/schemas/notebook";
import type { NotebookListItem } from "@/shared/types/notebook";

export type NotebookActionState = {
  error?: string;
  fieldErrors?: Partial<Record<"title" | "description", string>>;
  success?: boolean;
};

/** 当前用户的笔记本列表，供客户端 React Query 调用。 */
export async function listNotebooks(): Promise<NotebookListItem[]> {
  return listNotebooksForUser();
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
  const parsed = parseForm(formData);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsOf(parsed.error), error: "请检查输入" };
  }

  const { id } = await createNotebookForUser(parsed.data);
  redirect(`/notebooks/${id}`);
}

export async function updateNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const notebookId = parseNotebookId(formData);

  const parsed = parseForm(formData);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsOf(parsed.error), error: "请检查输入" };
  }

  await updateNotebookForUser(notebookId, parsed.data);

  revalidatePath(`/notebooks/${notebookId}`);
  return { success: true };
}

export async function deleteNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const notebookId = parseNotebookId(formData);

  await deleteNotebookForUser(notebookId);

  redirect("/notebooks");
}
