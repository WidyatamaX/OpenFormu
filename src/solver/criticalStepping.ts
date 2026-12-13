import type { FormulationConfig, FormulationResult, Ingredient, Requirement } from "../types";
import { MAX_BOUND_OVER_TOLERANCE } from "./buildModel";
import type { LpRunner } from "./highsTypes";
import {
  normalizeConstraintTier,
  resolveActiveConstraints,
  resolveEffectiveConstraintBounds,
  resolveEffectivePricePerKg,
  resolveMaxBoundOverAllowance,
} from "./modelHelpers";
import { solveFormulationWithRunner, type SolveOptions } from "./solveFormulation";

export interface CriticalStep {
  readonly price: number;
  readonly status: FormulationResult["status"];
  readonly costPerKg: number | null;
  readonly costPerKgAsFed?: number | null;
  readonly composition: FormulationResult["composition"];
}

/** Batas iterasi rantai breakpoint; cukup untuk formula praktis (biasanya < 10 lompatan). */
const MAX_CHAIN = 20;
/** Geser minimal agar tepat melewati breakpoint (basis degenerat) dalam skala Rupiah. */
const STEP_EPS = 1e-4;
/** Batas atas harga wajar default agar stepping tidak pernah melonjak ke angka astronomis. */
const MAX_ABS_LADDER_PRICE = 500_000;
/** Perubahan inklusi minimal (0.01%) agar langkah dianggap bermakna pada tangga harga. */
const MIN_FRAC_CHANGE = 1e-4;

/**
 * Memproyeksikan kendala Mode 1 Angka (`targetInputMode === "single"`) ke bentuk rentang keras
 * (termasuk kendala `idealTarget`-only) agar stepping Mode 1 tetap mempertahankan seluruh batas aktif.
 */
function buildEffectiveSteppingRequirement(
  requirement: Requirement,
  config: FormulationConfig,
): Requirement {
  if (config.targetInputMode !== "single") {
    return requirement;
  }
  const activeIds = new Set(resolveActiveConstraints(requirement, config).map((c) => c.nutrientId));
  return {
    ...requirement,
    constraints: requirement.constraints.map((c) => {
      if (!activeIds.has(c.nutrientId)) return c;
      const eff = resolveEffectiveConstraintBounds(c, true, requirement.species);
      const { min: _oldMin, max: _oldMax, ...rest } = c;
      void _oldMin;
      void _oldMax;
      return {
        ...rest,
        ...(eff.min !== undefined ? { min: eff.min } : {}),
        ...(eff.max !== undefined ? { max: eff.max } : {}),
      };
    }),
  };
}

/**
 * Ketika pass keras infeasible tetapi Mode Toleransi Target (`±2,5%`) menghasilkan solusi `optimal`,
 * longgarkan HANYA batas nutrien yang memakai kelonggaran `<= 2,5%` (tetap menghormati P1 min/eq keras)
 * menjadi kendala keras ekuivalen sehingga tangga harga dapat berjalan murni dalam Rupiah/kg tanpa distorsi Big-M.
 */
function buildToleranceHardenedRequirement(
  requirement: Requirement,
  elasticResult: FormulationResult,
): Requirement {
  const actualMap = new Map(elasticResult.nutrients.map((n) => [n.nutrientId, n.value]));
  return {
    ...requirement,
    constraints: requirement.constraints.map((c) => {
      const actual = actualMap.get(c.nutrientId);
      if (actual === undefined || !Number.isFinite(actual)) return c;
      const tier = normalizeConstraintTier(c.tier);
      const isEq = c.min !== undefined && c.max !== undefined && Math.abs(c.min - c.max) <= 1e-9;
      let nextMin = c.min;
      let nextMax = c.max;
      if (c.min !== undefined && actual < c.min - 1e-6 && tier !== "P1" && !isEq) {
        const allow = resolveMaxBoundOverAllowance(c.nutrientId, c.min, MAX_BOUND_OVER_TOLERANCE);
        nextMin = Math.max(c.min - allow, actual - 1e-6);
      }
      if (c.max !== undefined && actual > c.max + 1e-6 && (!isEq || tier !== "P1")) {
        const allow = resolveMaxBoundOverAllowance(c.nutrientId, c.max, MAX_BOUND_OVER_TOLERANCE);
        nextMax = Math.min(c.max + allow, actual + 1e-6);
      }
      if (nextMin === c.min && nextMax === c.max) return c;
      return {
        ...c,
        ...(nextMin !== undefined ? { min: nextMin } : {}),
        ...(nextMax !== undefined ? { max: nextMax } : {}),
      };
    }),
  };
}

