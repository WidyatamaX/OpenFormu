import type { Requirement } from "../types";
import {
  computeFatCorrectedMilk4Pct,
  NRC_DMI_FCMS,
  NRC_DMI_GRID,
  NRC_DMI_WEIGHTS,
} from "./equations";

export type BeefPhysiologicalState =
  "growth" | "gestation_heifer" | "gestation_cow" | "work_moderate" | "work_heavy";

export type DairyStandard = "kearl_1982" | "nrc_1988";

export interface DynamicBeefInput {
  readonly bodyWeightKg: number;
  readonly adgKgPerDay: number;
  readonly physiologicalState?: BeefPhysiologicalState;
}

export interface DynamicDairyInput {
  readonly bodyWeightKg: number;
  readonly milkKgPerDay: number;
  readonly fatPct: number;
  readonly standard?: DairyStandard;
  readonly isDryPregnant?: boolean;
}

export interface DynamicCattleRequirementResult {
  readonly requirement: Requirement;
  readonly dmiKg: number;
  readonly fcm4PctKg?: number;
  readonly isExtrapolated: boolean;
  readonly sourceLabel: string;
}

interface DailyNeedsRow {
  readonly bw: number;
  readonly gain: number;
  readonly dmi: number;
  readonly me: number;
  readonly tdn: number;
  readonly cp: number; // g/day
  readonly ca: number; // g/day
  readonly p: number; // g/day
}

/**
 * Kearl (1982) Table 14 - Maintenance & Growth (150-450 kg, jagged ADG grid).
 * ERRATUM GUARD: Pada tabel cetak asli Kearl (1982) Table 14, baris BB 300 kg PBBH 1.10 kg
 * tertulis dmi=7.3, me=22.11, tdn=6.1 (salinan persis baris BB 350 kg PBBH 1.10 yang menyebabkan
 * lonjakan tidak masuk akal ke 83.6% TDN). Di sini disanitasi konsisten dengan kurva 300 kg
 * (dmi=7.6, me=19.78, tdn=5.46 -> 71.8% TDN, setara tetangga 250/350 kg di 71.8-72.7% TDN).
 */
const KEARL_BEEF_GROWTH_ROWS: readonly DailyNeedsRow[] = [
  { bw: 150, gain: 0.0, dmi: 3.3, me: 5.25, tdn: 1.6, cp: 234, ca: 5, p: 5 },
  { bw: 150, gain: 0.25, dmi: 4.0, me: 6.76, tdn: 1.9, cp: 414, ca: 13, p: 11 },
  { bw: 150, gain: 0.5, dmi: 4.2, me: 8.26, tdn: 2.3, cp: 513, ca: 14, p: 12 },
  { bw: 150, gain: 0.75, dmi: 4.4, me: 9.76, tdn: 2.7, cp: 552, ca: 19, p: 15 },
  { bw: 150, gain: 1.0, dmi: 4.5, me: 11.26, tdn: 3.1, cp: 623, ca: 25, p: 18 },

  { bw: 200, gain: 0.0, dmi: 4.0, me: 6.49, tdn: 1.8, cp: 299, ca: 6, p: 6 },
  { bw: 200, gain: 0.25, dmi: 4.9, me: 8.34, tdn: 2.3, cp: 492, ca: 10, p: 10 },
  { bw: 200, gain: 0.5, dmi: 5.6, me: 10.2, tdn: 2.8, cp: 577, ca: 14, p: 13 },
  { bw: 200, gain: 0.75, dmi: 5.5, me: 12.05, tdn: 3.3, cp: 639, ca: 19, p: 16 },
  { bw: 200, gain: 1.0, dmi: 5.6, me: 13.92, tdn: 3.8, cp: 707, ca: 23, p: 18 },

  { bw: 250, gain: 0.0, dmi: 4.8, me: 7.62, tdn: 2.1, cp: 264, ca: 7, p: 7 },
  { bw: 250, gain: 0.25, dmi: 5.8, me: 9.81, tdn: 2.7, cp: 486, ca: 12, p: 12 },
  { bw: 250, gain: 0.5, dmi: 6.2, me: 11.99, tdn: 3.3, cp: 564, ca: 13, p: 13 },
  { bw: 250, gain: 0.75, dmi: 6.5, me: 14.19, tdn: 3.9, cp: 644, ca: 18, p: 15 },
  { bw: 250, gain: 1.0, dmi: 6.6, me: 16.32, tdn: 4.5, cp: 724, ca: 23, p: 18 },
  { bw: 250, gain: 1.1, dmi: 6.6, me: 17.18, tdn: 4.8, cp: 757, ca: 25, p: 20 },

  { bw: 300, gain: 0.0, dmi: 5.5, me: 8.76, tdn: 2.4, cp: 303, ca: 9, p: 9 },
  { bw: 300, gain: 0.25, dmi: 6.7, me: 11.23, tdn: 3.1, cp: 526, ca: 13, p: 13 },
  { bw: 300, gain: 0.5, dmi: 7.1, me: 13.8, tdn: 3.8, cp: 604, ca: 14, p: 14 },
  { bw: 300, gain: 0.75, dmi: 7.4, me: 16.27, tdn: 4.5, cp: 717, ca: 17, p: 15 },
  { bw: 300, gain: 1.0, dmi: 7.6, me: 18.78, tdn: 5.2, cp: 764, ca: 21, p: 18 },
  // Erratum-corrected row for BW 300 kg, ADG 1.10 kg/day (original print duplicated BW 350 energy)
  { bw: 300, gain: 1.1, dmi: 7.6, me: 19.78, tdn: 5.46, cp: 797, ca: 24, p: 20 },

  { bw: 350, gain: 0.0, dmi: 6.1, me: 9.78, tdn: 2.7, cp: 340, ca: 10, p: 10 },
  { bw: 350, gain: 0.25, dmi: 7.4, me: 12.59, tdn: 3.5, cp: 557, ca: 15, p: 15 },
  { bw: 350, gain: 0.5, dmi: 8.0, me: 15.39, tdn: 4.3, cp: 637, ca: 15, p: 15 },
  { bw: 350, gain: 0.75, dmi: 8.3, me: 18.19, tdn: 5.0, cp: 717, ca: 15, p: 15 },
  { bw: 350, gain: 1.0, dmi: 8.5, me: 20.99, tdn: 5.8, cp: 797, ca: 18, p: 18 },
  { bw: 350, gain: 1.1, dmi: 8.5, me: 22.11, tdn: 6.1, cp: 829, ca: 20, p: 19 },
  { bw: 350, gain: 1.2, dmi: 8.4, me: 23.24, tdn: 6.4, cp: 860, ca: 21, p: 20 },

  { bw: 400, gain: 0.0, dmi: 6.8, me: 10.92, tdn: 3.0, cp: 377, ca: 11, p: 11 },
  { bw: 400, gain: 0.25, dmi: 8.3, me: 14.04, tdn: 3.9, cp: 579, ca: 15, p: 15 },
  { bw: 400, gain: 0.5, dmi: 8.8, me: 17.16, tdn: 4.7, cp: 657, ca: 15, p: 15 },
  { bw: 400, gain: 0.75, dmi: 9.2, me: 20.28, tdn: 5.6, cp: 739, ca: 16, p: 16 },
  { bw: 400, gain: 1.0, dmi: 9.4, me: 23.42, tdn: 6.5, cp: 819, ca: 18, p: 18 },
  { bw: 400, gain: 1.1, dmi: 9.4, me: 24.67, tdn: 6.8, cp: 850, ca: 19, p: 19 },
  { bw: 400, gain: 1.2, dmi: 9.2, me: 25.27, tdn: 7.0, cp: 883, ca: 20, p: 19 },

  { bw: 450, gain: 0.0, dmi: 7.4, me: 11.85, tdn: 3.3, cp: 411, ca: 12, p: 12 },
  { bw: 450, gain: 0.25, dmi: 9.0, me: 15.23, tdn: 4.2, cp: 590, ca: 16, p: 16 },
  { bw: 450, gain: 0.5, dmi: 9.6, me: 18.62, tdn: 5.1, cp: 671, ca: 17, p: 17 },
  { bw: 450, gain: 0.75, dmi: 10.0, me: 22.01, tdn: 6.1, cp: 750, ca: 18, p: 18 },
  { bw: 450, gain: 1.0, dmi: 10.2, me: 25.41, tdn: 7.0, cp: 831, ca: 19, p: 19 },
  { bw: 450, gain: 1.1, dmi: 10.2, me: 26.77, tdn: 7.4, cp: 857, ca: 20, p: 20 },
];

