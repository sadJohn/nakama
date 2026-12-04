import "server-only";
import { createGoogle } from "@ai-sdk/google";
import { getServerEnv, requireEnvValue } from "@/server/infra/env";

function provider() {
  const env = getServerEnv();
  return createGoogle({
    apiKey: requireEnvValue(env, "GEMINI_API_KEY"),
  });
}

export function getSummaryModel() {
  return provider()(getServerEnv().SUMMARY_MODEL);
}

export function getChatModel() {
  return provider()(getServerEnv().CHAT_MODEL);
}

export function getEmbeddingModel() {
  return provider().embeddingModel(getServerEnv().EMBEDDING_MODEL);
}
