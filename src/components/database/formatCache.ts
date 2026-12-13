import type { Ingredient, Nutrient } from "../../types";
import { isDerivedNutrient, resolveNutrientValue } from "../../utils/equations";
import { resolveDisplayDigits } from "../../utils/locale-number";

/**
 * Module-level Intl.NumberFormat cache + WeakMap formatted cell cache for high-frequency
 * virtualized table cells. Eliminates synchronous ICU NumberFormat allocations, toFixed(),
 * and regex fraction-digit trimming during scroll commits.
 */

const numberFormatterCache = new Map<string, Intl.NumberFormat>();
const currencyFormatterCache = new Map<string, Intl.NumberFormat>();

function getNumberFormatter(locale: string, fractionDigits: number): Intl.NumberFormat {
  const safeDigits = Math.max(0, Math.min(20, fractionDigits));
  const key = `${locale}|${safeDigits}`;
  let formatter = numberFormatterCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      minimumFractionDigits: safeDigits,
      maximumFractionDigits: safeDigits,
    });
    numberFormatterCache.set(key, formatter);
  }
  return formatter;
}

function getCurrencyIdrFormatter(locale: string): Intl.NumberFormat {
  let formatter = currencyFormatterCache.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    });
    currencyFormatterCache.set(locale, formatter);
  }
  return formatter;
}

export function formatCachedNumber(value: number, fractionDigits = 2, locale = "id-ID"): string {
  if (!Number.isFinite(value)) {
    return "-";
  }
  return getNumberFormatter(locale, fractionDigits).format(value);
}

export function formatCachedCurrencyIdr(value: number, locale = "id-ID"): string {
  if (!Number.isFinite(value)) {
    return "-";
  }
  return getCurrencyIdrFormatter(locale).format(value);
}

export interface FormattedIngredientCoreCache {
  readonly priceText: string;
  readonly dmText: string;
  readonly minText: string;
  readonly maxText: string;
  readonly nutrientTextById: Map<string, string | null>;
}

const ingredientFormatCache = new WeakMap<Ingredient, Map<number, FormattedIngredientCoreCache>>();

/**
 * Returns a WeakMap-cached formatted string bag for an ingredient at a given `decimalPlaces`.
 * Nutrient cell strings are populated lazily on first sight and reused in O(1) across scrolls.
 */
export function getFormattedIngredientCache(
  ing: Ingredient,
  decimalPlaces: 0 | 1 | 2,
): FormattedIngredientCoreCache {
  let byDecimals = ingredientFormatCache.get(ing);
  if (!byDecimals) {
    byDecimals = new Map();
    ingredientFormatCache.set(ing, byDecimals);
  }
  let cached = byDecimals.get(decimalPlaces);
  if (!cached) {
    const minInc = ing.inclusion?.min ?? 0;
    const maxInc = ing.inclusion?.max ?? 100;
    cached = {
      priceText: formatCachedCurrencyIdr(ing.priceOverride ?? ing.pricePerKg),
      dmText: formatCachedNumber(
        ing.dryMatter,
        resolveDisplayDigits("%", "dm", decimalPlaces, ing.dryMatter),
      ),
      minText: formatCachedNumber(minInc, resolveDisplayDigits("%", "min", decimalPlaces, minInc)),
      maxText: formatCachedNumber(maxInc, resolveDisplayDigits("%", "max", decimalPlaces, maxInc)),
      nutrientTextById: new Map(),
    };
    byDecimals.set(decimalPlaces, cached);
  }
  return cached;
}

/**
 * Resolves and caches a formatted nutrient display value (`null` means missing / "N/A").
 */
export function getFormattedNutrientCell(
  ing: Ingredient,
  nut: Nutrient,
  decimalPlaces: 0 | 1 | 2,
  cache: FormattedIngredientCoreCache,
): string | null {
  const existing = cache.nutrientTextById.get(nut.id);
  if (existing !== undefined) return existing;
  const rawVal = isDerivedNutrient(nut.id)
    ? resolveNutrientValue(ing, nut.id)
    : ing.nutrients[nut.id];
  if (rawVal === null || rawVal === undefined) {
    cache.nutrientTextById.set(nut.id, null);
    return null;
  }
  const digits = resolveDisplayDigits(nut.unit, nut.id, decimalPlaces, rawVal);
  const formatted = formatCachedNumber(rawVal, digits);
  cache.nutrientTextById.set(nut.id, formatted);
  return formatted;
}
