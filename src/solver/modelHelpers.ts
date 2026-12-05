import type {
  Basis,
  FormulationConfig,
  Ingredient,
  NutrientConstraint,
  OptimizationMode,
  Requirement,
} from "../types";
import { convertPriceToModelBasis, normalizeIngredientToBasis } from "../utils/basis";
import { isDerivedNutrient, resolveNutrientValue } from "../utils/equations";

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
  if (UPPER_BOUND_ONLY_NUTRIENTS.has(nutrientId)) return true;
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
export function resolveEffectiveConstraintBounds(
  constraint: NutrientConstraint,
  singleTargetMode: boolean,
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
    const norm = normalizeIngredientToBasis(ing, activeBasis);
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
]);

export function resolveNutrientGoalTarget(constraint: NutrientConstraint): number | null {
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
    !ANF_MAX_ONLY_GOAL_EXCLUSIONS.has(constraint.nutrientId.trim().toLowerCase())
  ) {
    const tier = normalizeConstraintTier(constraint.tier);
    if (tier === "P1" || tier === "P2") {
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
