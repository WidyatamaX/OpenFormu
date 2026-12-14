import type {
  Basis,
  ConstraintTier,
  FormulationConfig,
  Ingredient,
  LegacyConstraintTier,
  Nutrient,
  NutrientConstraint,
  NutrientStatus,
  OptimizationMode,
  Requirement,
} from "../types";
import { convertPriceToModelBasis, normalizeIngredientToBasis } from "../utils/basis";
import { isDerivedNutrient, resolveNutrientValue } from "../utils/equations";
import { isPoultrySpecies, isRuminantSpecies } from "../utils/species";

import {
  getPriorityElasticPenalty,
  getPriorityGoalWeight,
  normalizeConstraintTier,
} from "../utils/priorityTier";

export { getPriorityElasticPenalty, getPriorityGoalWeight, normalizeConstraintTier };

/** Mengembalikan nilai nutrien bahan (null/undefined -> 0; NaN/Infinity diteruskan agar toLpString/verifikasi mendeteksi data korup). */
export function resolveSafeNutrientValue(
  ingredient: Pick<Ingredient, "nutrients">,
  nutrientId: string,
): number {
  return resolveNutrientValue(ingredient, nutrientId) ?? 0;
}

export const BASIC_NUTRIENT_IDS: ReadonlySet<string> = new Set([
  "cp",
  "me_poultry",
  "tdn",
  "ee",
  "cf",
  "ca",
  "p",
]);

export const DIGESTIBLE_NUTRIENT_IDS: ReadonlySet<string> = new Set(["sid_lys", "avp"]);
export const NDF_NUTRIENT_IDS: ReadonlySet<string> = new Set(["ndf", "adf"]);
export const BETN_NUTRIENT_IDS: ReadonlySet<string> = new Set(["betn"]);
/** Nutrien yang secara alami merupakan batas maksimal (tidak boleh melebihi standar). */
export const UPPER_BOUND_ONLY_NUTRIENTS: ReadonlySet<string> = new Set([
  "cf",
  "tannin",
  "liquid_fat",
  "ash",
]);

/**
 * Menentukan apakah nutrien diperlakukan sebagai batas maksimal (<= target) pada Mode 1 Angka.
 * Khusus Serat Kasar (cf/SK) dan parameter ANF/fisik selalu batas maksimal; nutrien lain
 * mengikuti definisi max-only jika hanya punya `max` tanpa `min`.
 */
export function isUpperBoundOnlyNutrient(
  nutrientId: string,
  constraint?: Pick<NutrientConstraint, "min" | "max">,
): boolean {
  if (UPPER_BOUND_ONLY_NUTRIENTS.has(nutrientId)) {
    // Serat Kasar (cf) dengan rentang [min, max] eksplisit (mis. ruminansia TMR) bukan max-only di Mode 1 Angka.
    if (nutrientId === "cf" && constraint?.min !== undefined) {
      return false;
    }
    return true;
  }
  if (constraint && constraint.max !== undefined && constraint.min === undefined) {
    return true;
  }
  return false;
}

/**
 * Mengambil 1 angka target utama pada Mode Pendekatan 1 Angka:
 * - Untuk batas maksimal (SK/cf, dll.): `max ?? idealTarget`
 * - Untuk nutrien minimal standar: jika hanya `min` -> `min`; jika rentang min-max -> `idealTarget ?? rata-rata`
 */
export function resolveSingleTargetValue(constraint: NutrientConstraint): number | null {
  if (isUpperBoundOnlyNutrient(constraint.nutrientId, constraint)) {
    if (constraint.max !== undefined && Number.isFinite(constraint.max)) {
      return constraint.max;
    }
    if (constraint.idealTarget !== undefined && Number.isFinite(constraint.idealTarget)) {
      return constraint.idealTarget;
    }
    return null;
  }

  if (constraint.min !== undefined && Number.isFinite(constraint.min)) {
    if (constraint.max !== undefined && Number.isFinite(constraint.max)) {
      if (constraint.idealTarget !== undefined && Number.isFinite(constraint.idealTarget)) {
        return Math.min(constraint.max, Math.max(constraint.min, constraint.idealTarget));
      }
      return (constraint.min + constraint.max) / 2;
    }
    return constraint.min;
  }

  if (constraint.idealTarget !== undefined && Number.isFinite(constraint.idealTarget)) {
    return constraint.idealTarget;
  }
  return null;
}

/**
 * Mengembalikan batas efektif (min/max) untuk LP, precheck, dan verifikasi pasca-solve
 * sesuai mode input aktif ("range" vs "single").
 */
