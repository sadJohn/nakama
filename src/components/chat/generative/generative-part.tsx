"use client";

import { ComparisonTableCard } from "@/components/chat/generative/comparison-table-card";
import { KeyTakeawaysCard } from "@/components/chat/generative/key-takeaways-card";
import type { ChatMessage } from "@/lib/ai/citations";
import { normalizeGenerativePart } from "@/lib/ai/generative/part-utils";

type GenerativeUIPartProps = {
  part: ChatMessage["parts"][number];
};

/** 生成式 UI 分发器：非生成式 part 渲染 null，其余按卡片种类分发。 */
export function GenerativeUIPart({ part }: GenerativeUIPartProps) {
  const view = normalizeGenerativePart(part);
  if (!view) return null;
  if (view.kind === "comparison") {
    return <ComparisonTableCard view={view} />;
  }
  return <KeyTakeawaysCard view={view} />;
}