/**
 * PR-02: parametric stepping eksak pada objektif Least-Cost murni (Mode 1).
 * Mulai dari harga dasar target, geser c_j sampai breakpoint `colCostDown/Up`,
 * lewati sedikit dengan +eps, lalu ulangi sampai basis stabil atau mencapai batas harga wajar.
 */
export async function computeCriticalRegionStepping(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  solveLp: LpRunner,
  targetIngredientId: string,
  options: SolveOptions = {},
): Promise<readonly CriticalStep[]> {
  const targetIng = ingredients.find((i) => i.id === targetIngredientId);
  if (!targetIng || targetIng.isActive === false) {
    return [];
  }

  // Peta Tangga Harga Beli selalu dievaluasi pada objektif biaya murni deterministik (Mode 1)
  // agar breakpoint murni dalam Rupiah/kg dan tidak terdistorsi skala deviasi Mode 2-5, fraksional, atau SLP.
  const { fractionalObjective: _dropFractional, ...restConfig } = config;
  void _dropFractional;
  const ladderConfig: FormulationConfig = {
    ...restConfig,
    optimizationMode: 1,
    targetInputMode: "range",
    rubberBandStrength: "off",
    enableElasticFallback: false,
    enableStochasticSlp: false,
  };

  let effectiveRequirement = buildEffectiveSteppingRequirement(requirement, config);

  const withPrice = (p: number): readonly Ingredient[] =>
    ingredients.map((ing) => {
      if (ing.id !== targetIngredientId) return ing;
      const { priceOverride: _removedOverride, ...rest } = ing;
      return { ...rest, pricePerKg: p };
    });

  const basePrice = resolveEffectivePricePerKg(targetIng);
  const maxReasonablePrice =
    basePrice > 50_000
      ? Math.max(MAX_ABS_LADDER_PRICE, basePrice * 10)
      : Math.min(MAX_ABS_LADDER_PRICE, Math.max(basePrice * 20, 100_000));

  let base = await solveFormulationWithRunner(
    ingredients,
    effectiveRequirement,
    ladderConfig,
    solveLp,
    options,
  );
  if (
    (base.status === "infeasible" || base.status === "error") &&
    config.enableElasticFallback === true
  ) {
    const elasticProbe = await solveFormulationWithRunner(
      ingredients,
      effectiveRequirement,
      { ...ladderConfig, enableElasticFallback: true },
      solveLp,
      options,
    );
    if (elasticProbe.status === "optimal") {
      const relaxedReq = buildToleranceHardenedRequirement(effectiveRequirement, elasticProbe);
      const hardenedBase = await solveFormulationWithRunner(
        ingredients,
        relaxedReq,
        ladderConfig,
        solveLp,
        options,
      );
      if (hardenedBase.status === "optimal") {
        effectiveRequirement = relaxedReq;
        base = hardenedBase;
      }
    }
  }
  if (base.status === "infeasible" || base.status === "error") return [];

  const getTargetFrac = (comp: FormulationResult["composition"]): number =>
    comp.find((c) => c.ingredientId === targetIngredientId)?.fraction ?? 0;

  const sameCompositionById = (
    a: FormulationResult["composition"],
    b: FormulationResult["composition"],
  ): boolean => {
    const mapA = new Map(a.map((c) => [c.ingredientId, c.fraction]));
    const mapB = new Map(b.map((c) => [c.ingredientId, c.fraction]));
    const allIds = new Set([...mapA.keys(), ...mapB.keys()]);
    for (const id of allIds) {
      if (Math.abs((mapA.get(id) ?? 0) - (mapB.get(id) ?? 0)) >= 1e-6) {
        return false;
      }
    }
    return true;
  };

  const steps: CriticalStep[] = [
    {
      price: basePrice,
      status: base.status,
      costPerKg: base.costPerKg,
      ...(base.costPerKgAsFed !== undefined ? { costPerKgAsFed: base.costPerKgAsFed } : {}),
      composition: base.composition,
    },
  ];

  const walk = async (direction: 1 | -1) => {
    let current = steps[0]!;
    let lastPushed = steps[0]!;
    let lastPushedFrac = getTargetFrac(lastPushed.composition);

    for (let i = 0; i < MAX_CHAIN; i++) {
      const comp = current.composition.find((c) => c.ingredientId === targetIngredientId);
      const breakpoint = direction > 0 ? comp?.priceRange?.maxPrice : comp?.priceRange?.minPrice;

      // Tanpa breakpoint berhingga atau melewati batas kewajaran, basis tidak berubah lagi.
      if (
        breakpoint === null ||
        breakpoint === undefined ||
        !Number.isFinite(breakpoint) ||
        breakpoint < 0 ||
        breakpoint > maxReasonablePrice
      ) {
        return;
      }

      const delta = Math.max(STEP_EPS, Math.abs(breakpoint) * 1e-5);
      const nextPrice = Math.max(0, breakpoint + direction * delta);

      if (
        nextPrice > maxReasonablePrice ||
        Math.abs(nextPrice - current.price) <= STEP_EPS * 0.5 ||
        (direction > 0 && nextPrice <= current.price) ||
        (direction < 0 && nextPrice >= current.price)
      ) {
        return;
      }

      const res = await solveFormulationWithRunner(
        withPrice(nextPrice),
        effectiveRequirement,
        ladderConfig,
        solveLp,
        options,
      );
      if (res.status === "infeasible" || res.status === "error") return;

      const nextStep: CriticalStep = {
        price: nextPrice,
        status: res.status,
        costPerKg: res.costPerKg,
        ...(res.costPerKgAsFed !== undefined ? { costPerKgAsFed: res.costPerKgAsFed } : {}),
        composition: res.composition,
      };
      const nextFrac = getTargetFrac(res.composition);
      const unchangedAll = sameCompositionById(lastPushed.composition, res.composition);
      const meaningfulTargetChange = Math.abs(nextFrac - lastPushedFrac) >= MIN_FRAC_CHANGE;

      if (!unchangedAll && meaningfulTargetChange) {
        current = nextStep;
        lastPushed = nextStep;
        lastPushedFrac = nextFrac;
        steps.push(nextStep);
      } else {
        // Pivot basis degenerat: lanjutkan melewati pivot selama breakpoint berikutnya bergerak monoton searah `direction`.
        const nextComp = res.composition.find((c) => c.ingredientId === targetIngredientId);
        const nextBreakpoint =
          direction > 0 ? nextComp?.priceRange?.maxPrice : nextComp?.priceRange?.minPrice;
        const advancesMonotonically =
          nextBreakpoint !== null &&
          nextBreakpoint !== undefined &&
          Number.isFinite(nextBreakpoint) &&
          (direction > 0
            ? nextBreakpoint > breakpoint + STEP_EPS
            : nextBreakpoint < breakpoint - STEP_EPS);

        if (!advancesMonotonically) {
          return;
        }
        current = nextStep;
      }

      // Jika bahan sudah keluar (0%) saat harga naik, atau mencapai harga 0 saat turun, berhenti.
      if (direction > 0 && nextFrac <= 1e-6 && lastPushedFrac <= 1e-6) return;
      if (direction < 0 && nextPrice <= STEP_EPS) return;
    }
  };

  await walk(1);
  await walk(-1);

  return [...steps].sort((a, b) => a.price - b.price);
}