const KEARL_GESTATION_HEIFER_ROWS: readonly DailyNeedsRow[] = [
  { bw: 250, gain: 0.6, dmi: 6.5, me: 12.5, tdn: 3.4, cp: 579, ca: 18, p: 18 },
  { bw: 300, gain: 0.6, dmi: 7.4, me: 14.2, tdn: 3.9, cp: 614, ca: 18, p: 18 },
  { bw: 350, gain: 0.6, dmi: 8.3, me: 16.1, tdn: 4.4, cp: 650, ca: 19, p: 19 },
  { bw: 400, gain: 0.6, dmi: 9.2, me: 17.8, tdn: 4.9, cp: 671, ca: 19, p: 19 },
  { bw: 450, gain: 0.6, dmi: 10.0, me: 19.4, tdn: 5.3, cp: 679, ca: 19, p: 19 },
];

const KEARL_GESTATION_COW_ROWS: readonly DailyNeedsRow[] = [
  { bw: 300, gain: 0.4, dmi: 6.9, me: 12.4, tdn: 3.4, cp: 409, ca: 11, p: 11 },
  { bw: 350, gain: 0.4, dmi: 7.7, me: 13.9, tdn: 3.8, cp: 444, ca: 12, p: 12 },
  { bw: 400, gain: 0.4, dmi: 8.5, me: 15.4, tdn: 4.2, cp: 480, ca: 14, p: 14 },
  { bw: 450, gain: 0.4, dmi: 9.3, me: 16.8, tdn: 4.6, cp: 514, ca: 15, p: 15 },
  { bw: 500, gain: 0.4, dmi: 10.1, me: 18.2, tdn: 5.0, cp: 546, ca: 15, p: 15 },
  { bw: 550, gain: 0.4, dmi: 10.8, me: 19.5, tdn: 5.3, cp: 579, ca: 16, p: 16 },
  { bw: 600, gain: 0.4, dmi: 11.5, me: 20.8, tdn: 5.7, cp: 629, ca: 17, p: 17 },
];

const KEARL_WORK_MODERATE_ROWS: readonly DailyNeedsRow[] = [
  { bw: 300, gain: 0, dmi: 6.7, me: 11.1, tdn: 3.1, cp: 460, ca: 10, p: 10 },
  { bw: 350, gain: 0, dmi: 7.5, me: 12.9, tdn: 3.6, cp: 515, ca: 12, p: 12 },
  { bw: 400, gain: 0, dmi: 8.4, me: 14.4, tdn: 4.0, cp: 573, ca: 13, p: 13 },
  { bw: 450, gain: 0, dmi: 9.1, me: 15.8, tdn: 4.4, cp: 623, ca: 14, p: 14 },
  { bw: 500, gain: 0, dmi: 9.9, me: 17.3, tdn: 4.8, cp: 678, ca: 15, p: 15 },
  { bw: 550, gain: 0, dmi: 10.6, me: 18.7, tdn: 5.2, cp: 725, ca: 16, p: 16 },
  { bw: 600, gain: 0, dmi: 11.4, me: 20.1, tdn: 5.6, cp: 759, ca: 17, p: 17 },
];

const KEARL_WORK_HEAVY_ROWS: readonly DailyNeedsRow[] = [
  { bw: 300, gain: 0, dmi: 6.7, me: 14.1, tdn: 3.9, cp: 483, ca: 10, p: 10 },
  { bw: 350, gain: 0, dmi: 7.9, me: 16.3, tdn: 4.5, cp: 553, ca: 12, p: 12 },
  { bw: 400, gain: 0, dmi: 9.1, me: 18.2, tdn: 5.0, cp: 600, ca: 13, p: 13 },
  { bw: 450, gain: 0, dmi: 9.8, me: 20.2, tdn: 5.6, cp: 678, ca: 14, p: 14 },
  { bw: 500, gain: 0, dmi: 10.5, me: 22.1, tdn: 6.1, cp: 729, ca: 15, p: 15 },
  { bw: 550, gain: 0, dmi: 11.5, me: 24.0, tdn: 6.6, cp: 801, ca: 16, p: 16 },
  { bw: 600, gain: 0, dmi: 12.3, me: 25.8, tdn: 7.1, cp: 848, ca: 17, p: 17 },
];

// Kearl Table 14 Lactating Cows First 12 Wk (5 kg 4% FCM Base) - with BW=400 CP erratum corrected (557 -> 757)
const KEARL_LACT_12WK_ROWS: readonly DailyNeedsRow[] = [
  { bw: 250, gain: 0, dmi: 6.4, me: 14.0, tdn: 3.8, cp: 650, ca: 22, p: 22 },
  { bw: 300, gain: 0, dmi: 7.3, me: 15.2, tdn: 4.2, cp: 686, ca: 23, p: 23 },
  { bw: 350, gain: 0, dmi: 8.1, me: 16.4, tdn: 4.5, cp: 721, ca: 24, p: 24 },
  { bw: 400, gain: 0, dmi: 8.9, me: 17.5, tdn: 4.8, cp: 757, ca: 25, p: 25 },
  { bw: 450, gain: 0, dmi: 9.6, me: 18.6, tdn: 5.1, cp: 793, ca: 26, p: 26 },
  { bw: 500, gain: 0, dmi: 10.3, me: 19.7, tdn: 5.4, cp: 821, ca: 27, p: 27 },
  { bw: 550, gain: 0, dmi: 11.0, me: 20.7, tdn: 5.7, cp: 857, ca: 28, p: 28 },
  { bw: 600, gain: 0, dmi: 11.7, me: 21.7, tdn: 5.9, cp: 886, ca: 28, p: 28 },
];

// Kearl Table 15 per kg milk by fat%
const KEARL_MILK_PER_KG = [
  { fat: 2.5, me: 0.93, tdn: 0.26, cp: 57, ca: 2.4, p: 1.7 },
  { fat: 3.0, me: 1.0, tdn: 0.28, cp: 64, ca: 2.5, p: 1.8 },
  { fat: 3.5, me: 1.07, tdn: 0.3, cp: 71, ca: 2.6, p: 1.9 },
  { fat: 4.0, me: 1.14, tdn: 0.31, cp: 79, ca: 2.7, p: 2.0 },
  { fat: 4.5, me: 1.21, tdn: 0.33, cp: 86, ca: 2.8, p: 2.1 },
  { fat: 5.0, me: 1.28, tdn: 0.35, cp: 93, ca: 2.9, p: 2.2 },
  { fat: 5.5, me: 1.35, tdn: 0.37, cp: 100, ca: 3.0, p: 2.3 },
  { fat: 6.0, me: 1.42, tdn: 0.39, cp: 107, ca: 3.1, p: 2.4 },
] as const;

