import { serve } from "inngest/next";
import { inngest } from "@/server/inngest/client";
import { ingestSource } from "@/server/inngest/functions/ingest-source";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [ingestSource],
});
