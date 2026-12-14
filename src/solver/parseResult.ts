import type {
  BoundDualItem,
  CompositionItem,
  ConflictDiagnostic,
  FormulationConfig,
  FormulationResult,
  Ingredient,
  NutrientResult,
  NutrientStatus,
  OpportunityCostItem,
  PriceRange,
  Requirement,
} from "../types";
import { computeAsFedFractions } from "../utils/basis";
import { isDerivedNutrient } from "../utils/equations";
import { MAX_BOUND_OVER_TOLERANCE, RATIO_DENOMINATOR_FLOOR } from "./buildModel";
import type { LpSolveOutput } from "./highsTypes";
import {
  BASIC_NUTRIENT_IDS,
  BETN_NUTRIENT_IDS,
  DIGESTIBLE_NUTRIENT_IDS,
  evaluateNutrientTargetStatus,
  isAnfOrPhysicalMaxNutrient,
  isHardZeroMaxTolerance,
  isUpperBoundOnlyNutrient,
  NDF_NUTRIENT_IDS,
  normalizeConstraintTier,
  resolveActiveConstraints,
  resolveEffectiveConstraintBounds,
  resolveEffectiveInclusion,
  resolveEffectivePricePerKg,
  resolveIngredientStdDev,
  resolveMaxBoundOverAllowance,
  resolveRequirementVariance,
  resolveSafeNutrientValue,
  resolveSingleModeGreenBounds,
  resolveSingleTargetValue,
} from "./modelHelpers";
import { computeIngredientEnzymeUplift } from "./enzymes";
import { evaluateRumenBiology } from "./rumenEvaluator";
import { computeKappa } from "./stochastic";
import type { LpModel } from "./types";

const VERIFY_TOL = 1e-6;
const PRIMAL_ZERO_EPS = 1e-7;
const DUAL_ZERO_EPS = 1e-6;
/** Batas kewajaran nilai ekonomi (Rp/kg) agar dual non-moneter (Big-M / Chebyshev) tidak pernah tampil triliunan. */
const MAX_SANE_ECONOMIC_PRICE = 1_000_000;

function hasDirectMonetaryCostObjective(model: LpModel): boolean {
  // Izinkan ekstraksi priceRange & opportunityCosts pada Mode 1 murni maupun Mode 1 + Rubber Band (costObjFactor === 1),
  // karena koefisien objektif variabel bahan x_j tetap bersatuan murni Rp/kg sehingga ranging & reduced cost koheren dengan basis aktual.
  return (
    model.isPureCostObjective ||
    (model.optimizationMode === 1 &&
      model.rubberBandActive &&
      !model.elasticMode &&
      !model.fractionalActive &&
      model.costObjFactor === 1)
  );
}

function modelDeltaToAsFedPrice(
  valueModelObj: number,
  dryMatterPct: number,
  model: LpModel,
  maxEconomicPrice: number = MAX_SANE_ECONOMIC_PRICE,
): number | null {
  if (
    !Number.isFinite(valueModelObj) ||
    model.costObjFactor <= 0 ||
    !hasDirectMonetaryCostObjective(model)
  ) {
    return null;
  }
  const modelBasisPrice = valueModelObj / model.costObjFactor;
  const afPrice =
    model.basis === "dry_matter" ? modelBasisPrice * (dryMatterPct / 100) : modelBasisPrice;
  if (!Number.isFinite(afPrice) || Math.abs(afPrice) > maxEconomicPrice) return null;
  // Nilai batas bawah negatif (< 0) berarti basis tidak berubah sampai harga Rp 0 (bukan breakpoint di Rp 0).
  if (afPrice < 0) return null;
  return afPrice;
}

function collectDisplayNutrientIds(
  requirement: Requirement,
  config: FormulationConfig,
): readonly string[] {
  const customIds = new Set((config.customNutrients ?? []).map((n) => n.id));
  const seen = new Set<string>([
    ...BASIC_NUTRIENT_IDS,
    ...customIds,
    ...(config.showNdf === true ? NDF_NUTRIENT_IDS : []),
    ...(config.showBetn === true ? BETN_NUTRIENT_IDS : []),
  ]);
  const addIfVisible = (nutId: string, isAdvanceFlag?: boolean) => {
    const isBasic = BASIC_NUTRIENT_IDS.has(nutId);
    const isDerived = isDerivedNutrient(nutId);
    const isExplicitCustom =
      customIds.has(nutId) || (!isBasic && !isDerived && isAdvanceFlag === false);
    const isOptionalVisible =
      (config.showNdf === true && NDF_NUTRIENT_IDS.has(nutId)) ||
      (config.showBetn === true && BETN_NUTRIENT_IDS.has(nutId));
    if (DIGESTIBLE_NUTRIENT_IDS.has(nutId) && !config.enableDigestibleBasis) return;
    if (isBasic || isDerived || isExplicitCustom || isOptionalVisible) {
      seen.add(nutId);
      return;
    }
    if (config.enableAdvanceNutrients) {
      seen.add(nutId);
    }
  };
  for (const c of requirement.constraints) {
    addIfVisible(c.nutrientId, c.isAdvance);
  }
  if (config.fractionalObjective) {
    addIfVisible(config.fractionalObjective.nutrientId);
  }
  for (const r of requirement.ratios ?? []) {
    addIfVisible(r.numerator);
    addIfVisible(r.denominator);
  }
  return Array.from(seen);
}

