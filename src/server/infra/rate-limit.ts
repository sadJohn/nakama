import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { getServerEnv } from "@/server/infra/env";

export const RATE_LIMITS = {
  chat: { limit: 20, windowMs: 60_000, prefix: "nakama:rl:chat" },
  upload: { limit: 10, windowMs: 60_000, prefix: "nakama:rl:upload" },
  sourceCreate: { limit: 10, windowMs: 60_000, prefix: "nakama:rl:source" },
} as const;

export type RateLimitKind = keyof typeof RATE_LIMITS;

export type RateLimitResult = {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
};

export class MemorySlidingWindow {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  check(identifier: string): RateLimitResult {
    const now = this.now();
    const threshold = now - this.windowMs;
    const hits = (this.hits.get(identifier) ?? []).filter((t) => t > threshold);
    this.hits.set(identifier, hits);

    if (hits.length >= this.limit) {
      return {
        success: false,
        limit: this.limit,
        remaining: 0,
        reset: hits[0] + this.windowMs,
      };
    }

    hits.push(now);
    return {
      success: true,
      limit: this.limit,
      remaining: this.limit - hits.length,
      reset: now + this.windowMs,
    };
  }
}

export class RateLimitExceededError extends Error {
  readonly result: RateLimitResult;

  constructor(result: RateLimitResult) {
    super("请求过于频繁，请稍后再试");
    this.name = "RateLimitExceededError";
    this.result = result;
  }
}

const memory = new Map<RateLimitKind, MemorySlidingWindow>();

function getMemory(kind: RateLimitKind): MemorySlidingWindow {
  let limiter = memory.get(kind);
  if (!limiter) {
    const { limit, windowMs } = RATE_LIMITS[kind];
    limiter = new MemorySlidingWindow(limit, windowMs);
    memory.set(kind, limiter);
  }
  return limiter;
}

let upstash: Map<RateLimitKind, Ratelimit> | undefined;

function getUpstash(kind: RateLimitKind): Ratelimit | null {
  const env = getServerEnv();
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  upstash ??= new Map<RateLimitKind, Ratelimit>();
  let limiter = upstash.get(kind);
  if (!limiter) {
    const { limit, prefix } = RATE_LIMITS[kind];
    limiter = new Ratelimit({
      redis: new Redis({ url, token }),
      limiter: Ratelimit.slidingWindow(limit, "60 s"),
      prefix,
    });
    upstash.set(kind, limiter);
  }
  return limiter;
}

export async function enforceRateLimit(
  kind: RateLimitKind,
  identifier: string,
): Promise<RateLimitResult> {
  const limiter = getUpstash(kind);
  if (!limiter) {
    return getMemory(kind).check(identifier);
  }

  const { success, limit, remaining, reset } = await limiter.limit(identifier);
  return { success, limit, remaining, reset };
}

export function rateLimitHeaders(
  result: RateLimitResult,
): Record<string, string> {
  const retryAfter = Math.max(0, Math.ceil((result.reset - Date.now()) / 1000));
  return {
    "Retry-After": String(retryAfter),
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
  };
}
