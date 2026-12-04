import "server-only";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  safeValidateUIMessages,
  streamText,
  toUIMessageStream,
} from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getChatModel } from "@/server/ai/models";
import { buildChatTools, RAG_SYSTEM_PROMPT } from "@/server/ai/tools";
import { requireChatAccess } from "@/server/auth/guard";
import { getServerEnv } from "@/server/infra/env";
import { enforceRateLimit, rateLimitHeaders } from "@/server/infra/rate-limit";
import { persistChatMessages } from "@/server/services/chats";
import { CitationRegistry } from "@/shared/ai/citations";
import type { ChatMessage } from "@/shared/types/chat";
import type { Citation } from "@/shared/types/citation";

const bodySchema = z.object({
  chatId: z.uuid(),
  messages: z.array(z.unknown()),
});

export async function POST(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "请求体无效" }, { status: 400 });
  }

  // 1. 服务端推导 notebookId：不信任客户端传入的 notebookId（数据隔离硬约束）。
  //    未找到/非本人会抛 notFound()，由 Next 转为 404，在任何模型调用前完成校验。
  const { chat, notebook } = await requireChatAccess(parsed.data.chatId);

  const rate = await enforceRateLimit("chat", chat.userId);
  if (!rate.success) {
    return NextResponse.json(
      { error: "请求过于频繁，请稍后再试" },
      { status: 429, headers: rateLimitHeaders(rate) },
    );
  }

  // 2. 每次请求独立的引用注册表闭包，注入工具（工具 inputSchema 不含 notebookId）。
  const registry = new CitationRegistry();
  const tools = buildChatTools({ notebookId: notebook.id, registry });

  // 3. 校验客户端消息；失败时回退到原始数组，避免历史消息 schema 漂移阻塞对话。
  const validated = await safeValidateUIMessages<ChatMessage>({
    messages: parsed.data.messages,
    tools,
  });
  const uiMessages: ChatMessage[] = validated.success
    ? validated.data
    : (parsed.data.messages as ChatMessage[]);

  // 4. 转模型消息。
  const modelMessages = await convertToModelMessages(uiMessages, { tools });

  // 5. 流式生成。
  const result = streamText({
    model: getChatModel(),
    instructions: RAG_SYSTEM_PROMPT,
    messages: modelMessages,
    tools,
    stopWhen: isStepCount(6),
  });

  // 6. 返回 UI 消息流；onEnd 持久化（citations 只写最后一条 assistant）。
  //    onEnd 内不再调 requireChatAccess：流结束后请求上下文可能已关闭。
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      tools,
      originalMessages: uiMessages,
      onEnd: async ({ messages: updated }) => {
        const citationsByMessageId = new Map<string, Citation[]>();
        const lastAssistant = [...updated]
          .reverse()
          .find((m) => m.role === "assistant");
        if (lastAssistant) {
          citationsByMessageId.set(lastAssistant.id, registry.toArray());
        }
        await persistChatMessages(
          chat.id,
          updated,
          citationsByMessageId,
          getServerEnv().CHAT_MODEL,
        );
      },
    }),
  });
}
