import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";

// "upload" files new documents into the review queue, "read" searches the
// archive and downloads from it. Separate because they carry very different
// risk: a leaked upload key is a nuisance, a leaked read key is the archive.
// "confirm" releases what waits in that queue, which is otherwise a human's
// decision, so a key only gets it when somebody picks it on purpose.
export const API_KEY_SCOPES = ["upload", "read", "confirm"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  // sha256 hex of the key - same one-way pattern as everything else that
  // only ever needs to be *verified*, never read back (unlike the IMAP
  // password, which the worker must decrypt to actually log in).
  keyHash: text("key_hash").notNull().unique(),
  // Defaults to upload only, which is all a key could do before scopes
  // existed. Keys already handed out must not silently gain read access.
  scopes: text("scopes").array().$type<ApiKeyScope[]>().notNull().default(["upload"]),
  // Nullable so removing an admin does not take working API keys with them -
  // the key belongs to the deployment, this only records who issued it.
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});