// NRC (1988) Table 6-3 mature lactating cow maintenance (400-800 kg)
const NRC_MAINT_ROWS = [
  { bw: 400, me: 12.01, tdn: 3.13, cp: 318, ca: 16, p: 11 },
  { bw: 450, me: 13.12, tdn: 3.42, cp: 341, ca: 18, p: 13 },
  { bw: 500, me: 14.2, tdn: 3.7, cp: 364, ca: 20, p: 14 },
  { bw: 550, me: 15.25, tdn: 3.97, cp: 386, ca: 22, p: 16 },
  { bw: 600, me: 16.28, tdn: 4.24, cp: 406, ca: 24, p: 17 },
  { bw: 650, me: 17.29, tdn: 4.51, cp: 428, ca: 26, p: 19 },
  { bw: 700, me: 18.28, tdn: 4.76, cp: 449, ca: 28, p: 20 },
  { bw: 750, me: 19.25, tdn: 5.02, cp: 468, ca: 30, p: 21 },
  { bw: 800, me: 20.2, tdn: 5.26, cp: 486, ca: 32, p: 23 },
] as const;

const NRC_DRY_PREG_ROWS = [
  { bw: 400, me: 15.26, tdn: 4.15, cp: 875, ca: 26, p: 16 },
  { bw: 450, me: 16.66, tdn: 4.53, cp: 928, ca: 30, p: 18 },
  { bw: 500, me: 18.04, tdn: 4.9, cp: 978, ca: 33, p: 20 },
  { bw: 550, me: 19.37, tdn: 5.27, cp: 1027, ca: 36, p: 22 },
  { bw: 600, me: 20.68, tdn: 5.62, cp: 1074, ca: 39, p: 24 },
  { bw: 650, me: 21.96, tdn: 5.97, cp: 1120, ca: 43, p: 26 },
  { bw: 700, me: 23.21, tdn: 6.31, cp: 1165, ca: 46, p: 28 },
  { bw: 750, me: 24.44, tdn: 6.65, cp: 1209, ca: 49, p: 30 },
  { bw: 800, me: 25.66, tdn: 6.98, cp: 1254, ca: 53, p: 32 },
] as const;

const NRC_MILK_PER_KG = [
  { fat: 3.0, me: 1.07, tdn: 0.28, cp: 78, ca: 2.73, p: 1.68 },
  { fat: 3.5, me: 1.15, tdn: 0.301, cp: 84, ca: 2.97, p: 1.83 },
  { fat: 4.0, me: 1.24, tdn: 0.322, cp: 90, ca: 3.21, p: 1.98 },
  { fat: 4.5, me: 1.32, tdn: 0.343, cp: 96, ca: 3.45, p: 2.13 },
  { fat: 5.0, me: 1.4, tdn: 0.364, cp: 101, ca: 3.69, p: 2.28 },
  { fat: 5.5, me: 1.48, tdn: 0.385, cp: 107, ca: 3.93, p: 2.43 },
] as const;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function roundTo(v: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(v * factor) / factor;
}

function resolveConsistentCaPIdealTargets(
  caMin: number,
  caMax: number,
  pMin: number,
  pMax: number,
  caOffset: number,
  pOffset: number,
  ratioMin = 1.2,
  ratioMax = 2.5,
): { readonly caIdeal: number; readonly pIdeal: number } {
  let pIdeal = roundTo(Math.min(pMax, pMin + pOffset), 2);
  // Beri sedikit ruang aman di atas ratioMin agar Mode 1 Angka (toleransi ±2,5%) tidak terpaksa melanggar target Ca.
  const minCaForRatio = Math.ceil(pIdeal * (ratioMin + 0.05) * 100) / 100;
  const caIdeal = roundTo(Math.min(caMax, Math.max(caMin + caOffset, minCaForRatio)), 2);

  if (pIdeal > 0 && caIdeal / pIdeal > ratioMax) {
    const minPForRatio = Math.ceil((caIdeal / ratioMax) * 100) / 100;
    pIdeal = roundTo(Math.min(pMax, Math.max(pMin, minPForRatio)), 2);
  }
  return { caIdeal, pIdeal };
}

function formatClampedFormula(
  baseFormula: string,
  rawPct: number,
  clampedPct: number,
  unitLabel: string,
  clampContext?: string,
): string {
  const rawRounded = roundTo(rawPct, 2);
  if (Math.abs(clampedPct - rawRounded) < 0.01) {
    return baseFormula;
  }
  const boundKind = clampedPct > rawPct ? "floor" : "cap";
  return `${baseFormula} = ${rawRounded}% → ${boundKind} ${clampedPct}% ${unitLabel}${clampContext ? ` (${clampContext})` : ""}`;
}

function formatClampedSourcePct(rawPct: number, clampedPct: number, unitLabel: string): string {
  const rawRounded = roundTo(rawPct, 2);
  if (Math.abs(clampedPct - rawRounded) < 0.01) {
    return `${clampedPct}% ${unitLabel}`;
  }
  const boundKind = clampedPct > rawPct ? "floor" : "cap";
  return `${rawRounded}% → ${boundKind} ${clampedPct}% ${unitLabel}`;
}

/**
 * Interpolasi linear 1D di dalam rentang tabel BB [minBw, maxBw], dan ekstrapolasi alometrik
 * berbasis bobot badan metabolik (`BW^0.75`, atau linear `BW` untuk kunci mineral NRC tertentu)
 * di luar rentang agar konsentrasi nutrien & DMI tetap stabil dan monoton pada BB ekstrem.
 */
function interpolateByBwAllometric<
  NK extends string,
  T extends Readonly<Record<"bw" | NK, number>>,
>(
  rows: readonly T[],
  bwKg: number,
  numericKeys: readonly NK[],
  linearBwKeys: ReadonlySet<string> = new Set(),
): { readonly values: Record<string, number>; readonly extrapolated: boolean } {
  const sorted = [...rows].sort((a, b) => a.bw - b.bw);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;

  if (bwKg >= first.bw && bwKg <= last.bw) {
    return interpolatePiecewise1D(sorted, "bw", bwKg, numericKeys);
  }

  const ref = bwKg < first.bw ? first : last;
  const metabScale = (bwKg / ref.bw) ** 0.75;
  const linearScale = bwKg / ref.bw;
  const out: Record<string, number> = {};
  for (const k of numericKeys) {
    const scale = linearBwKeys.has(k) ? linearScale : metabScale;
    out[k] = Math.max(0.01, ref[k] * scale);
  }
  return { values: out, extrapolated: true };
}

function interpolatePiecewise1D<
  XK extends string,
  NK extends string,
  T extends Readonly<Record<XK | NK, number>>,
>(
  rows: readonly T[],
  xKey: XK,
  targetX: number,
  numericKeys: readonly NK[],
): { readonly values: Record<string, number>; readonly extrapolated: boolean } {
  const sorted = [...rows].sort((a, b) => a[xKey] - b[xKey]);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const minX = first[xKey];
  const maxX = last[xKey];

  if (sorted.length === 1) {
    const out: Record<string, number> = {};
    for (const k of numericKeys) out[k] = first[k];
    return { values: out, extrapolated: targetX !== minX };
  }

  let r0: T;
  let r1: T;
  let extrapolated = false;

  if (targetX < minX) {
    r0 = sorted[0]!;
    r1 = sorted[1]!;
    extrapolated = true;
  } else if (targetX > maxX) {
    r0 = sorted[sorted.length - 2]!;
    r1 = sorted[sorted.length - 1]!;
    extrapolated = true;
  } else {
    let idx = 0;
    for (let i = 0; i < sorted.length - 1; i++) {
      const xi = sorted[i]![xKey];
      const xNext = sorted[i + 1]![xKey];
      if (targetX >= xi && targetX <= xNext) {
        idx = i;
        break;
      }
    }
    r0 = sorted[idx]!;
    r1 = sorted[idx + 1]!;
  }

  const x0 = r0[xKey];
  const x1 = r1[xKey];
  const t = x1 === x0 ? 0 : (targetX - x0) / (x1 - x0);
  const out: Record<string, number> = {};
  for (const k of numericKeys) {
    const y0 = r0[k];
    const y1 = r1[k];
    out[k] = Math.max(0.01, y0 + (y1 - y0) * t);
  }
  return { values: out, extrapolated };
}

