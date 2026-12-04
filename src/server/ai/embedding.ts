import "server-only";

/**
 * Embedding（文本向量化）工具
 *
 * 用途：把一段文本转成固定维度的浮点数向量（本文件为 1536 维），
 * 使“语义相近的文本”在向量空间中距离更近。项目里主要用于知识库的
 * RAG 检索：先把文档切片向量化后存入数据库，用户提问时再把问题向量化，
 * 用余弦距离/向量距离找出最相关的切片喂给大模型。
 *
 * 本文件职责：
 *  - EMBEDDING_DIMENSIONS：统一向量维度（与数据库列 / 模型输出必须一致）。
 *  - EMBED_BATCH_SIZE：单次请求携带的文本条数上限，控制请求体量与并发压力。
 *  - assertEmbeddingDimensions：校验模型返回的向量维度是否符合预期。
 *  - embedTexts：对外入口，内部按批调用模型，最终返回与输入顺序一致的向量数组。
 */

import { embedMany } from "ai";
import { getEmbeddingModel } from "@/server/ai/models";

/**
 * 向量维度：必须与所用的 embedding 模型输出维度、以及数据库中向量列的维度保持一致。
 * 若不一致，后续写入 / 相似度计算会直接报错，故用常量集中管理。
 */
export const EMBEDDING_DIMENSIONS = 1536;

/**
 * 每次调用模型时携带的文本条数上限。
 * 分批的目的：避免单次请求体过大、降低超时概率，也便于失败范围可控。
 */
export const EMBED_BATCH_SIZE = 10;

/** 单次 embedding 调用的超时时间（毫秒）：超时后快速失败，交由上层（Inngest 步骤）重试。 */
const EMBED_TIMEOUT_MS = 60_000;

/**
 * 校验一批向量的维度是否都等于 EMBEDDING_DIMENSIONS。
 *
 * 因为向量维度不一致会导致数据库写入失败或相似度计算错误，
 * 这里在写库前做一次显式断言，尽早暴露模型/配置不一致的问题。
 *
 * @param embeddings 模型返回的向量数组
 * @throws 任一向量维度不等于期望值时抛出错误（错误信息包含期望值与实际值）
 */
export function assertEmbeddingDimensions(embeddings: number[][]): void {
  for (const embedding of embeddings) {
    if (embedding.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Embedding 维度异常：期望 ${EMBEDDING_DIMENSIONS}，实际 ${embedding.length}`,
      );
    }
  }
}

/**
 * 将一组文本向量化，返回与输入顺序严格对应的向量数组。
 *
 * 流程：
 *  1. 空输入直接返回空数组，避免无意义的模型调用。
 *  2. 按 EMBED_BATCH_SIZE 分批，逐批调用 embedMany。
 *  3. 每批返回后校验维度，再按顺序拼接到最终结果，保证 embeddings[i] 对应 texts[i]。
 *
 * 说明：maxRetries 设为 0，表示不在 SDK 内部重试，统一交给上层（如 Inngest）重试，
 * 避免多层重试叠加导致延迟放大。
 *
 * @param texts 待向量化的文本列表
 * @returns 与 texts 一一对应的向量数组（每个元素为 number[]）
 */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const model = getEmbeddingModel();
  const embeddings: number[][] = [];

  // 按批切分，index 为当前批次的起始下标
  for (let index = 0; index < texts.length; index += EMBED_BATCH_SIZE) {
    const group = texts.slice(index, index + EMBED_BATCH_SIZE);
    const result = await embedMany({
      model,
      values: group,
      // 明确指定输出维度，确保与数据库列 / 检索逻辑一致
      dimensions: EMBEDDING_DIMENSIONS,
      // 关闭 SDK 内置重试，交给上层步骤重试机制统一处理
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
    });
    // 写库前校验维度，尽早暴露模型异常
    assertEmbeddingDimensions(result.embeddings);
    // 按批次顺序拼接，保持与输入 texts 的下标映射
    embeddings.push(...result.embeddings);
  }

  return embeddings;
}
