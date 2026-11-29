"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { getDb } from "@/db";
import { notebooks } from "@/db/schema";
import { requireNotebookAccess, requireUser } from "@/lib/auth-guard";
import { ownedNotebookWhere } from "@/lib/notebooks/queries";
import { notebookInputSchema } from "@/lib/notebooks/validation";

export type NotebookActionState = {
  error?: string;
  fieldErrors?: Partial<Record<"title" | "description", string>>;
  success?: boolean;
};

function parseForm(formData: FormData) {
  return notebookInputSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") ?? undefined,
  });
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

  revalidatePath("/notebooks");
  redirect(`/notebooks/${row.id}`);
}

export async function updateNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const notebookId = String(formData.get("notebookId") ?? "");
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

  revalidatePath("/notebooks");
  revalidatePath(`/notebooks/${notebookId}`);
  return { success: true };
}

export async function deleteNotebook(
  _prev: NotebookActionState,
  formData: FormData,
): Promise<NotebookActionState> {
  const notebookId = String(formData.get("notebookId") ?? "");
  const notebook = await requireNotebookAccess(notebookId);

  await getDb()
    .delete(notebooks)
    .where(ownedNotebookWhere(notebookId, notebook.userId));

  revalidatePath("/notebooks");
  redirect("/notebooks");
}