function interpolateBeefGrowthSlice(
  rows: readonly DailyNeedsRow[],
  adgKg: number,
): { readonly values: Record<string, number>; readonly extrapolated: boolean } {
  const keys = ["dmi", "me", "tdn", "cp", "ca", "p"] as const;
  const sorted = [...rows].sort((a, b) => a.gain - b.gain);
  const last = sorted[sorted.length - 1]!;

  if (adgKg <= last.gain) {
    return interpolatePiecewise1D(sorted, "gain", adgKg, keys);
  }

  // Ekstrapolasi di atas ADG maksimum tabel memakai gradien fisiologis stabil pada rentang [0.5, 1.0] kg/hr
  // agar anomali pembulatan ujung (mis. penurunan DMI & separuh gradien ME pada BB 400 ADG 1.2) tidak membalik CP%/Ca:P.
  const prev = sorted[sorted.length - 2] ?? last;
  const r05 = sorted.find((r) => r.gain === 0.5) ?? sorted[0]!;
  const r10 = sorted.find((r) => r.gain === 1.0) ?? last;
  const baseSpan = Math.max(0.1, r10.gain - r05.gain);
  const lastSpan = Math.max(0.1, last.gain - prev.gain);
  const delta = adgKg - last.gain;

  const meSlope = Math.max(0, (r10.me - r05.me) / baseSpan);
  const tdnSlope = Math.max(0, (r10.tdn - r05.tdn) / baseSpan);
  const cpSlope = Math.max(0, (r10.cp - r05.cp) / baseSpan, (last.cp - prev.cp) / lastSpan);
  const pSlope = Math.max(0, (r10.p - r05.p) / baseSpan);
  const caSlope = Math.max(pSlope, (r10.ca - r05.ca) / baseSpan, (last.ca - prev.ca) / lastSpan);

  const nextP = Math.max(0.1, last.p + delta * pSlope);
  const nextCa = Math.max(nextP, last.ca + delta * caSlope);

  return {
    values: {
      // Pada ADG sangat tinggi di atas tabel, DMI tidak boleh menyusut mundur
      dmi: Math.max(1.5, last.dmi),
      me: Math.max(0.1, last.me + delta * meSlope),
      tdn: Math.max(0.1, last.tdn + delta * tdnSlope),
      cp: Math.max(0.1, last.cp + delta * cpSlope),
      ca: nextCa,
      p: nextP,
    },
    extrapolated: true,
  };
}

function interpolateBeefGrowth(
  bwKg: number,
  adgKg: number,
): { readonly row: DailyNeedsRow; readonly extrapolated: boolean } {
  const bwLevels = [150, 200, 250, 300, 350, 400, 450] as const;
  const minBw = bwLevels[0];
  const maxBw = bwLevels[bwLevels.length - 1]!;

  // Di luar rentang bobot Kearl Table 14 [150, 450] kg, skalakan alometrik memakai BW^0.75 dari batas terdekat
  // sehingga sapi berat (500-900 kg) maupun pedet (<150 kg) tetap monoton pada CP%, TDN%, DMI, dan Ca >= P.
  if (bwKg < minBw || bwKg > maxBw) {
    const boundaryBw = bwKg < minBw ? minBw : maxBw;
    const boundaryRows = KEARL_BEEF_GROWTH_ROWS.filter((r) => r.bw === boundaryBw);
    const res = interpolateBeefGrowthSlice(boundaryRows, adgKg);
    const scale = (bwKg / boundaryBw) ** 0.75;
    const pVal = Math.max(0.1, res.values["p"]! * scale);
    const caVal = Math.max(pVal, res.values["ca"]! * scale);
    return {
      row: {
        bw: bwKg,
        gain: adgKg,
        dmi: Math.max(1.5, res.values["dmi"]! * scale),
        me: Math.max(0.1, res.values["me"]! * scale),
        tdn: Math.max(0.1, res.values["tdn"]! * scale),
        cp: Math.max(0.1, res.values["cp"]! * scale),
        ca: caVal,
        p: pVal,
      },
      extrapolated: true,
    };
  }

  let b0: number = bwLevels[0];
  let b1: number = bwLevels[1];
  for (let i = 0; i < bwLevels.length - 1; i++) {
    const w0 = bwLevels[i]!;
    const w1 = bwLevels[i + 1]!;
    if (bwKg >= w0 && bwKg <= w1) {
      if (bwKg === w0) {
        b0 = w0;
        b1 = w0;
      } else if (bwKg === w1) {
        b0 = w1;
        b1 = w1;
      } else {
        b0 = w0;
        b1 = w1;
      }
      break;
    }
  }

  const rows0 = KEARL_BEEF_GROWTH_ROWS.filter((r) => r.bw === b0);
  const res0 = interpolateBeefGrowthSlice(rows0, adgKg);
  if (b0 === b1) {
    return {
      row: {
        bw: bwKg,
        gain: adgKg,
        dmi: Math.max(1.5, res0.values["dmi"]!),
        me: Math.max(0.1, res0.values["me"]!),
        tdn: Math.max(0.1, res0.values["tdn"]!),
        cp: Math.max(0.1, res0.values["cp"]!),
        ca: Math.max(0.1, res0.values["ca"]!),
        p: Math.max(0.1, res0.values["p"]!),
      },
      extrapolated: res0.extrapolated,
    };
  }

  const rows1 = KEARL_BEEF_GROWTH_ROWS.filter((r) => r.bw === b1);
  const res1 = interpolateBeefGrowthSlice(rows1, adgKg);

  const tbw = (bwKg - b0) / (b1 - b0);
  const lerp = (k: "dmi" | "me" | "tdn" | "cp" | "ca" | "p") =>
    Math.max(0.1, res0.values[k]! + (res1.values[k]! - res0.values[k]!) * tbw);

  const pVal = lerp("p");
  const caVal = res0.extrapolated || res1.extrapolated ? Math.max(pVal, lerp("ca")) : lerp("ca");

  return {
    row: {
      bw: bwKg,
      gain: adgKg,
      dmi: Math.max(1.5, lerp("dmi")),
      me: lerp("me"),
      tdn: lerp("tdn"),
      cp: lerp("cp"),
      ca: caVal,
      p: pVal,
    },
    extrapolated: res0.extrapolated || res1.extrapolated,
  };
}

/**
 * Menghitung kebutuhan sapi potong secara dinamis dari Bobot Badan & Target PBBH
 * memakai interpolasi + ekstrapolasi aman pada Kearl (1982) Table 14.
 */