export interface SingleModeGreenBounds {
  readonly target: number;
  readonly min?: number;
  readonly max?: number;
  readonly isUpperOnly: boolean;
  readonly isRuminantCf: boolean;
  readonly isAnfHardCap: boolean;
  /** True untuk batas atas lunak Mode 1 Angka (nutrien 2-sisi & SK ruminansia TMR) yang boleh relax di Pass Elastik tanpa memicu infeasible palsu. */
  readonly isSoftUpper: boolean;
}

/**
 * Menyelaraskan batas zona HIJAU Mode 1 Angka antara matriks LP (`buildModel.ts`) dan validator status UI (`evaluateNutrientTargetStatus`):
 * - Nutrien 2-sisi (PK, EM, TDN, LK, Ca, P, asam amino, dll.): kotak hijau `[T - lowerTol, T + upperTol]`
 *   dengan `lowerTol = 2,5%` saat toleransi aktif & non-P1 (0% bila Mode Ketat atau P1), `upperTol = 2,5%`, `isSoftUpper = true`.
 * - SK ruminansia TMR (`cf` non-upper-only): `[0.88 * T, T]` (atau `T + 2,5%` saat elastis & non-P1), `isSoftUpper = true`.
 * - Batas plafon atas (`isUpperOnly`, mis. SK unggas, ANF/toksin, abu, kadar air): `max = T` (dengan hard ceiling `+2,5%` untuk non-ANF/non-P1; `0%` untuk ANF).
 */
export function resolveSingleModeGreenBounds(
  constraint: NutrientConstraint,
  species: string | undefined,
  customNutrient: Pick<Nutrient, "tier" | "name" | "nameEn"> | undefined,
  allowBoundTolerance: boolean,
): SingleModeGreenBounds | null {
  const target = resolveSingleTargetValue(constraint);
  if (target === null || !Number.isFinite(target)) return null;

  const nutId = constraint.nutrientId;
  const isUpperOnly = isUpperBoundOnlyNutrient(nutId, constraint);
  const isRuminantCf = nutId === "cf" && target > 1e-9 && isRuminantSpecies(species);
  const isAnfHardCap = isAnfOrPhysicalMaxNutrient(nutId, customNutrient);
  const tier = normalizeConstraintTier(constraint.tier);
  const isP1 = tier === "P1";
  const allowance = resolveMaxBoundOverAllowance(nutId, target, TARGET_STATUS_TOLERANCE);

  // Periksa SK ruminansia SEBELUM isUpperOnly agar batas bawah zona 88%-98% tidak tertimpa 97,5%:
  // - Pada preset TMR dengan rentang `[min, max]` eksplisit: kotak hijau [0.88 T, T (+2,5% non-P1)], isSoftUpper = true.
  // - Pada konsentrat / max-only ruminansia (`min === undefined`): jangan kunci hard `min` agar pool rendah serat ketat
  //   tetap feasible; tarikan masuk 88%-98% ditangani oleh `singleTargetFiberBand`.
  if (isRuminantCf) {
    if (constraint.min !== undefined) {
      if (!allowBoundTolerance) {
        return {
          target,
          max:
            !isP1 && constraint.max !== undefined && Number.isFinite(constraint.max)
              ? Math.max(constraint.max, target)
              : target,
          isUpperOnly: false,
          isRuminantCf: true,
          isAnfHardCap: false,
          isSoftUpper: !isP1,
        };
      }
      return {
        target,
        min: target * 0.88,
        max: target,
        isUpperOnly: false,
        isRuminantCf: true,
        isAnfHardCap: false,
        isSoftUpper: true,
      };
    }
    return {
      target,
      max: target,
      isUpperOnly: true,
      isRuminantCf: true,
      isAnfHardCap: false,
      isSoftUpper: false,
    };
  }

  if (isUpperOnly) {
    return {
      target,
      max: target,
      isUpperOnly: true,
      isRuminantCf: false,
      isAnfHardCap,
      isSoftUpper: false,
    };
  }

  if (!isDerivedNutrient(nutId) && target <= 1e-9) {
    return {
      target,
      min: target,
      isUpperOnly: false,
      isRuminantCf: false,
      isAnfHardCap: false,
      isSoftUpper: true,
    };
  }

  if (!allowBoundTolerance) {
    return {
      target,
      min: target,
      isUpperOnly: false,
      isRuminantCf: false,
      isAnfHardCap: false,
      isSoftUpper: true,
    };
  }

  const lowerTol = !isP1 ? allowance : 0;
  return {
    target,
    min: target - lowerTol,
    max: target + allowance,
    isUpperOnly: false,
    isRuminantCf: false,
    isAnfHardCap: false,
    isSoftUpper: true,
  };
}

