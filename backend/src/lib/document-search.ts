import { sql, type SQL } from "drizzle-orm";

// Shortest word that may match as part of a compound. Below this, fragments
// like "und" or "ein" turn up inside unrelated words.
const MIN_COMPOUND_PART = 4;

// Quotes, a leading minus and OR are websearch syntax. Somebody using them
// asked for something exact, so the compound branch must not widen the
// result: it knows nothing about exclusion and would bring back what
// "-mahnung" just removed.
const SEARCH_OPERATORS = /"|(^|\s)-\S|\bOR\b/;

function splitWords(query: string): string[] {
  return query.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/// Match condition and ranking for a search string against `documents`.
///
/// Full text (recognized text, title, sender) alone misses German compounds:
/// the stemmer does not split "Telekomrechnung", so it never finds a document
/// from "Telekom". Each word may therefore match either through full text or
/// by containing, or being contained in, a word of the title or sender. All
/// words still have to match, otherwise adding a word would broaden a search.
///
/// Not the trigram similarity the chat uses: that scores "Rechnung" against
/// "Mahnung" as high as "Telekomrechnung" against "Telekom". The chat has a
/// model that discards the wrong ones, an API caller takes the list as it is.
export function buildDocumentSearch(query: string): { where: SQL; orderBy: SQL[] } {
  const tsQuery = sql`websearch_to_tsquery('german', ${query})`;
  const fullText = sql`documents.search_vector @@ ${tsQuery}`;
  const orderBy = [sql`ts_rank(documents.search_vector, ${tsQuery}) desc`];

  const words = splitWords(query);
  if (words.length === 0 || SEARCH_OPERATORS.test(query)) {
    return { where: fullText, orderBy };
  }

  const matchesWord = (word: string) => {
    // A stopword reduces to an empty tsquery, which matches nothing. It has to
    // count as satisfied, or "Telekomrechnung vom August" would fail on "vom".
    const options = [
      sql`numnode(plainto_tsquery('german', ${word})) = 0`,
      sql`documents.search_vector @@ plainto_tsquery('german', ${word})`,
    ];
    if (word.length >= MIN_COMPOUND_PART) {
      options.push(sql`EXISTS (
        SELECT 1
          FROM regexp_split_to_table(lower(documents.title || ' ' || coalesce(documents.metadata->>'sender', '')), '[^[:alnum:]]+') AS part
         WHERE length(part) >= ${MIN_COMPOUND_PART}
           AND (strpos(lower(${word}), part) > 0 OR strpos(part, lower(${word})) > 0)
      )`);
    }
    return sql`(${sql.join(options, sql` OR `)})`;
  };

  // The numnode check on the whole query keeps a search made only of
  // stopwords from matching the entire archive.
  return {
    where: sql`(${fullText} OR (numnode(${tsQuery}) > 0 AND ${sql.join(words.map(matchesWord), sql` AND `)}))`,
    orderBy,
  };
}
