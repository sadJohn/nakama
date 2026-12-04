"use server";

import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { inngest } from "@/inngest/client";
import { reapStaleSources } from "@/lib/sources/stale";
import { requireNotebookAccess, requireUser } from "@/server/auth/guard";
import { getDb } from "@/server/db";
import { isUniqueViolation } from "@/server/db/errors";
import { notebooks, sources } from "@/server/db/schema";
import { sha256Hex } from "@/server/infra/hash";
import { enforceRateLimit } from "@/server/infra/rate-limit";
import {
  type CreateSourceInput,
  createSourceInputSchema,
  defaultSourceTitle,
  type SourceActionState,
} from "@/shared/schemas/source";
import type { SourceListItem } from "@/shared/types/source";
import { isUploadPathForNotebook } from "@/shared/upload-path";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function createSource(
  input: CreateSourceInput,
): Promise<SourceActionState> {
  const parsed = createSourceInputSchema.safeParse(input);
  if (!parsed.success) {
    return { error: "输入无效" };
  }

  const data = parsed.data;
  const notebook = await requireNotebookAccess(data.notebookId);

  const rate = await enforceRateLimit("sourceCreate", notebook.userId);
  if (!rate.success) return { error: "请求过于频繁，请稍后再试" };

  if (
    (data.type === "PDF" || data.type === "MD") &&
    (!data.storageKey || !isUploadPathForNotebook(data.storageKey, notebook.id))
  ) {
    return { error: "storageKey 与当前笔记本不匹配" };
  }

  const contentHash =
    data.type === "PDF" || data.type === "MD"
      ? (data.contentHash ?? "")
      : data.type === "TEXT"
        ? sha256Hex((data.content ?? "").trim())
        : sha256Hex(data.rawUrl ?? "");

  let created: { id: string } | undefined;
  try {
    [created] = await getDb()
      .insert(sources)
      .values({
        notebookId: notebook.id,
        title: data.title ?? defaultSourceTitle(data),
        type: data.type,
        storageKey: data.storageKey ?? null,
        rawUrl: data.rawUrl ?? null,
        mimeType: data.mimeType ?? null,
        fileSize: data.fileSize ?? null,
        contentHash,
        content: data.type === "TEXT" ? (data.content ?? null) : null,
      })
      .returning({ id: sources.id });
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
    await getDb()
      .update(sources)
      .set({
        status: "FAILED",
        errorMessage: `任务投递失败：${messageOf(error)}`,
      })
      .where(eq(sources.id, created.id));
    return { error: "后台任务投递失败，请稍后重试" };
  }

  revalidatePath(`/notebooks/${notebook.id}`);
  return { sourceId: created.id };
}

export async function createTextSource(
  notebookId: string,
  content: string,
  title?: string,
): Promise<SourceActionState> {
  return createSource({ notebookId, type: "TEXT", content, title });
}

export async function createUrlSource(
  notebookId: string,
  rawUrl: string,
  title?: string,
): Promise<SourceActionState> {
  return createSource({ notebookId, type: "URL", rawUrl, title });
}

export async function retrySource(
  sourceId: string,
): Promise<SourceActionState> {
  const parsed = z.uuid().safeParse(sourceId);
  if (!parsed.success) {
    return { error: "知识源 ID 无效" };
  }

  const user = await requireUser();
  const [source] = await getDb()
    .select({
      id: sources.id,
      notebookId: sources.notebookId,
      status: sources.status,
    })
    .from(sources)
    .innerJoin(notebooks, eq(sources.notebookId, notebooks.id))
    .where(and(eq(sources.id, parsed.data), eq(notebooks.userId, user.id)))
    .limit(1);

  if (!source) {
    return { error: "知识源不存在" };
  }

  if (source.status !== "FAILED") {
    return { error: "只有失败的知识源可以重试" };
  }

  const notebook = await requireNotebookAccess(source.notebookId);

  await getDb()
    .update(sources)
    .set({ status: "PENDING", errorMessage: null, processedAt: new Date() })
    .where(eq(sources.id, source.id));

  try {
    await inngest.send({
      name: "source/uploaded",
      data: { sourceId: source.id },
    });
  } catch (error) {
    await getDb()
      .update(sources)
      .set({
        status: "FAILED",
        errorMessage: `任务投递失败：${messageOf(error)}`,
      })
      .where(eq(sources.id, source.id));
    return { error: "后台任务投递失败，请稍后重试" };
  }

  revalidatePath(`/notebooks/${notebook.id}`);
  return { sourceId: source.id };
}

/**
 * 查询指定笔记本下的知识源列表。
 *
 * 供客户端的 React Query 轮询调用：只查 sources 单表，不牵涉聊天 / 消息等其它数据，
 * 因此相比 `router.refresh()` 重跑整个页面更轻量。
 *
 * 查询前先回收「卡住」的进行中记录，避免前端因永远处于 PENDING/PROCESSING 而无限轮询。
 *
 * @param notebookId 笔记本 ID
 * @returns 该笔记本的知识源列表（按创建时间倒序）
 */
export async function listSources(
  notebookId: string,
): Promise<SourceListItem[]> {
  const notebook = await requireNotebookAccess(notebookId);
  await reapStaleSources(notebook.id);

  return getDb()
    .select({
      id: sources.id,
      title: sources.title,
      type: sources.type,
      status: sources.status,
      errorMessage: sources.errorMessage,
    })
    .from(sources)
    .where(eq(sources.notebookId, notebook.id))
    .orderBy(desc(sources.createdAt));
}
