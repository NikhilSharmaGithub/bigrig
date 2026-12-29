import "server-only";
import { and, ilike, or, sql, type SQL } from "drizzle-orm";
import {
  brands,
  productCrossReferences,
  productSpecs,
  products,
} from "@/db/schema";

export const PRODUCTS_PER_PAGE = 50;

/** "ab-12 34" → "AB1234": part numbers are matched ignoring spaces, dashes and dots. */
function partKey(s: string): string {
  return s.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

const partNumberKey = sql`regexp_replace(upper(${products.partNumber}), '[^0-9A-Z]', '', 'g')`;

/** Cross-reference part numbers, upper-cased with only letters, digits and commas kept. */
const crossKey = sql`regexp_replace(upper(${productCrossReferences.partNumbers}), '[^0-9A-Z,]', '', 'g')`;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** EXISTS: a cross-reference row whose part numbers contain (or, if exact, equal one of) the key. */
function crossRefHit(key: string, exact: boolean): SQL {
  const cond = exact
    ? sql`(',' || ${crossKey} || ',') LIKE ${`%,${key},%`}`
    : sql`${crossKey} LIKE ${`%${key}%`}`;
  return sql`EXISTS (SELECT 1 FROM ${productCrossReferences} WHERE ${productCrossReferences.productId} = ${products.id} AND ${cond})`;
}

/**
 * Where-clause for storefront and admin search. A product matches when EVERY
 * word typed is found somewhere on it: name, part number (spaces and dashes
 * ignored), description, short description, manufacturer, VMRS code, keywords,
 * specification values, brand, or any cross-reference brand / part number.
 * A whole-query part-number hit (own or cross reference) always matches too.
 */
export function productSearchWhere(
  rawQuery: string,
  opts: { withBrand?: boolean } = {},
): SQL | undefined {
  const q = rawQuery.trim().slice(0, 100);
  if (!q) return undefined;

  const tokenMatch = (t: string): SQL => {
    const like = `%${escapeLike(t)}%`;
    const key = partKey(t);
    const parts: (SQL | undefined)[] = [
      ilike(products.name, like),
      ilike(products.partNumber, like),
      ilike(products.description, like),
      ilike(products.shortDescription, like),
      ilike(products.manufacturer, like),
      ilike(products.vmrsCode, like),
      ilike(products.keywords, like),
      opts.withBrand ? ilike(brands.name, like) : undefined,
      sql`EXISTS (SELECT 1 FROM ${productSpecs} WHERE ${productSpecs.productId} = ${products.id} AND (${productSpecs.value} ILIKE ${like} OR ${productSpecs.name} ILIKE ${like}))`,
      sql`EXISTS (SELECT 1 FROM ${productCrossReferences} WHERE ${productCrossReferences.productId} = ${products.id} AND ${productCrossReferences.brand} ILIKE ${like})`,
      key ? sql`${partNumberKey} LIKE ${`%${key}%`}` : undefined,
      key ? crossRefHit(key, false) : undefined,
    ];
    return or(...parts.filter((x): x is SQL => !!x))!;
  };

  const tokens = q.split(/\s+/).filter(Boolean).slice(0, 6);
  const allWords = and(...tokens.map(tokenMatch))!;

  const wholeKey = partKey(q);
  if (tokens.length > 1 && wholeKey.length >= 3) {
    return or(
      allWords,
      sql`${partNumberKey} LIKE ${`%${wholeKey}%`}`,
      crossRefHit(wholeKey, false),
    );
  }
  return allWords;
}

/**
 * Best-match ordering for a search: an exact part number (own or cross
 * reference) first, then part numbers that start with the query, then names
 * that start with / contain it, then everything else.
 */
export function searchRank(rawQuery: string): SQL[] {
  const q = rawQuery.trim().slice(0, 100);
  const key = partKey(q);
  if (!q) return [];
  const like = escapeLike(q);
  const exact = key
    ? sql`(${partNumberKey} = ${key} OR ${crossRefHit(key, true)})`
    : sql`false`;
  const prefix = key ? sql`${partNumberKey} LIKE ${`${key}%`}` : sql`false`;
  return [
    sql`(CASE
      WHEN ${exact} THEN 0
      WHEN ${prefix} THEN 1
      WHEN ${products.name} ILIKE ${`${like}%`} THEN 2
      WHEN ${products.name} ILIKE ${`%${like}%`} THEN 3
      ELSE 4 END) ASC`,
  ];
}

/** Sort key that puts an exact part-number hit (own or cross reference) first. */
export function exactPartFirst(rawQuery: string): SQL[] {
  const key = partKey(rawQuery.trim().slice(0, 100));
  return key
    ? [sql`(${partNumberKey} = ${key} OR ${crossRefHit(key, true)}) DESC`]
    : [];
}

/** Clamps a requested page to the pages that exist. */
export function pageWindow(total: number, requested: number | undefined) {
  const pageCount = Math.max(1, Math.ceil(total / PRODUCTS_PER_PAGE));
  const page = Math.min(Math.max(1, Math.floor(requested || 1)), pageCount);
  return { page, pageCount, offset: (page - 1) * PRODUCTS_PER_PAGE };
}
