export function resolveMigrationUrl(
  env: Record<string, string | undefined>,
): string {
  const url = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL_UNPOOLED 或 DATABASE_URL 未配置");
  }
  return url;
}
