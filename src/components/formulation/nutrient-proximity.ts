import type { NutrientResult } from "../../types";

export interface NutrientProximityMeter {
  readonly pct: number;
  readonly tone: "exact" | "over" | "alert" | "neutral";
  readonly isOver: boolean;
}

export interface NutrientProximityColors {
  readonly hue: number;
  readonly barColor: string;
  readonly thumbColor: string;
  readonly badgeTextColor: string;
  readonly badgeBgColor: string;
  readonly borderColor: string;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function calcDeviationScore(diffAbs: number, denom: number): number {
  if (!Number.isFinite(diffAbs) || !Number.isFinite(denom)) return 0;
  const safeDenom = Math.abs(denom) > 1e-6 ? Math.abs(denom) : 1;
  return clampPct((1 - Math.max(0, diffAbs) / safeDenom) * 100);
}

const ANF_PROXIMITY_IDS: ReadonlySet<string> = new Set([
  "tannin",
  "liquid_fat",
  "ash",
  "aflatoxin",
  "moisture",
  "water",
  "kadar_air",
  "abu",
  "gossypol",
  "saponin",
  "mimosine",
  "phytate",
  "hcn",
  "mycotoxin",
  "nitrate",
  "oxalate",
]);

/**
 * Menghitung skor kedekatan/optimalitas target nutrien (0-100):
 * - Selalu mengembalikan strictly `{ pct, tone, isOver }`.
 * - Menurun proporsional saat menjauh dari target baik kurang (< min) maupun berlebih (> max / > safeCeiling).
 * - Rentang [min, max]: 100% di sekitar midpoint dan melandai halus hingga 92% di tepi batas, dengan `isOver: false`.
 * - Batas bawah >= min: 100% dari min hingga +20% buffer proporsional, lalu menurun jika melampaui ambang atas.
 * - Batas maksimal <= max (non-ANF, mis. SK):
 *   - Mode 1 Angka: 100% tepat di target maks, menurun proporsional saat terlalu rendah di bawah target maupun saat melewati maks.
 *   - Mode Rentang: 100% di zona aman [0.8*max, max], lalu menurun proporsional bila terlalu jauh di bawah 0.8*max atau > max.
 *   - Nutrien ANF/kontaminan (tanin, abu, aflatoksin, dll.): <= max tetap 100%.
 */
export function computeNutrientProximityMeter(params: {
  readonly actual: number | undefined;
  readonly min: number | undefined;
  readonly max: number | undefined;
  readonly singleMode: boolean;
  readonly singleTarget: number | null;
  readonly isUpperOnly: boolean;
  readonly status: NutrientResult["status"] | undefined;
  readonly nutrientId?: string | undefined;
}): NutrientProximityMeter {
  const { actual, min, max, singleMode, singleTarget, isUpperOnly, status, nutrientId } = params;
  if (actual === undefined || !Number.isFinite(actual)) {
    return { pct: 0, tone: "neutral", isOver: false };
  }
  const isViolated = status === "below_min" || status === "above_max";
  const isAnf = nutrientId !== undefined && ANF_PROXIMITY_IDS.has(nutrientId.trim().toLowerCase());

  if (singleMode) {
    if (singleTarget === null || !Number.isFinite(singleTarget)) {
      return { pct: 0, tone: "neutral", isOver: false };
    }
    const tol = Math.max(1e-4, Math.abs(singleTarget) * 1e-3);
    const denom = Math.abs(singleTarget) > 1e-6 ? Math.abs(singleTarget) : 1;

    if (isUpperOnly) {
      if (status === "above_max" || actual > singleTarget + tol) {
        const pct = calcDeviationScore(Math.max(0, actual - singleTarget), denom);
        return { pct, tone: "alert", isOver: true };
      }
      if (isAnf || Math.abs(singleTarget - actual) <= tol) {
        return { pct: 100, tone: "exact", isOver: false };
      }
      const pct = calcDeviationScore(Math.max(0, singleTarget - actual), denom);
      return { pct, tone: "exact", isOver: false };
    }

    const diff = actual - singleTarget;
    if (!isViolated && Math.abs(diff) <= tol) {
      return { pct: 100, tone: "exact", isOver: false };
    }
    if (status === "below_min" || diff < -tol) {
      const pct = calcDeviationScore(Math.max(0, singleTarget - actual), denom);
      return { pct, tone: "alert", isOver: false };
    }
    if (status === "above_max") {
      const pct = calcDeviationScore(Math.max(0, actual - singleTarget), denom);
      return { pct, tone: "alert", isOver: true };
    }
    const pct = calcDeviationScore(diff, denom);
    return { pct, tone: "over", isOver: true };
  }

  if (min !== undefined && max !== undefined) {
    const tol = 1e-4;
    if (status === "below_min" || actual < min - tol) {
      const minDenom = Math.abs(min) > 1e-6 ? Math.abs(min) : Math.max(Math.abs(max - min), 1);
      const pct = calcDeviationScore(Math.max(0, min - actual), minDenom);
      return { pct, tone: "alert", isOver: false };
    }
    if (status === "above_max" || actual > max + tol) {
      const maxDenom = Math.abs(max) > 1e-6 ? Math.abs(max) : Math.max(Math.abs(max - min), 1);
      const pct = calcDeviationScore(Math.max(0, actual - max), maxDenom);
      return { pct, tone: "alert", isOver: true };
    }
    if (max <= min) {
      return { pct: 100, tone: "exact", isOver: false };
    }
    const mid = (min + max) / 2;
    const halfSpan = (max - min) / 2;
    const d = Math.min(1, Math.abs(actual - mid) / Math.max(halfSpan, 1e-6));
    const pct = d <= 0.25 ? 100 : clampPct(100 - ((d - 0.25) / 0.75) * 8);
    return { pct, tone: "exact", isOver: false };
  }

  if (min !== undefined) {
    const tol = 1e-4;
    const denom = Math.abs(min) > 1e-6 ? Math.abs(min) : 1;
    const safeCeiling = Math.abs(min) > 1e-6 ? min + Math.abs(min) * 0.2 : 1;

    if (status === "below_min" || actual < min - tol) {
      const pct = calcDeviationScore(Math.max(0, min - actual), denom);
      return { pct, tone: "alert", isOver: false };
    }
    if (status === "above_max") {
      const pct = calcDeviationScore(Math.max(0, actual - safeCeiling), denom);
      return { pct, tone: "alert", isOver: true };
    }
    if (actual <= safeCeiling + tol) {
      return { pct: 100, tone: "exact", isOver: false };
    }
    const pct = calcDeviationScore(actual - safeCeiling, denom);
    return { pct, tone: "over", isOver: true };
  }

  if (max !== undefined) {
    const tol = 1e-4;
    const maxDenom = Math.abs(max) > 1e-6 ? Math.abs(max) : 1;
    if (status === "above_max" || actual > max + tol) {
      const pct = calcDeviationScore(Math.max(0, actual - max), maxDenom);
      return { pct, tone: "alert", isOver: true };
    }
    if (isAnf) {
      return { pct: 100, tone: "exact", isOver: false };
    }
    const safeFloor = Math.abs(max) > 1e-6 ? max - Math.abs(max) * 0.2 : 0;
    if (actual >= safeFloor - tol) {
      return { pct: 100, tone: "exact", isOver: false };
    }
    const pct = calcDeviationScore(Math.max(0, safeFloor - actual), maxDenom);
    return { pct, tone: "exact", isOver: false };
  }

  return { pct: 0, tone: "neutral", isOver: false };
}

/**
 * Menghitung interpolasi warna HSL kontinu multi-tahap (0 deg merah -> 145 deg hijau optimal)
 * tersinkronisasi antara progress bar, thumb dot, serta badge/border skor di mode terang & gelap.
 */
export function computeNutrientProximityColors(
  pct: number,
  options?: {
    readonly isOver?: boolean | undefined;
    readonly status?: NutrientResult["status"] | undefined;
    readonly isDark?: boolean | undefined;
  },
): NutrientProximityColors {
  const s = clampPct(pct);
  let hue: number;
  if (s <= 50) {
    hue = (s / 50) * 28;
  } else if (s <= 82) {
    hue = 28 + ((s - 50) / 32) * 32;
  } else {
    hue = 60 + ((s - 82) / 18) * 85;
  }

  const isDark = options?.isDark === true;
  const sat = isDark ? 76 : 78;
  const barLight = isDark ? 52 : 42;
  const thumbLight = isDark ? 58 : 38;
  const textLight = isDark ? 72 : 30;
  const bgAlpha = isDark ? 0.16 : 0.14;
  const borderAlpha = 0.45;
  const hueStr = Number.isInteger(hue) ? String(hue) : hue.toFixed(1);

  return {
    hue,
    barColor: `hsl(${hueStr}, ${sat}%, ${barLight}%)`,
    thumbColor: `hsl(${hueStr}, ${Math.min(84, sat + 4)}%, ${thumbLight}%)`,
    badgeTextColor: `hsl(${hueStr}, ${sat}%, ${textLight}%)`,
    badgeBgColor: `hsla(${hueStr}, ${sat}%, ${barLight}%, ${bgAlpha})`,
    borderColor: `hsla(${hueStr}, ${sat}%, ${barLight}%, ${borderAlpha})`,
  };
}
