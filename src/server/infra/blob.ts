import "server-only";
import { get } from "@vercel/blob";
import { getServerEnv, requireEnvValue } from "@/server/infra/env";

export async function downloadPrivateBlob(pathname: string): Promise<Buffer> {
  const result = await get(pathname, {
    access: "private",
    token: requireEnvValue(getServerEnv(), "BLOB_READ_WRITE_TOKEN"),
  });

  if (result?.statusCode !== 200 || !result.stream) {
    throw new Error(`Blob 不存在或读取失败：${pathname}`);
  }

  const response = new Response(result.stream);
  return Buffer.from(await response.arrayBuffer());
}
