import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { getServerEnv } from "@/server/infra/env";
import * as schema from "./schema";

let db: NeonHttpDatabase<typeof schema> | undefined;

export function getDb(): NeonHttpDatabase<typeof schema> {
  if (!db) {
    db = drizzle(neon(getServerEnv().DATABASE_URL), { schema });
  }
  return db;
}
