import "server-only";

/**
 * 知识源摄取流水线（Inngest 后台函数）
 *
 * 当用户上传 / 创建知识源后，前端会通过 `inngest.send({ name: "source/uploaded" })`
 * 投递一个事件；本文件定义的 `ingestSource` 函数监听该事件，异步完成：
 *
 *   1. mark-processing  —— 将知识源状态置为 PROCESSING，标记开始处理。
 *   2. extract          —— 按来源类型（TEXT / URL / PDF / MD）提取纯文本，并回写 content / contentHash / title。
 *   3. summarize        —— 调用大模型生成摘要与 3 个推荐问题。
 *   4. prepare-chunks   —— 将正文切分为若干 chunk，计算批次数量。
 *   5. embed-batch-N    —— 逐批生成向量并写入 document_chunks（分批是为了控制单次请求体量、便于重试）。
 *   6. mark-ready       —— 全部完成后置为 READY。
 *
 * 设计要点：
 *  - 每个步骤都包在 `step.run` 中，Inngest 会持久化步骤结果，失败重试时不会重复执行已成功的步骤（幂等）。
 *  - 通过 concurrency 限制同一 sourceId 的并发为 1，避免同一知识源被重复处理 / 重复写 chunk。
 *  - onFailure 在重试耗尽后兜底把状态写为 FAILED，并把错误信息落库，前端可据此展示失败并允许 retrySource 重试。
 */

