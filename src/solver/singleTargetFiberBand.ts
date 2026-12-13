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
 * - `high` >> `medium` (rasio 10×) agar zona menengah atas (>93%–97% unggas) hanya dipakai bila zona utama tidak tercapai,
 *   dan zona luar (<83% / >97% unggas; <88% / >98% ruminansia) selalu mengalahkan deviasi lunak biaya maupun surplus nutrien lain (mis. LK),
 *   namun tetap ribuan hingga jutaan kali lebih kecil daripada penalti elastik Big-M (>= 50.000) sehingga tidak pernah merusak kelayakan nutrien lain.
 */
const GOAL_HIGH_PENALTY_MULTIPLIER = 25.0;
const GOAL_MEDIUM_PENALTY_MULTIPLIER = 2.5;
const GOAL_P1_UPPER_PULL_MULTIPLIER = 0.65;

/**
 * Skala penalti khusus Mode 5 (Chebyshev minimax):
 * - Cukup kuat di luar band agar deviasi SK luar-band mendominasi `D` (1.0) dari surplus lunak nutrien lain (mis. LK),
 *   sekaligus tetap ribuan kali lebih kecil daripada penalti elastik Big-M.
 * - `medium` (poultry >93%–97%) tepat 10× lebih ringan daripada `high`.
 */
const CHEBYSHEV_HIGH_PENALTY_WEIGHT = 15.0;
const CHEBYSHEV_MEDIUM_PENALTY_WEIGHT = 1.5;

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
    return {
      commodity,
      target,
      primaryMin,
      primaryMax,
      upperMediumMax,
      upperMediumCap,
      underHighObjCoeff: CHEBYSHEV_HIGH_PENALTY_WEIGHT / scale,
      overMediumObjCoeff: upperMediumCap !== null ? CHEBYSHEV_MEDIUM_PENALTY_WEIGHT / scale : null,
      overHighObjCoeff: CHEBYSHEV_HIGH_PENALTY_WEIGHT / scale,
      p1UpperPullObjCoeff: null,
    };
  }

  const baseScale = Math.max(input.effGoalWeight, input.wCost * 1.5, 0.25);
  const underHighObjCoeff = (baseScale * GOAL_HIGH_PENALTY_MULTIPLIER) / scale;
  const overMediumObjCoeff =
    upperMediumCap !== null ? (baseScale * GOAL_MEDIUM_PENALTY_MULTIPLIER) / scale : null;
  const overHighObjCoeff = (baseScale * GOAL_HIGH_PENALTY_MULTIPLIER) / scale;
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
