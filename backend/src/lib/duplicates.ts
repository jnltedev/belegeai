import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { documents, type DocumentTypeField } from "../db/schema/index.js";

/// The document a new one probably repeats, or null.
///
/// Two things count. The very same file, which a mailbox delivers again when
/// a message is forwarded or fetched twice. And a different file that says the
/// same: sender, date and amount all equal, which is what a shop does when it
/// sends an invoice and a receipt for one payment. All three have to be there,
/// because two letters from the same authority on the same day are not a
/// duplicate.
///
/// Nothing is refused here. The new document is filed as usual and carries a
/// pointer to the older one, so a human decides: a model's reading of an
/// amount is not sure enough to drop somebody's document over it.
export async function findDuplicate(
  db: Database,
  candidate: { fileKey: string; documentTypeId: string | null; metadata: Record<string, unknown>; fields: DocumentTypeField[] },
): Promise<string | null> {
  const sameFile = await db.query.documents.findFirst({
    where: eq(documents.fileKey, candidate.fileKey),
    columns: { id: true },
    orderBy: [desc(sql`${documents.reviewStatus} = 'confirmed'`), documents.createdAt],
  });
  if (sameFile) return sameFile.id;

  if (!candidate.documentTypeId) return null;
  const key = (type: DocumentTypeField["type"]) => candidate.fields.find((field) => field.type === type)?.key;
  const senderKey = key("sender");
  const dateKey = key("date");
  const amountKey = key("currency");
  if (!senderKey || !dateKey || !amountKey) return null;

  const sender = candidate.metadata[senderKey];
  const date = candidate.metadata[dateKey];
  const amount = (candidate.metadata[amountKey] as { amount?: unknown } | undefined)?.amount;
  if (typeof sender !== "string" || !sender.trim() || typeof date !== "string" || !date || typeof amount !== "string" || !amount) {
    return null;
  }

  // Within one type only: its fields carry the same keys, and an invoice is
  // not the duplicate of the reminder that names the same sum.
  const sameContent = await db.query.documents.findFirst({
    where: and(
      eq(documents.documentTypeId, candidate.documentTypeId),
      ne(documents.fileKey, candidate.fileKey),
      sql`lower(${documents.metadata}->>${senderKey}) = lower(${sender.trim()})`,
      sql`${documents.metadata}->>${dateKey} = ${date}`,
      sql`${documents.metadata}->${amountKey}->>'amount' = ${amount}`,
    ),
    columns: { id: true },
    orderBy: [desc(sql`${documents.reviewStatus} = 'confirmed'`), documents.createdAt],
  });
  return sameContent?.id ?? null;
}
