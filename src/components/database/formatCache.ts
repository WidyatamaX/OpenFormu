/**
 * Module-level Intl.NumberFormat cache for high-frequency virtualized table cells.
 * Eliminates thousands of synchronous ICU NumberFormat instantiations per scroll/render
 * while producing byte-for-byte identical locale formatting to locale-number.ts.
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
