import type {
  ConstraintTier,
  FormulationConfig,
  Ingredient,
  IngredientCategory,
  LegacyConstraintTier,
  Requirement,
} from "../types";
import { computeIngredientEnzymeUplift } from "./enzymes";
import {
  computeScaleFactor,
  getModeWeights,
  getPriorityElasticPenalty,
  getPriorityGoalWeight,
  isAnfOrPhysicalMaxNutrient,
  isBroilerSpeciesId,
  isCeilingOnlyMaxNutrient,
  isHardZeroMaxTolerance,
  isUpperBoundOnlyNutrient,
  normalizeActiveIngredients,
  normalizeConstraintTier,
  resolveActiveConstraints,
  resolveEffectiveConstraintBounds,
  resolveEffectiveInclusion,
  resolveIngredientStdDev,
  resolveMaxBoundOverAllowance,
  resolveNutrientGoalTarget,
  resolveRequirementVariance,
  resolveSafeNutrientValue,
  resolveSingleModeGreenBounds,
  resolveSingleTargetValue,
} from "./modelHelpers";
import { isRuminantSpecies } from "../utils/species";
import {
  computeSingleTargetFiberBand,
  type SingleTargetFiberBandSpec,
} from "./singleTargetFiberBand";
import { computeKappa, linearizeChanceConstraint } from "./stochastic";
import {
  computeConstraintRubberBand,
  DEFAULT_RUBBER_BAND_STRENGTH,
  resolveNutrientRubberBandProfile,
  RUBBER_BAND_GOAL_MODE_DAMPING,
  type ComputeConstraintRubberBandInput,
} from "./rubberBand";
import type { BuildModelOptions, GoalTarget, LpModel, LpRow, LpTerm, LpVariable } from "./types";

const EPS = 1e-9;
/** Lantai penyebut Charnes-Cooper (F-09+): Σ e_j x_j >= ε agar 0/0 tertutup. */
const DENOMINATOR_FLOOR = 1e-4;
/** Lantai penyebut rasio nutrien: Σ a_den x_j >= 1e-5 (10× di atas VERIFY_TOL 1e-6) agar rasio 0/0, pembalikan tanda penyebut negatif, dan bentrok toleransi batas dicegah. */
export const RATIO_DENOMINATOR_FLOOR = 1e-5;
/** Batas toleransi ketat kelebihan maksimal untuk nutrien non-ANF/non-P1 (P2-P5): +2,5% di atas max (ANF/fisik & P1 keras 0%). */
export const MAX_BOUND_OVER_TOLERANCE = 0.025;
/** Alias kompatibilitas untuk batas toleransi maksimal Serat Kasar (mengikuti aturan global +2,5%). */
export const CRUDE_FIBER_MAX_OVER_TOLERANCE = MAX_BOUND_OVER_TOLERANCE;

interface ElasticRowOverrides {
  readonly negPenaltyScale?: number;
  readonly posPenaltyScale?: number;
  readonly posUpperBound?: number;
  /** Izinkan baris P1 non-ANF direlaksasi dengan penalti tertinggi (1000×M) saat Elastic Fallback aktif agar tidak langsung infeasible. */
  readonly allowRelaxP1?: boolean;
}

/** Nilai nutrien bahan (0 bila N/A), termasuk turunan dEB/DCAD dari Na/K/Cl/S. */
function ingValue(ing: Ingredient, nutrientId: string): number {
  return resolveSafeNutrientValue(ing, nutrientId);
}

function filterNonZeroTerms(terms: readonly LpTerm[]): readonly LpTerm[] {
  return terms.filter((t) => !Number.isFinite(t.coeff) || Math.abs(t.coeff) > EPS);
}

function tierPenalty(
  tier: ConstraintTier | LegacyConstraintTier | undefined,
  baseM: number,
  allowRelaxP1 = false,
): number {
  return getPriorityElasticPenalty(baseM, tier, allowRelaxP1) ?? baseM * 1000;
}