export function computeDynamicBeefRequirement(
  input: DynamicBeefInput,
): DynamicCattleRequirementResult {
  const bwKg = clamp(Number.isFinite(input.bodyWeightKg) ? input.bodyWeightKg : 300, 80, 900);
  const adgKg = clamp(Number.isFinite(input.adgKgPerDay) ? input.adgKgPerDay : 0.8, 0, 1.5);
  const state: BeefPhysiologicalState = input.physiologicalState ?? "growth";

  let row: DailyNeedsRow;
  let isExtrapolated: boolean;
  let phaseLabel: string;
  let phaseLabelEn: string;

  if (state === "growth") {
    const res = interpolateBeefGrowth(bwKg, adgKg);
    row = res.row;
    isExtrapolated = res.extrapolated;
    phaseLabel = `Pertumbuhan/Penggemukan · BB ${roundTo(bwKg, 0)} kg · PBBH ${roundTo(adgKg, 2)} kg/hr`;
    phaseLabelEn = `Growing/Finishing · BW ${roundTo(bwKg, 0)} kg · ADG ${roundTo(adgKg, 2)} kg/d`;
  } else {
    const tableMap: Record<Exclude<BeefPhysiologicalState, "growth">, readonly DailyNeedsRow[]> = {
      gestation_heifer: KEARL_GESTATION_HEIFER_ROWS,
      gestation_cow: KEARL_GESTATION_COW_ROWS,
      work_moderate: KEARL_WORK_MODERATE_ROWS,
      work_heavy: KEARL_WORK_HEAVY_ROWS,
    };
    const res = interpolateByBwAllometric(tableMap[state], bwKg, [
      "dmi",
      "me",
      "tdn",
      "cp",
      "ca",
      "p",
    ] as const);
    row = {
      bw: bwKg,
      gain: state === "gestation_heifer" ? 0.6 : state === "gestation_cow" ? 0.4 : 0,
      dmi: Math.max(1.5, res.values["dmi"]!),
      me: res.values["me"]!,
      tdn: res.values["tdn"]!,
      cp: res.values["cp"]!,
      ca: res.values["ca"]!,
      p: res.values["p"]!,
    };
    isExtrapolated = res.extrapolated;
    phaseLabel =
      state === "gestation_heifer"
        ? `Sapi Dara Bunting 3 Bln Terakhir · BB ${roundTo(bwKg, 0)} kg`
        : state === "gestation_cow"
          ? `Induk Sapi Bunting 3 Bln Terakhir · BB ${roundTo(bwKg, 0)} kg`
          : state === "work_moderate"
            ? `Sapi Kerja Sedang (4 jam/hr) · BB ${roundTo(bwKg, 0)} kg`
            : `Sapi Kerja Berat (8 jam/hr) · BB ${roundTo(bwKg, 0)} kg`;
    phaseLabelEn = `${state.replace(/_/g, " ")} · BW ${roundTo(bwKg, 0)} kg`;
  }

  const dmiKg = roundTo(row.dmi, 2);
  const rawCpPct = (row.cp / (dmiKg * 1000)) * 100;
  const rawTdnPct = (row.tdn / dmiKg) * 100;
  const rawCaPct = (row.ca / (dmiKg * 1000)) * 100;
  const rawPPct = (row.p / (dmiKg * 1000)) * 100;
  const cpPct = roundTo(clamp(rawCpPct, 6.0, 22.0), 2);
  const tdnPct = roundTo(clamp(rawTdnPct, 44.0, 82.0), 2);
  const caPct = roundTo(clamp(rawCaPct, 0.14, 1.2), 2);
  const pPct = roundTo(clamp(rawPPct, 0.14, 0.8), 2);
  const caMaxPct = roundTo(Math.max(caPct * 2.2, 0.85), 2);
  const pMaxPct = roundTo(Math.max(pPct * 2.0, 0.6), 2);
  const { caIdeal: caIdealPct, pIdeal: pIdealPct } = resolveConsistentCaPIdealTargets(
    caPct,
    caMaxPct,
    pPct,
    pMaxPct,
    0.05,
    0.04,
    1.2,
    2.5,
  );

  // LK (ee) & SK (cf) pada basis BK sesuai kepadatan energi TDN Kearl (1982):
  // - LK (ee): maks 6.5% BK (SNI 3148-2:2017 & NRC 2016 batas aman lemak rumen <=6-7% BK)
  // - SK (cf): batas serat rumen proporsional terhadap TDN (Hartadi 1980 Table 7 & NRC 2016 / SNI 3148-2)
  const energyDensityRatio = clamp((tdnPct - 48) / (72 - 48), 0, 1);
  const eeMinPct = 1.5;
  const eeMaxPct = 6.5;
  const eeIdealPct = roundTo(2.5 + 1.0 * energyDensityRatio, 2);
  const cfMinPct = roundTo(17.0 - 4.0 * energyDensityRatio, 2);
  const cfMaxPct = roundTo(31.0 - 7.0 * energyDensityRatio, 2);
  const cfIdealPct = roundTo(24.0 - 6.0 * energyDensityRatio, 2);

  const modeTag = isExtrapolated ? "Ekstrapolasi Kearl 1982" : "Interpolasi Kearl 1982";

  return {
    dmiKg,
    isExtrapolated,
    sourceLabel: `${modeTag} (Table 14) · DMI ≈ ${dmiKg} kg BK/hr`,
    requirement: {
      id: "dynamic-beef",
      name: `Sapi Potong ${roundTo(bwKg, 0)} kg${state === "growth" ? ` · PBBH ${roundTo(adgKg, 2)} kg` : ""} (${modeTag})`,
      nameEn: `Beef Cattle ${roundTo(bwKg, 0)} kg (${isExtrapolated ? "Extrapolated" : "Interpolated"} Kearl 1982)`,
      species: "cattle_beef",
      phase: phaseLabel,
      basis: "dry_matter",
      constraints: [
        { nutrientId: "cp", min: cpPct, idealTarget: roundTo(cpPct + 0.5, 2), enabled: true },
        { nutrientId: "tdn", min: tdnPct, idealTarget: roundTo(tdnPct + 2.0, 2), enabled: true },
        {
          nutrientId: "ee",
          min: eeMinPct,
          max: eeMaxPct,
          idealTarget: eeIdealPct,
          enabled: true,
        },
        {
          nutrientId: "cf",
          min: cfMinPct,
          max: cfMaxPct,
          idealTarget: cfIdealPct,
          enabled: true,
        },
        {
          nutrientId: "ca",
          min: caPct,
          max: caMaxPct,
          idealTarget: caIdealPct,
          enabled: true,
        },
        {
          nutrientId: "p",
          min: pPct,
          max: pMaxPct,
          idealTarget: pIdealPct,
          enabled: true,
        },
      ],
      ratios: [
        {
          id: "ca-p",
          label: "Kalsium : Fosfor (Ca:P)",
          numerator: "ca",
          denominator: "p",
          min: 1.2,
          max: 2.5,
        },
      ],
      source: `${modeTag} Table 14 (${phaseLabelEn}) - DMI ${dmiKg} kg BK; ME ${roundTo(row.me, 2)} Mcal; TDN ${roundTo(row.tdn, 2)} kg (${formatClampedSourcePct(rawTdnPct, tdnPct, "BK")}); PK ${roundTo(row.cp, 0)} g (${formatClampedSourcePct(rawCpPct, cpPct, "BK")}); Ca ${roundTo(row.ca, 0)} g (${formatClampedSourcePct(rawCaPct, caPct, "BK")}); P ${roundTo(row.p, 0)} g (${formatClampedSourcePct(rawPPct, pPct, "BK")}); LK ${eeMinPct}-${eeMaxPct}% BK (SNI 3148-2:2017 / NRC 2016); SK ${cfMinPct}-${cfMaxPct}% BK (Hartadi 1980 T7 / SNI 3148-2:2017)`,
      dynamicCalculation: {
        standardName: "Kearl (1982) Table 14",
        method: isExtrapolated ? "extrapolated" : "interpolated",
        inputsSummaryId: phaseLabel,
        inputsSummaryEn: phaseLabelEn,
        dmiKg,
        steps: [
          {
            nutrientId: "dmi",
            labelId: "Konsumsi Bahan Kering (DMI)",
            labelEn: "Dry Matter Intake (DMI)",
            dailyAmountLabel: `${dmiKg} kg BK/hr`,
            formulaText:
              state === "growth"
                ? `Tabel Kearl (BB ${roundTo(bwKg, 0)} kg, PBBH ${roundTo(adgKg, 2)} kg/hr)`
                : `Tabel Kearl (${phaseLabel})`,
            resultLabel: `${dmiKg} kg/hr`,
          },
          {
            nutrientId: "cp",
            labelId: "Protein Kasar (PK)",
            labelEn: "Crude Protein (CP)",
            dailyAmountLabel: `${roundTo(row.cp, 1)} g/hr`,
            formulaText: formatClampedFormula(
              `(${roundTo(row.cp, 1)} g ÷ (${dmiKg} kg × 1000)) × 100%`,
              rawCpPct,
              cpPct,
              "BK",
            ),
            resultLabel: `Min ${cpPct}% BK`,
          },
          {
            nutrientId: "tdn",
            labelId: "Energi TDN",
            labelEn: "TDN Energy",
            dailyAmountLabel: `${roundTo(row.tdn, 2)} kg/hr`,
            formulaText: formatClampedFormula(
              `(${roundTo(row.tdn, 2)} kg ÷ ${dmiKg} kg) × 100%`,
              rawTdnPct,
              tdnPct,
              "BK",
            ),
            resultLabel: `Min ${tdnPct}% BK`,
          },
          {
            nutrientId: "cf",
            labelId: "Serat Kasar (SK)",
            labelEn: "Crude Fiber (CF)",
            dailyAmountLabel: `TDN ${tdnPct}%`,
            formulaText: `r = (${tdnPct}-48)/24; Min = 17 - 4r; Max = 31 - 7r`,
            resultLabel: `${cfMinPct}-${cfMaxPct}% BK`,
          },
          {
            nutrientId: "ee",
            labelId: "Lemak Kasar (LK)",
            labelEn: "Ether Extract (EE)",
            dailyAmountLabel: "Batas Rumen",
            formulaText: "Ambang aman fermentasi rumen SNI 3148-2 / NRC",
            resultLabel: `${eeMinPct}-${eeMaxPct}% BK`,
          },
          {
            nutrientId: "ca",
            labelId: "Kalsium (Ca)",
            labelEn: "Calcium (Ca)",
            dailyAmountLabel: `${roundTo(row.ca, 1)} g/hr`,
            formulaText: formatClampedFormula(
              `(${roundTo(row.ca, 1)} g ÷ (${dmiKg} kg × 1000)) × 100%`,
              rawCaPct,
              caPct,
              "BK",
            ),
            resultLabel: `Min ${caPct}% BK`,
          },
          {
            nutrientId: "p",
            labelId: "Fosfor (P)",
            labelEn: "Phosphorus (P)",
            dailyAmountLabel: `${roundTo(row.p, 1)} g/hr`,
            formulaText: formatClampedFormula(
              `(${roundTo(row.p, 1)} g ÷ (${dmiKg} kg × 1000)) × 100%`,
              rawPPct,
              pPct,
              "BK",
            ),
            resultLabel: `Min ${pPct}% BK`,
          },
        ],
      },
    },
  };
}

