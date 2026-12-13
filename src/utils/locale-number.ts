/**
 * Utilitas parsing dan pemformatan angka lokal Indonesia (koma & titik)
 * serta mata uang IDR. Pembulatan hanya dilakukan di fungsi format tampilan.
 */

import type { AppLanguage } from "../types";

const INTL_LOCALE_MAP: Readonly<Record<AppLanguage, string>> = {
  id: "id-ID",
  en: "en-US",
  es: "es-ES",
  fr: "fr-FR",
  de: "de-DE",
  "zh-CN": "zh-CN",
  ja: "ja-JP",
  ko: "ko-KR",
};

/** Memetakan kode bahasa aplikasi ke BCP-47 Intl locale untuk pemformatan angka. */
export function getIntlLocaleForLanguage(language: AppLanguage): string {
  return INTL_LOCALE_MAP[language] ?? "id-ID";
}

export interface ParseLocaleOptions {
  /**
   * Perlakukan pola satu pemisah ribuan seperti "5.500" atau "5,500" sebagai 5500
   * (cocok untuk harga IDR, ukuran batch, dan nutrien bersatuan bulat kcal/kg, mg/kg, mEq/kg, IU/kg).
   */
  readonly treatSingleThousandDot?: boolean;
}

const THOUSAND_GROUPED_UNITS = new Set(["kcal/kg", "mg/kg", "mEq/kg", "IU/kg"]);
const THOUSAND_GROUPED_NUTRIENT_IDS = new Set(["me_poultry", "na", "k", "cl", "s", "deb", "dcad"]);

/** Mengembalikan true bila satuan atau ID nutrien berskala ribuan/bulat (kcal/kg, mg/kg, mEq/kg, IU/kg). */
export function isThousandGroupedNutrient(nutrientId: string, unit?: string): boolean {
  if (unit !== undefined) {
    return THOUSAND_GROUPED_UNITS.has(unit);
  }
  return THOUSAND_GROUPED_NUTRIENT_IDS.has(nutrientId);
}

const MICRO_PERCENT_NUTRIENTS = new Set([
  "ca",
  "p",
  "p_total",
  "p_avail",
  "avp",
  "na",
  "k",
  "cl",
  "s",
  "lys",
  "met",
  "metcys",
  "met_cys",
  "thr",
  "trp",
  "val",
  "sid_lys",
  "tannin",
]);

/** Mengembalikan true untuk nutrien mikro bersatuan % yang sensitif terhadap pembulatan 0 desimal. */
export function isMicroPercentNutrient(nutrientId: string): boolean {
  return MICRO_PERCENT_NUTRIENTS.has(nutrientId);
}

/**
 * Menghitung jumlah digit desimal signifikan (tanpa trailing zero) hingga `maxDigits` (default 3 untuk presisi 0.00x).
 * Contoh: 100 -> 0, 0.5 -> 1, 0.05 -> 2, 0.003 -> 3.
 */
export function countSignificantFractionDigits(
  value: number | null | undefined,
  maxDigits = 3,
): number {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.abs(value).toFixed(maxDigits);
  const dotIdx = rounded.indexOf(".");
  if (dotIdx === -1) return 0;
  const frac = rounded.slice(dotIdx + 1).replace(/0+$/, "");
  return frac.length;
}

/**
 * Menentukan jumlah desimal tampilan dengan aturan Smart Micro Floor & 0.00x Bound Precision:
 * - kcal/kg, mg/kg, mEq/kg, IU/kg selalu 0 desimal.
 * - Batas "min" dan "max" mempertahankan seluruh digit desimal signifikan hingga 3 angka (0.00x)
 *   agar nilai seperti 0,5%, 0,05%, atau 0,003% tidak pernah dibulatkan menjadi 1% atau 0%.
 * - Inklusi ("inclusion") dan nutrien mikro (%) saat 0 < |val| < 2 minimal 2 desimal, dan otomatis
 *   naik ke 3 desimal (0.00x) bila memiliki digit ke-3 signifikan (mis. 0,003%).
 * - Nilai % lainnya saat 0 < |val| < 1 juga mempertahankan hingga 3 desimal signifikan, selebihnya
 *   mengikuti pengaturan pengguna `decimalPlaces` (0 | 1 | 2).
 */