export function resolveEffectiveConstraintBounds(
  constraint: NutrientConstraint,
  singleTargetMode: boolean,
  species?: string,
): { readonly min?: number; readonly max?: number } {
  if (!singleTargetMode) {
    return {
      ...(constraint.min !== undefined ? { min: constraint.min } : {}),
      ...(constraint.max !== undefined ? { max: constraint.max } : {}),
    };
  }
  const target = resolveSingleTargetValue(constraint);
  if (target === null) return {};
  if (isUpperBoundOnlyNutrient(constraint.nutrientId, constraint)) {
    return { max: target };
  }
  // Khusus SK (cf) ruminansia pada Mode 1 Angka: jangan kunci batas keras `min >= 100% T`
  // agar zona band internal 88%–98% dari T dapat bekerja alami, sambil menjaga plafon aman atas `<= max ?? T`.
  if (constraint.nutrientId === "cf" && isRuminantSpecies(species)) {
    const upperCap =
      constraint.max !== undefined && Number.isFinite(constraint.max)
        ? Math.max(constraint.max, target)
        : target;
    return { max: upperCap };
  }
  return { min: target };
}

export interface EffectiveInclusionBounds {
  readonly minPct: number;
  readonly maxPct: number;
  readonly isLocked: boolean;
  readonly antiNolApplied: boolean;
}

const MACRO_ANTI_NOL_CATEGORIES = new Set(["energy", "protein", "forage"]);

export function resolveEffectiveInclusion(
  ingredient: Ingredient,
  config: FormulationConfig,
): EffectiveInclusionBounds {
  const lockedPct = config.manualLocks?.[ingredient.id];
  if (lockedPct !== undefined && Number.isFinite(lockedPct)) {
    return {
      minPct: lockedPct,
      maxPct: lockedPct,
      isLocked: true,
      antiNolApplied: false,
    };
  }

  let minPct = ingredient.inclusion?.min ?? 0;
  const maxPct = ingredient.inclusion?.max ?? 100;
  let antiNolApplied = false;

  const globalRule = config.globalZeroInclusion;
  const localRule = ingredient.zeroInclusionRule;
  const enforceNonZero = localRule?.enforceNonZero ?? globalRule.enforceNonZero;
  const autoMin = localRule?.minIfSelected ?? globalRule.minIfSelected ?? 0;

  // Aturan Anti-Nol global otomatis diterapkan ke bahan makro (energi/protein/hijauan)
  // agar bahan mikro (mineral, premix, aditif, enzim) tidak terpaksa masuk melebihi kebutuhan toksisitas/mineral.
  // Pengaturan Anti-Nol per-bahan (`localRule`) tetap selalu dihormati untuk semua kategori.
  const eligibleForRule =
    localRule !== undefined ||
    (MACRO_ANTI_NOL_CATEGORIES.has(ingredient.category) && maxPct >= autoMin);

  if (enforceNonZero && eligibleForRule && autoMin > 0 && maxPct > 0 && minPct <= maxPct) {
    const clampedAutoMin = Math.min(autoMin, maxPct);
    if (clampedAutoMin > minPct) {
      minPct = clampedAutoMin;
      antiNolApplied = true;
    }
  }

  return {
    minPct,
    maxPct,
    isLocked: false,
    antiNolApplied,
  };
}

export function resolveEffectivePricePerKg(
  ingredient: Ingredient,
  priceOverrides?: Readonly<Record<string, number>>,
): number {
  const paramPrice = priceOverrides?.[ingredient.id];
  if (paramPrice !== undefined && Number.isFinite(paramPrice)) {
    return paramPrice;
  }
  if (ingredient.priceOverride !== undefined && Number.isFinite(ingredient.priceOverride)) {
    return ingredient.priceOverride;
  }
  return ingredient.pricePerKg;
}

export function resolveActiveConstraints(
  requirement: Requirement,
  config: FormulationConfig,
): readonly NutrientConstraint[] {
  const customIds = new Set((config.customNutrients ?? []).map((n) => n.id));
  return requirement.constraints.filter((c) => {
    const isBasic = BASIC_NUTRIENT_IDS.has(c.nutrientId);
    const isDerived = isDerivedNutrient(c.nutrientId);
    const isCustom =
      customIds.has(c.nutrientId) || (!isBasic && !isDerived && c.isAdvance === false);
    const isAdvance = !isBasic && !isDerived && !isCustom;
    const isNdfAllowed = config.showNdf === true && NDF_NUTRIENT_IDS.has(c.nutrientId);
    const isBetnAllowed = config.showBetn === true && BETN_NUTRIENT_IDS.has(c.nutrientId);
    if (isAdvance && !config.enableAdvanceNutrients && !isNdfAllowed && !isBetnAllowed) {
      return false;
    }
    if (DIGESTIBLE_NUTRIENT_IDS.has(c.nutrientId) && !config.enableDigestibleBasis) {
      return false;
    }
    const enabled = c.enabled ?? (isBasic || isCustom || isDerived);
    if (!enabled) {
      return false;
    }
    if (config.targetInputMode === "single") {
      return resolveSingleTargetValue(c) !== null;
    }
    return c.min !== undefined || c.max !== undefined;
  });
}

