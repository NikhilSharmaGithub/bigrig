"use client";

import { useMemo, useState } from "react";
import {
  formatPairsText,
  parsePairsText,
  type PairRow,
} from "@/lib/pairs-text";

export type { PairRow };

/**
 * One text box for a whole table (specifications or cross references).
 * Paste everything at once, one entry per line (or separated by "|"), and it
 * is read into rows. Submits the rows as JSON in a hidden input named `name`,
 * so the server actions are unchanged.
 */
export function PairsEditor({
  name,
  defaultRows,
  labelA,
  labelB,
  placeholderA,
  placeholderB,
  allowNoName = false,
  example,
}: {
  name: string;
  defaultRows: PairRow[];
  labelA: string;
  labelB: string;
  placeholderA?: string;
  placeholderB?: string;
  /** Lines without a "name:" part are kept as value-only rows (cross references). */
  allowNoName?: boolean;
  /** Placeholder shown in the empty box (multi-line). */
  example?: string;
  /** @deprecated kept so older call sites still compile. */
  addLabel?: string;
}) {
  const [text, setText] = useState(() => formatPairsText(defaultRows));
  const parsed = useMemo(
    () => parsePairsText(text, { allowNoName }),
    [text, allowNoName],
  );

  const fallbackExample =
    example ??
    `${placeholderA ?? labelA}: ${placeholderB ?? labelB}\n${placeholderA ?? labelA}: ${placeholderB ?? labelB}`;

  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(parsed.rows)} />
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={Math.min(14, Math.max(5, text.split("\n").length + 1))}
        spellCheck={false}
        aria-label={`${labelA} and ${labelB}, one per line`}
        placeholder={fallbackExample}
        className="w-full rounded-md border border-border bg-white px-3 py-2 font-mono text-sm text-steel-900 placeholder:text-steel-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand"
      />
      <p className="mt-1 text-xs text-steel-500">
        {parsed.rows.length} {parsed.rows.length === 1 ? "row" : "rows"} ready
        to save
        {parsed.skipped.length > 0 && (
          <span className="text-danger">
            {" "}
            · {parsed.skipped.length} line
            {parsed.skipped.length === 1 ? "" : "s"} not understood (need
            &ldquo;{labelA}: {labelB}&rdquo;): {parsed.skipped[0].slice(0, 60)}
            {parsed.skipped.length > 1 ? "…" : ""}
          </span>
        )}
      </p>
    </div>
  );
}