import { generateText, Output } from "ai";
import { and, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { chunkText } from "@/server/ai/chunk";
import {
  EMBED_BATCH_SIZE,
  EMBEDDING_DIMENSIONS,
  embedTexts,
} from "@/server/ai/embedding";
import {
  extractFromUrl,
  extractPdfText,
  extractTextFromMarkdown,
} from "@/server/ai/extract";
import { getSummaryModel } from "@/server/ai/models";
import { getDb } from "@/server/db";
import { isUniqueViolation } from "@/server/db/errors";
import { documentChunks, sources } from "@/server/db/schema";
import { downloadPrivateBlob } from "@/server/infra/blob";
import { sha256Hex } from "@/server/infra/hash";
import { fetchUrl } from "@/server/infra/url-guard";
import { inngest } from "@/server/inngest/client";

/** 单次 AI 调用上限：模型过载时快速失败，交给 Inngest 重试，避免任务无限挂起。 */
const AI_CALL_TIMEOUT_MS = 120_000;

/**
 * 按 id 加载知识源整行记录。
 *
 * @param sourceId 知识源主键
 * @returns sources 表的整行数据
 * @throws 记录不存在时抛出错误（属于数据不一致，应让任务失败并暴露）
 */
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

/**
 * 根据知识源类型提取纯文本，并尽可能返回一个更准确的标题。
 *
 * 分支逻辑：
 *  - TEXT：正文已直接存在数据库 content 字段中，无需外部拉取。
 *  - URL ：安全地抓取网页；纯文本直接使用，HTML 则交给 Readability 抽取正文并转 Markdown。
 *  - PDF ：从私有 Blob 下载二进制，交给 unpdf 解析。
 *  - MD / 其它文本文件：下载后按 UTF-8 解码并做 Markdown 标准化。
 *
 * @param row loadSource 返回的知识源记录
 * @returns text 为提取出的文本；title 为网页抽取时可覆盖原标题的标题（其余类型为 null）
 */
async function extractContent(row: Awaited<ReturnType<typeof loadSource>>) {
  if (row.type === "TEXT") {
    return { text: row.content ?? "", title: null };
  }

  if (row.type === "URL") {
    if (!row.rawUrl) {
      throw new Error("URL 知识源缺少 rawUrl");
    }
    // fetchUrl 内部会做 SSRF / 内网地址等安全校验，禁止抓取危险目标
    const page = await fetchUrl(row.rawUrl);
    if (page.contentType === "text/plain") {
      // 纯文本响应无需 HTML 抽取，直接使用响应体
      return { text: page.body, title: null };
    }
    // HTML：用 Readability 抽取正文（自动剔除导航/广告），并转为 Markdown
    const extracted = extractFromUrl(page.body, page.url);
    return { text: extracted.markdown, title: extracted.title };
  }

  // 其余类型均为文件型（PDF / MD），必须带 storageKey
  if (!row.storageKey) {
    throw new Error("文件知识源缺少 storageKey");
  }

  const buffer = await downloadPrivateBlob(row.storageKey);

  // 注意：这里用 type 或 mimeType 任一判定 PDF，兼容历史数据中 mimeType 更可信的情况
  if (row.type === "PDF" || row.mimeType === "application/pdf") {
    return { text: await extractPdfText(new Uint8Array(buffer)), title: null };
  }

  // 默认按 Markdown / 纯文本处理（UTF-8 解码 + 标准化）
  return {
    text: extractTextFromMarkdown(buffer.toString("utf8")),
    title: null,
  };
}

export const ingestSource = inngest.createFunction(
  {
    id: "ingest-source",
    // 监听前端创建知识源后投递的事件
    triggers: [{ event: "source/uploaded" }],
    // 最多重试 2 次（共 3 次尝试），应对模型过载 / 网络抖动等瞬时故障
    retries: 2,
    // 同一 sourceId 串行处理，避免重复 ingest 导致重复切片 / 数据错乱
    concurrency: [{ key: "event.data.sourceId", limit: 1 }],
    /**
     * 重试次数耗尽后的兜底回调：把知识源标记为 FAILED 并落库错误信息。
     * 注意 Inngest 的 onFailure 收到的 event 是“包装后的失败事件”，
     * 原始载荷位于 event.data.event.data.sourceId，因此这里需要多解一层并做 uuid 校验。
     */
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
    // 入口即校验 sourceId 合法性，非法则直接让任务失败（不会走到后续步骤）
    const sourceId = z.uuid().parse(event.data?.sourceId);

    // 步骤 1：标记为处理中，同时清空历史错误、刷新处理时间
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

    // 步骤 2：提取正文并回写
    await step.run("extract", async () => {
      const row = await loadSource(sourceId);
      const extracted = await extractContent(row);
      const text = extracted.text.trim();

      // 空文本视为失败：没有内容就无法后续摘要 / 向量化
      if (!text) {
        throw new Error("未提取到可用文本");
      }

      try {
        await getDb()
          .update(sources)
          .set({
            content: text,
            // 用正文重新计算 hash，覆盖创建时可能不准确的 hash（如文件内容与声明不符）
            contentHash: sha256Hex(text),
            // 网页抽取得到的标题更准确时覆盖原标题，否则保留原 title
            title: extracted.title ?? row.title,
          })
          .where(eq(sources.id, sourceId));
      } catch (error) {
        // 同一笔记本内 contentHash 唯一，重复内容会在此被拦下并转为友好错误
        if (isUniqueViolation(error)) {
          throw new Error("该笔记本已存在相同内容的知识源");
        }
        throw error;
      }

      return { sourceId };
    });

    // 步骤 3：调用大模型生成摘要与推荐问题
    await step.run("summarize", async () => {
      const row = await loadSource(sourceId);
      const content = row.content ?? "";

      let object: { summary: string; recommendedQuestions: string[] };
      try {
        const result = await generateText({
          model: getSummaryModel(),
          // 结构化输出：让模型直接返回符合 schema 的对象，避免手工解析文本
          output: Output.object({
            schema: z.object({
              summary: z.string(),
              // 强制恰好 3 个推荐问题
              recommendedQuestions: z.array(z.string()).length(3),
            }),
          }),
          // 只截取前 6000 字符，控制 token 成本与延迟
          prompt: `请用中文为以下文档写一段不超过 200 字的摘要，并给出 3 个推荐问题。\n\n${content.slice(0, 6000)}`,
          // 关闭 AI SDK 内部重试，统一交给 Inngest 的步骤重试机制处理
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(AI_CALL_TIMEOUT_MS),
        });
        object = result.output;
      } catch (error) {
        // 超时 / 中断统一转换为可读错误，便于前端展示与用户重试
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

    // 步骤 4：切分正文，并清理旧的切片，返回需要处理的批次数
    const prepared = await step.run("prepare-chunks", async () => {
      const row = await loadSource(sourceId);
      const chunks = chunkText(row.content ?? "");

      if (chunks.length === 0) {
        throw new Error("文档切片为空");
      }

      // 重试 / 重复 ingest 场景下先清空旧切片，保证后续写入不残留脏数据
      await getDb()
        .delete(documentChunks)
        .where(eq(documentChunks.sourceId, sourceId));

      return {
        sourceId,
        // 向上取整，得到需要执行的 embedding 批次数
        batchCount: Math.ceil(chunks.length / EMBED_BATCH_SIZE),
      };
    });

    // 步骤 5：逐批生成向量并写入（每个批次是独立的 step，便于单独重试、避免单次请求过大）
    for (let batch = 0; batch < prepared.batchCount; batch += 1) {
      await step.run(`embed-batch-${batch}`, async () => {
        const row = await loadSource(sourceId);
        // 重新切片：保证与 prepare-chunks 的切分结果一致（chunkText 为确定性函数）
        const chunks = chunkText(row.content ?? "");
        const start = batch * EMBED_BATCH_SIZE;
        const end = start + EMBED_BATCH_SIZE;
        const group = chunks.slice(start, end);

        if (group.length === 0) {
          return { sourceId, batch, count: 0 };
        }

        // 幂等清理本批次的旧切片：防止重试时同一批数据被重复插入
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
          // 数量或维度不一致说明 embedding 服务异常，直接失败以避免写入污染数据
          if (!embedding || embedding.length !== EMBEDDING_DIMENSIONS) {
            throw new Error("Embedding 数量或维度与切片不匹配");
          }
          return {
            sourceId,
            notebookId: row.notebookId,
            // 全局切片序号，保证跨批次也连续且稳定
            chunkIndex: start + offset,
            content,
            embedding,
          };
        });

        await getDb().insert(documentChunks).values(rows);
        return { sourceId, batch, count: rows.length };
      });
    }

    // 步骤 6：全部成功，标记为 READY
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