export function normalizeActiveIngredients(
  ingredients: readonly Ingredient[],
  activeBasis: Basis,
  priceOverrides?: Readonly<Record<string, number>>,
  customNutrients?: readonly Pick<Nutrient, "id" | "defaultBasis">[],
): {
  readonly normalized: readonly Ingredient[];
  readonly modelPrices: ReadonlyMap<string, number>;
} {
  const active = ingredients.filter((i) => i.isActive !== false);
  const normalized: Ingredient[] = [];
  const modelPrices = new Map<string, number>();

  for (const ing of active) {
    const effectivePriceAf = resolveEffectivePricePerKg(ing, priceOverrides);
    const dmPct = ing.dryMatter;
    const norm = normalizeIngredientToBasis(ing, activeBasis, customNutrients);
    normalized.push(norm);
    modelPrices.set(ing.id, convertPriceToModelBasis(effectivePriceAf, activeBasis, dmPct));
  }

  return { normalized, modelPrices };
}

export function getModeWeights(mode: OptimizationMode): {
  readonly wCost: number;
  readonly wDev: number;
} {
  switch (mode) {
    case 1:
      return { wCost: 1, wDev: 0 };
    case 2:
      return { wCost: 0.7, wDev: 0.3 };
    case 3:
      return { wCost: 0.5, wDev: 0.5 };
    case 4:
      return { wCost: 0.2, wDev: 0.8 };
    case 5:
      return { wCost: 0, wDev: 1 };
  }
}

