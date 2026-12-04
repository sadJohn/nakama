"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createSource as createSourceImpl,
  listSources as listSourcesImpl,
  retrySource as retrySourceImpl,
} from "@/server/services/sources";
import {
  type CreateSourceInput,
  createSourceInputSchema,
  type SourceActionState,
} from "@/shared/schemas/source";
import type { SourceListItem } from "@/shared/types/source";

export async function createSource(
  input: CreateSourceInput,
): Promise<SourceActionState> {
  const parsed = createSourceInputSchema.safeParse(input);
  if (!parsed.success) {
    return { error: "输入无效" };
  }

  const state = await createSourceImpl(parsed.data);
  if (state.sourceId) {
    revalidatePath(`/notebooks/${parsed.data.notebookId}`);
  }
  return state;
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
  return retrySourceImpl(parsed.data);
}

export async function listSources(
  notebookId: string,
): Promise<SourceListItem[]> {
  return listSourcesImpl(notebookId);
}
