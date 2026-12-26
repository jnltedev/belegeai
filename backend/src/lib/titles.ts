import type { DocumentTypeField } from "../db/schema/index.js";

const DATE_LOCALES = { de: "de-DE", en: "en-GB" } as const;

function firstOfType(fields: DocumentTypeField[], type: DocumentTypeField["type"]): string | undefined {
  return fields.find((field) => field.type === type)?.key;
}

/// What a document is called when nobody has named it yet: who it is from,
/// its date and its amount, for example "REWE Markt GmbH, 23.12.2026, 74,59 EUR".
///
/// A file name like "Rechnung_PN26064807027143" or "Scan-2026-10-30-164747"
/// says nothing in a list and nothing to somebody searching. Resolves to null
/// when too little was recognised to do better than the file name.
export function titleFromMetadata(
  fields: DocumentTypeField[],
  metadata: Record<string, unknown>,
  language: keyof typeof DATE_LOCALES,
): string | null {
  const locale = DATE_LOCALES[language];
  const senderKey = firstOfType(fields, "sender");
  const dateKey = firstOfType(fields, "date");
  const amountKey = firstOfType(fields, "currency");

  const sender = senderKey ? metadata[senderKey] : undefined;
  if (typeof sender !== "string" || !sender.trim()) return null;
  const parts = [sender.trim()];

  const date = dateKey ? metadata[dateKey] : undefined;
  if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    parts.push(new Date(`${date}T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }));
  }

  const amount = amountKey ? (metadata[amountKey] as { amount?: unknown; currency?: unknown } | undefined) : undefined;
  if (amount && typeof amount.amount === "string" && Number.isFinite(Number(amount.amount)) && Number(amount.amount) !== 0) {
    const number = Number(amount.amount).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    parts.push(typeof amount.currency === "string" && amount.currency ? `${number} ${amount.currency}` : number);
  }

  // The sender alone names a company, not a document.
  return parts.length > 1 ? parts.join(", ").slice(0, 300) : null;
}
