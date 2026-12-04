import "server-only";
import { z } from "zod";

export const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
  DATABASE_URL_UNPOOLED: z.string().optional(),
  BETTER_AUTH_SECRET: z.string().min(1),
  BETTER_AUTH_URL: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  CHAT_MODEL: z.string().default("gemini-3.8-flash"),
  SUMMARY_MODEL: z.string().default("gemini-3.8-flash"),
  EMBEDDING_MODEL: z.string().default("gemini-embedding-2"),
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  INNGEST_EVENT_KEY: z.string().optional(),
  INNGEST_SIGNING_KEY: z.string().optional(),
  INNGEST_DEV: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(
  env: Record<string, string | undefined>,
): ServerEnv {
  return serverEnvSchema.parse(env);
}

let cached: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

export function requireEnvValue<K extends keyof ServerEnv>(
  env: ServerEnv,
  key: K,
): string {
  const value = env[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`缺少必需环境变量：${key}`);
  }
  return value;
}
