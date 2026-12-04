/** PostgreSQL 唯一约束冲突错误码 */
const UNIQUE_VIOLATION_CODE = "23505";

/**
 * 判断异常是否由「唯一约束冲突」引起。
 *
 * 注意：Drizzle 会抛出 `DrizzleQueryError` 包装层，原始 `NeonDbError`（带 `code: '23505'`）
 * 位于 `error.cause` 中，因此不能只看最外层 error.code，需要沿 cause 链向下查找。
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;

  for (
    let depth = 0;
    depth < 5 && typeof current === "object" && current !== null;
    depth += 1
  ) {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION_CODE) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }

  return false;
}
