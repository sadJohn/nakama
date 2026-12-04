import {
  type ComparisonTableInput,
  comparisonTableInputSchema,
  type KeyTakeawaysInput,
  keyTakeawaysInputSchema,
} from "@/shared/ai/generative-tools";

/**
 * 生成式卡片的视图类型：把静态 `tool-*` part 与被 SDK 归一化后的
 * `dynamic-tool` part 统一成可直接渲染的四状态对象。
 * 纯模块：不加 "server-only" / "use client"，客户端与 Vitest 均可引用。
 */
export type GenerativePartView =
  | {
      kind: "comparison";
      state: "input-streaming";
      partial: Partial<ComparisonTableInput>;
    }
  | {
      kind: "comparison";
      state: "input-available" | "output-available";
      input: ComparisonTableInput;
    }
  | { kind: "comparison"; state: "output-error"; errorText: string }
  | {
      kind: "takeaways";
      state: "input-streaming";
      partial: Partial<KeyTakeawaysInput>;
    }
  | {
      kind: "takeaways";
      state: "input-available" | "output-available";
      input: KeyTakeawaysInput;
    }
  | { kind: "takeaways"; state: "output-error"; errorText: string };

type GenerativeKind = "comparison" | "takeaways";

const INVALID_CARD_TEXT = "卡片数据无效";
const DEFAULT_ERROR_TEXT = "卡片生成失败";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function kindFromToolName(toolName: unknown): GenerativeKind | null {
  if (toolName === "presentComparisonTable") return "comparison";
  if (toolName === "presentKeyTakeaways") return "takeaways";
  return null;
}

/** 从 part.type（静态工具）或 part.toolName（dynamic-tool）判定卡片种类。 */
function resolveKind(part: Record<string, unknown>): GenerativeKind | null {
  if (part.type === "tool-presentComparisonTable") return "comparison";
  if (part.type === "tool-presentKeyTakeaways") return "takeaways";
  if (part.type === "dynamic-tool") return kindFromToolName(part.toolName);
  return null;
}

/** 字符串数组：全部元素为字符串时返回浅拷贝，否则 undefined。 */
function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items: unknown[] = value;
  if (!items.every((item): item is string => typeof item === "string")) {
    return undefined;
  }
  return items;
}

/** 二维字符串数组（表格行）：任一行不合法时整体视为缺失。 */
function asStringMatrix(value: unknown): string[][] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows: unknown[] = value;
  const parsed: string[][] = [];
  for (const row of rows) {
    const cells = asStringArray(row);
    if (!cells) return undefined;
    parsed.push(cells);
  }
  return parsed;
}

/** streaming 阶段只保留已完整到达的字段，缺失字段交由组件占位渲染。 */
function comparisonPartial(input: unknown): Partial<ComparisonTableInput> {
  if (!isRecord(input)) return {};
  const partial: Partial<ComparisonTableInput> = {};
  if (typeof input.title === "string") partial.title = input.title;
  const columns = asStringArray(input.columns);
  if (columns) partial.columns = columns;
  const rows = asStringMatrix(input.rows);
  if (rows) partial.rows = rows;
  if (typeof input.highlight === "string") partial.highlight = input.highlight;
  return partial;
}

function takeawaysPartial(input: unknown): Partial<KeyTakeawaysInput> {
  if (!isRecord(input)) return {};
  const partial: Partial<KeyTakeawaysInput> = {};
  if (typeof input.title === "string") partial.title = input.title;
  const takeaways = asStringArray(input.takeaways);
  if (takeaways) partial.takeaways = takeaways;
  return partial;
}

function normalizeErrorText(value: unknown): string {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : DEFAULT_ERROR_TEXT;
}

/**
 * 把消息 part 归一化为生成式卡片视图；非生成式 part 或非渲染状态返回 null。
 */
export function normalizeGenerativePart(
  part: unknown,
): GenerativePartView | null {
  if (!isRecord(part)) return null;
  const kind = resolveKind(part);
  if (!kind) return null;

  const state = part.state;

  if (state === "input-streaming") {
    return kind === "comparison"
      ? {
          kind,
          state,
          partial: comparisonPartial(part.input),
        }
      : { kind, state, partial: takeawaysPartial(part.input) };
  }

  if (state === "output-error") {
    return { kind, state, errorText: normalizeErrorText(part.errorText) };
  }

  if (state === "input-available" || state === "output-available") {
    const raw =
      state === "output-available" &&
      part.output !== undefined &&
      part.output !== null
        ? part.output
        : part.input;

    if (kind === "comparison") {
      const parsed = comparisonTableInputSchema.safeParse(raw);
      if (!parsed.success) {
        return { kind, state: "output-error", errorText: INVALID_CARD_TEXT };
      }
      return { kind, state, input: parsed.data };
    }

    const parsed = keyTakeawaysInputSchema.safeParse(raw);
    if (!parsed.success) {
      return { kind, state: "output-error", errorText: INVALID_CARD_TEXT };
    }
    return { kind, state, input: parsed.data };
  }

  return null;
}
