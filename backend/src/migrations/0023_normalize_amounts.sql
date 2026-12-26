-- Amounts are text. Before this, they were stored the way the model returned
-- them: "72,7", "49", "1.908,39". Sorting and summing needs one spelling, the
-- one lib/amounts.ts writes from now on: digits, a point, at least two decimals.
-- What is not a number stays as it is, an amount of nothing goes away.
CREATE FUNCTION normalize_amount_0023(raw text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  t text := regexp_replace(raw, '[^0-9.,-]', '', 'g');
  negative boolean := t LIKE '-%';
  mark text;
  parts text[];
  whole text;
  decimals text;
BEGIN
  t := replace(t, '-', '');
  IF t !~ '[0-9]' THEN RETURN NULL; END IF;
  IF t LIKE '%,%' AND t LIKE '%.%' THEN
    -- Both present: whichever comes last separates the decimals.
    IF length(t) - length(regexp_replace(t, '^.*,', '')) > length(t) - length(regexp_replace(t, '^.*\.', '')) THEN
      t := replace(replace(t, '.', ''), ',', '.');
    ELSE
      t := replace(t, ',', '');
    END IF;
  ELSIF t LIKE '%,%' OR t LIKE '%.%' THEN
    mark := CASE WHEN t LIKE '%,%' THEN ',' ELSE '.' END;
    parts := string_to_array(t, mark);
    IF (cardinality(parts) > 2 OR (mark = ',' AND length(parts[2]) = 3 AND length(parts[1]) <= 3 AND parts[1] <> '0'))
       AND NOT EXISTS (SELECT 1 FROM unnest(parts[2:]) part WHERE length(part) <> 3) THEN
      t := array_to_string(parts, '');
    ELSE
      t := array_to_string(parts, '.');
    END IF;
  END IF;
  IF t !~ '^[0-9]+(\.[0-9]+)?$' THEN RETURN NULL; END IF;
  whole := regexp_replace(split_part(t, '.', 1), '^0+(?=[0-9])', '');
  decimals := rpad(split_part(t, '.', 2), greatest(2, length(split_part(t, '.', 2))), '0');
  t := whole || '.' || decimals;
  RETURN CASE WHEN negative AND t::numeric <> 0 THEN '-' || t ELSE t END;
END $$;--> statement-breakpoint
UPDATE "documents" d SET "metadata" = coalesce((
  SELECT jsonb_object_agg(e.key, CASE
    WHEN jsonb_typeof(e.value) = 'object' AND jsonb_typeof(e.value->'amount') = 'string'
      THEN e.value || jsonb_build_object('amount', coalesce(normalize_amount_0023(e.value->>'amount'), btrim(e.value->>'amount')))
    ELSE e.value END)
  FROM jsonb_each(d."metadata") e
  WHERE NOT (jsonb_typeof(e.value) = 'object' AND jsonb_typeof(e.value->'amount') = 'string' AND btrim(e.value->>'amount') = '')
), '{}'::jsonb)
WHERE EXISTS (
  SELECT 1 FROM jsonb_each(d."metadata") e
  WHERE jsonb_typeof(e.value) = 'object' AND jsonb_typeof(e.value->'amount') = 'string' AND e.value->>'amount' !~ '^-?[0-9]+\.[0-9]{2,}$'
);--> statement-breakpoint
DROP FUNCTION normalize_amount_0023(text);
