/// Amounts are stored as text, and a list can only be sorted or summed when
/// they all look alike: digits, a point, at least two decimals. A model
/// returns "72,7" or "1.908,39" often enough, however clearly the prompt asks
/// for a point.
///
/// Resolves to null for something that is not a number at all. The caller
/// keeps the original in that case: a wrong value a human can still read is
/// better than a field that silently went empty.
export function normalizeAmount(raw: string): string | null {
  let text = raw.replace(/[^0-9.,-]/g, "");
  const negative = text.startsWith("-") || /^\s*\(.*\)\s*$/.test(raw);
  text = text.replace(/-/g, "");
  if (!/\d/.test(text)) return null;

  const lastComma = text.lastIndexOf(",");
  const lastPoint = text.lastIndexOf(".");
  if (lastComma >= 0 && lastPoint >= 0) {
    // Both present: whichever comes last separates the decimals.
    const decimal = lastComma > lastPoint ? "," : ".";
    text = text.replaceAll(decimal === "," ? "." : ",", "").replace(decimal, ".");
  } else if (lastComma >= 0 || lastPoint >= 0) {
    const mark = lastComma >= 0 ? "," : ".";
    const parts = text.split(mark);
    // "1.234.567" and "1,234" group thousands. "12,5" and "1234,567" do not:
    // a group is always exactly three digits after a short first one.
    const grouped =
      parts.length > 2 || (mark === "," && parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== "0");
    text = grouped && parts.slice(1).every((part) => part.length === 3) ? parts.join("") : parts.join(".");
  }
  if (!/^\d+(\.\d+)?$/.test(text)) return null;

  const [whole, decimals = ""] = text.split(".");
  const amount = `${whole.replace(/^0+(?=\d)/, "")}.${decimals.padEnd(2, "0")}`;
  return negative && Number(amount) !== 0 ? `-${amount}` : amount;
}

function isAmount(value: unknown): value is { amount: unknown; currency?: unknown } {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "amount" in value;
}

/// The same for everything a person or a client hands in, so that the
/// archive holds one spelling no matter which way a document came.
export function normalizeMetadataAmounts(metadata: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (!isAmount(value) || typeof value.amount !== "string") {
      result[key] = value;
      continue;
    }
    if (!value.amount.trim()) continue; // an amount of nothing is no amount
    result[key] = {
      ...value,
      amount: normalizeAmount(value.amount) ?? value.amount.trim(),
      ...(typeof value.currency === "string" ? { currency: value.currency.trim().toUpperCase() } : {}),
    };
  }
  return result;
}