export function buildInfeasibleResult(
  config: FormulationConfig,
  conflicts: readonly ConflictDiagnostic[],
  messages: readonly string[],
  extras: Pick<FormulationResult, "iis"> = {},
): FormulationResult {
  return {
    status: "infeasible",
    basis: config.activeBasis,
    costPerKg: null,
    costPerKgAsFed: null,
    batchTotalCost: null,
    batchSizeKg: config.batchSizeKg,
    composition: [],
    nutrients: [],
    opportunityCosts: [],
    boundDuals: [],
    conflicts,
    messages,
    solvedAt: new Date().toISOString(),
    ...extras,
  };
}

function computeRelaxationPenalty(model: LpModel, output: LpSolveOutput): number {
  let total = 0;
  for (const v of model.variables) {
    if (v.role !== "elastic_pos" && v.role !== "elastic_neg") continue;
    const col = output.solution.Columns[v.varName];
    const primal = col && "Primal" in col ? col.Primal : 0;
    if (!Number.isFinite(primal) || primal <= 0) continue;
    total += v.objectiveCoeff * primal;
  }
  return total;
}

function computeRubberBandPenalty(model: LpModel, output: LpSolveOutput): number {
  let total = 0;
  for (const v of model.variables) {
    if (v.role !== "rubber_band_over" && v.role !== "rubber_band_under") continue;
    const col = output.solution.Columns[v.varName];
    const primal = col && "Primal" in col ? col.Primal : 0;
    if (!Number.isFinite(primal) || primal <= 0) continue;
    total += v.objectiveCoeff * primal;
  }
  // Normalisasi dengan costObjFactor agar selalu bersatuan konsisten (ekuivalen Rp/kg basis model) di Mode 1–4.
  return model.costObjFactor > 0 ? total / model.costObjFactor : total;
}