function estimateDairyDmiPctBwWithExtrapolation(
  bwKg: number,
  fcm4PctKg: number,
): { readonly pctBw: number; readonly extrapolated: boolean } {
  // Collect valid points per NRC 1988 Table 6-1 BW column
  const colEstimates = NRC_DMI_WEIGHTS.map((_, colIdx) => {
    const validRows: Array<{ readonly fcm: number; readonly pct: number }> = [];
    for (let r = 0; r < NRC_DMI_FCMS.length; r++) {
      const val = NRC_DMI_GRID[r]?.[colIdx];
      if (val !== null && val !== undefined) {
        validRows.push({ fcm: NRC_DMI_FCMS[r]!, pct: val });
      }
    }
    return interpolatePiecewise1D(validRows, "fcm", fcm4PctKg, ["pct"]);
  });

  const colPoints = NRC_DMI_WEIGHTS.map((bw, idx) => ({
    bw,
    pct: colEstimates[idx]!.values["pct"]!,
  }));
  const bwRes = interpolatePiecewise1D(colPoints, "bw", bwKg, ["pct"]);

  let c0 = 0;
  let c1 = 0;
  const minW = NRC_DMI_WEIGHTS[0];
  const maxW = NRC_DMI_WEIGHTS[NRC_DMI_WEIGHTS.length - 1]!;
  if (bwKg < minW) {
    c0 = 0;
    c1 = 1;
  } else if (bwKg === minW) {
    c0 = 0;
    c1 = 0;
  } else if (bwKg > maxW) {
    c0 = NRC_DMI_WEIGHTS.length - 2;
    c1 = NRC_DMI_WEIGHTS.length - 1;
  } else if (bwKg === maxW) {
    c0 = NRC_DMI_WEIGHTS.length - 1;
    c1 = NRC_DMI_WEIGHTS.length - 1;
  } else {
    for (let i = 0; i < NRC_DMI_WEIGHTS.length - 1; i++) {
      const w0 = NRC_DMI_WEIGHTS[i]!;
      const w1 = NRC_DMI_WEIGHTS[i + 1]!;
      if (bwKg >= w0 && bwKg <= w1) {
        if (bwKg === w0) {
          c0 = i;
          c1 = i;
        } else if (bwKg === w1) {
          c0 = i + 1;
          c1 = i + 1;
        } else {
          c0 = i;
          c1 = i + 1;
        }
        break;
      }
    }
  }
  const fcmExtrapolated = colEstimates[c0]!.extrapolated || colEstimates[c1]!.extrapolated;
  return {
    pctBw: clamp(bwRes.values["pct"]!, 1.8, 5.5),
    extrapolated: bwRes.extrapolated || fcmExtrapolated,
  };
}

/**
 * Menghitung kebutuhan sapi perah secara dinamis dari Bobot Badan, Target Produksi Susu (L/hr),
 * dan Lemak Susu (%), menghitung FCM 4% & estimasi DMI BK otomatis (Kearl 1982 default / NRC 1988).
 */
