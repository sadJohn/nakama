import "server-only";
import { embedMany } from "ai";
import { getEmbeddingModel } from "@/lib/ai/models";

export const EMBEDDING_DIMENSIONS = 1536;
export const EMBED_BATCH_SIZE = 10;

export function assertEmbeddingDimensions(embeddings: number[][]): void {
  for (const embedding of embeddings) {
    if (embedding.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Embedding 维度异常：期望 ${EMBEDDING_DIMENSIONS}，实际 ${embedding.length}`,
      );
    }
  }
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const model = getEmbeddingModel();
  const embeddings: number[][] = [];

  for (let index = 0; index < texts.length; index += EMBED_BATCH_SIZE) {
    const group = texts.slice(index, index + EMBED_BATCH_SIZE);
    const result = await embedMany({
      model,
      values: group,
      dimensions: EMBEDDING_DIMENSIONS,
    });
    assertEmbeddingDimensions(result.embeddings);
    embeddings.push(...result.embeddings);
  }

  return embeddings;
}