export function buildLpModel(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  options: BuildModelOptions = {},
): LpModel {
  const elasticMode = options.elastic === true;
  const { normalized, modelPrices } = normalizeActiveIngredients(
    ingredients,
    config.activeBasis,
    options.priceOverrides,
    config.customNutrients,
  );

  const maxPrice = normalized.reduce((acc, ing) => {
    const p = modelPrices.get(ing.id) ?? 0;
    return Math.max(acc, p);
  }, 0);
  const elasticPenaltyM = options.elasticPenaltyM ?? Math.max(1e6, maxPrice * 1000);

  const avgPrice =
    normalized.length > 0
      ? normalized.reduce((sum, ing) => sum + (modelPrices.get(ing.id) ?? 0), 0) / normalized.length
      : 1;

  // Skala harga bahan menggunakan median tertimbang kapasitas inklusi maksimal (maxPct) bahan makro,
  // agar aditif mikro mahal atau 1 bahan aktif mahal tak terpakai tidak mendistorsi skala penalti goal & rubber band,
  // dan lantai 1e-3 menjaga invarian lintas mata uang (IDR/USD/EUR).
  const computeWeightedMedianPrice = (
    entries: ReadonlyArray<{ readonly price: number; readonly weight: number }>,
  ): number | null => {
    const valid = entries
      .filter((e) => Number.isFinite(e.price) && e.price > EPS && e.weight > EPS)
      .sort((a, b) => a.price - b.price);
    if (valid.length === 0) return null;
    const totalW = valid.reduce((s, e) => s + e.weight, 0);
    const half = totalW / 2;
    let cum = 0;
    for (let i = 0; i < valid.length; i++) {
      const e = valid[i]!;
      cum += e.weight;
      if (Math.abs(cum - half) <= EPS && i + 1 < valid.length) {
        return (e.price + valid[i + 1]!.price) / 2;
      }
      if (cum > half + EPS) {
        return e.price;
      }
    }
    return valid[valid.length - 1]!.price;
  };
  const MACRO_ANCHOR_CATS = new Set(["energy", "protein", "forage", "other"]);
  const allPriceEntries = normalized.map((ing) => ({
    price: modelPrices.get(ing.id) ?? 0,
    weight: Math.max(0, resolveEffectiveInclusion(ing, config).maxPct),
    isMacro: MACRO_ANCHOR_CATS.has(ing.category),
  }));
  const macroMedian = computeWeightedMedianPrice(allPriceEntries.filter((e) => e.isMacro));
  const anyMedian = macroMedian ?? computeWeightedMedianPrice(allPriceEntries);
  const priceAnchor = anyMedian !== null ? Math.max(anyMedian, 1e-3) : Math.max(avgPrice, 1);
  const costScale = Math.max(priceAnchor, 1e-3);

  // PR-05: uplift enzim (sub-aditif + retensi termal + batas substrat bahan) per (bahan, nutrien).
  const enzymes = config.enzymes ?? [];
  const enzymeCap = config.enzymeSubAdditiveCap;
  const enzymeUpliftCache = new Map<string, number>();
  const getUplift = (ing: Ingredient, nutrientId: string): number => {
    if (enzymes.length === 0) return 0;
    const key = `${ing.id}\0${nutrientId}`;
    const cached = enzymeUpliftCache.get(key);
    if (cached !== undefined) return cached;
    const val = computeIngredientEnzymeUplift(ing, nutrientId, enzymes, enzymeCap);
    enzymeUpliftCache.set(key, val);
    return val;
  };
  const nutValue = (ing: Ingredient, nutrientId: string): number =>
    ingValue(ing, nutrientId) + getUplift(ing, nutrientId);

  const singleTargetMode = config.targetInputMode === "single";
  const customNutrientMap = new Map((config.customNutrients ?? []).map((n) => [n.id, n]));
  const isRuminant = isRuminantSpecies(requirement.species);
  const isBroiler = isBroilerSpeciesId(requirement.species);
  const noToleranceMode = config.enableElasticFallback === false;
  const activeConstraints = resolveActiveConstraints(requirement, config);
  const goalTargets: readonly GoalTarget[] = activeConstraints
    .map((c): GoalTarget | null => {
      const customMeta = customNutrientMap.get(c.nutrientId);
      const target = singleTargetMode
        ? resolveSingleTargetValue(c)
        : resolveNutrientGoalTarget(c, requirement.species, customMeta);
      if (target === null) return null;
      return {
        constraint: c,
        target,
        tier: normalizeConstraintTier(c.tier),
      };
    })
    .filter((entry): entry is GoalTarget => entry !== null);

  const rawWeights = getModeWeights(config.optimizationMode);
  const { wCost, wDev } = singleTargetMode
    ? config.optimizationMode === 5
      ? rawWeights
      : {
          wCost: Math.max(
            noToleranceMode ? 0.05 : 0.08,
            rawWeights.wCost * (noToleranceMode ? 0.18 : 0.25),
          ),
          wDev: Math.min(
            noToleranceMode ? 0.95 : 0.92,
            (noToleranceMode ? 0.8 : 0.75) + rawWeights.wDev * 0.2,
          ),
        }
    : noToleranceMode && rawWeights.wDev > 0 && config.optimizationMode < 5
      ? {
          wCost: Math.max(0.08, rawWeights.wCost * 0.65),
          wDev: Math.min(0.92, rawWeights.wDev + (1 - rawWeights.wDev) * 0.35),
        }
      : rawWeights;
  const fractional = config.fractionalObjective;
  const fractionalLambda = options.fractionalLambda ?? 0;
  const useChebyshev = !fractional && config.optimizationMode === 5 && goalTargets.length > 0;
  const useGoals =
    !fractional && !useChebyshev && (wDev > 0 || singleTargetMode) && goalTargets.length > 0;

  // Mode 1: koefisien objective murni harga IDR/kg.
  // Mode 2-4: normalisasi harga & deviasi terukur.
  // Mode 5 (Chebyshev + epsilon-lexicographic): min D + 1e-5 * sum c_j x_j (ternormalisasi).
  const costObjFactor = fractional
    ? 1
    : useChebyshev
      ? 1e-5 / costScale
      : wCost === 0
        ? 0
        : useGoals
          ? wCost / costScale
          : 1;

  const variables: LpVariable[] = [];
  const ingredientVarMap = new Map<string, string>();
  const ingVarNames: string[] = [];

  normalized.forEach((ing, idx) => {
    const varName = `x${idx}`;
    const bounds = resolveEffectiveInclusion(ing, config);
    const modelPricePerKg = modelPrices.get(ing.id) ?? 0;
    ingredientVarMap.set(ing.id, varName);
    ingVarNames.push(varName);

    // PR-03 Dinkelbach: koefisien objektif = harga_j − λ·e_j (min λ ⇒ max (c·x)/(e·x)).
    const objCoeff = fractional
      ? (modelPricePerKg - fractionalLambda * nutValue(ing, fractional.nutrientId)) * costObjFactor
      : modelPricePerKg * costObjFactor;

    variables.push({
      varName,
      role: "ingredient",
      ingredientId: ing.id,
      effectiveLowerPct: bounds.minPct,
      effectiveUpperPct: bounds.maxPct,
      modelPricePerKg,
      objectiveCoeff: objCoeff,
      lower: bounds.minPct / 100,
      upper: bounds.maxPct / 100,
    });
  });

  const rows: LpRow[] = [];
  let rowIndex = 0;
  let elasticCounter = 0;

  const nextRowName = (prefix: string) => `${prefix}_${rowIndex++}`;

  const pushConstraintRow = (
    prefix: string,
    baseTerms: readonly LpTerm[],
    sense: ">=" | "<=" | "=",
    rhs: number,
    meta: LpRow["meta"],
    scaleForElastic: number,
    tier: ConstraintTier | LegacyConstraintTier | undefined,
    forceHard = false,
    elasticOverrides?: ElasticRowOverrides,
  ) => {
    const cleaned = [...filterNonZeroTerms(baseTerms)];
    const canonicalTier = normalizeConstraintTier(tier);
    const posBound = elasticOverrides?.posUpperBound;
    const allowPosSlack = posBound === undefined || posBound > EPS;
    const canRelaxRow = sense === "<=" ? allowPosSlack : true;
    const allowRelaxP1 = elasticOverrides?.allowRelaxP1 === true;
    const relaxable =
      elasticMode &&
      !forceHard &&
      (canonicalTier !== "P1" || allowRelaxP1) &&
      meta.kind !== "sum_to_one" &&
      canRelaxRow;

    if (!relaxable) {
      rows.push({
        name: nextRowName(prefix),
        terms: cleaned,
        sense,
        rhs,
        meta,
      });
      return;
    }

    const penaltyBase = tierPenalty(canonicalTier, elasticPenaltyM, allowRelaxP1);
    const penalty = penaltyBase / computeScaleFactor(scaleForElastic);
    let slackNegVar: string | undefined;
    let slackPosVar: string | undefined;

    if (sense === ">=" || sense === "=") {
      slackNegVar = `ev${elasticCounter++}`;
      variables.push({
        varName: slackNegVar,
        role: "elastic_neg",
        objectiveCoeff: penalty * (elasticOverrides?.negPenaltyScale ?? 1),
        lower: 0,
        upper: null,
      });
      cleaned.push({ varName: slackNegVar, coeff: 1 });
    }
    if ((sense === "<=" || sense === "=") && allowPosSlack) {
      slackPosVar = `ew${elasticCounter++}`;
      variables.push({
        varName: slackPosVar,
        role: "elastic_pos",
        objectiveCoeff: penalty * (elasticOverrides?.posPenaltyScale ?? 1),
        lower: 0,
        upper: posBound ?? null,
      });
      cleaned.push({ varName: slackPosVar, coeff: -1 });
    }

    rows.push({
      name: nextRowName(prefix),
      terms: cleaned,
      sense,
      rhs,
      meta,
      ...(slackNegVar !== undefined ? { slackNegVar } : {}),
      ...(slackPosVar !== undefined ? { slackPosVar } : {}),
    });
  };

  // 1. Kesetimbangan massa (Σ x_j = 1)
  pushConstraintRow(
    "sum",
    ingVarNames.map((varName) => ({ varName, coeff: 1 })),
    "=",
    1,
    { kind: "sum_to_one" },
    1,
    "P1",
    true,
  );

  // 2. Kendala batas nutrien (Min / Max / Eq)
  // PR-04: bila titik linearisasi SLP diberikan, terapkan margin peluang Munford.
  const xPrev = options.stochastic?.xPrev;

  for (const c of activeConstraints) {
    const baseTerms: LpTerm[] = normalized.map((ing, idx) => ({
      varName: ingVarNames[idx]!,
      coeff: nutValue(ing, c.nutrientId),
    }));

    const sigmas = xPrev
      ? normalized.map((ing) => resolveIngredientStdDev(ing, c.nutrientId))
      : null;
    const reqVar = resolveRequirementVariance(c.requirementStdDev);
    const hasVariance = sigmas !== null && (reqVar > 0 || sigmas.some((s) => s > 0));

    const shiftTerms = (
      terms: LpTerm[],
      sense: ">=" | "<=",
    ): { terms: LpTerm[]; rhsDelta: number } => {
      if (!hasVariance || !sigmas || !xPrev) return { terms, rhsDelta: 0 };
      const kappa = computeKappa(c.targetProbability, c.useCantelli);
      const xVec = ingVarNames.map((v) => xPrev.get(v) ?? 0);
      const lin = linearizeChanceConstraint(sigmas, xVec, kappa, reqVar, sense);
      const shifted = terms.map((t, idx) => ({
        varName: t.varName,
        coeff: t.coeff + (lin.varianceCoeffs[idx] ?? 0),
      }));
      return { terms: shifted, rhsDelta: lin.rhsShift };
    };

    const isCf = c.nutrientId === "cf";
    const baseTier = normalizeConstraintTier(c.tier);
    const customMeta = customNutrientMap.get(c.nutrientId);
    const isAnfHard = isAnfOrPhysicalMaxNutrient(c.nutrientId, customMeta);
    // Hormati pilihan prioritas pengguna P1–P5 secara eksak tanpa override tersembunyi P3->P2 atau P3->P4.
    // Pada Mode 1 Angka (target titik tunggal), P1 non-ANF direlaksasi di penalti tertinggi (500×M) saat elastis aktif
    // agar 1 klik P1 tidak langsung meledak "Formula Tidak Ditemukan", sementara Mode Rentang tetap mempertahankan
    // kontrak P1 Mutlak (keras 0% + IIS) dan ANF/toksin selalu keras 0% di kedua mode.
    const effectiveMaxTier: ConstraintTier = baseTier;
    const effectiveMinTier: ConstraintTier = baseTier;
    const allowRelaxP1 = singleTargetMode && elasticMode && !isAnfHard;

    if (singleTargetMode) {
      const green = resolveSingleModeGreenBounds(
        c,
        requirement.species,
        customMeta,
        !noToleranceMode,
      );
      if (green === null) continue;

      if (green.min !== undefined) {
        const { terms, rhsDelta } = shiftTerms(baseTerms, ">=");
        pushConstraintRow(
          "nut_min",
          terms,
          ">=",
          green.min + rhsDelta,
          {
            kind: "nutrient_min",
            nutrientId: c.nutrientId,
            boundValue: green.min,
            isSingleGreenBound: true,
          },
          green.target,
          effectiveMinTier,
          false,
          {
            allowRelaxP1,
            negPenaltyScale: 1.15,
          },
        );
      }

      if (green.max !== undefined) {
        const { terms, rhsDelta } = shiftTerms(baseTerms, "<=");
        if (green.isSoftUpper) {
          // Batas atas zona hijau Mode 1 Angka (nutrien 2-sisi & SK ruminansia TMR):
          // pada Pass 1 menjaga hasil 100% hijau; pada Pass 2 elastik bebas relax (unbounded ew)
          // dengan bobot bertingkat P1–P5 sehingga tidak pernah meledak infeasible palsu.
          pushConstraintRow(
            "nut_max",
            terms,
            "<=",
            green.max + rhsDelta,
            {
              kind: "nutrient_max",
              nutrientId: c.nutrientId,
              boundValue: green.max,
              isSingleGreenBound: true,
            },
            green.target,
            effectiveMaxTier,
            false,
            {
              allowRelaxP1,
              posPenaltyScale: 1.0,
            },
          );
        } else {
          // Plafon keras satu arah (SK unggas, ANF/toksin, abu, kadar air, max-only):
          // ANF/fisik selalu keras 0%; non-ANF memiliki plafon atas +2,5% saat elastis aktif.
          const strictZeroMax = isAnfHard || (!elasticMode && baseTier === "P1");
          pushConstraintRow(
            "nut_max",
            terms,
            "<=",
            green.max + rhsDelta,
            { kind: "nutrient_max", nutrientId: c.nutrientId, boundValue: green.max },
            green.target,
            effectiveMaxTier,
            strictZeroMax,
            {
              allowRelaxP1: !isAnfHard && elasticMode,
              posUpperBound: isAnfHard
                ? 0
                : resolveMaxBoundOverAllowance(c.nutrientId, green.max, MAX_BOUND_OVER_TOLERANCE),
            },
          );
        }
      }
      continue;
    }

    const eff = resolveEffectiveConstraintBounds(c, false, requirement.species);
    const hardZeroMax = isHardZeroMaxTolerance(c.nutrientId, effectiveMaxTier, customMeta);

    if (eff.min !== undefined && eff.max !== undefined && Math.abs(eff.min - eff.max) <= EPS) {
      pushConstraintRow(
        "nut",
        baseTerms,
        "=",
        eff.min,
        { kind: "nutrient_eq", nutrientId: c.nutrientId, boundValue: eff.min },
        eff.min,
        effectiveMaxTier,
        false,
        {
          ...(isCf && !isRuminant ? { negPenaltyScale: 0.35 } : {}),
          posUpperBound: hardZeroMax
            ? 0
            : resolveMaxBoundOverAllowance(c.nutrientId, eff.max, MAX_BOUND_OVER_TOLERANCE),
        },
      );
      continue;
    }

    if (eff.min !== undefined) {
      const { terms, rhsDelta } = shiftTerms(baseTerms, ">=");
      pushConstraintRow(
        "nut_min",
        terms,
        ">=",
        eff.min + rhsDelta,
        { kind: "nutrient_min", nutrientId: c.nutrientId, boundValue: eff.min },
        eff.min,
        effectiveMinTier,
        false,
        isCf && !isRuminant ? { negPenaltyScale: 0.35 } : undefined,
      );
    }

    if (eff.max !== undefined) {
      const { terms, rhsDelta } = shiftTerms(baseTerms, "<=");
      pushConstraintRow(
        "nut_max",
        terms,
        "<=",
        eff.max + rhsDelta,
        { kind: "nutrient_max", nutrientId: c.nutrientId, boundValue: eff.max },
        eff.max,
        effectiveMaxTier,
        hardZeroMax,
        {
          posUpperBound: hardZeroMax
            ? 0
            : resolveMaxBoundOverAllowance(c.nutrientId, eff.max, MAX_BOUND_OVER_TOLERANCE),
        },
      );
    }
  }

  // 3. Linearisasi rasio nutrien (Ca:P -> Σ (a_num - R * a_den) x_j >=|<= 0)
  // Tambah baris keras penyebut Σ a_den x_j >= 1e-6 (P1) agar 0/0 dan pembalikan ketidaksamaan pada penyebut negatif dicegah.
  const emittedRatioDenFloors = new Set<string>();
  for (const ratio of requirement.ratios ?? []) {
    if (
      (ratio.min !== undefined || ratio.max !== undefined) &&
      !emittedRatioDenFloors.has(ratio.denominator)
    ) {
      emittedRatioDenFloors.add(ratio.denominator);
      const denTerms: LpTerm[] = normalized.map((ing, idx) => ({
        varName: ingVarNames[idx]!,
        coeff: nutValue(ing, ratio.denominator),
      }));
      pushConstraintRow(
        "ratio_den",
        denTerms,
        ">=",
        RATIO_DENOMINATOR_FLOOR,
        {
          kind: "ratio_denominator_floor",
          numeratorId: ratio.numerator,
          denominatorId: ratio.denominator,
          floor: RATIO_DENOMINATOR_FLOOR,
        },
        1,
        "P1",
        true,
      );
    }

    if (ratio.min !== undefined) {
      const minRatio = ratio.min;
      const terms: LpTerm[] = normalized.map((ing, idx) => {
        const numVal = nutValue(ing, ratio.numerator);
        const denVal = nutValue(ing, ratio.denominator);
        return {
          varName: ingVarNames[idx]!,
          coeff: numVal - minRatio * denVal,
        };
      });
      pushConstraintRow(
        "ratio_min",
        terms,
        ">=",
        0,
        {
          kind: "ratio_min",
          numeratorId: ratio.numerator,
          denominatorId: ratio.denominator,
          targetRatio: minRatio,
        },
        Math.max(minRatio, 1),
        normalizeConstraintTier(ratio.tier ?? "P2"),
      );
    }

    if (ratio.max !== undefined) {
      const maxRatio = ratio.max;
      const terms: LpTerm[] = normalized.map((ing, idx) => {
        const numVal = nutValue(ing, ratio.numerator);
        const denVal = nutValue(ing, ratio.denominator);
        return {
          varName: ingVarNames[idx]!,
          coeff: numVal - maxRatio * denVal,
        };
      });
      pushConstraintRow(
        "ratio_max",
        terms,
        "<=",
        0,
        {
          kind: "ratio_max",
          numeratorId: ratio.numerator,
          denominatorId: ratio.denominator,
          targetRatio: maxRatio,
        },
        Math.max(maxRatio, 1),
        normalizeConstraintTier(ratio.tier ?? "P2"),
      );
    }
  }

  // 4a. Batas grup bahan bawaan Requirement.ingredientGroups
  for (const grp of requirement.ingredientGroups ?? []) {
    const groupIds = new Set(grp.ingredientIds);
    const memberVars: LpTerm[] = [];
    normalized.forEach((ing, idx) => {
      if (groupIds.has(ing.id)) {
        memberVars.push({ varName: ingVarNames[idx]!, coeff: 1 });
      }
    });
    const hasMembers = memberVars.length > 0;

    if (grp.min !== undefined && (hasMembers || grp.min > EPS)) {
      pushConstraintRow(
        "grp_min",
        memberVars,
        ">=",
        grp.min / 100,
        {
          kind: "group_min",
          category: normalized[0]?.category ?? "energy",
          boundPct: grp.min,
          groupId: grp.id,
          groupName: grp.name,
        },
        1,
        normalizeConstraintTier(grp.tier ?? "P4"),
      );
    }
    if (grp.max !== undefined && hasMembers) {
      pushConstraintRow(
        "grp_max",
        memberVars,
        "<=",
        grp.max / 100,
        {
          kind: "group_max",
          category: normalized[0]?.category ?? "energy",
          boundPct: grp.max,
          groupId: grp.id,
          groupName: grp.name,
        },
        1,
        normalizeConstraintTier(grp.tier ?? "P4"),
      );
    }
  }

  // 4b. Batas grup kategori bahan (opsional via BuildModelOptions)
  for (const grp of options.groupLimits ?? []) {
    const memberVars: LpTerm[] = [];
    normalized.forEach((ing, idx) => {
      if (ing.category === grp.category) {
        memberVars.push({ varName: ingVarNames[idx]!, coeff: 1 });
      }
    });
    const hasMembers = memberVars.length > 0;

    const category: IngredientCategory = grp.category;
    if (grp.minPct !== undefined && (hasMembers || grp.minPct > EPS)) {
      pushConstraintRow(
        "grp_min",
        memberVars,
        ">=",
        grp.minPct / 100,
        { kind: "group_min", category, boundPct: grp.minPct, groupId: `cat:${category}` },
        1,
        "P4",
      );
    }
    if (grp.maxPct !== undefined && hasMembers) {
      pushConstraintRow(
        "grp_max",
        memberVars,
        "<=",
        grp.maxPct / 100,
        { kind: "group_max", category, boundPct: grp.maxPct, groupId: `cat:${category}` },
        1,
        "P4",
      );
    }
  }

  // 5a. Goal programming (Mode 2-4 & Mode Pendekatan 1 Angka): Σ a_kj x_j - dp_k + dn_k = target_k
  const singleTargetFiberBandNutrients = new Set<string>();
  let fiberBandCounter = 0;
  const pushSingleTargetFiberBandRows = (
    nutTerms: readonly LpTerm[],
    band: SingleTargetFiberBandSpec,
  ) => {
    if (nutTerms.length === 0) return;
    const idx = fiberBandCounter++;
    const underVar = `sku_${idx}`;
    variables.push({
      varName: underVar,
      role: "fiber_band_under",
      objectiveCoeff: band.underHighObjCoeff,
      lower: 0,
      upper: null,
    });
    rows.push({
      name: nextRowName("sk_band_low"),
      terms: [...nutTerms, { varName: underVar, coeff: 1 }],
      sense: ">=",
      rhs: band.primaryMin,
      meta: {
        kind: "single_target_fiber_band_under",
        nutrientId: "cf",
        threshold: band.primaryMin,
        target: band.target,
      },
    });

    const overHighVar = `skoh_${idx}`;
    if (
      band.upperMediumCap !== null &&
      band.overMediumObjCoeff !== null &&
      band.upperMediumMax !== null
    ) {
      const overMedVar = `skom_${idx}`;
      variables.push(
        {
          varName: overMedVar,
          role: "fiber_band_over",
          objectiveCoeff: band.overMediumObjCoeff,
          lower: 0,
          upper: band.upperMediumCap,
        },
        {
          varName: overHighVar,
          role: "fiber_band_over",
          objectiveCoeff: band.overHighObjCoeff,
          lower: 0,
          upper: null,
        },
      );
      rows.push({
        name: nextRowName("sk_band_over"),
        terms: [
          ...nutTerms,
          { varName: overMedVar, coeff: -1 },
          { varName: overHighVar, coeff: -1 },
        ],
        sense: "<=",
        rhs: band.primaryMax,
        meta: {
          kind: "single_target_fiber_band_over",
          nutrientId: "cf",
          threshold: band.primaryMax,
          upperMediumMax: band.upperMediumMax,
          target: band.target,
        },
      });
    } else {
      variables.push({
        varName: overHighVar,
        role: "fiber_band_over",
        objectiveCoeff: band.overHighObjCoeff,
        lower: 0,
        upper: null,
      });
      rows.push({
        name: nextRowName("sk_band_over"),
        terms: [...nutTerms, { varName: overHighVar, coeff: -1 }],
        sense: "<=",
        rhs: band.primaryMax,
        meta: {
          kind: "single_target_fiber_band_over",
          nutrientId: "cf",
          threshold: band.primaryMax,
          target: band.target,
        },
      });
    }

    if (band.p1UpperPullObjCoeff !== null) {
      const p1Var = `skp1_${idx}`;
      variables.push({
        varName: p1Var,
        role: "fiber_band_under",
        objectiveCoeff: band.p1UpperPullObjCoeff,
        lower: 0,
        upper: null,
      });
      rows.push({
        name: nextRowName("sk_band_p1"),
        terms: [...nutTerms, { varName: p1Var, coeff: 1 }],
        sense: ">=",
        rhs: band.primaryMax,
        meta: {
          kind: "single_target_fiber_band_under",
          nutrientId: "cf",
          threshold: band.primaryMax,
          target: band.target,
        },
      });
    }

    singleTargetFiberBandNutrients.add("cf");
  };

  if (useGoals) {
    // Pada Mode 1 Angka tanpa kotak atas ±2,5% (Mode Ketat / No Toleransi), gunakan bobot deviasi penuh (`wDev`)
    // agar tarikan target nutrien (seperti Ca/P) tidak kalah oleh harga bahan maupun band SK.
    const perGoalWeight =
      singleTargetMode && noToleranceMode
        ? wDev
        : wDev / Math.sqrt(Math.max(goalTargets.length, 1));
    const goalPriorityWeights = goalTargets.map((gt) =>
      getPriorityGoalWeight(normalizeConstraintTier(gt.tier ?? gt.constraint.tier)),
    );

    goalTargets.forEach((gt, gIdx) => {
      const { constraint, target } = gt;
      const dpVar = `dp${gIdx}`;
      const dnVar = `dn${gIdx}`;
      const goalScale = computeScaleFactor(target);
      const tier = normalizeConstraintTier(gt.tier ?? constraint.tier);
      const pWeight = goalPriorityWeights[gIdx] ?? 1.0;
      // Terapkan bobot prioritas geometrik P1–P5 secara langsung tanpa peredaman meanWeight
      // sehingga klik P1–P5 selalu memiliki kontras matematis tegas (4× per tingkat, 256× P1 vs P5).
      const effGoalWeight = perGoalWeight * pWeight;
      const isCf = constraint.nutrientId === "cf";
      const customMeta = customNutrientMap.get(constraint.nutrientId);
      const isMaxOnlyAnf =
        isAnfOrPhysicalMaxNutrient(constraint.nutrientId, customMeta) &&
        constraint.min === undefined;
      const isUpperOnly =
        (singleTargetMode && isUpperBoundOnlyNutrient(constraint.nutrientId, constraint)) ||
        (constraint.min === undefined && constraint.max !== undefined);
      const isCeilingMax =
        isUpperOnly &&
        isCeilingOnlyMaxNutrient(
          constraint.nutrientId,
          requirement.species,
          customMeta,
          target,
          constraint.idealTarget,
        );
      const fiberBand = computeSingleTargetFiberBand({
        singleTargetMode,
        nutrientId: constraint.nutrientId,
        isUpperOnly,
        target,
        species: requirement.species,
        tier,
        useChebyshev: false,
        effGoalWeight,
        wCost,
      });
      // Untuk batas maksimal (SK/cf & max-only non-ANF): kelebihan di atas max ditolak kuat,
      // sedangkan tarikan ke bawah mendekati target aktif penuh untuk ruminansia/non-plafon,
      // dan pada SK broiler tetap fisiologis rendah di P3–P5 namun mengikuti P1/P2 bila diminta eksplisit.
      // Saat fiberBand aktif, seluruh penalti atas & bawah SK dikelola tunggal oleh baris fiberBand agar tidak dobel.
      // Untuk ANF/kadar air/abu max-only: jangan pernah menghukum nilai rendah (negCoeff = 0).
      const posCoeff =
        fiberBand !== null
          ? 0
          : isCf
            ? (effGoalWeight * 2.5) / goalScale
            : isMaxOnlyAnf || isUpperOnly
              ? (effGoalWeight * 2.0) / goalScale
              : effGoalWeight / goalScale;
      const upperNegScale =
        tier === "P1"
          ? 1.0
          : tier === "P2"
            ? 0.8
            : isCf && isBroiler
              ? tier === "P4"
                ? 0.015
                : tier === "P5"
                  ? 0.008
                  : 0.03
              : tier === "P4"
                ? 0.45
                : tier === "P5"
                  ? 0.25
                  : 0.8;
      const negCoeff =
        fiberBand !== null || isMaxOnlyAnf || (isCeilingMax && !isCf)
          ? 0
          : isCf || isUpperOnly
            ? (effGoalWeight * upperNegScale) / goalScale
            : effGoalWeight / goalScale;

      variables.push(
        {
          varName: dpVar,
          role: "goal_pos",
          objectiveCoeff: posCoeff,
          lower: 0,
          upper: null,
        },
        {
          varName: dnVar,
          role: "goal_neg",
          objectiveCoeff: negCoeff,
          lower: 0,
          upper: null,
        },
      );

      const nutTerms = filterNonZeroTerms(
        normalized.map((ing, idx) => ({
          varName: ingVarNames[idx]!,
          coeff: nutValue(ing, constraint.nutrientId),
        })),
      );

      rows.push({
        name: nextRowName("goal"),
        terms: [...nutTerms, { varName: dpVar, coeff: -1 }, { varName: dnVar, coeff: 1 }],
        sense: "=",
        rhs: target,
        meta: {
          kind: "goal_deviation",
          nutrientId: constraint.nutrientId,
          target,
        },
      });

      if (fiberBand !== null) {
        pushSingleTargetFiberBandRows(nutTerms, fiberBand);
      }
    });
  }

  // 5b. Mode 5 Chebyshev minimax + ε-lexicographic cost: min D + 1e-5*Σ c_j x_j
  if (useChebyshev) {
    const dVar = "D";
    variables.push({
      varName: dVar,
      role: "chebyshev",
      objectiveCoeff: 1,
      lower: 0,
      upper: null,
    });

    goalTargets.forEach((gt, gIdx) => {
      const { constraint, target } = gt;
      const dpVar = `dp${gIdx}`;
      const dnVar = `dn${gIdx}`;
      const goalScale = computeScaleFactor(target);
      const tier = normalizeConstraintTier(gt.tier ?? constraint.tier);
      const pWeight = getPriorityGoalWeight(tier);
      const weightedScale = goalScale / pWeight;
      // Augmented Chebyshev (Steuer / Wierzbicki): α·W_goal (0.04*pWeight) jauh di atas tie-breaker biaya (1e-5)
      // sehingga nutrien non-bottleneck tetap merespons klik P1–P5 secara tegas tanpa mengganggu dominasi D.
      const tieBreaker = (0.04 * pWeight) / Math.max(goalScale, 1e-9);
      const customMeta = customNutrientMap.get(constraint.nutrientId);
      const isMaxOnlyAnf =
        isAnfOrPhysicalMaxNutrient(constraint.nutrientId, customMeta) &&
        constraint.min === undefined;
      const isMaxOnly =
        (singleTargetMode && isUpperBoundOnlyNutrient(constraint.nutrientId, constraint)) ||
        (constraint.min === undefined && constraint.max !== undefined);
      const chebFiberBand = computeSingleTargetFiberBand({
        singleTargetMode,
        nutrientId: constraint.nutrientId,
        isUpperOnly: isMaxOnly,
        target,
        species: requirement.species,
        tier,
        useChebyshev: true,
        effGoalWeight: 0,
        wCost,
      });
      // Pada batas max-only non-ANF (mis. SK <= 5) atau zona internal SK Mode 1 Angka (termasuk ruminansia rentang),
      // saat pengguna memilih P1/P2, sertakan deviasi bawah (dn) agar solver juga menarik nilai aktual mendekati target.
      // Untuk ANF / P3–P5, tetap satu sisi agar D tidak melawan zona band SK internal.
      const isOneSidedMax =
        (isMaxOnly || chebFiberBand !== null) && (isMaxOnlyAnf || (tier !== "P1" && tier !== "P2"));

      variables.push(
        { varName: dpVar, role: "goal_pos", objectiveCoeff: tieBreaker, lower: 0, upper: null },
        {
          varName: dnVar,
          role: "goal_neg",
          objectiveCoeff: isOneSidedMax ? 0 : tieBreaker,
          lower: 0,
          upper: null,
        },
      );

      const nutTerms = filterNonZeroTerms(
        normalized.map((ing, idx) => ({
          varName: ingVarNames[idx]!,
          coeff: nutValue(ing, constraint.nutrientId),
        })),
      );

      rows.push({
        name: nextRowName("goal"),
        terms: [...nutTerms, { varName: dpVar, coeff: -1 }, { varName: dnVar, coeff: 1 }],
        sense: "=",
        rhs: target,
        meta: { kind: "goal_deviation", nutrientId: constraint.nutrientId, target },
      });

      // Untuk batas satu sisi (ANF atau max-only P3–P5): dp - weightedScale*D <= 0.
      // Untuk rentang/min atau max-only non-ANF P1/P2: dua sisi dp + dn - weightedScale*D <= 0.
      rows.push({
        name: nextRowName("cheb"),
        terms: isOneSidedMax
          ? [
              { varName: dpVar, coeff: 1 },
              { varName: dVar, coeff: -weightedScale },
            ]
          : [
              { varName: dpVar, coeff: 1 },
              { varName: dnVar, coeff: 1 },
              { varName: dVar, coeff: -weightedScale },
            ],
        sense: "<=",
        rhs: 0,
        meta: { kind: "chebyshev", nutrientId: constraint.nutrientId, scale: weightedScale },
      });

      if (chebFiberBand !== null) {
        pushSingleTargetFiberBandRows(nutTerms, chebFiberBand);
      }
    });
  }

  // 5c. Rubber Band (Soft-Target / Deviation Penalty 2-tahap linear konveks)
  // Khusus Mode Rentang (Range): dijeda otomatis pada Mode 1 Angka (konsisten dengan PrecisionEngineDialog)
  // agar tidak berkonflik ganda dengan kotak hijau ±2,5% dan bobot presisi P1–P5.
  const rubberBandStrength = config.rubberBandStrength ?? DEFAULT_RUBBER_BAND_STRENGTH;
  const useRubberBand =
    !singleTargetMode &&
    !fractional &&
    !useChebyshev &&
    rubberBandStrength !== "off" &&
    costObjFactor > 0;
  let rubberBandActive = false;

  if (useRubberBand) {
    const goalTargetByNutrient = new Map(
      useGoals ? goalTargets.map(({ constraint, target }) => [constraint.nutrientId, target]) : [],
    );
    const rbAnchorX = options.stochastic?.rubberBandAnchorX ?? xPrev;
    let rbCounter = 0;

    interface RbCandidate {
      readonly nutrientId: string;
      readonly nutTerms: readonly LpTerm[];
      readonly baseInput: ComputeConstraintRubberBandInput;
      readonly baseRb: ReturnType<typeof computeConstraintRubberBand>;
      readonly pWeight: number;
    }
    const rbCandidates: RbCandidate[] = [];

    for (const c of activeConstraints) {
      if (singleTargetFiberBandNutrients.has(c.nutrientId)) continue;
      const eff = resolveEffectiveConstraintBounds(c, singleTargetMode, requirement.species);
      const nutTerms = filterNonZeroTerms(
        normalized.map((ing, idx) => ({
          varName: ingVarNames[idx]!,
          coeff: nutValue(ing, c.nutrientId),
        })),
      );
      if (nutTerms.length === 0) continue;

      let stochasticMinShift = 0;
      if (rbAnchorX && eff.min !== undefined) {
        const sigmas = normalized.map((ing) => resolveIngredientStdDev(ing, c.nutrientId));
        const reqVar = resolveRequirementVariance(c.requirementStdDev);
        if (reqVar > 0 || sigmas.some((s) => s > 0)) {
          const kappa = computeKappa(c.targetProbability, c.useCantelli);
          let variance = reqVar + 1e-12;
          for (let j = 0; j < sigmas.length; j++) {
            const xj = rbAnchorX.get(ingVarNames[j]!) ?? 0;
            variance += (sigmas[j] ?? 0) ** 2 * xj * xj;
          }
          stochasticMinShift = kappa * Math.sqrt(variance);
        }
      }

      const profile = resolveNutrientRubberBandProfile(
        c.nutrientId,
        requirement.species,
        customNutrientMap.get(c.nutrientId),
        config.rubberBandOverrides?.[c.nutrientId],
      );
      const goalTarget = goalTargetByNutrient.get(c.nutrientId);

      const constraintTier = normalizeConstraintTier(c.tier);
      const baseInput: ComputeConstraintRubberBandInput = {
        constraint: c,
        ...(eff.min !== undefined ? { effMin: eff.min } : {}),
        ...(eff.max !== undefined ? { effMax: eff.max } : {}),
        ...(stochasticMinShift > 0 ? { stochasticMinShift } : {}),
        ...(goalTarget !== undefined ? { goalTarget } : {}),
        ...(useGoals ? { goalModeDamping: RUBBER_BAND_GOAL_MODE_DAMPING } : {}),
        tier: constraintTier,
        profile,
        priceAnchor,
        costObjFactor,
        strength: rubberBandStrength,
      };
      const baseRb = computeConstraintRubberBand(baseInput);
      if (!baseRb.over && !baseRb.under) continue;

      rbCandidates.push({
        nutrientId: c.nutrientId,
        nutTerms,
        baseInput,
        baseRb,
        pWeight: getPriorityGoalWeight(constraintTier),
      });
    }

    for (const entry of rbCandidates) {
      const priorityMultiplier = Math.min(8, Math.max(0.15, entry.pWeight));
      const rb =
        Math.abs(priorityMultiplier - 1) <= 1e-12
          ? entry.baseRb
          : computeConstraintRubberBand({ ...entry.baseInput, priorityMultiplier });
      const { nutTerms, nutrientId } = entry;

      if (rb.over) {
        const idx = rbCounter++;
        const v1 = `rbo1_${idx}`;
        const v2 = `rbo2_${idx}`;
        variables.push(
          {
            varName: v1,
            role: "rubber_band_over",
            objectiveCoeff: rb.over.stage1ObjCoeff,
            lower: 0,
            upper: rb.over.stage1Cap,
          },
          {
            varName: v2,
            role: "rubber_band_over",
            objectiveCoeff: rb.over.stage2ObjCoeff,
            lower: 0,
            upper: null,
          },
        );
        rows.push({
          name: nextRowName("rb_over"),
          terms: [...nutTerms, { varName: v1, coeff: -1 }, { varName: v2, coeff: -1 }],
          sense: "<=",
          rhs: rb.over.threshold,
          meta: {
            kind: "rubber_band_over",
            nutrientId,
            softMax: rb.over.threshold,
            referenceValue: rb.over.referenceValue,
          },
        });
        rubberBandActive = true;
      }

      if (rb.under) {
        const idx = rbCounter++;
        const v1 = `rbu1_${idx}`;
        const v2 = `rbu2_${idx}`;
        variables.push(
          {
            varName: v1,
            role: "rubber_band_under",
            objectiveCoeff: rb.under.stage1ObjCoeff,
            lower: 0,
            upper: rb.under.stage1Cap,
          },
          {
            varName: v2,
            role: "rubber_band_under",
            objectiveCoeff: rb.under.stage2ObjCoeff,
            lower: 0,
            upper: null,
          },
        );
        rows.push({
          name: nextRowName("rb_under"),
          terms: [...nutTerms, { varName: v1, coeff: 1 }, { varName: v2, coeff: 1 }],
          sense: ">=",
          rhs: rb.under.threshold,
          meta: {
            kind: "rubber_band_under",
            nutrientId,
            softMin: rb.under.threshold,
            referenceValue: rb.under.referenceValue,
          },
        });
        rubberBandActive = true;
      }
    }
  }

  // 6. PR-03: lantai penyebut fraksional Σ e_j x_j >= ε (guard 0/0 Charnes-Cooper).
  if (fractional) {
    const denFloor =
      fractional.denominatorEpsilon !== undefined &&
      Number.isFinite(fractional.denominatorEpsilon) &&
      fractional.denominatorEpsilon > 0
        ? fractional.denominatorEpsilon
        : DENOMINATOR_FLOOR;
    const denTerms = filterNonZeroTerms(
      normalized.map((ing, idx) => ({
        varName: ingVarNames[idx]!,
        coeff: nutValue(ing, fractional.nutrientId),
      })),
    );
    rows.push({
      name: nextRowName("den_floor"),
      terms: denTerms,
      sense: ">=",
      rhs: denFloor,
      meta: {
        kind: "denominator_floor",
        nutrientId: fractional.nutrientId,
        floor: denFloor,
      },
    });
  }

  const isPureCostObjective =
    !fractional &&
    !useChebyshev &&
    !useGoals &&
    !elasticMode &&
    !rubberBandActive &&
    singleTargetFiberBandNutrients.size === 0 &&
    costObjFactor === 1;

  return {
    basis: config.activeBasis,
    elasticMode,
    elasticPenaltyM,
    optimizationMode: config.optimizationMode,
    costObjFactor,
    isPureCostObjective,
    rubberBandActive,
    fractionalActive: fractional != null,
    stochasticActive: options.stochastic !== undefined,
    normalizedIngredients: normalized,
    ingredientVarMap,
    variables,
    rows,
  };
}