export function resolveDisplayDigits(
  unit: string | undefined,
  nutrientId: string,
  decimalPlaces: 0 | 1 | 2 = 0,
  value?: number | null,
): number {
  if (unit === "kcal/kg" || unit === "mg/kg" || unit === "mEq/kg" || unit === "IU/kg") {
    return 0;
  }
  if (unit === "MJ/kg") {
    return Math.max(decimalPlaces, 2);
  }
  const hasFiniteVal = value !== undefined && value !== null && Number.isFinite(value);
  const absVal = hasFiniteVal ? Math.abs(value) : 0;
  const sigDigits = hasFiniteVal ? countSignificantFractionDigits(value, 3) : 0;

  if (nutrientId === "min" || nutrientId === "max") {
    return Math.max(decimalPlaces, sigDigits);
  }

  if (
    (nutrientId === "inclusion" || isMicroPercentNutrient(nutrientId)) &&
    absVal > 0 &&
    absVal < 2
  ) {
    return Math.max(decimalPlaces, 2, sigDigits);
  }

  if (absVal > 0 && absVal < 1) {
    return Math.max(decimalPlaces, sigDigits);
  }

  return decimalPlaces;
}

export function parseLocaleDecimal(raw: string, options: ParseLocaleOptions = {}): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "-" || trimmed === "+" || trimmed === "." || trimmed === ",") {
    return null;
  }

  let normalized = trimmed.replace(/\s+/g, "");

  // Dukungan notasi ilmiah (mis. "1e3", "2.5E-2", "1,5e3", "-1.2e-3")
  if (/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)[eE][+-]?\d+$/.test(normalized)) {
    const parsedSci = Number(normalized.replace(",", "."));
    return Number.isFinite(parsedSci) ? (parsedSci === 0 ? 0 : parsedSci) : null;
  }

  const commaCount = (normalized.match(/,/g) ?? []).length;
  const dotCount = (normalized.match(/\./g) ?? []).length;

  if (commaCount >= 1 && dotCount >= 1) {
    const lastComma = normalized.lastIndexOf(",");
    const lastDot = normalized.lastIndexOf(".");
    if (lastComma > lastDot) {
      // Format campuran Indonesia/Eropa: "5.500,25" -> ribuan titik, desimal koma
      if (!/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(normalized)) {
        return null;
      }
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    } else {
      // Format campuran AS/Inggris: "3,350.0" -> ribuan koma, desimal titik
      if (!/^[+-]?\d{1,3}(,\d{3})+\.\d+$/.test(normalized)) {
        return null;
      }
      normalized = normalized.replace(/,/g, "");
    }
  } else if (commaCount > 1) {
    // Ribuan koma tanpa desimal (mis. "1,000,000")
    if (!/^[+-]?\d{1,3}(,\d{3})+$/.test(normalized)) {
      return null;
    }
    normalized = normalized.replace(/,/g, "");
  } else if (commaCount === 1) {
    if (options.treatSingleThousandDot === true && /^[+-]?[1-9]\d{0,2},\d{3}$/.test(normalized)) {
      normalized = normalized.replace(",", "");
    } else {
      normalized = normalized.replace(",", ".");
    }
  } else if (dotCount > 1) {
    const isGroupedThousands = /^[+-]?\d{1,3}(\.\d{3})+$/.test(normalized);
    if (!isGroupedThousands) {
      return null;
    }
    normalized = normalized.replace(/\./g, "");
  } else if (dotCount === 1 && options.treatSingleThousandDot === true) {
    const isThousandPattern = /^[+-]?[1-9]\d{0,2}\.\d{3}$/.test(normalized);
    if (isThousandPattern) {
      normalized = normalized.replace(".", "");
    }
  }

  // Normalisasi desimal awalan titik (mis. ".5" / "-.5" / "+.5" -> "0.5" / "-0.5" / "+0.5")
  normalized = normalized.replace(/^([+-]?)\.(\d+)$/, "$10.$2");

  if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) {
    return null;
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? (parsed === 0 ? 0 : parsed) : null;
}

