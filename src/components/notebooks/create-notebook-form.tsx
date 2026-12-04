"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useActionState } from "react";
import {
  createNotebook,
  type NotebookActionState,
} from "@/app/(dashboard)/notebooks/actions";
import { Button } from "@/components/ui/button";
import { notebookKeys } from "@/shared/query-keys";

const initialState: NotebookActionState = {};

export function CreateNotebookForm() {
  const queryClient = useQueryClient();
  const [state, formAction, pending] = useActionState(
    createNotebook,
    initialState,
  );

  return (
    <form
      action={formAction}
      onSubmit={() => {
        // 只标记失效、不立刻重取：创建还在提交中，此时拉取会拿到旧列表。
        void queryClient.invalidateQueries({
          queryKey: notebookKeys.list(),
          refetchType: "none",
        });
      }}
      className="flex flex-col gap-2 rounded-lg border p-4 sm:flex-row sm:items-start"
    >
      <div className="flex-1 space-y-1">
        <input
          name="title"
          required
          maxLength={120}
          placeholder="新建笔记本标题"
          className="h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        {state.fieldErrors?.title ? (
          <p className="text-xs text-destructive">{state.fieldErrors.title}</p>
        ) : null}
      </div>
      <div className="flex-1 space-y-1">
        <input
          name="description"
          maxLength={500}
          placeholder="描述（可选）"
          className="h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        {state.fieldErrors?.description ? (
          <p className="text-xs text-destructive">
            {state.fieldErrors.description}
          </p>
        ) : null}
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "创建中..." : "创建"}
      </Button>
      {state.error ? (
        <p className="text-xs text-destructive sm:ml-2">{state.error}</p>
      ) : null}
    </form>
  );
}
