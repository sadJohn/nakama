import { generateText, Output } from "ai";
import { and, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { documentChunks, sources } from "@/db/schema";
import { inngest } from "@/inngest/client";
import { chunkText } from "@/lib/ai/chunk";
import {
  EMBED_BATCH_SIZE,
  EMBEDDING_DIMENSIONS,
  embedTexts,
} from "@/lib/ai/embedding";
import {
  extractFromUrl,
  extractPdfText,
  extractTextFromMarkdown,
} from "@/lib/ai/extract";
import { getSummaryModel } from "@/lib/ai/models";
import { downloadPrivateBlob } from "@/lib/blob";
import { sha256Hex } from "@/lib/hash";
import { fetchUrl } from "@/lib/security/url-guard";

/** 单次 AI 调用上限：模型过载时快速失败，交给 Inngest 重试，避免任务无限挂起。 */
const AI_CALL_TIMEOUT_MS = 120_000;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

async function loadSource(sourceId: string) {
  const [row] = await getDb()
    .select()
    .from(sources)
    .where(eq(sources.id, sourceId))
    .limit(1);

  if (!row) {
    throw new Error(`知识源不存在：${sourceId}`);
  }

  return row;
}

async function extractContent(row: Awaited<ReturnType<typeof loadSource>>) {
  if (row.type === "TEXT") {
    return { text: row.content ?? "", title: null };
  }

  if (row.type === "URL") {
    if (!row.rawUrl) {
      throw new Error("URL 知识源缺少 rawUrl");
    }
    const page = await fetchUrl(row.rawUrl);
    if (page.contentType === "text/plain") {
      return { text: page.body, title: null };
    }
    const extracted = extractFromUrl(page.body, page.url);
    return { text: extracted.markdown, title: extracted.title };
  }

  if (!row.storageKey) {
    throw new Error("文件知识源缺少 storageKey");
  }

  const buffer = await downloadPrivateBlob(row.storageKey);

  if (row.type === "PDF" || row.mimeType === "application/pdf") {
    return { text: await extractPdfText(new Uint8Array(buffer)), title: null };
  }

  return {
    text: extractTextFromMarkdown(buffer.toString("utf8")),
    title: null,
  };
}

export const ingestSource = inngest.createFunction(
  {
    id: "ingest-source",
    triggers: [{ event: "source/uploaded" }],
    retries: 2,
    concurrency: [{ key: "event.data.sourceId", limit: 1 }],
    onFailure: async ({ event, error }) => {
      const failure = event.data as unknown as {
        event?: { data?: { sourceId?: unknown } };
      };
      const parsed = z.uuid().safeParse(failure.event?.data?.sourceId);
      if (!parsed.success) {
        return;
      }

      await getDb()
        .update(sources)
        .set({
          status: "FAILED",
          errorMessage:
            error instanceof Error ? error.message : "知识源处理失败",
        })
        .where(eq(sources.id, parsed.data));
    },
  },
  async ({ event, step }) => {
    const sourceId = z.uuid().parse(event.data?.sourceId);

    await step.run("mark-processing", async () => {
      await getDb()
        .update(sources)
        .set({
          status: "PROCESSING",
          errorMessage: null,
          processedAt: new Date(),
        })
        .where(eq(sources.id, sourceId));
      return { sourceId };
    });

    await step.run("extract", async () => {
      const row = await loadSource(sourceId);
      const extracted = await extractContent(row);
      const text = extracted.text.trim();

      if (!text) {
        throw new Error("未提取到可用文本");
      }

      try {
        await getDb()
          .update(sources)
          .set({
            content: text,
            contentHash: sha256Hex(text),
            title: extracted.title ?? row.title,
          })
          .where(eq(sources.id, sourceId));
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new Error("该笔记本已存在相同内容的知识源");
        }
        throw error;
      }

      return { sourceId };
    });

    await step.run("summarize", async () => {
      const row = await loadSource(sourceId);
      const content = row.content ?? "";

      let object: { summary: string; recommendedQuestions: string[] };
      try {
        const result = await generateText({
          model: getSummaryModel(),
          output: Output.object({
            schema: z.object({
              summary: z.string(),
              recommendedQuestions: z.array(z.string()).length(3),
            }),
          }),
          prompt: `请用中文为以下文档写一段不超过 200 字的摘要，并给出 3 个推荐问题。\n\n${content.slice(0, 6000)}`,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(AI_CALL_TIMEOUT_MS),
        });
        object = result.output;
      } catch (error) {
        if (
          error instanceof Error &&
          (error.name === "TimeoutError" || error.name === "AbortError")
        ) {
          throw new Error(
            "AI 模型响应超时（模型可能过载或不可用），请稍后重试",
          );
        }
        throw error;
      }

      await getDb()
        .update(sources)
        .set({
          summary: object.summary,
          recommendedQuestions: object.recommendedQuestions,
        })
        .where(eq(sources.id, sourceId));

      return { sourceId };
    });

    const prepared = await step.run("prepare-chunks", async () => {
      const row = await loadSource(sourceId);
      const chunks = chunkText(row.content ?? "");

      if (chunks.length === 0) {
        throw new Error("文档切片为空");
      }

      await getDb()
        .delete(documentChunks)
        .where(eq(documentChunks.sourceId, sourceId));

      return {
        sourceId,
        batchCount: Math.ceil(chunks.length / EMBED_BATCH_SIZE),
      };
    });

    for (let batch = 0; batch < prepared.batchCount; batch += 1) {
      await step.run(`embed-batch-${batch}`, async () => {
        const row = await loadSource(sourceId);
        const chunks = chunkText(row.content ?? "");
        const start = batch * EMBED_BATCH_SIZE;
        const end = start + EMBED_BATCH_SIZE;
        const group = chunks.slice(start, end);

        if (group.length === 0) {
          return { sourceId, batch, count: 0 };
        }

        await getDb()
          .delete(documentChunks)
          .where(
            and(
              eq(documentChunks.sourceId, sourceId),
              gte(documentChunks.chunkIndex, start),
              lt(documentChunks.chunkIndex, end),
            ),
          );

        const embeddings = await embedTexts(group);

        const rows = group.map((content, offset) => {
          const embedding = embeddings[offset];
          if (!embedding || embedding.length !== EMBEDDING_DIMENSIONS) {
            throw new Error("Embedding 数量或维度与切片不匹配");
          }
          return {
            sourceId,
            notebookId: row.notebookId,
            chunkIndex: start + offset,
            content,
            embedding,
          };
        });

        await getDb().batch([getDb().insert(documentChunks).values(rows)]);
        return { sourceId, batch, count: rows.length };
      });
    }

    await step.run("mark-ready", async () => {
      await getDb()
        .update(sources)
        .set({
          status: "READY",
          errorMessage: null,
          processedAt: new Date(),
        })
        .where(eq(sources.id, sourceId));

      return { sourceId };
    });

    return { sourceId };
  },
);