export function computeDynamicDairyRequirement(
  input: DynamicDairyInput,
): DynamicCattleRequirementResult {
  const bwKg = clamp(Number.isFinite(input.bodyWeightKg) ? input.bodyWeightKg : 450, 200, 900);
  const isDryPregnant = input.isDryPregnant === true;
  const milkKg = isDryPregnant
    ? 0
    : clamp(Number.isFinite(input.milkKgPerDay) ? input.milkKgPerDay : 15, 0, 65);
  const fatPct = clamp(Number.isFinite(input.fatPct) ? input.fatPct : 3.8, 2.5, 6.0);
  const standard: DairyStandard = input.standard ?? "kearl_1982";

  const fcm4PctKg = roundTo(computeFatCorrectedMilk4Pct(milkKg, fatPct), 2);
  let dmiKg: number;
  let totalMe: number;
  let totalTdn: number;
  let totalCp: number;
  let totalCa: number;
  let totalP: number;
  let isExtrapolated: boolean;

  const nrcLinearMinerals = new Set<string>(["ca", "p"]);

  if (isDryPregnant) {
    const dryRes = interpolateByBwAllometric(
      NRC_DRY_PREG_ROWS,
      bwKg,
      ["me", "tdn", "cp", "ca", "p"] as const,
      nrcLinearMinerals,
    );
    // NRC (1988) Table 6-3 & Table 6-5 dry pregnant cow intake (~1.56-1.85% BW, scaling by BW^0.75 for ~56% TDN, 0.39% Ca, 0.24% P)
    dmiKg = roundTo(clamp(0.0828 * bwKg ** 0.75, 4.0, 15.0), 2);
    totalMe = dryRes.values["me"]!;
    totalTdn = dryRes.values["tdn"]!;
    totalCp = dryRes.values["cp"]!;
    totalCa = dryRes.values["ca"]!;
    totalP = dryRes.values["p"]!;
    isExtrapolated = dryRes.extrapolated;
  } else if (standard === "kearl_1982") {
    // Derive Kearl maintenance cleanly by subtracting the 5 kg 4% FCM baseline embedded in Table 14 First 12 Weeks
    const lactBase = interpolateByBwAllometric(KEARL_LACT_12WK_ROWS, bwKg, [
      "dmi",
      "me",
      "tdn",
      "cp",
      "ca",
      "p",
    ] as const);
    const maintMe = Math.max(4, lactBase.values["me"]! - 5 * 1.14);
    const maintTdn = Math.max(1.2, lactBase.values["tdn"]! - 5 * 0.31);
    const maintCp = Math.max(180, lactBase.values["cp"]! - 5 * 79);
    const maintP = Math.max(7, lactBase.values["p"]! - 5 * 2.0);
    // Jaga Ca hidup pokok >= 1.2 * P agar tidak terjadi inversi Ca < P pada produksi rendah (< 5 kg/hr)
    const maintCa = Math.max(7, lactBase.values["ca"]! - 5 * 2.7, roundTo(maintP * 1.2, 2));

    const perKgMilk = interpolatePiecewise1D(KEARL_MILK_PER_KG, "fat", fatPct, [
      "me",
      "tdn",
      "cp",
      "ca",
      "p",
    ] as const);

    // Anchor DMI directly on Kearl Table 14 base DMI (5 kg 4% FCM) + 0.34 kg/kg FCM so base rows match exactly
    // and TDN% stays strictly monotonic with milk yield (no 30L->40L dip) while respecting 5.5% BW physiological ceiling.
    const kearlTropicalDmi = lactBase.values["dmi"]! + 0.34 * (fcm4PctKg - 5);
    const dmiEst = estimateDairyDmiPctBwWithExtrapolation(bwKg, Math.max(10, fcm4PctKg));
    const maxPhysioDmi = Math.max(3.5, Math.min(34, (bwKg * 5.5) / 100));
    dmiKg = roundTo(clamp(kearlTropicalDmi, 3.5, maxPhysioDmi), 2);
    totalMe = maintMe + milkKg * perKgMilk.values["me"]!;
    totalTdn = maintTdn + milkKg * perKgMilk.values["tdn"]!;
    totalCp = maintCp + milkKg * perKgMilk.values["cp"]!;
    totalCa = maintCa + milkKg * perKgMilk.values["ca"]!;
    totalP = maintP + milkKg * perKgMilk.values["p"]!;
    isExtrapolated =
      lactBase.extrapolated ||
      fcm4PctKg < 5 ||
      fcm4PctKg > 45 ||
      (fcm4PctKg >= 10 && dmiEst.extrapolated);
  } else {
    const maint = interpolateByBwAllometric(
      NRC_MAINT_ROWS,
      bwKg,
      ["me", "tdn", "cp", "ca", "p"] as const,
      nrcLinearMinerals,
    );
    const perKgMilk = interpolatePiecewise1D(NRC_MILK_PER_KG, "fat", fatPct, [
      "me",
      "tdn",
      "cp",
      "ca",
      "p",
    ] as const);
    const dmiEst = estimateDairyDmiPctBwWithExtrapolation(bwKg, fcm4PctKg);
    dmiKg = roundTo(clamp((bwKg * dmiEst.pctBw) / 100, 4.0, 35.0), 2);
    totalMe = maint.values["me"]! + milkKg * perKgMilk.values["me"]!;
    totalTdn = maint.values["tdn"]! + milkKg * perKgMilk.values["tdn"]!;
    totalCp = maint.values["cp"]! + milkKg * perKgMilk.values["cp"]!;
    totalCa = maint.values["ca"]! + milkKg * perKgMilk.values["ca"]!;
    totalP = maint.values["p"]! + milkKg * perKgMilk.values["p"]!;
    isExtrapolated = maint.extrapolated || dmiEst.extrapolated || perKgMilk.extrapolated;
  }

  const rawCpPct = (totalCp / (dmiKg * 1000)) * 100;
  const rawTdnPct = (totalTdn / dmiKg) * 100;
  const rawCaPct = (totalCa / (dmiKg * 1000)) * 100;
  const rawPPct = (totalP / (dmiKg * 1000)) * 100;
  // NRC (1988) Table 6-5 menetapkan lantai PK 12.0% BK untuk sapi perah kering bunting
  const cpFloor = isDryPregnant ? 12.0 : 8.0;
  const cpPct = roundTo(clamp(rawCpPct, cpFloor, 21.0), 2);
  const tdnPct = roundTo(clamp(rawTdnPct, 52.0, 80.0), 2);
  const caPct = roundTo(clamp(rawCaPct, 0.25, 1.3), 2);
  const pPct = roundTo(clamp(rawPPct, 0.2, 0.8), 2);
  const caMaxPct = roundTo(Math.max(caPct * 2.2, 1.0), 2);
  const pMaxPct = roundTo(Math.max(pPct * 2.0, 0.7), 2);
  const { caIdeal: caIdealPct, pIdeal: pIdealPct } = resolveConsistentCaPIdealTargets(
    caPct,
    caMaxPct,
    pPct,
    pMaxPct,
    0.06,
    0.04,
    1.2,
    2.5,
  );

  // LK (ee) & SK (cf) pada basis BK sesuai fase laktasi/kering & TDN (SNI 3148-1:2017, NRC 1988, Hartadi 1980 T7)
  const dairyEnergyRatio = clamp((tdnPct - 54) / (74 - 54), 0, 1);
  const eeMinPct = isDryPregnant ? 1.5 : 2.0;
  const eeMaxPct = 6.5;
  const eeIdealPct = isDryPregnant ? 2.5 : roundTo(2.8 + 1.0 * dairyEnergyRatio, 2);
  const cfMinPct = isDryPregnant ? 18.0 : roundTo(17.0 - 3.5 * dairyEnergyRatio, 2);
  const cfMaxPct = isDryPregnant ? 31.0 : roundTo(29.0 - 5.0 * dairyEnergyRatio, 2);
  const cfIdealPct = isDryPregnant ? 24.0 : roundTo(22.5 - 4.5 * dairyEnergyRatio, 2);

  // Saat kering bunting, perhitungan selalu merujuk NRC (1988) Table 6-3/6-5 sehingga label wajib NRC 1988
  const stdLabel = isDryPregnant
    ? "NRC 1988"
    : standard === "kearl_1982"
      ? "Kearl 1982"
      : "NRC 1988";
  const calcTag = isExtrapolated ? `Ekstrapolasi ${stdLabel}` : `Interpolasi ${stdLabel}`;
  const phaseStr = isDryPregnant
    ? `Kering Bunting · BB ${roundTo(bwKg, 0)} kg`
    : `Laktasi ${roundTo(milkKg, 1)} kg · Lemak ${roundTo(fatPct, 1)}% (FCM 4%: ${fcm4PctKg} kg) · BB ${roundTo(bwKg, 0)} kg`;
  const phaseStrEn = isDryPregnant
    ? `Dry Pregnant · BW ${roundTo(bwKg, 0)} kg`
    : `Lactation ${roundTo(milkKg, 1)} kg · Fat ${roundTo(fatPct, 1)}% (4% FCM: ${fcm4PctKg} kg) · BW ${roundTo(bwKg, 0)} kg`;

  return {
    dmiKg,
    fcm4PctKg,
    isExtrapolated,
    sourceLabel: isDryPregnant
      ? `${calcTag} (Dry Pregnant) · DMI ≈ ${dmiKg} kg BK/hr`
      : `${calcTag} · FCM 4% ${fcm4PctKg} kg/hr · DMI ≈ ${dmiKg} kg BK/hr`,
    requirement: {
      id: "dynamic-dairy",
      name: isDryPregnant
        ? `Sapi Perah Kering Bunting ${roundTo(bwKg, 0)} kg (NRC (1988) Dry Pregnant)`
        : `Sapi Perah ${roundTo(bwKg, 0)} kg · ${roundTo(milkKg, 0)} kg (${roundTo(fatPct, 1)}% Lemak · ${stdLabel})`,
      nameEn: isDryPregnant
        ? `Dry Pregnant Cow ${roundTo(bwKg, 0)} kg (NRC (1988) Dry Pregnant)`
        : `Dairy Cow ${roundTo(bwKg, 0)} kg · ${roundTo(milkKg, 0)} kg (${roundTo(fatPct, 1)}% Fat · ${stdLabel})`,
      species: "cattle_dairy",
      phase: phaseStr,
      basis: "dry_matter",
      constraints: [
        { nutrientId: "cp", min: cpPct, idealTarget: roundTo(cpPct + 0.6, 2), enabled: true },
        { nutrientId: "tdn", min: tdnPct, idealTarget: roundTo(tdnPct + 2.0, 2), enabled: true },
        {
          nutrientId: "ee",
          min: eeMinPct,
          max: eeMaxPct,
          idealTarget: eeIdealPct,
          enabled: true,
        },
        {
          nutrientId: "cf",
          min: cfMinPct,
          max: cfMaxPct,
          idealTarget: cfIdealPct,
          enabled: true,
        },
        {
          nutrientId: "ca",
          min: caPct,
          max: caMaxPct,
          idealTarget: caIdealPct,
          enabled: true,
        },
        {
          nutrientId: "p",
          min: pPct,
          max: pMaxPct,
          idealTarget: pIdealPct,
          enabled: true,
        },
      ],
      ratios: [
        {
          id: "ca-p",
          label: "Kalsium : Fosfor (Ca:P)",
          numerator: "ca",
          denominator: "p",
          min: 1.2,
          max: 2.5,
        },
      ],
      source: `${isDryPregnant ? `${calcTag} (NRC (1988) Dry Pregnant Table 6-3/6-5)` : calcTag} - ${phaseStr}; DMI ${dmiKg} kg BK; ME ${roundTo(totalMe, 2)} Mcal; TDN ${roundTo(totalTdn, 2)} kg (${formatClampedSourcePct(rawTdnPct, tdnPct, "BK")}); PK ${roundTo(totalCp, 0)} g (${formatClampedSourcePct(rawCpPct, cpPct, "BK")}); Ca ${roundTo(totalCa, 0)} g (${formatClampedSourcePct(rawCaPct, caPct, "BK")}); P ${roundTo(totalP, 0)} g (${formatClampedSourcePct(rawPPct, pPct, "BK")}); LK ${eeMinPct}-${eeMaxPct}% BK (SNI 3148-1:2017 / NRC 1988); SK ${cfMinPct}-${cfMaxPct}% BK (NRC 1988 / Hartadi 1980 T7)`,
      dynamicCalculation: {
        standardName: isDryPregnant ? "NRC (1988) Dry Pregnant" : `${stdLabel} Table`,
        method: isExtrapolated ? "extrapolated" : "interpolated",
        inputsSummaryId: phaseStr,
        inputsSummaryEn: phaseStrEn,
        dmiKg,
        ...(isDryPregnant ? {} : { fcm4PctKg }),
        steps: [
          ...(!isDryPregnant
            ? [
                {
                  nutrientId: "fcm",
                  labelId: "Koreksi Susu FCM 4%",
                  labelEn: "4% Fat-Corrected Milk (FCM)",
                  dailyAmountLabel: `${roundTo(milkKg, 1)} kg (${roundTo(fatPct, 1)}% lemak)`,
                  formulaText: `0.4×${roundTo(milkKg, 1)} + 15×${roundTo(milkKg, 1)}×(${roundTo(fatPct, 1)}÷100)`,
                  resultLabel: `${fcm4PctKg} kg/hr`,
                },
              ]
            : []),
          {
            nutrientId: "dmi",
            labelId: "Estimasi Konsumsi BK (DMI)",
            labelEn: "Estimated Dry Matter Intake (DMI)",
            dailyAmountLabel: `${roundTo(bwKg, 0)} kg BB`,
            formulaText: isDryPregnant
              ? `0.0828 × ${roundTo(bwKg, 0)}^0.75 (${roundTo((dmiKg / bwKg) * 100, 2)}% BB · NRC 1988 Table 6-5)`
              : standard === "kearl_1982"
                ? `Kearl 1982 (DMI dasar 5 kg FCM + 0.34×(FCM - 5), BB ${roundTo(bwKg, 0)} kg)`
                : `NRC 1988 (%BB terhadap BB ${roundTo(bwKg, 0)} kg & FCM ${fcm4PctKg} kg)`,
            resultLabel: `${dmiKg} kg BK/hr`,
          },
          {
            nutrientId: "cp",
            labelId: "Protein Kasar (PK)",
            labelEn: "Crude Protein (CP)",
            dailyAmountLabel: `${roundTo(totalCp, 1)} g/hr`,
            formulaText: formatClampedFormula(
              `(${roundTo(totalCp, 1)} g ÷ (${dmiKg} kg × 1000)) × 100%`,
              rawCpPct,
              cpPct,
              "BK",
              isDryPregnant ? "NRC 1988 Table 6-5" : undefined,
            ),
            resultLabel: `Min ${cpPct}% BK`,
          },
          {
            nutrientId: "tdn",
            labelId: "Energi TDN",
            labelEn: "TDN Energy",
            dailyAmountLabel: `${roundTo(totalTdn, 2)} kg/hr`,
            formulaText: formatClampedFormula(
              `(${roundTo(totalTdn, 2)} kg ÷ ${dmiKg} kg) × 100%`,
              rawTdnPct,
              tdnPct,
              "BK",
            ),
            resultLabel: `Min ${tdnPct}% BK`,
          },
          {
            nutrientId: "cf",
            labelId: "Serat Kasar (SK)",
            labelEn: "Crude Fiber (CF)",
            dailyAmountLabel: `TDN ${tdnPct}%`,
            formulaText: isDryPregnant
              ? "Rentang serat rumen fase kering bunting"
              : `r = (${tdnPct}-54)/20; Min = 17 - 3.5r; Max = 29 - 5r`,
            resultLabel: `${cfMinPct}-${cfMaxPct}% BK`,
          },
          {
            nutrientId: "ee",
            labelId: "Lemak Kasar (LK)",
            labelEn: "Ether Extract (EE)",
            dailyAmountLabel: "Batas Rumen",
            formulaText: "Ambang aman fermentasi rumen SNI 3148-1 / NRC 1988",
            resultLabel: `${eeMinPct}-${eeMaxPct}% BK`,
          },
          {
            nutrientId: "ca",
            labelId: "Kalsium (Ca)",
            labelEn: "Calcium (Ca)",
            dailyAmountLabel: `${roundTo(totalCa, 1)} g/hr`,
            formulaText: formatClampedFormula(
              `(${roundTo(totalCa, 1)} g ÷ (${dmiKg} kg × 1000)) × 100%`,
              rawCaPct,
              caPct,
              "BK",
            ),
            resultLabel: `Min ${caPct}% BK`,
          },
          {
            nutrientId: "p",
            labelId: "Fosfor (P)",
            labelEn: "Phosphorus (P)",
            dailyAmountLabel: `${roundTo(totalP, 1)} g/hr`,
            formulaText: formatClampedFormula(
              `(${roundTo(totalP, 1)} g ÷ (${dmiKg} kg × 1000)) × 100%`,
              rawPPct,
              pPct,
              "BK",
            ),
            resultLabel: `Min ${pPct}% BK`,
          },
        ],
      },
    },
  };
}
