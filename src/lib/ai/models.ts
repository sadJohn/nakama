import "server-only";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { getServerEnv, requireEnvValue } from "@/lib/env";

function provider() {
  const env = getServerEnv();
  return createGoogleGenerativeAI({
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
  return provider().textEmbeddingModel(getServerEnv().EMBEDDING_MODEL);
}