const ANF_MAX_ONLY_GOAL_EXCLUSIONS: ReadonlySet<string> = new Set([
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

const ANF_MAX_NAME_RE =
  /\b(kadar\s*air|moisture|water|abu|ash|tanin|tannin|anti[-\s]?nutri|mikotoksin|mycotoxin|aflatoksin|aflatoxin|gossypol|saponin|mimosine?|hcn|lemak\s*cair|liquid\s*fat)\b/i;

/** Toleransi kedekatan target nutrien ±2,5% untuk status "Terpenuhi" & plafon batas maksimal solver. */
export const TARGET_STATUS_TOLERANCE = 0.025;
/** Lantai skala toleransi ±2,5% untuk nutrien turunan bertanda (`deb`/`dcad`, mEq/kg). */
export const SIGNED_DERIVED_TOLERANCE_FLOOR = 50;
const STATUS_VERIFY_TOL = 1e-6;

/**
 * Menghitung kelonggaran absolut (+2,5%) untuk batas nutrien `maxVal` (atau batas target).
 * Untuk nutrien turunan bertanda (`deb`/`dcad`, mEq/kg), menerapkan lantai 50 mEq/kg
 * sehingga batas kecil atau nol (`max = 0`, `max = -20`) konsisten antara LP, pasca-solve, dan UI.
 */
export function resolveMaxBoundOverAllowance(
  nutrientId: string,
  maxVal: number,
  tolerance: number = TARGET_STATUS_TOLERANCE,
): number {
  const absVal = Math.abs(maxVal);
  const scaleRef = isDerivedNutrient(nutrientId)
    ? Math.max(absVal, SIGNED_DERIVED_TOLERANCE_FLOOR)
    : absVal;
  return scaleRef * tolerance;
}

export function isAnfOrPhysicalMaxNutrient(
  nutrientId: string,
  customNutrient?: Pick<Nutrient, "tier" | "name" | "nameEn">,
): boolean {
  const idLower = nutrientId.trim().toLowerCase();
  const idTokens = idLower.replace(/[_-]+/g, " ");
  if (ANF_MAX_ONLY_GOAL_EXCLUSIONS.has(idLower)) return true;
  if (customNutrient?.tier === "anf_physical") return true;
  if (ANF_MAX_NAME_RE.test(idLower) || ANF_MAX_NAME_RE.test(idTokens)) return true;
  if (customNutrient?.name !== undefined && ANF_MAX_NAME_RE.test(customNutrient.name)) return true;
  if (customNutrient?.nameEn !== undefined && ANF_MAX_NAME_RE.test(customNutrient.nameEn)) {
    return true;
  }
  return false;
}

/**
 * Menentukan apakah batas maksimal (`max`) suatu nutrien bersifat keras mutlak 0% over-allowance
 * (tidak pernah boleh melampaui `max` meski Mode Toleransi Target +2,5% aktif):
 * - Seluruh parameter ANF / toksin / batas fisik (`tannin`, `liquid_fat`, `ash`, `moisture`, mikotoksin, dll.)
 * - Seluruh kendala prioritas `P1` (Mutlak / Wajib).
 */
export function isHardZeroMaxTolerance(
  nutrientId: string,
  tier?: ConstraintTier | LegacyConstraintTier,
  customNutrient?: Pick<Nutrient, "tier" | "name" | "nameEn">,
): boolean {
  return (
    isAnfOrPhysicalMaxNutrient(nutrientId, customNutrient) ||
    (tier !== undefined && normalizeConstraintTier(tier) === "P1")
  );
}

export function isBroilerSpeciesId(species: string | undefined): boolean {
  const s = (species ?? "").trim().toLowerCase();
  return s.includes("broiler") || s === "poultry_meat";
}

const CEILING_MAX_ONLY_NUTRIENT_IDS: ReadonlySet<string> = new Set(["ee", "ndf", "adf"]);

/**
 * Menentukan apakah kendala batas maksimal (`<= max`) murni bersifat plafon atas sehat
 * (nilai di bawah plafon tetap fisiologis optimal & berstatus "Terpenuhi"):
 * - Nutrien ANF/kontaminan/kadar air/abu/lemak cair mixer
 * - Serat Kasar (`cf`) max-only pada unggas (broiler, layer, buras, itik, puyuh, kalkun, angsa)
 *   serta konsentrat ruminansia (`max <= 15%` atau `idealTarget < max`)
 * - Lemak Kasar (`ee`), NDF (`ndf`), dan ADF (`adf`) ketika hanya memiliki batas maksimal
 *   (`idealTarget === undefined || idealTarget < max`)
 * - DCAD anionik negatif (`dcad` dengan `max <= 0`, mis. sapi perah close-up <= -50 mEq/kg)
 */
export function isCeilingOnlyMaxNutrient(
  nutrientId: string,
  species?: string,
  customNutrient?: Pick<Nutrient, "tier" | "name" | "nameEn">,
  maxBound?: number,
  idealTarget?: number,
): boolean {
  if (isAnfOrPhysicalMaxNutrient(nutrientId, customNutrient)) return true;
  const idLower = nutrientId.trim().toLowerCase();
  if (idLower === "cf") {
    // Seluruh ternak non-ruminansia (unggas, babi, ikan, kelinci) memperlakukan batas maksimal SK sebagai plafon atas sehat.
    if (
      isBroilerSpeciesId(species) ||
      isPoultrySpecies(species) ||
      (species !== undefined && !isRuminantSpecies(species))
    ) {
      return true;
    }
    // Konsentrat ruminansia (SNI 3148/8819: cf max 14%, idealTarget 10% < max) bersifat plafon atas,
    // sedangkan kendala SK max-only ruminansia tanpa idealTarget < max tetap dievaluasi mendekati target.
    if (
      isRuminantSpecies(species) &&
      idealTarget !== undefined &&
      maxBound !== undefined &&
      idealTarget < maxBound
    ) {
      return true;
    }
  }
  if (
    CEILING_MAX_ONLY_NUTRIENT_IDS.has(idLower) &&
    (idealTarget === undefined || (maxBound !== undefined && idealTarget < maxBound))
  ) {
    return true;
  }
  if (idLower === "dcad" && maxBound !== undefined && maxBound <= 0) return true;
  return false;
}

export interface EvaluateNutrientTargetStatusInput {
  readonly nutrientId: string;
  readonly actual: number;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly idealTarget?: number | undefined;
  readonly singleMode?: boolean | undefined;
  readonly singleTarget?: number | null | undefined;
  readonly isUpperOnly?: boolean | undefined;
  readonly species?: string | undefined;
  readonly customNutrient?: Pick<Nutrient, "tier" | "name" | "nameEn"> | undefined;
  readonly stochasticMargin?: number | undefined;
  /** True bila Mode Toleransi Target aktif (`enableElasticFallback !== false`); false pada Mode No Toleransi (batas keras 0%). */
  readonly allowBoundTolerance?: boolean | undefined;
  /** Prioritas kendala (P1-P5 / legacy tier0-tier2). Kendala P1 bersifat batas keras 0% tanpa toleransi elastis. */
  readonly tier?: ConstraintTier | LegacyConstraintTier | undefined;
}

export interface EvaluatedNutrientTargetStatus {
  readonly status: NutrientStatus;
  readonly deviation?: number | undefined;
  readonly referenceTarget: number | null;
  readonly relativeDelta: number | null;
}

/**
 * Evaluasi terpadu status capaian nutrien dengan rentang toleransi ketat ±2,5% dari target:
 * - Rentang `[min, max]`: "Terpenuhi" di dalam `[min, max]` (serta toleransi tepi ±2,5% bila `allowBoundTolerance` aktif; 0% bila Mode No Toleransi).
 * - Batas tunggal (`min`-only, `max`-only non-plafon, atau Mode 1 Angka): "Terpenuhi" hanya bila berada dalam `[-2,5%, +2,5%]` terhadap target (dengan sisi batas keras 0% saat Mode No Toleransi); di luar itu langsung "Kurang" (`below_min`) atau "Lebih" (`above_max`).
 * - Plafon sehat satu arah (ANF, kadar air, abu, SK broiler, DCAD <= 0): nilai `<= max` (atau `+2,5%` saat toleransi aktif) tetap "Terpenuhi".
 */
export function evaluateNutrientTargetStatus(
  input: EvaluateNutrientTargetStatusInput,
): EvaluatedNutrientTargetStatus {
  const { nutrientId, actual, min, max, species, customNutrient } = input;
  if (!Number.isFinite(actual)) {
    return { status: "unconstrained", referenceTarget: null, relativeDelta: null };
  }

  const margin =
    input.stochasticMargin !== undefined &&
    Number.isFinite(input.stochasticMargin) &&
    input.stochasticMargin > 0
      ? input.stochasticMargin
      : 0;
  const singleMode = input.singleMode === true;
  const allowTol = input.allowBoundTolerance !== false;
  const canonicalTier = input.tier !== undefined ? normalizeConstraintTier(input.tier) : undefined;
  const isP1 = canonicalTier === "P1";
  const allowMinTol = allowTol && !isP1;
  const allowMaxTol = allowTol && !isHardZeroMaxTolerance(nutrientId, input.tier, customNutrient);

  if (singleMode) {
    const target = input.singleTarget ?? null;
    if (target === null || !Number.isFinite(target)) {
      return { status: "unconstrained", referenceTarget: null, relativeDelta: null };
    }
    const isUpperOnly =
      input.isUpperOnly ??
      isUpperBoundOnlyNutrient(nutrientId, {
        ...(min !== undefined ? { min } : {}),
        ...(max !== undefined ? { max } : {}),
      });
    const isRuminantSingleCf = nutrientId === "cf" && target > 1e-9 && isRuminantSpecies(species);
    const isCeilingOnly =
      isUpperOnly &&
      isCeilingOnlyMaxNutrient(nutrientId, species, customNutrient, target, input.idealTarget);
    const absT = Math.abs(target);
    const band = resolveMaxBoundOverAllowance(nutrientId, target, TARGET_STATUS_TOLERANCE);
    const denom = absT > 1e-9 ? absT : 1;

    if (isUpperOnly || isRuminantSingleCf) {
      const upperAllowed = target + (allowMaxTol ? band : 0) + STATUS_VERIFY_TOL;
      if (actual + margin > upperAllowed) {
        const dev = actual + margin - target;
        return {
          status: "above_max",
          deviation: dev,
          referenceTarget: target,
          relativeDelta: dev / denom,
        };
      }
      const lowerAllowed = isRuminantSingleCf
        ? target * 0.88 - STATUS_VERIFY_TOL
        : target - band - STATUS_VERIFY_TOL;
      if (!isCeilingOnly && actual < lowerAllowed) {
        const dev = actual - target;
        return {
          status: "below_min",
          deviation: dev,
          referenceTarget: target,
          relativeDelta: dev / denom,
        };
      }
      const dev = actual - target;
      return {
        status: "met",
        referenceTarget: target,
        relativeDelta: isCeilingOnly && dev <= 0 ? 0 : dev / denom,
      };
    }

    // Target tunggal 0 untuk nutrien non-bertanda: nilai >= 0 selalu memenuhi batas bawah 0.
    if (!isDerivedNutrient(nutrientId) && target <= 1e-9) {
      if (actual - margin < target - STATUS_VERIFY_TOL) {
        const dev = actual - margin - target;
        return {
          status: "below_min",
          deviation: dev,
          referenceTarget: target,
          relativeDelta: dev / denom,
        };
      }
      return {
        status: "met",
        referenceTarget: target,
        relativeDelta: 0,
      };
    }

    const effTargetMin = target + margin;
    const absEffMin = Math.abs(effTargetMin);
    const lowerBand = allowMinTol
      ? resolveMaxBoundOverAllowance(nutrientId, target, TARGET_STATUS_TOLERANCE)
      : 0;
    const upperBand = resolveMaxBoundOverAllowance(
      nutrientId,
      effTargetMin,
      TARGET_STATUS_TOLERANCE,
    );
    if (actual - margin < target - lowerBand - STATUS_VERIFY_TOL) {
      const dev = actual - margin - target;
      return {
        status: "below_min",
        deviation: dev,
        referenceTarget: target,
        relativeDelta: dev / denom,
      };
    }
    if (actual > effTargetMin + upperBand + STATUS_VERIFY_TOL) {
      const dev = actual - effTargetMin;
      return {
        status: "above_max",
        deviation: dev,
        referenceTarget: effTargetMin,
        relativeDelta: dev / (absEffMin > 1e-9 ? absEffMin : 1),
      };
    }
    if (margin > 0) {
      if (actual - margin < target) {
        const dev = actual - margin - target;
        return { status: "met", referenceTarget: target, relativeDelta: dev / denom };
      }
      if (actual <= effTargetMin) {
        return { status: "met", referenceTarget: effTargetMin, relativeDelta: 0 };
      }
      const dev = actual - effTargetMin;
      return {
        status: "met",
        referenceTarget: effTargetMin,
        relativeDelta: dev / (absEffMin > 1e-9 ? absEffMin : 1),
      };
    }
    const dev = actual - target;
    return {
      status: "met",
      referenceTarget: target,
      relativeDelta: dev / denom,
    };
  }

  if (min === undefined && max === undefined) {
    return { status: "unconstrained", referenceTarget: null, relativeDelta: null };
  }

  if (min !== undefined && max !== undefined) {
    const minBand = allowMinTol
      ? resolveMaxBoundOverAllowance(nutrientId, min, TARGET_STATUS_TOLERANCE)
      : 0;
    const maxBand = allowMaxTol
      ? resolveMaxBoundOverAllowance(nutrientId, max, TARGET_STATUS_TOLERANCE)
      : 0;
    if (actual - margin < min - minBand - STATUS_VERIFY_TOL) {
      const dev = actual - margin - min;
      const denom = Math.abs(min) > 1e-9 ? Math.abs(min) : Math.max(Math.abs(max - min), 1);
      return {
        status: "below_min",
        deviation: dev,
        referenceTarget: min,
        relativeDelta: dev / denom,
      };
    }
    if (actual + margin > max + maxBand + STATUS_VERIFY_TOL) {
      const dev = actual + margin - max;
      const denom = Math.abs(max) > 1e-9 ? Math.abs(max) : Math.max(Math.abs(max - min), 1);
      return {
        status: "above_max",
        deviation: dev,
        referenceTarget: max,
        relativeDelta: dev / denom,
      };
    }
    if (actual < min) {
      const dev = actual - min;
      const denom = Math.abs(min) > 1e-9 ? Math.abs(min) : 1;
      return { status: "met", referenceTarget: min, relativeDelta: dev / denom };
    }
    if (actual > max) {
      const dev = actual - max;
      const denom = Math.abs(max) > 1e-9 ? Math.abs(max) : 1;
      return { status: "met", referenceTarget: max, relativeDelta: dev / denom };
    }
    return { status: "met", referenceTarget: actual, relativeDelta: 0 };
  }

  if (min !== undefined) {
    const absMin = Math.abs(min);
    const denom = absMin > 1e-9 ? absMin : 1;

    // Batas minimum <= 0 untuk nutrien non-bertanda: nilai >= 0 selalu memenuhi target minimum.
    if (!isDerivedNutrient(nutrientId) && min <= 1e-9) {
      if (actual - margin < min - STATUS_VERIFY_TOL) {
        const dev = actual - margin - min;
        return {
          status: "below_min",
          deviation: dev,
          referenceTarget: min,
          relativeDelta: dev / denom,
        };
      }
      return {
        status: "met",
        referenceTarget: min,
        relativeDelta: 0,
      };
    }

    const effMinAnchor = min + margin;
    const validIdeal =
      input.idealTarget !== undefined &&
      Number.isFinite(input.idealTarget) &&
      input.idealTarget > effMinAnchor
        ? input.idealTarget
        : undefined;
    const upperAnchor = validIdeal ?? effMinAnchor;
    const absUpperAnchor = Math.abs(upperAnchor);
    const upperDenom = absUpperAnchor > 1e-9 ? absUpperAnchor : 1;
    const lowerBand = allowMinTol
      ? resolveMaxBoundOverAllowance(nutrientId, min, TARGET_STATUS_TOLERANCE)
      : 0;
    const upperBand = resolveMaxBoundOverAllowance(
      nutrientId,
      upperAnchor,
      TARGET_STATUS_TOLERANCE,
    );

    if (actual - margin < min - lowerBand - STATUS_VERIFY_TOL) {
      const dev = actual - margin - min;
      return {
        status: "below_min",
        deviation: dev,
        referenceTarget: min,
        relativeDelta: dev / denom,
      };
    }
    if (actual > upperAnchor + upperBand + STATUS_VERIFY_TOL) {
      const dev = actual - upperAnchor;
      return {
        status: "above_max",
        deviation: dev,
        referenceTarget: upperAnchor,
        relativeDelta: dev / upperDenom,
      };
    }
    if (actual - margin < min) {
      const dev = actual - margin - min;
      return {
        status: "met",
        referenceTarget: min,
        relativeDelta: dev / denom,
      };
    }
    if (actual > upperAnchor) {
      const dev = actual - upperAnchor;
      return {
        status: "met",
        referenceTarget: upperAnchor,
        relativeDelta: dev / upperDenom,
      };
    }
    return {
      status: "met",
      referenceTarget: validIdeal !== undefined || margin > 0 ? actual : min,
      relativeDelta: 0,
    };
  }

  // max !== undefined && min === undefined
  const mVal = max!;
  const isCeilingOnly = isCeilingOnlyMaxNutrient(
    nutrientId,
    species,
    customNutrient,
    mVal,
    input.idealTarget,
  );
  const absMax = Math.abs(mVal);
  const upperBand = allowMaxTol
    ? resolveMaxBoundOverAllowance(nutrientId, mVal, TARGET_STATUS_TOLERANCE)
    : 0;
  const lowerBand = resolveMaxBoundOverAllowance(nutrientId, mVal, TARGET_STATUS_TOLERANCE);
  const denom = absMax > 1e-9 ? absMax : 1;

  if (actual + margin > mVal + upperBand + STATUS_VERIFY_TOL) {
    const dev = actual + margin - mVal;
    return {
      status: "above_max",
      deviation: dev,
      referenceTarget: mVal,
      relativeDelta: dev / denom,
    };
  }
  if (!isCeilingOnly && actual < mVal - lowerBand - STATUS_VERIFY_TOL) {
    const dev = actual - mVal;
    return {
      status: "below_min",
      deviation: dev,
      referenceTarget: mVal,
      relativeDelta: dev / denom,
    };
  }
  const dev = actual - mVal;
  return {
    status: "met",
    referenceTarget: mVal,
    relativeDelta: isCeilingOnly && dev <= 0 ? 0 : dev / denom,
  };
}

export function resolveNutrientGoalTarget(
  constraint: NutrientConstraint,
  species?: string,
  customNutrient?: Pick<Nutrient, "tier" | "name" | "nameEn">,
): number | null {
  if (constraint.idealTarget !== undefined && Number.isFinite(constraint.idealTarget)) {
    let clamped = constraint.idealTarget;
    if (constraint.min !== undefined) clamped = Math.max(clamped, constraint.min);
    if (constraint.max !== undefined) clamped = Math.min(clamped, constraint.max);
    return clamped;
  }
  if (constraint.min !== undefined && constraint.max !== undefined) {
    return (constraint.min + constraint.max) / 2;
  }
  if (constraint.min !== undefined) {
    return constraint.min;
  }
  if (
    constraint.max !== undefined &&
    Number.isFinite(constraint.max) &&
    !isAnfOrPhysicalMaxNutrient(constraint.nutrientId, customNutrient)
  ) {
    const tier = normalizeConstraintTier(constraint.tier);
    if (tier === "P1" || tier === "P2") {
      return constraint.max;
    }
    if (
      !isCeilingOnlyMaxNutrient(
        constraint.nutrientId,
        species,
        customNutrient,
        constraint.max,
        constraint.idealTarget,
      )
    ) {
      return constraint.max;
    }
  }
  return null;
}

export function computeScaleFactor(referenceValue: number): number {
  return Math.max(Math.abs(referenceValue), 1e-3);
}

/** PR-04: sigma (standar deviasi) bahan untuk nutrien; 0 bila tidak ada data varians. */
export function resolveIngredientStdDev(ingredient: Ingredient, nutrientId: string): number {
  const v = ingredient.stdDev?.[nutrientId];
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

/** PR-04: varians kebutuhan σ_bi² dari targetProbability/requirementStdDev. */
export function resolveRequirementVariance(requirementStdDev: number | undefined): number {
  return requirementStdDev !== undefined && Number.isFinite(requirementStdDev)
    ? requirementStdDev * requirementStdDev
    : 0;
}
