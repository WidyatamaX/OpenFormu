import type { ConstraintTier } from "../types";
import { isPoultrySpecies, isRuminantSpecies } from "../utils/species";
import { computeScaleFactor, isBroilerSpeciesId } from "./modelHelpers";

const EPS = 1e-9;

export type SingleTargetFiberCommodity = "poultry" | "ruminant";

export interface SingleTargetFiberBandRatios {
  readonly primaryMinRatio: number;
  readonly primaryMaxRatio: number;
  readonly upperMediumMaxRatio: number | null;
}

/**
 * Zona target internal Serat Kasar (SK / cf) khusus Mode 1 Angka (Single Target):
 * - Unggas: zona prioritas utama 83%–93% (penalti 0), toleransi menengah atas >93%–97% (penalti ringan),
 *   di luar rentang (<83% atau >97%) penalti tinggi.
 */
export const SINGLE_TARGET_CF_POULTRY_BAND: SingleTargetFiberBandRatios = {
  primaryMinRatio: 0.83,
  primaryMaxRatio: 0.93,
  upperMediumMaxRatio: 0.97,
};

/**
 * Zona target internal Serat Kasar (SK / cf) khusus Mode 1 Angka (Single Target):
 * - Ruminansia: zona prioritas utama 88%–98% (penalti 0), di luar rentang (<88% atau >98%) penalti tinggi.
 */
export const SINGLE_TARGET_CF_RUMINANT_BAND: SingleTargetFiberBandRatios = {
  primaryMinRatio: 0.88,
  primaryMaxRatio: 0.98,
  upperMediumMaxRatio: null,
};

/**
 * Pengali bobot penalti piecewise-linear relatif terhadap skala objektif aktif:
 * - Unggas: `high` (25×) >> `medium` (2.5×, tepat 10× lebih ringan) agar zona utama 83%–93% selalu menang atas
 *   deviasi lunak biaya & surplus LK (mis. dedak/CPO), zona >93%–97% dipakai halus saat perlu, dan luar band (<83%/>97%)
 *   ditolak kuat tanpa pernah menandingi penalti elastik Big-M (>= 50.000).
 * - Ruminansia: sisi bawah (`<88%`, 15×) menarik kuat masuk 88%–98% tanpa mengorbankan mineral; sisi atas (`>98%`, 2.5×)
 *   cukup kuat mengalahkan perbedaan biaya hijauan murah namun tidak pernah memaksa pelanggaran keseimbangan Ca/P/TDN
 *   ketika himpunan bahan (mis. sapi perah produksi rendah) secara fisik tidak dapat memenuhi Ca & P sekaligus SK <= 98% T.
 */
const POULTRY_GOAL_HIGH_PENALTY_MULTIPLIER = 25.0;
const POULTRY_GOAL_MEDIUM_PENALTY_MULTIPLIER = 2.5;
const RUMINANT_GOAL_UNDER_HIGH_MULTIPLIER = 15.0;
const RUMINANT_GOAL_OVER_HIGH_MULTIPLIER = 2.5;
const GOAL_P1_UPPER_PULL_MULTIPLIER = 0.65;

/**
 * Skala penalti khusus Mode 5 (Chebyshev minimax):
 * - Cukup kuat di luar band agar deviasi SK luar-band mendominasi `D` (1.0) dari surplus lunak nutrien lain (mis. LK),
 *   sekaligus tetap ribuan kali lebih kecil daripada penalti elastik Big-M.
 * - Unggas `medium` (>93%–97%) tepat 10× lebih ringan daripada `high`.
 */
const POULTRY_CHEBYSHEV_HIGH_PENALTY_WEIGHT = 15.0;
const POULTRY_CHEBYSHEV_MEDIUM_PENALTY_WEIGHT = 1.5;
const RUMINANT_CHEBYSHEV_HIGH_PENALTY_WEIGHT = 5.0;

export interface ComputeSingleTargetFiberBandInput {
  readonly singleTargetMode: boolean;
  readonly nutrientId: string;
  readonly isUpperOnly: boolean;
  readonly target: number;
  readonly species: string | undefined;
  readonly tier: ConstraintTier;
  readonly useChebyshev: boolean;
  readonly effGoalWeight: number;
  readonly wCost: number;
}

export interface SingleTargetFiberBandSpec {
  readonly commodity: SingleTargetFiberCommodity;
  readonly target: number;
  readonly primaryMin: number;
  readonly primaryMax: number;
  readonly upperMediumMax: number | null;
  readonly upperMediumCap: number | null;
  /** Koefisien objektif variabel slack di bawah `primaryMin` (penalti tinggi). */
  readonly underHighObjCoeff: number;
  /** Koefisien objektif variabel surplus di zona menengah atas `(primaryMax, upperMediumMax]` (penalti ringan, khusus unggas). */
  readonly overMediumObjCoeff: number | null;
  /** Koefisien objektif variabel surplus di atas `upperMediumMax ?? primaryMax` (penalti tinggi). */
  readonly overHighObjCoeff: number;
  /** Tarikan lembut menuju `primaryMax` khusus saat pengguna secara eksplisit memilih prioritas P1 pada Mode 1–4. */
  readonly p1UpperPullObjCoeff: number | null;
}

