/**
 * Plain-text <-> rows helpers for the Specifications and Cross References
 * boxes, so a whole table can be pasted in one go instead of row by row.
 *
 * Accepted (one entry per line, or several entries separated by "|"):
 *   Bearing diameter: 2.06 in.          (colon)
 *   Bearing diameter<TAB>2.06 in.       (copied from a spreadsheet / web table)
 *   Chevrolet/GM: 8872520
 *   Firestone: W02-358-7002, W023587002
 *   Link<TAB>1102-0020<TAB>11020020     (extra columns are joined with commas)
 *
 * Client-safe: no server-only imports.
 */

export type PairRow = { a: string; b: string };

export type ParsedPairs = {
  rows: PairRow[];
  /** Entries that could not be read (e.g. a spec line without a value). */
  skipped: string[];
};

const HEADER_A = /^(attribute|specification|spec|name|brand|manufacturer)$/i;
const HEADER_B = /^(value|part\s*number\(?s?\)?|part\s*no\.?|numbers?)$/i;

export function parsePairsText(
  text: string,
  opts: { allowNoName: boolean },
): ParsedPairs {
  const rows: PairRow[] = [];
  const skipped: string[] = [];

  const entries = text
    .split(/\r?\n|\|/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const entry of entries) {
    let a = "";
    let b = "";

    if (entry.includes("\t")) {
      const cells = entry.split("\t").map((c) => c.trim());
      a = cells[0] ?? "";
      b = cells.slice(1).filter(Boolean).join(", ");
    } else {
      const m = /^(.*?)\s*(?::|→|=)\s*(.*)$/.exec(entry);
      if (m) {
        a = m[1].trim();
        b = m[2].trim();
      } else if (opts.allowNoName) {
        b = entry;
      } else {
        skipped.push(entry);
        continue;
      }
    }

    // A copied table header row ("Brand<TAB>Part number(s)") is not data.
    if (HEADER_A.test(a) && HEADER_B.test(b)) continue;

    if (!b || (!opts.allowNoName && !a)) {
      skipped.push(entry);
      continue;
    }
    rows.push({ a: a.slice(0, 200), b: b.slice(0, 1000) });
  }

  return { rows: rows.slice(0, 200), skipped };
}

export function formatPairsText(rows: PairRow[]): string {
  return rows
    .map((r) => (r.a ? `${r.a}: ${r.b}` : r.b))
    .join("\n");
}
