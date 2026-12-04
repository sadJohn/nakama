import "server-only";
import { revalidatePath } from "next/cache";
import { requireNotebookAccess, requireUser } from "@/server/auth/guard";
import {
  findSourceWithNotebook,
  insertSource,
  listSourcesByNotebook,
  markStaleSourcesFailed,
  updateSourceStatus,
} from "@/server/dal/sources";
import { isUniqueViolation } from "@/server/db/errors";
import { sha256Hex } from "@/server/infra/hash";
import { enforceRateLimit } from "@/server/infra/rate-limit";
import { inngest } from "@/server/inngest/client";
import {
  type CreateSourceInput,
  defaultSourceTitle,
  type SourceActionState,
} from "@/shared/schemas/source";
import type { SourceListItem } from "@/shared/types/source";
import { isUploadPathForNotebook } from "@/shared/upload-path";

/** 超过该时长仍未完成的 PENDING / PROCESSING 知识源会被判定为超时失败。 */
export const STALE_SOURCE_MINUTES = 10;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function staleMessage(): string {
  return `处理超时（超过 ${STALE_SOURCE_MINUTES} 分钟未完成），请重试`;
}

export async function listSources(
  notebookId: string,
): Promise<SourceListItem[]> {
  const notebook = await requireNotebookAccess(notebookId);
  const before = new Date(Date.now() - STALE_SOURCE_MINUTES * 60_000);
  await markStaleSourcesFailed(notebook.id, before, staleMessage());
  return listSourcesByNotebook(notebook.id);
}

export async function createSource(
  input: CreateSourceInput,
): Promise<SourceActionState> {
  const notebook = await requireNotebookAccess(input.notebookId);

  const rate = await enforceRateLimit("sourceCreate", notebook.userId);
  if (!rate.success) return { error: "请求过于频繁，请稍后再试" };

  if (
    (input.type === "PDF" || input.type === "MD") &&
    (!input.storageKey ||
      !isUploadPathForNotebook(input.storageKey, notebook.id))
  ) {
    return { error: "storageKey 与当前笔记本不匹配" };
  }

  const contentHash =
    input.type === "PDF" || input.type === "MD"
      ? (input.contentHash ?? "")
      : input.type === "TEXT"
        ? sha256Hex((input.content ?? "").trim())
        : sha256Hex(input.rawUrl ?? "");

  let created: { id: string } | undefined;
  try {
    created = await insertSource({
      notebookId: notebook.id,
      title: input.title ?? defaultSourceTitle(input),
      type: input.type,
      storageKey: input.storageKey ?? null,
      rawUrl: input.rawUrl ?? null,
      mimeType: input.mimeType ?? null,
      fileSize: input.fileSize ?? null,
      contentHash,
      content: input.type === "TEXT" ? (input.content ?? null) : null,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { error: "该笔记本已存在相同内容的知识源" };
    }
    throw error;
  }

  if (!created) {
    return { error: "创建知识源失败" };
  }

  try {
    await inngest.send({
      name: "source/uploaded",
      data: { sourceId: created.id },
    });
  } catch (error) {
    await updateSourceStatus(created.id, {
      status: "FAILED",
      errorMessage: `任务投递失败：${messageOf(error)}`,
    });
    return { error: "后台任务投递失败，请稍后重试" };
  }

  return { sourceId: created.id };
}

export async function retrySource(
  sourceId: string,
): Promise<SourceActionState> {
  const user = await requireUser();
  const source = await findSourceWithNotebook(sourceId, user.id);

  if (!source) {
    return { error: "知识源不存在" };
  }

  if (source.status !== "FAILED") {
    return { error: "只有失败的知识源可以重试" };
  }

  const notebook = await requireNotebookAccess(source.notebookId);

  await updateSourceStatus(source.id, {
    status: "PENDING",
    errorMessage: null,
    processedAt: new Date(),
  });

  try {
    await inngest.send({
      name: "source/uploaded",
      data: { sourceId: source.id },
    });
  } catch (error) {
    await updateSourceStatus(source.id, {
      status: "FAILED",
      errorMessage: `任务投递失败：${messageOf(error)}`,
    });
    return { error: "后台任务投递失败，请稍后重试" };
  }

  revalidatePath(`/notebooks/${notebook.id}`);
  return { sourceId: source.id };
}
