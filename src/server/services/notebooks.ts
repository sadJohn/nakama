import "server-only";
import { requireNotebookAccess, requireUser } from "@/server/auth/guard";
import {
  deleteNotebookRow,
  insertNotebook,
  listNotebooksByUser,
  updateNotebookRow,
} from "@/server/dal/notebooks";
import type { NotebookInput } from "@/shared/schemas/notebook";
import type { NotebookListItem } from "@/shared/types/notebook";

/**
 * 笔记本 service：负责鉴权与业务编排，返回 DTO；不写 UI 文案。
 */

export async function listNotebooksForUser(): Promise<NotebookListItem[]> {
  const user = await requireUser();
  return listNotebooksByUser(user.id);
}

export async function createNotebookForUser(
  input: NotebookInput,
): Promise<{ id: string }> {
  const user = await requireUser();
  const row = await insertNotebook(user.id, input);
  if (!row) {
    throw new Error("创建笔记本失败");
  }
  return row;
}

export async function updateNotebookForUser(
  notebookId: string,
  input: NotebookInput,
): Promise<void> {
  const notebook = await requireNotebookAccess(notebookId);
  await updateNotebookRow(notebookId, notebook.userId, input);
}

export async function deleteNotebookForUser(notebookId: string): Promise<void> {
  const notebook = await requireNotebookAccess(notebookId);
  await deleteNotebookRow(notebookId, notebook.userId);
}
