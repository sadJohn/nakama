"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useActionState } from "react";
import {
  deleteNotebook,
  type NotebookActionState,
  updateNotebook,
} from "@/actions/notebooks";
import { useNotebook } from "@/components/providers/notebook-provider";
import { Button } from "@/components/ui/button";
import { notebookKeys } from "@/shared/query-keys";

const initialState: NotebookActionState = {};

export function NotebookSettings() {
  const notebook = useNotebook();
  const queryClient = useQueryClient();
  const [updateState, updateAction, updatePending] = useActionState(
    updateNotebook,
    initialState,
  );
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteNotebook,
    initialState,
  );

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <form
        action={updateAction}
        onSubmit={() => {
          void queryClient.invalidateQueries({
            queryKey: notebookKeys.list(),
            refetchType: "none",
          });
        }}
        className="space-y-3 rounded-lg border p-4"
      >
        <h2 className="text-sm font-medium">编辑信息</h2>
        <input type="hidden" name="notebookId" value={notebook.id} />
        <div className="space-y-1">
          <input
            name="title"
            defaultValue={notebook.title}
            required
            maxLength={120}
            className="h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          {updateState.fieldErrors?.title ? (
            <p className="text-xs text-destructive">
              {updateState.fieldErrors.title}
            </p>
          ) : null}
        </div>
        <div className="space-y-1">
          <textarea
            name="description"
            defaultValue={notebook.description ?? ""}
            maxLength={500}
            rows={3}
            className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          {updateState.fieldErrors?.description ? (
            <p className="text-xs text-destructive">
              {updateState.fieldErrors.description}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={updatePending}>
            {updatePending ? "保存中..." : "保存"}
          </Button>
          {updateState.success ? (
            <span className="text-xs text-muted-foreground">已保存</span>
          ) : null}
          {updateState.error ? (
            <span className="text-xs text-destructive">
              {updateState.error}
            </span>
          ) : null}
        </div>
      </form>

      <form
        action={deleteAction}
        onSubmit={() => {
          // 删除后会跳回列表页，直接清空缓存避免已删除的卡片先闪一下。
          queryClient.removeQueries({ queryKey: notebookKeys.list() });
        }}
        className="space-y-3 rounded-lg border border-destructive/30 p-4"
      >
        <h2 className="text-sm font-medium">删除笔记本</h2>
        <p className="text-xs text-muted-foreground">
          删除后知识源与对话将一并移除，且无法恢复。
        </p>
        <input type="hidden" name="notebookId" value={notebook.id} />
        <Button type="submit" variant="destructive" disabled={deletePending}>
          {deletePending ? "删除中..." : "删除"}
        </Button>
        {deleteState.error ? (
          <p className="text-xs text-destructive">{deleteState.error}</p>
        ) : null}
      </form>
    </div>
  );
}
