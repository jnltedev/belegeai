import { index, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";
import { apiKeys } from "./api-keys.js";
import { documents } from "./documents.js";

// Which documents an API client has dealt with. Kept per key, so several
// clients can each work through what is new without getting in each other's
// way. No row means unread: whatever comes in is unread for everybody.
export const apiKeyReads = pgTable(
  "api_key_reads",
  {
    apiKeyId: uuid("api_key_id")
      .notNull()
      .references(() => apiKeys.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.apiKeyId, table.documentId] }),
    // For deleting a document, the primary key starts with the other column.
    index("api_key_reads_document_id_idx").on(table.documentId),
  ],
);
