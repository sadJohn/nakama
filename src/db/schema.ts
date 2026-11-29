import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { z } from "zod";
import { user } from "./auth-schema";

export * from "./auth-schema";

// Phase 1 故意不声明 user 表外键与表间外键（BetterAuth 表在 Phase 2 才生成），届时补约束。

const citationSchema = z.object({
  index: z.number().int().positive(),
  chunkId: z.uuid(),
  sourceId: z.uuid(),
  sourceTitle: z.string(),
  chunkIndex: z.number().int().nonnegative(),
  snippet: z.string(),
  score: z.number(),
});

export type Citation = z.infer<typeof citationSchema>;

export const sourceType = pgEnum("source_type", ["PDF", "MD", "URL", "TEXT"]);
export const sourceStatus = pgEnum("source_status", [
  "PENDING",
  "PROCESSING",
  "READY",
  "FAILED",
]);
export const messageRole = pgEnum("message_role", ["user", "assistant"]);

export const notebooks = pgTable(
  "notebooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("notebooks_user_updated_idx").on(table.userId, table.updatedAt),
  ],
);

export const chats = pgTable(
  "chats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notebookId: uuid("notebook_id")
      .notNull()
      .references(() => notebooks.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("新对话"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("chats_notebook_updated_idx").on(table.notebookId, table.updatedAt),
  ],
);

export const sources = pgTable(
  "sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notebookId: uuid("notebook_id")
      .notNull()
      .references(() => notebooks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    type: sourceType("type").notNull(),
    storageKey: text("storage_key"),
    rawUrl: text("raw_url"),
    mimeType: text("mime_type"),
    fileSize: integer("file_size"),
    contentHash: text("content_hash").notNull(),
    content: text("content"),
    summary: text("summary"),
    recommendedQuestions: jsonb("recommended_questions").$type<string[]>(),
    status: sourceStatus("status").notNull().default("PENDING"),
    errorMessage: text("error_message"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("sources_notebook_hash_uq").on(
      table.notebookId,
      table.contentHash,
    ),
    index("sources_notebook_created_idx").on(table.notebookId, table.createdAt),
  ],
);

export const documentChunks = pgTable(
  "document_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    notebookId: uuid("notebook_id")
      .notNull()
      .references(() => notebooks.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    embedding: vector("embedding", { dimensions: 1536 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("chunks_notebook_idx").on(table.notebookId),
    index("chunks_source_chunk_idx").on(table.sourceId, table.chunkIndex),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    role: messageRole("role").notNull(),
    parts: jsonb("parts").$type<unknown[]>().notNull(),
    citations: jsonb("citations").$type<Citation[]>(),
    model: text("model"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("messages_chat_created_idx").on(table.chatId, table.createdAt),
  ],
);