const SMALL_UNIT_IDS = new Set(["kcal/kg", "mg/kg", "mEq/kg", "IU/kg"]);

/**
 * Menentukan jumlah digit desimal untuk nilai rupiah kecil (shadow price, biaya/unit nutrien,
 * kontribusi premix) agar nilai seperti Rp 0,45/kcal tidak terpotong menjadi Rp 0.
 */
export function resolveIdrFractionDigits(value: number, unit?: string): number {
  if (!Number.isFinite(value)) return 0;
  const absVal = Math.abs(value);
  if (absVal === 0) return 0;
  const isSmallUnit = unit !== undefined && SMALL_UNIT_IDS.has(unit);
  if (absVal < 1) return 4;
  if (absVal < 10) return isSmallUnit ? 3 : 2;
  if (absVal < 100) return 2;
  return isSmallUnit ? 2 : 0;
}

const MAX_FORMATTER_CACHE = 64;
const cachedNumberFormatters = new Map<string, Intl.NumberFormat>();
const cachedIdrFormatters = new Map<string, Intl.NumberFormat>();

function getCachedNumberFormatter(locale: string, fractionDigits: number): Intl.NumberFormat {
  const safeDigits = Math.max(0, Math.min(20, Math.trunc(fractionDigits)));
  const key = `${locale}|${safeDigits}`;
  let formatter = cachedNumberFormatters.get(key);
  if (!formatter) {
    if (cachedNumberFormatters.size >= MAX_FORMATTER_CACHE) {
      cachedNumberFormatters.clear();
    }
    formatter = new Intl.NumberFormat(locale, {
      minimumFractionDigits: safeDigits,
      maximumFractionDigits: safeDigits,
    });
    cachedNumberFormatters.set(key, formatter);
  }
  return formatter;
}

function getCachedIdrFormatter(locale: string, digits: number | null): Intl.NumberFormat {
  const key = digits === null ? `${locale}|int` : `${locale}|${digits}`;
  let formatter = cachedIdrFormatters.get(key);
  if (!formatter) {
    if (cachedIdrFormatters.size >= MAX_FORMATTER_CACHE) {
      cachedIdrFormatters.clear();
    }
    formatter =
      digits === null
        ? new Intl.NumberFormat(locale, {
            style: "currency",
            currency: "IDR",
            maximumFractionDigits: 0,
          })
        : new Intl.NumberFormat(locale, {
            style: "currency",
            currency: "IDR",
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
          });
    cachedIdrFormatters.set(key, formatter);
  }
  return formatter;
}

/**
 * Memformat rupiah secara adaptif: bilangan bulat untuk harga besar,
 * dan 2–4 desimal untuk nilai kecil (0 < |val| < 100) atau satuan kecil (kcal/kg, mg/kg, mEq/kg, IU/kg).
 */
export function formatCurrencyIdrAdaptive(
  value: number,
  options: {
    readonly locale?: string | undefined;
    readonly unit?: string | undefined;
    readonly showSign?: boolean | undefined;
  } = {},
): string {
  if (!Number.isFinite(value)) {
    return "-";
  }
  const locale = options.locale ?? "id-ID";
  const digits = resolveIdrFractionDigits(value, options.unit);
  const absFormatted = getCachedIdrFormatter(locale, digits).format(Math.abs(value));
  if (value < 0) {
    return `-${absFormatted}`;
  }
  if (options.showSign && value > 0) {
    return `+${absFormatted}`;
  }
  return absFormatted;
}

export function formatNumberLocale(value: number, fractionDigits = 2, locale = "id-ID"): string {
  if (!Number.isFinite(value)) {
    return "-";
  }
  return getCachedNumberFormatter(locale, fractionDigits).format(value);
}

export function formatCurrencyIdr(value: number, locale = "id-ID"): string {
  if (!Number.isFinite(value)) {
    return "-";
  }
  return getCachedIdrFormatter(locale, null).format(value);
}