/**
 * Memetakan kode spesies ke kelompok komoditas untuk aturan internal SK Mode 1 Angka.
 * Spesies di luar unggas dan ruminansia (mis. babi, ikan, kelinci, custom) mengembalikan `null`
 * agar tetap memakai perilaku solver bawaan tanpa regresi.
 */
export function resolveSingleTargetFiberCommodity(
  species: string | undefined,
): SingleTargetFiberCommodity | null {
  if (!species) return null;
  const normalized = species.trim().toLowerCase();
  if (!normalized) return null;

  if (
    isPoultrySpecies(normalized) ||
    isBroilerSpeciesId(normalized) ||
    normalized.startsWith("poultry")
  ) {
    return "poultry";
  }

  if (isRuminantSpecies(normalized) || normalized.startsWith("ruminant")) {
    return "ruminant";
  }

  return null;
}

/**
 * Menghitung spesifikasi penalti piecewise-linear konveks internal untuk Serat Kasar (SK / `cf`)
 * pada Mode 1 Angka (`singleTargetMode === true`).
 * - Unggas: aktif pada kendala batas maksimal (`isUpperOnly === true`) -> zona 83%–93% (medium >93%–97%).
 * - Ruminansia: selalu aktif pada SK Mode 1 Angka meskipun preset memiliki rentang `[min, max]` (TMR Kearl/NRC/SNI) -> zona 88%–98%.
 * Mengembalikan `null` untuk Mode Min–Max, nutrien non-SK, target tidak positif, atau spesies non-unggas/ruminansia.
 */
export function computeSingleTargetFiberBand(
  input: ComputeSingleTargetFiberBandInput,
): SingleTargetFiberBandSpec | null {
  if (!input.singleTargetMode || input.nutrientId !== "cf") {
    return null;
  }
  if (!Number.isFinite(input.target) || input.target <= EPS) {
    return null;
  }

  const commodity = resolveSingleTargetFiberCommodity(input.species);
  if (commodity === null) {
    return null;
  }
  if (commodity === "poultry" && !input.isUpperOnly) {
    return null;
  }

  const ratios =
    commodity === "poultry" ? SINGLE_TARGET_CF_POULTRY_BAND : SINGLE_TARGET_CF_RUMINANT_BAND;
  const target = input.target;
  const scale = computeScaleFactor(target);
  const primaryMin = target * ratios.primaryMinRatio;
  const primaryMax = target * ratios.primaryMaxRatio;
  const upperMediumMax =
    ratios.upperMediumMaxRatio !== null ? target * ratios.upperMediumMaxRatio : null;
  const upperMediumCap =
    upperMediumMax !== null ? Math.max(EPS, upperMediumMax - primaryMax) : null;

  if (input.useChebyshev) {
    const chebHighWeight =
      commodity === "poultry"
        ? POULTRY_CHEBYSHEV_HIGH_PENALTY_WEIGHT
        : RUMINANT_CHEBYSHEV_HIGH_PENALTY_WEIGHT;
    return {
      commodity,
      target,
      primaryMin,
      primaryMax,
      upperMediumMax,
      upperMediumCap,
      underHighObjCoeff: chebHighWeight / scale,
      overMediumObjCoeff:
        upperMediumCap !== null ? POULTRY_CHEBYSHEV_MEDIUM_PENALTY_WEIGHT / scale : null,
      overHighObjCoeff: chebHighWeight / scale,
      p1UpperPullObjCoeff: null,
    };
  }

  const baseScale = Math.max(input.effGoalWeight, input.wCost * 1.5, 0.25);
  const underHighMult =
    commodity === "poultry"
      ? POULTRY_GOAL_HIGH_PENALTY_MULTIPLIER
      : RUMINANT_GOAL_UNDER_HIGH_MULTIPLIER;
  const overHighMult =
    commodity === "poultry"
      ? POULTRY_GOAL_HIGH_PENALTY_MULTIPLIER
      : RUMINANT_GOAL_OVER_HIGH_MULTIPLIER;
  const underHighObjCoeff = (baseScale * underHighMult) / scale;
  const overMediumObjCoeff =
    upperMediumCap !== null ? (baseScale * POULTRY_GOAL_MEDIUM_PENALTY_MULTIPLIER) / scale : null;
  const overHighObjCoeff = (baseScale * overHighMult) / scale;
  const p1UpperPullObjCoeff =
    input.tier === "P1" ? (baseScale * GOAL_P1_UPPER_PULL_MULTIPLIER) / scale : null;

  return {
    commodity,
    target,
    primaryMin,
    primaryMax,
    upperMediumMax,
    upperMediumCap,
    underHighObjCoeff,
    overMediumObjCoeff,
    overHighObjCoeff,
    p1UpperPullObjCoeff,
  };
}
