import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { ingestSource } from "@/inngest/functions/ingest-source";

export const runtime = "nodejs";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [ingestSource],
});
