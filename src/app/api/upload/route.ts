import { type HandleUploadBody, handleUpload } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { findOwnedNotebook, getSessionUser } from "@/server/auth/guard";
import {
  enforceRateLimit,
  RateLimitExceededError,
  rateLimitHeaders,
} from "@/server/infra/rate-limit";
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_UPLOAD_BYTES,
} from "@/shared/schemas/source";
import { isUploadPathForNotebook } from "@/shared/upload-path";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "上传失败";
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "请求体无效" }, { status: 400 });
  }

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const user = await getSessionUser();
        if (!user) {
          throw new Error("未登录");
        }

        const rate = await enforceRateLimit("upload", user.id);
        if (!rate.success) throw new RateLimitExceededError(rate);

        const payload = JSON.parse(clientPayload ?? "{}") as {
          notebookId?: unknown;
        };
        const notebookId =
          typeof payload.notebookId === "string" ? payload.notebookId : "";

        if (!isUploadPathForNotebook(pathname, notebookId)) {
          throw new Error("上传路径与笔记本不匹配");
        }

        const notebook = await findOwnedNotebook(user.id, notebookId);
        if (!notebook) {
          throw new Error("无权访问该笔记本");
        }

        return {
          allowedContentTypes: [...ALLOWED_UPLOAD_MIME_TYPES],
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
        };
      },
      onUploadCompleted: async () => {
        // 记录由客户端在 upload() 成功后调用 createSource 创建。
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (error) {
    if (error instanceof RateLimitExceededError) {
      return NextResponse.json(
        { error: error.message },
        { status: 429, headers: rateLimitHeaders(error.result) },
      );
    }
    return NextResponse.json({ error: errorMessage(error) }, { status: 400 });
  }
}