export function parseHighsResult(
  model: LpModel,
  output: LpSolveOutput,
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  precheckWarnings: readonly ConflictDiagnostic[],
): FormulationResult {
  const { solution, ranging } = output;

  if (solution.Status !== "Optimal") {
    const msg = `HiGHS mengembalikan status "${solution.Status}". Formulasi tidak dapat dipenuhi dengan batas saat ini.`;
    return buildInfeasibleResult(
      config,
      [
        ...precheckWarnings,
        {
          code: "SOLVER_INFEASIBLE",
          severity: "error",
          message: msg,
          suggestion:
            "Aktifkan Mode Toleransi Target atau longgarkan target nutrien / batas maksimal bahan yang terlalu ketat.",
        },
      ],
      [msg],
    );
  }

  const rawByVar = new Map<string, number>();
  const ingVars = model.variables.filter((v) => v.role === "ingredient");
  let rawSum = 0;

  for (const v of ingVars) {
    const col = solution.Columns[v.varName];
    const primal = col && "Primal" in col ? col.Primal : 0;
    if (
      !Number.isFinite(primal) ||
      primal < v.lower - VERIFY_TOL ||
      (v.upper !== null && primal > v.upper + VERIFY_TOL)
    ) {
      const msg = `Verifikasi pasca-solve gagal: proporsi variabel ${v.varName} (${primal}) berada di luar batas [${v.lower}, ${v.upper ?? "∞"}].`;
      return buildInfeasibleResult(
        config,
        [...precheckWarnings, { code: "SOLVER_INFEASIBLE", severity: "error", message: msg }],
        [msg],
      );
    }
    rawByVar.set(v.varName, primal);
    rawSum += primal;
  }

  if (Math.abs(rawSum - 1) > VERIFY_TOL) {
    const msg = `Verifikasi kesetimbangan massa gagal: Σx = ${rawSum.toFixed(6)} (harus 1 ± 1e-6).`;
    return buildInfeasibleResult(
      config,
      [...precheckWarnings, { code: "SOLVER_INFEASIBLE", severity: "error", message: msg }],
      [msg],
    );
  }

  const rawIngredientMap = new Map(ingredients.map((i) => [i.id, i]));
  const maxActivePriceAf = ingredients.reduce((acc, ing) => {
    if (ing.isActive === false) return acc;
    const p = resolveEffectivePricePerKg(ing);
    return Number.isFinite(p) && p > acc ? p : acc;
  }, 0);
  const maxSaneEconomicPrice = Math.max(MAX_SANE_ECONOMIC_PRICE, maxActivePriceAf * 10);
  const activeNormalized = model.normalizedIngredients;
  const activeConstraints = resolveActiveConstraints(requirement, config);
  const constraintMap = new Map(activeConstraints.map((c) => [c.nutrientId, c]));

  const nutrientDualMap = new Map<string, number>();
  const nutrientRhsRangeMap = new Map<string, { min: number | null; max: number | null }>();
  const nutrientDegenerateMap = new Map<string, boolean>();
  const rowViolations: string[] = [];
  let anyConstraintViolated = false;
  let anyOutsideToleranceViolated = false;
  let usedToleranceWithinGreenBox = false;
  const violatedDetails: ConflictDiagnostic[] = [];

  // Periksa slack elastis aktif pada seluruh baris (termasuk nutrien stokastik, rasio, dan grup)
  const elasticSlackByNutrient = new Map<string, { neg: number; pos: number }>();
  const getColPrimal = (varName: string | undefined): number => {
    if (!varName) return 0;
    const col = solution.Columns[varName];
    const p = col && "Primal" in col ? col.Primal : 0;
    return Number.isFinite(p) ? p : 0;
  };

  model.rows.forEach((row, rIdx) => {
    const slackNeg = getColPrimal(row.slackNegVar);
    const slackPos = getColPrimal(row.slackPosVar);
    if (slackNeg > VERIFY_TOL || slackPos > VERIFY_TOL) {
      anyConstraintViolated = true;
      if (
        row.meta.kind === "nutrient_min" ||
        row.meta.kind === "nutrient_max" ||
        row.meta.kind === "nutrient_eq"
      ) {
        const prev = elasticSlackByNutrient.get(row.meta.nutrientId) ?? { neg: 0, pos: 0 };
        elasticSlackByNutrient.set(row.meta.nutrientId, {
          neg: Math.max(prev.neg, slackNeg),
          pos: Math.max(prev.pos, slackPos),
        });
      }
    }

    if (
      row.meta.kind !== "nutrient_min" &&
      row.meta.kind !== "nutrient_max" &&
      row.meta.kind !== "nutrient_eq"
    ) {
      return;
    }
    const solvedRow = solution.Rows[rIdx];
    if (!solvedRow || !("Status" in solvedRow) || !("Dual" in solvedRow)) return;

    const rowPrimal =
      "Primal" in solvedRow && typeof solvedRow.Primal === "number" ? solvedRow.Primal : null;
    // Bandingkan ke row.rhs (bukan boundValue) agar akurat untuk kendala stokastik yang menggeser RHS.
    const atBound = rowPrimal !== null && Math.abs(rowPrimal - row.rhs) <= 1e-6;
    const isActiveOrAtBound = solvedRow.Status !== "BS" || atBound;

    let zeroMarginDegenerate = false;
    if (
      model.isPureCostObjective &&
      !model.fractionalActive &&
      !model.stochasticActive &&
      ranging &&
      isActiveOrAtBound
    ) {
      const bDown = ranging.rowBoundDown[rIdx];
      const bUp = ranging.rowBoundUp[rIdx];
      const prev = nutrientRhsRangeMap.get(row.meta.nutrientId);
      const down = typeof bDown === "number" && Number.isFinite(bDown) ? bDown : null;
      const up = typeof bUp === "number" && Number.isFinite(bUp) ? bUp : null;
      if (
        (down !== null && Math.abs(down - row.rhs) <= 1e-6) ||
        (up !== null && Math.abs(up - row.rhs) <= 1e-6)
      ) {
        zeroMarginDegenerate = true;
      }
      const next = {
        min:
          prev?.min !== null && prev?.min !== undefined && down !== null
            ? Math.max(prev.min, down)
            : (down ?? prev?.min ?? null),
        max:
          prev?.max !== null && prev?.max !== undefined && up !== null
            ? Math.min(prev.max, up)
            : (up ?? prev?.max ?? null),
      };
      nutrientRhsRangeMap.set(row.meta.nutrientId, next);
    }

    if (solvedRow.Status === "BS") {
      if (
        model.isPureCostObjective &&
        !model.fractionalActive &&
        atBound &&
        !nutrientDegenerateMap.has(row.meta.nutrientId)
      ) {
        nutrientDegenerateMap.set(row.meta.nutrientId, true);
      }
      return;
    }
    if (model.costObjFactor <= 0 || model.fractionalActive || !model.isPureCostObjective) return;

    const rawDual = solvedRow.Dual;
    if (!Number.isFinite(rawDual)) return;

    const priceDual = rawDual / model.costObjFactor;
    if (!Number.isFinite(priceDual) || Math.abs(priceDual) > maxSaneEconomicPrice) return;

    if (Math.abs(priceDual) <= DUAL_ZERO_EPS || zeroMarginDegenerate) {
      if (!nutrientDegenerateMap.has(row.meta.nutrientId) || zeroMarginDegenerate) {
        nutrientDegenerateMap.set(row.meta.nutrientId, true);
      }
      if (Math.abs(priceDual) > DUAL_ZERO_EPS) {
        const prev = nutrientDualMap.get(row.meta.nutrientId) ?? 0;
        nutrientDualMap.set(row.meta.nutrientId, prev + priceDual);
      }
    } else {
      nutrientDegenerateMap.set(row.meta.nutrientId, false);
      const prev = nutrientDualMap.get(row.meta.nutrientId) ?? 0;
      nutrientDualMap.set(row.meta.nutrientId, prev + priceDual);
    }
  });

  // Hitung dan laporkan nutrientValues pada gabungan penuh: nutrien tampilan + seluruh activeConstraints + rasio aktif + objektif fraksional.
  const displayNutrientIds = collectDisplayNutrientIds(requirement, config);
  const resultNutrientIdSet = new Set<string>(displayNutrientIds);
  for (const c of activeConstraints) {
    resultNutrientIdSet.add(c.nutrientId);
  }
  for (const r of requirement.ratios ?? []) {
    if (r.min !== undefined || r.max !== undefined) {
      resultNutrientIdSet.add(r.numerator);
      resultNutrientIdSet.add(r.denominator);
    }
  }
  if (config.fractionalObjective) {
    resultNutrientIdSet.add(config.fractionalObjective.nutrientId);
  }
  const evalNutrientIdSet = resultNutrientIdSet;

  const nutrientValues = new Map<string, number>();
  let maxHardCeilingViolated = false;
  let maxHardCeilingTargetId: string | undefined;
  const maxHardCeilingMessages: string[] = [];
  let hardP1Violated = false;
  const hardP1Messages: string[] = [];
  const customNutrientMap = new Map((config.customNutrients ?? []).map((n) => [n.id, n]));

  for (const nutId of evalNutrientIdSet) {
    let val = 0;
    for (const ing of activeNormalized) {
      const varName = model.ingredientVarMap.get(ing.id);
      const frac = varName ? (rawByVar.get(varName) ?? 0) : 0;
      const uplift = computeIngredientEnzymeUplift(
        ing,
        nutId,
        config.enzymes,
        config.enzymeSubAdditiveCap,
      );
      val += frac * (resolveSafeNutrientValue(ing, nutId) + uplift);
    }
    if (!Number.isFinite(val)) {
      const msg = `Verifikasi pasca-solve gagal: nilai terhitung nutrien "${nutId}" tidak berhingga (${String(val)}).`;
      return buildInfeasibleResult(
        config,
        [...precheckWarnings, { code: "SOLVER_INFEASIBLE", severity: "error", message: msg }],
        [msg],
      );
    }
    nutrientValues.set(nutId, val);
  }

  const resultNutrientIds = Array.from(resultNutrientIdSet);
  const singleTargetMode = config.targetInputMode === "single";
  const xVecAll = activeNormalized.map((ing) => {
    const varName = model.ingredientVarMap.get(ing.id);
    return varName ? (rawByVar.get(varName) ?? 0) : 0;
  });

  const nutrientResults: NutrientResult[] = resultNutrientIds.map((nutId) => {
    const val = nutrientValues.get(nutId) ?? 0;
    const constraint = constraintMap.get(nutId);
    const effBounds = constraint
      ? resolveEffectiveConstraintBounds(constraint, singleTargetMode, requirement.species)
      : undefined;
    const min = effBounds?.min;
    const max = effBounds?.max;
    const isEqConstraint = min !== undefined && max !== undefined && Math.abs(min - max) <= 1e-9;
    const rhsRange = nutrientRhsRangeMap.get(nutId);

    // PR-04: margin stokastik κ·sqrt(V(x)) hanya berlaku pada kendala pertidaksamaan ketika SLP aktif (bukan eq).
    let stochasticMargin: number | undefined;
    if (
      model.stochasticActive === true &&
      config.enableStochasticSlp === true &&
      constraint &&
      !isEqConstraint &&
      (min !== undefined || max !== undefined)
    ) {
      const sigmas = activeNormalized.map((ing) => resolveIngredientStdDev(ing, nutId));
      const reqVar = resolveRequirementVariance(constraint.requirementStdDev);
      if (reqVar > 0 || sigmas.some((s) => s > 0)) {
        const kappa = computeKappa(constraint.targetProbability, constraint.useCantelli);
        let variance = reqVar + 1e-12;
        for (let j = 0; j < sigmas.length; j++) {
          variance += (sigmas[j] ?? 0) ** 2 * (xVecAll[j] ?? 0) ** 2;
        }
        stochasticMargin = kappa * Math.sqrt(variance);
      }
    }

    const effectiveMargin = stochasticMargin ?? 0;
    const hasStochasticMargin = effectiveMargin > 0;
    const nutSlack = elasticSlackByNutrient.get(nutId);

    let status: NutrientStatus = "unconstrained";
    let deviation: number | undefined;
    const resolvedSingleTarget =
      constraint && singleTargetMode ? resolveSingleTargetValue(constraint) : null;

    if (constraint) {
      const customMeta = customNutrientMap.get(nutId);
      const isAnfHard = isAnfOrPhysicalMaxNutrient(nutId, customMeta);
      const isUpperOnly = isUpperBoundOnlyNutrient(nutId, constraint);
      const isP1 = normalizeConstraintTier(constraint.tier) === "P1";
      const allowBoundTol =
        config.enableElasticFallback !== false && !(model.stochasticActive && hasStochasticMargin);

      const singleGreen = singleTargetMode
        ? resolveSingleModeGreenBounds(constraint, requirement.species, customMeta, allowBoundTol)
        : null;
      const checkMin = singleTargetMode ? singleGreen?.min : min;
      const checkMax = singleTargetMode ? singleGreen?.max : max;

      const belowMin =
        checkMin !== undefined &&
        (val - effectiveMargin < checkMin - VERIFY_TOL || (nutSlack?.neg ?? 0) > VERIFY_TOL);
      const aboveMax =
        checkMax !== undefined &&
        (val + effectiveMargin > checkMax + VERIFY_TOL || (nutSlack?.pos ?? 0) > VERIFY_TOL);

      const evaluated = evaluateNutrientTargetStatus({
        nutrientId: nutId,
        actual: val,
        min,
        max,
        ...(constraint.idealTarget !== undefined ? { idealTarget: constraint.idealTarget } : {}),
        singleMode: singleTargetMode,
        singleTarget: resolvedSingleTarget,
        isUpperOnly,
        species: requirement.species,
        customNutrient: customMeta,
        ...(effectiveMargin > 0 ? { stochasticMargin: effectiveMargin } : {}),
        allowBoundTolerance: allowBoundTol,
        tier: constraint.tier,
      });

      status = evaluated.status;
      deviation = evaluated.deviation;

      // Sinkronisasi 100% antara status solver LP dan indikator hijau/merah UI:
      // setiap nutrien merah (`below_min`/`above_max`) pada sisi batas yang memang berlaku ditandai sebagai pelanggaran
      // sehingga Pass 1 jatuh ke Pass 2 elastik dan tidak pernah mengeluarkan status `optimal` palsu.
      // (Pada Mode Rentang dengan `min`-only tanpa `max`, kelebihan di atas `min` bukan pelanggaran batas max.)
      const isHardCeilingMax =
        !singleTargetMode || (singleGreen !== null && !singleGreen.isSoftUpper);
      const allowRelaxP1Row = singleTargetMode && model.elasticMode && !isAnfHard;
      const ignoreStrictMaxOnlyRuminantCfLow =
        singleTargetMode &&
        singleGreen?.isRuminantCf === true &&
        singleGreen.isUpperOnly &&
        !config.enableElasticFallback;
      const effectiveEvalBelowMin =
        evaluated.status === "below_min" &&
        !ignoreStrictMaxOnlyRuminantCfLow &&
        (singleTargetMode || min !== undefined);
      const effectiveEvalAboveMax =
        evaluated.status === "above_max" &&
        (singleTargetMode
          ? config.enableElasticFallback !== false || !singleGreen?.isSoftUpper || isP1
          : max !== undefined);

      // Deteksi pemanfaatan toleransi ±2,5% yang masih berstatus hijau ("met") agar pesan status jujur.
      if (evaluated.status === "met" && allowBoundTol) {
        if (singleTargetMode && resolvedSingleTarget !== null) {
          if (
            (!isUpperOnly && val - effectiveMargin < resolvedSingleTarget - VERIFY_TOL) ||
            (isUpperOnly && val + effectiveMargin > resolvedSingleTarget + VERIFY_TOL)
          ) {
            usedToleranceWithinGreenBox = true;
          }
        } else {
          if (
            (min !== undefined && val - effectiveMargin < min - VERIFY_TOL) ||
            (max !== undefined && val + effectiveMargin > max + VERIFY_TOL)
          ) {
            usedToleranceWithinGreenBox = true;
          }
        }
      }

      if (effectiveEvalBelowMin || (belowMin && checkMin !== undefined)) {
        anyConstraintViolated = true;
        const refMin = checkMin ?? resolvedSingleTarget ?? min ?? 0;
        rowViolations.push(`${nutId} kurang (${val.toFixed(2)} < ${refMin.toFixed(2)})`);
        if (effectiveEvalBelowMin) {
          anyOutsideToleranceViolated = true;
          if (isP1 && !allowRelaxP1Row) {
            hardP1Violated = true;
            hardP1Messages.push(
              `Kendala keras P1 "${nutId}" tidak terpenuhi (${(val - effectiveMargin).toFixed(4)} < min ${refMin.toFixed(4)}).`,
            );
          }
          violatedDetails.push({
            code: "NUTRIENT_UNREACHABLE",
            severity: "warning",
            targetId: nutId,
            message: isP1
              ? `Prioritas P1 "${nutId}" belum tercapai penuh (${val.toFixed(2)} vs target ${refMin.toFixed(2)}) karena batas bahan aktif.`
              : `Nutrien "${nutId}" berada di bawah target minimum (${val.toFixed(2)} vs target ${refMin.toFixed(2)}).`,
          });
        }
      }

      if (effectiveEvalAboveMax || (aboveMax && checkMax !== undefined)) {
        anyConstraintViolated = true;
        const refMax = checkMax ?? resolvedSingleTarget ?? max ?? 0;
        rowViolations.push(`${nutId} berlebih (${val.toFixed(2)} > ${refMax.toFixed(2)})`);
        if (isHardCeilingMax && max !== undefined) {
          const strictZeroMax =
            isAnfHard ||
            (!allowRelaxP1Row && isHardZeroMaxTolerance(nutId, constraint.tier, customMeta));
          const maxAllowedOver = strictZeroMax
            ? 0
            : resolveMaxBoundOverAllowance(nutId, max, MAX_BOUND_OVER_TOLERANCE);
          const maxAllowedCap = max + maxAllowedOver;
          if (val + effectiveMargin > maxAllowedCap + VERIFY_TOL) {
            maxHardCeilingViolated = true;
            maxHardCeilingTargetId = maxHardCeilingTargetId ?? nutId;
            maxHardCeilingMessages.push(
              strictZeroMax
                ? `Nutrien batas keras "${nutId}" melampaui plafon maksimal 0% (${(val + effectiveMargin).toFixed(4)} > maks ${max.toFixed(4)}).`
                : `Nutrien "${nutId}" melampaui batas toleransi maksimal +2,5% (${(val + effectiveMargin).toFixed(2)} > plafon ${maxAllowedCap.toFixed(2)}).`,
            );
          }
        }
        if (effectiveEvalAboveMax) {
          anyOutsideToleranceViolated = true;
          if (isP1 && !allowRelaxP1Row) {
            hardP1Violated = true;
            hardP1Messages.push(
              `Kendala keras P1 "${nutId}" melampaui batas (${(val + effectiveMargin).toFixed(4)} > max ${refMax.toFixed(4)}).`,
            );
          }
          violatedDetails.push({
            code: "NUTRIENT_UNREACHABLE",
            severity: "warning",
            targetId: nutId,
            message: isP1
              ? `Prioritas P1 "${nutId}" melampaui batas target (${val.toFixed(2)} vs batas ${refMax.toFixed(2)}) karena batas bahan aktif.`
              : `Nutrien "${nutId}" melampaui batas maksimum (${val.toFixed(2)} vs batas ${refMax.toFixed(2)}).`,
          });
        }
      }
    }

    const shadowPrice = nutrientDualMap.get(nutId);
    const isDegenerate = nutrientDegenerateMap.get(nutId);

    return {
      nutrientId: nutId,
      value: val,
      status,
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      ...(resolvedSingleTarget !== null ? { target: resolvedSingleTarget } : {}),
      ...(deviation !== undefined ? { deviation } : {}),
      ...(shadowPrice !== undefined ? { shadowPrice } : {}),
      ...(isDegenerate !== undefined ? { isDegenerate } : {}),
      ...(rhsRange ? { rhsRange } : {}),
      ...(stochasticMargin !== undefined ? { stochasticMargin } : {}),
    };
  });

  // Verifikasi rasio nutrien (termasuk larangan penyebut < RATIO_DENOMINATOR_FLOOR - VERIFY_TOL / 0/0)
  for (const ratio of requirement.ratios ?? []) {
    if (ratio.min === undefined && ratio.max === undefined) continue;
    const isP1Ratio = normalizeConstraintTier(ratio.tier) === "P1";
    const numVal = nutrientValues.get(ratio.numerator) ?? 0;
    const denVal = nutrientValues.get(ratio.denominator) ?? 0;
    if (
      !Number.isFinite(numVal) ||
      !Number.isFinite(denVal) ||
      denVal < RATIO_DENOMINATOR_FLOOR - VERIFY_TOL
    ) {
      anyConstraintViolated = true;
      anyOutsideToleranceViolated = true;
      if (isP1Ratio) {
        hardP1Violated = true;
        hardP1Messages.push(
          `Kendala keras P1 rasio ${ratio.numerator}:${ratio.denominator} tidak valid (penyebut "${ratio.denominator}" < ${RATIO_DENOMINATOR_FLOOR}).`,
        );
      }
      rowViolations.push(
        `Rasio ${ratio.numerator}:${ratio.denominator} tidak valid (penyebut "${ratio.denominator}" < ${RATIO_DENOMINATOR_FLOOR})`,
      );
      violatedDetails.push({
        code: "NUTRIENT_UNREACHABLE",
        severity: "warning",
        targetId: `${ratio.numerator}:${ratio.denominator}`,
        message: `Penyebut rasio ${ratio.numerator}:${ratio.denominator} ("${ratio.denominator}") bernilai ${denVal.toFixed(6)} (< ${RATIO_DENOMINATOR_FLOOR}).`,
      });
      continue;
    }
    const actualRatio = numVal / denVal;
    const ratioTargetId = `${ratio.numerator}:${ratio.denominator}`;
    if (ratio.min !== undefined && numVal < ratio.min * denVal - VERIFY_TOL) {
      anyConstraintViolated = true;
      anyOutsideToleranceViolated = true;
      if (isP1Ratio) {
        hardP1Violated = true;
        hardP1Messages.push(
          `Kendala keras P1 rasio ${ratioTargetId} (${actualRatio.toFixed(2)}:1) di bawah batas minimum ${ratio.min}:1.`,
        );
      }
      rowViolations.push(`Rasio ${ratioTargetId} di bawah ${ratio.min}`);
      violatedDetails.push({
        code: "NUTRIENT_UNREACHABLE",
        severity: "warning",
        targetId: ratioTargetId,
        message: `Rasio ${ratioTargetId} (${actualRatio.toFixed(2)}:1) berada di bawah batas minimum ${ratio.min}:1.`,
      });
    }
    if (ratio.max !== undefined && numVal > ratio.max * denVal + VERIFY_TOL) {
      anyConstraintViolated = true;
      anyOutsideToleranceViolated = true;
      if (isP1Ratio) {
        hardP1Violated = true;
        hardP1Messages.push(
          `Kendala keras P1 rasio ${ratioTargetId} (${actualRatio.toFixed(2)}:1) melampaui batas maksimum ${ratio.max}:1.`,
        );
      }
      rowViolations.push(`Rasio ${ratioTargetId} melampaui ${ratio.max}`);
      violatedDetails.push({
        code: "NUTRIENT_UNREACHABLE",
        severity: "warning",
        targetId: ratioTargetId,
        message: `Rasio ${ratioTargetId} (${actualRatio.toFixed(2)}:1) melampaui batas maksimum ${ratio.max}:1.`,
      });
    }
  }

  // Verifikasi baris grup bahan / kategori (group_min & group_max)
  for (const row of model.rows) {
    if (row.meta.kind !== "group_min" && row.meta.kind !== "group_max") continue;
    let groupFrac = 0;
    for (const term of row.terms) {
      if (term.varName === row.slackNegVar || term.varName === row.slackPosVar) continue;
      groupFrac += term.coeff * (rawByVar.get(term.varName) ?? 0);
    }
    const groupPct = groupFrac * 100;
    const label = row.meta.groupName ?? row.meta.groupId ?? row.meta.category;
    if (row.meta.kind === "group_min" && groupPct < row.meta.boundPct - VERIFY_TOL * 100) {
      anyConstraintViolated = true;
      anyOutsideToleranceViolated = true;
      rowViolations.push(
        `Grup "${label}" kurang (${groupPct.toFixed(2)}% < min ${row.meta.boundPct}%)`,
      );
      violatedDetails.push({
        code: "NUTRIENT_UNREACHABLE",
        severity: "warning",
        ...(row.meta.groupId ? { targetId: row.meta.groupId } : {}),
        message: `Grup bahan "${label}" (${groupPct.toFixed(2)}%) berada di bawah batas minimum ${row.meta.boundPct}%.`,
      });
    } else if (row.meta.kind === "group_max" && groupPct > row.meta.boundPct + VERIFY_TOL * 100) {
      anyConstraintViolated = true;
      anyOutsideToleranceViolated = true;
      rowViolations.push(
        `Grup "${label}" berlebih (${groupPct.toFixed(2)}% > max ${row.meta.boundPct}%)`,
      );
      violatedDetails.push({
        code: "NUTRIENT_UNREACHABLE",
        severity: "warning",
        ...(row.meta.groupId ? { targetId: row.meta.groupId } : {}),
        message: `Grup bahan "${label}" (${groupPct.toFixed(2)}%) melampaui batas maksimum ${row.meta.boundPct}%.`,
      });
    }
  }

  if (maxHardCeilingViolated) {
    const msg = maxHardCeilingMessages.join(" ");
    return buildInfeasibleResult(
      config,
      [
        ...precheckWarnings,
        {
          code: "SOLVER_INFEASIBLE",
          severity: "error",
          ...(maxHardCeilingTargetId !== undefined ? { targetId: maxHardCeilingTargetId } : {}),
          message: msg,
          suggestion:
            "Kurangi bahan penyumbang berlebih atau sesuaikan batas maksimal nutrien (batas ANF/fisik & P1 bersifat keras 0%; nutrien lain maksimal +2,5%).",
        },
      ],
      [msg],
    );
  }

  if (hardP1Violated) {
    const msg = hardP1Messages.join(" ");
    return buildInfeasibleResult(
      config,
      [
        ...precheckWarnings,
        {
          code: "SOLVER_INFEASIBLE",
          severity: "error",
          message: msg,
        },
      ],
      [msg],
    );
  }

  if (anyConstraintViolated && !model.elasticMode) {
    const msg = `Verifikasi toleransi 1e-6 mendeteksi pelanggaran kendala: ${rowViolations.join("; ")}.`;
    return buildInfeasibleResult(
      config,
      [...precheckWarnings, { code: "SOLVER_INFEASIBLE", severity: "error", message: msg }],
      [msg],
    );
  }

  const cleanFractions = activeNormalized.map((ing) => {
    const varName = model.ingredientVarMap.get(ing.id);
    const raw = varName ? (rawByVar.get(varName) ?? 0) : 0;
    return { ingredient: ing, fraction: Math.abs(raw) < PRIMAL_ZERO_EPS ? 0 : raw };
  });
  const asFedMap = computeAsFedFractions(cleanFractions, model.basis);

  let costPerKg = 0;
  let costPerKgAsFed = 0;
  const composition: CompositionItem[] = [];
  const opportunityCosts: OpportunityCostItem[] = [];
  const boundDuals: BoundDualItem[] = [];

  for (const v of ingVars) {
    const ingId = v.ingredientId!;
    const normIng = activeNormalized.find((item) => item.id === ingId)!;
    const rawIng = rawIngredientMap.get(ingId) ?? normIng;
    const rawFrac = rawByVar.get(v.varName) ?? 0;
    const frac = Math.abs(rawFrac) < PRIMAL_ZERO_EPS ? 0 : rawFrac;
    const modelPricePerKg = v.modelPricePerKg ?? 0;
    const costContribution = frac * modelPricePerKg;
    costPerKg += costContribution;

    const col = solution.Columns[v.varName];
    const colIndex = col?.Index;
    const effectivePriceAf =
      model.basis === "dry_matter" ? modelPricePerKg * (rawIng.dryMatter / 100) : modelPricePerKg;
    const asFedFrac = asFedMap.get(ingId) ?? frac;
    const weightKg = asFedFrac * config.batchSizeKg;
    costPerKgAsFed += asFedFrac * effectivePriceAf;

    let priceRange: PriceRange | undefined;
    if (!model.fractionalActive && ranging && colIndex !== undefined && model.costObjFactor > 0) {
      const rawDown = ranging.colCostDown[colIndex];
      const rawUp = ranging.colCostUp[colIndex];
      const minPrice =
        rawDown !== undefined
          ? modelDeltaToAsFedPrice(rawDown, rawIng.dryMatter, model, maxSaneEconomicPrice)
          : null;
      const maxPrice =
        rawUp !== undefined
          ? modelDeltaToAsFedPrice(rawUp, rawIng.dryMatter, model, maxSaneEconomicPrice)
          : null;
      if (minPrice !== null || maxPrice !== null) {
        priceRange = { minPrice, maxPrice };
      }
    }

    composition.push({
      ingredientId: ingId,
      fraction: frac,
      asFedFraction: asFedFrac,
      weightKg,
      costContribution,
      ...(priceRange ? { priceRange } : {}),
    });

    if (
      hasDirectMonetaryCostObjective(model) &&
      !model.fractionalActive &&
      col &&
      "Status" in col &&
      "Dual" in col
    ) {
      const colDualRaw = col.Dual;
      const reducedCostModel =
        model.costObjFactor > 0 && Number.isFinite(colDualRaw)
          ? colDualRaw / model.costObjFactor
          : 0;
      const afScale = model.basis === "dry_matter" ? rawIng.dryMatter / 100 : 1;
      const reducedCostAf = reducedCostModel * afScale;
      const effectiveBounds = resolveEffectiveInclusion(rawIng, config);

      if (
        Number.isFinite(reducedCostAf) &&
        Math.abs(reducedCostAf) <= maxSaneEconomicPrice &&
        col.Status === "LB" &&
        frac <= PRIMAL_ZERO_EPS &&
        reducedCostAf > DUAL_ZERO_EPS
      ) {
        opportunityCosts.push({
          ingredientId: ingId,
          currentPrice: effectivePriceAf,
          opportunityPrice: Math.max(0, effectivePriceAf - reducedCostAf),
          reducedCost: reducedCostAf,
        });
      } else if (
        model.isPureCostObjective &&
        Number.isFinite(reducedCostModel) &&
        Math.abs(reducedCostModel) <= maxSaneEconomicPrice &&
        (col.Status === "LB" || col.Status === "UB" || col.Status === "FX") &&
        Math.abs(reducedCostModel) > DUAL_ZERO_EPS &&
        ((v.effectiveLowerPct !== undefined && v.effectiveLowerPct > 0) ||
          col.Status === "UB" ||
          col.Status === "FX" ||
          effectiveBounds.isLocked)
      ) {
        const boundHit: BoundDualItem["boundHit"] =
          col.Status === "UB" || (col.Status === "FX" && reducedCostModel < 0) ? "max" : "min";

        // ∂Z_model / ∂U_j% = reducedCostModel / 100 (Rp/kg BK per 1% BK saat DM; Rp/kg As-Fed per 1% saat AF)
        boundDuals.push({
          ingredientId: ingId,
          boundHit,
          dualValue: reducedCostModel / 100,
        });
      }
    }
  }

  composition.sort((a, b) => b.fraction - a.fraction);
  opportunityCosts.sort((a, b) => a.reducedCost - b.reducedCost);

  const isNearFeasible = anyOutsideToleranceViolated;
  const finalStatus: FormulationResult["status"] = isNearFeasible ? "near_feasible" : "optimal";
  const allConflicts: readonly ConflictDiagnostic[] = isNearFeasible
    ? [...precheckWarnings, ...violatedDetails]
    : precheckWarnings;

  const relaxationPenalty = isNearFeasible ? computeRelaxationPenalty(model, output) : 0;
  const rubberBandPenalty = model.rubberBandActive ? computeRubberBandPenalty(model, output) : 0;

  let fractionalCost: number | null | undefined;
  if (model.fractionalActive && config.fractionalObjective) {
    const denVal = nutrientValues.get(config.fractionalObjective.nutrientId) ?? 0;
    fractionalCost = denVal > 1e-12 ? costPerKg / denVal : null;
  }

  const fracByIngId = new Map<string, number>();
  for (const item of cleanFractions) {
    fracByIngId.set(item.ingredient.id, item.fraction);
  }
  const rumenEvaluation = evaluateRumenBiology(
    activeNormalized,
    fracByIngId,
    nutrientResults,
    requirement,
    model.basis,
  );

  const batchTotalCost = costPerKgAsFed * config.batchSizeKg;

  const messages: string[] = isNearFeasible
    ? [
        `Mode Toleransi Target aktif: solusi terdekat ditemukan dengan penyesuaian ${rowViolations.length} kendala.`,
      ]
    : (model.elasticMode && anyConstraintViolated) || usedToleranceWithinGreenBox
      ? [
          "Optimasi Linear Programming HiGHS konvergen Optimal (dalam batas toleransi target ±2,5%).",
        ]
      : ["Optimasi Linear Programming HiGHS konvergen Optimal (verifikasi toleransi 1e-6 lolos)."];

  return {
    status: finalStatus,
    basis: config.activeBasis,
    costPerKg,
    costPerKgAsFed,
    batchTotalCost,
    batchSizeKg: config.batchSizeKg,
    composition,
    nutrients: nutrientResults,
    opportunityCosts,
    boundDuals,
    conflicts: allConflicts,
    ...(relaxationPenalty > 0 ? { relaxationPenalty } : {}),
    ...(rubberBandPenalty > VERIFY_TOL ? { rubberBandPenalty } : {}),
    ...(fractionalCost !== undefined ? { fractionalCost } : {}),
    ...(rumenEvaluation ? { rumenEvaluation } : {}),
    messages,
    solvedAt: new Date().toISOString(),
  };
}
