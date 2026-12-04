import { neon } from "@neondatabase/serverless";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth/minimal";
import { nextCookies } from "better-auth/next-js";
import { drizzle } from "drizzle-orm/neon-http";

// 仅用于 `better-auth generate` 推导表结构，不参与运行时。
// 该文件会被 CLI 在纯 Node 下加载，禁止 import `@/server/infra/env`（其依赖 server-only）。
export const auth = betterAuth({
  database: drizzleAdapter(
    drizzle(neon("postgresql://cli:cli@localhost:5432/cli")),
    { provider: "pg", transaction: false },
  ),
  emailAndPassword: { enabled: true, minPasswordLength: 8, autoSignIn: true },
  plugins: [nextCookies()],
});
