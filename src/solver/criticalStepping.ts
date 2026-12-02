import type { FormulationConfig, FormulationResult, Ingredient, Requirement } from "../types";
import type { LpRunner } from "./highsTypes";
import { resolveEffectivePricePerKg } from "./modelHelpers";
import { solveFormulationWithRunner, type SolveOptions } from "./solveFormulation";

export interface CriticalStep {
  readonly price: number;
  readonly status: FormulationResult["status"];
  readonly costPerKg: number | null;
  readonly composition: FormulationResult["composition"];
}

/** Batas iterasi rantai breakpoint; cukup untuk formula praktis (biasanya < 10 lompatan). */
const MAX_CHAIN = 20;
/** Geser minimal agar tepat melewati breakpoint (basis degenerat) dalam skala Rupiah. */
const STEP_EPS = 1e-4;
/** Batas atas harga wajar agar stepping tidak pernah melonjak ke angka astronomis. */
const MAX_ABS_LADDER_PRICE = 500_000;
/** Perubahan inklusi minimal (0.01%) agar langkah dianggap bermakna pada tangga harga. */
const MIN_FRAC_CHANGE = 1e-4;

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

  const withPrice = (p: number): readonly Ingredient[] =>
    ingredients.map((ing) => {
      if (ing.id !== targetIngredientId) return ing;
      const { priceOverride: _removedOverride, ...rest } = ing;
      return { ...rest, pricePerKg: p };
    });

  const basePrice = resolveEffectivePricePerKg(targetIng);
  const maxReasonablePrice = Math.min(MAX_ABS_LADDER_PRICE, Math.max(basePrice * 20, 100_000));

  const base = await solveFormulationWithRunner(
    ingredients,
    requirement,
    ladderConfig,
    solveLp,
    options,
  );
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
        requirement,
        ladderConfig,
        solveLp,
        options,
      );
      if (res.status === "infeasible" || res.status === "error") return;

      const nextStep: CriticalStep = {
        price: nextPrice,
        status: res.status,
        costPerKg: res.costPerKg,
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
