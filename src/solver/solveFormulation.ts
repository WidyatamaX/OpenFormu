import type {
  ConflictDiagnostic,
  FormulationConfig,
  FormulationResult,
  IisItem,
  Ingredient,
  Requirement,
} from "../types";
import { resolveNutrientValue } from "../utils/equations";
import { buildLpModel } from "./buildModel";
import { computeIngredientEnzymeUplift } from "./enzymes";
import type { LpRunner, LpSolveOutput } from "./highsTypes";
import { findMinimalIis } from "./iis";
import {
  resolveActiveConstraints,
  resolveEffectiveConstraintBounds,
  resolveEffectiveInclusion,
} from "./modelHelpers";
import { buildInfeasibleResult, parseHighsResult } from "./parseResult";
import { runPrecheck } from "./precheck";
import { toLpString } from "./toLpString";
import type { GroupLimitRule, LpModel } from "./types";

export interface SolveOptions {
  readonly groupLimits?: readonly GroupLimitRule[];
  /** Lewati ranging, econPass, directional shadow price, dan IIS — dipakai oleh probe internal (mis. ingredientAdvisor). */
  readonly skipSensitivity?: boolean;
}

const DINKELBACH_MAX_ITER = 20;
const DINKELBACH_TOL = 1e-7;

/**
 * Error struktural (batas mustahil, inklusi >/< 100%) tidak bisa diperbaiki oleh
 * relaksasi elastik. NUTRIENT_UNREACHABLE justru target utama relaksasi bertingkat.
 */
function isStructuralPrecheckError(d: ConflictDiagnostic): boolean {
  return d.severity === "error" && d.code !== "NUTRIENT_UNREACHABLE";
}

/** Bungkus IIS menjadi partial result bila tidak kosong (tahan terhadap model yang tidak dapat dibangun). */
async function withIis(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  solveLp: LpRunner,
  groupLimits: readonly GroupLimitRule[],
  elastic: boolean,
): Promise<Pick<FormulationResult, "iis">> {
  if (ingredients.every((i) => i.isActive === false)) {
    return {};
  }
  try {
    const iis: readonly IisItem[] = await findMinimalIis(
      ingredients,
      requirement,
      config,
      solveLp,
      groupLimits,
      { elastic },
    );
    return iis.length > 0 ? { iis } : {};
  } catch {
    return {};
  }
}

interface PassResult {
  readonly model: LpModel;
  readonly output: LpSolveOutput;
  readonly parsed: FormulationResult;
}

async function runPass(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  solveLp: LpRunner,
  groupLimits: readonly GroupLimitRule[],
  warnings: readonly ConflictDiagnostic[],
  elastic: boolean,
  fractionalLambda?: number,
  stochasticXPrev?: ReadonlyMap<string, number>,
  includeRanging = true,
): Promise<PassResult> {
  const model = buildLpModel(ingredients, requirement, config, {
    elastic,
    groupLimits,
    ...(fractionalLambda !== undefined ? { fractionalLambda } : {}),
    ...(stochasticXPrev !== undefined ? { stochastic: { xPrev: stochasticXPrev } } : {}),
  });
  const output = await solveLp(toLpString(model), { includeRanging });
  const parsed = parseHighsResult(model, output, ingredients, requirement, config, warnings);
  return { model, output, parsed };
}

/** Fraksi primal tiap variabel bahan dari output HiGHS. */
function extractFractions(model: LpModel, output: LpSolveOutput): ReadonlyMap<string, number> {
  const x = new Map<string, number>();
  for (const ing of model.normalizedIngredients) {
    const varName = model.ingredientVarMap.get(ing.id);
    if (!varName) continue;
    const col = output.solution.Columns[varName];
    const primal = col && "Primal" in col && Number.isFinite(col.Primal) ? col.Primal : 0;
    x.set(varName, primal);
  }
  return x;
}

/** PR-04: ada tidaknya data varians (sigma bahan atau sigma kebutuhan) pada kendala nutrien aktif untuk di-SLP. */
function hasStochasticData(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
): boolean {
  if (config.enableStochasticSlp !== true) return false;
  const activeConstraints = resolveActiveConstraints(requirement, config);
  if (activeConstraints.length === 0) return false;
  const activeNutIds = new Set(activeConstraints.map((c) => c.nutrientId));
  const anyRequirementSigma = activeConstraints.some(
    (c) => typeof c.requirementStdDev === "number" && c.requirementStdDev > 0,
  );
  if (anyRequirementSigma) return true;
  return ingredients.some(
    (ing) =>
      ing.isActive !== false &&
      ing.stdDev !== undefined &&
      Object.entries(ing.stdDev).some(
        ([nutId, v]) => activeNutIds.has(nutId) && typeof v === "number" && v > 0,
      ),
  );
}

/**
 * PR-04: Successive Linear Programming (Munford, 1996) dengan damped update.
 * Jalankan seed deterministik untuk memperoleh x^(0), lalu minimal 1 pass terlinearisasi
 * di x^(t) hingga max_j |xHat_j - x_j^(t)| < tol (bukan selisih teredam alpha * |delta|).
 */
async function runStochasticSlp(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  solveLp: LpRunner,
  groupLimits: readonly GroupLimitRule[],
  warnings: readonly ConflictDiagnostic[],
  elastic: boolean,
  includeRanging = true,
): Promise<PassResult & { readonly iterations: number; readonly converged: boolean }> {
  const maxIter = Math.max(1, config.stochasticMaxIter ?? 12);
  const alpha = Math.min(1, Math.max(0, config.stochasticDamping ?? 0.5)) || 0.5;
  const tol = config.stochasticTolerance ?? 1e-5;

  // Pass 0: seed deterministik untuk mendapatkan titik linearisasi awal x^(0) (tidak butuh ranging).
  const seed = await runPass(
    ingredients,
    requirement,
    config,
    solveLp,
    groupLimits,
    warnings,
    elastic,
    undefined,
    undefined,
    false,
  );
  if (seed.output.solution.Status !== "Optimal") {
    return { ...seed, iterations: 0, converged: false };
  }

  const seedX = extractFractions(seed.model, seed.output);
  let xPrev = seedX;
  let lastModel: LpModel = seed.model;
  let lastOutput: LpSolveOutput = seed.output;
  let converged = false;
  let iterations = 0;

  // Pastikan selalu menjalankan minimal 1 pass terlinearisasi setelah seed (termasuk saat maxIter = 1).
  // Jangkar `rubberBandAnchorX` dibekukan di `seedX` agar threshold rubber band stasioner selama iterasi SLP.
  for (let t = 0; t < maxIter; t++) {
    const model = buildLpModel(ingredients, requirement, config, {
      elastic,
      groupLimits,
      stochastic: { xPrev, rubberBandAnchorX: seedX },
    });
    const output = await solveLp(toLpString(model), { includeRanging });
    iterations++;
    lastModel = model;
    lastOutput = output;
    if (output.solution.Status !== "Optimal") {
      const parsed = parseHighsResult(model, output, ingredients, requirement, config, warnings);
      return { model, output, parsed, iterations, converged: false };
    }

    const xHat = extractFractions(model, output);

    let maxDelta = 0;
    const next = new Map<string, number>();
    for (const [varName, vHat] of xHat) {
      const vPrev = xPrev.get(varName) ?? 0;
      // Cek konvergensi menggunakan selisih tanpa redaman |vHat - vPrev| agar tidak 1/alpha lebih longgar.
      maxDelta = Math.max(maxDelta, Math.abs(vHat - vPrev));
      const v = (1 - alpha) * vPrev + alpha * vHat;
      next.set(varName, v);
    }
    xPrev = next;
    if (maxDelta < tol) {
      converged = true;
      break;
    }
  }

  // Selalu verifikasi pass terakhir secara ketat (val +- stochasticMargin), termasuk saat !converged,
  // agar relaksasi luar Taylor pada SOCP yang belum konvergen/infeasible tidak pernah lolos sebagai "optimal".
  const finalParsed = parseHighsResult(
    lastModel,
    lastOutput,
    ingredients,
    requirement,
    config,
    warnings,
  );

  return { model: lastModel, output: lastOutput, parsed: finalParsed, iterations, converged };
}

function computeSolutionRatio(
  model: LpModel,
  output: LpSolveOutput,
  denominatorNutrientId: string,
  config: FormulationConfig,
): { readonly cost: number; readonly den: number; readonly ratio: number } {
  let cost = 0;
  let den = 0;
  for (const ing of model.normalizedIngredients) {
    const varName = model.ingredientVarMap.get(ing.id);
    if (!varName) continue;
    const col = output.solution.Columns[varName];
    const frac = col && "Primal" in col && Number.isFinite(col.Primal) ? col.Primal : 0;
    const v = model.variables.find((vv) => vv.varName === varName);
    cost += frac * (v?.modelPricePerKg ?? 0);
    const uplift = computeIngredientEnzymeUplift(
      ing,
      denominatorNutrientId,
      config.enzymes,
      config.enzymeSubAdditiveCap,
    );
    den += frac * ((resolveNutrientValue(ing, denominatorNutrientId) ?? 0) + uplift);
  }
  const ratio = den > 1e-12 ? cost / den : Number.POSITIVE_INFINITY;
  return { cost, den, ratio };
}

async function runDinkelbach(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  solveLp: LpRunner,
  groupLimits: readonly GroupLimitRule[],
  warnings: readonly ConflictDiagnostic[],
  elastic: boolean,
  includeRanging = true,
): Promise<PassResult> {
  const denNut = config.fractionalObjective!.nutrientId;
  let lambda = 0;
  let lastPass = await runPass(
    ingredients,
    requirement,
    config,
    solveLp,
    groupLimits,
    warnings,
    elastic,
    lambda,
    undefined,
    false,
  );

  if (lastPass.output.solution.Status !== "Optimal") {
    return lastPass;
  }

  const initial = computeSolutionRatio(lastPass.model, lastPass.output, denNut, config);
  if (!Number.isFinite(initial.ratio)) {
    return lastPass;
  }
  lambda = initial.ratio;

  for (let iter = 0; iter < DINKELBACH_MAX_ITER; iter++) {
    const pass = await runPass(
      ingredients,
      requirement,
      config,
      solveLp,
      groupLimits,
      warnings,
      elastic,
      lambda,
      undefined,
      includeRanging,
    );
    if (pass.output.solution.Status !== "Optimal") {
      return pass;
    }
    const { ratio } = computeSolutionRatio(pass.model, pass.output, denNut, config);
    if (!Number.isFinite(ratio) || Math.abs(ratio - lambda) < DINKELBACH_TOL) {
      return pass;
    }
    lambda = ratio;
    lastPass = pass;
  }
  return lastPass;
}

export async function solveFormulationWithRunner(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  solveLp: LpRunner,
  options: SolveOptions = {},
): Promise<FormulationResult> {
  const groupLimits = options.groupLimits ?? [];
  const skipSensitivity = options.skipSensitivity === true;
  const includeRanging = !skipSensitivity;

  const precheck = runPrecheck(ingredients, requirement, config, groupLimits);
  const warnings = precheck.diagnostics.filter((d) => d.severity === "warning");

  const structuralErrors = precheck.diagnostics.filter(isStructuralPrecheckError);
  if (structuralErrors.length > 0) {
    const firstErr = structuralErrors[0]!;
    const hasActiveIngredients = ingredients.some((i) => i.isActive !== false);
    const canBuildModelForIis =
      !skipSensitivity &&
      hasActiveIngredients &&
      structuralErrors.every(
        (err) => err.code === "INCLUSION_SUM_EXCEEDS_100" || err.code === "INCLUSION_MAX_UNDER_100",
      );
    return buildInfeasibleResult(
      config,
      precheck.diagnostics,
      [firstErr.message],
      canBuildModelForIis
        ? await withIis(
            ingredients,
            requirement,
            config,
            solveLp,
            groupLimits,
            config.enableElasticFallback,
          )
        : {},
    );
  }

  const useSlp =
    config.fractionalObjective === undefined && hasStochasticData(ingredients, requirement, config);

  const solveOne = (elastic: boolean) =>
    config.fractionalObjective
      ? runDinkelbach(
          ingredients,
          requirement,
          config,
          solveLp,
          groupLimits,
          warnings,
          elastic,
          includeRanging,
        )
      : useSlp
        ? runStochasticSlp(
            ingredients,
            requirement,
            config,
            solveLp,
            groupLimits,
            warnings,
            elastic,
            includeRanging,
          )
        : runPass(
            ingredients,
            requirement,
            config,
            solveLp,
            groupLimits,
            warnings,
            elastic,
            undefined,
            undefined,
            includeRanging,
          );

  const finalize = async (r: PassResult): Promise<FormulationResult> => {
    const slp = r as Partial<{ iterations: number; converged: boolean }>;
    let result: FormulationResult = r.parsed;

    // PR-04: laporkan peringatan non-konvergensi setiap kali SLP benar-benar berjalan (>= 1 iterasi) dan berhenti sebelum konvergen penuh.
    if (slp.iterations !== undefined && slp.iterations > 0 && slp.converged === false) {
      const unstableWarn: ConflictDiagnostic = {
        code: "STOCHASTIC_UNSTABLE",
        severity: "warning",
        message: `SLP stokastik belum konvergen penuh setelah ${slp.iterations} iterasi.`,
        suggestion: "Naikkan batas iterasi SLP atau turunkan faktor redaman α.",
      };
      result = {
        ...result,
        conflicts: [...(result.conflicts ?? []), unstableWarn],
      };
    }

    // PR-02: bila mode memakai deviasi/Chebyshev (Mode 2-5 / 1 Angka / Rubber Band) pada pass keras (non-elastik),
    // hitung sensitivitas ekonomi dan directional shadow price langsung pada econPass (Mode 1 murni) sebelum digabung ke result.
    // Pada Mode 1 Angka (`targetInputMode === "single"`), proyeksikan batas efektif Mode 1 Angka ke `econRequirement`
    // agar `shadowPrice` dan `rhsRange` selalu selaras dengan batas aktif (termasuk kendala `idealTarget`-only).
    if (
      !skipSensitivity &&
      result.status === "optimal" &&
      !r.model.isPureCostObjective &&
      !r.model.elasticMode &&
      !config.fractionalObjective &&
      !useSlp
    ) {
      const econConfig: FormulationConfig = {
        ...config,
        optimizationMode: 1,
        targetInputMode: "range",
        rubberBandStrength: "off",
      };
      const activeSingleIds =
        config.targetInputMode === "single"
          ? new Set(resolveActiveConstraints(requirement, config).map((c) => c.nutrientId))
          : null;
      const econRequirement: Requirement =
        activeSingleIds !== null
          ? {
              ...requirement,
              constraints: requirement.constraints.map((c) => {
                if (!activeSingleIds.has(c.nutrientId)) return c;
                const eff = resolveEffectiveConstraintBounds(c, true, requirement.species);
                const { min: _oldMin, max: _oldMax, ...restConstraint } = c;
                void _oldMin;
                void _oldMax;
                return {
                  ...restConstraint,
                  ...(eff.min !== undefined ? { min: eff.min } : {}),
                  ...(eff.max !== undefined ? { max: eff.max } : {}),
                };
              }),
            }
          : requirement;
      const econPass = await runPass(
        ingredients,
        econRequirement,
        econConfig,
        solveLp,
        groupLimits,
        [],
        false,
      );
      if (econPass.parsed.status === "optimal") {
        let econResult = econPass.parsed;
        if (econResult.costPerKg !== null && econResult.nutrients.some((n) => n.isDegenerate)) {
          econResult = await attachDirectionalShadowPrices(
            ingredients,
            econRequirement,
            econConfig,
            solveLp,
            groupLimits,
            econResult,
          );
        }

        const econNutMap = new Map(econResult.nutrients.map((n) => [n.nutrientId, n]));
        const econCompMap = new Map(econResult.composition.map((c) => [c.ingredientId, c]));
        const resultFracMap = new Map(result.composition.map((c) => [c.ingredientId, c.fraction]));
        const rawIngMap = new Map(ingredients.map((i) => [i.id, i]));
        const keepDirectRbOpportunityCosts =
          r.model.optimizationMode === 1 &&
          r.model.rubberBandActive &&
          !r.model.elasticMode &&
          r.model.costObjFactor === 1;

        // Pada Mode 1 + Rubber Band, pertahankan opportunityCosts langsung dari LP Rubber Band agar 100% koheren dengan priceRange.minPrice;
        // pada Mode 2-5, pertahankan opportunityCosts dari econPass hanya untuk bahan yang benar-benar 0% pada komposisi hasil aktual.
        const alignedOpportunityCosts = keepDirectRbOpportunityCosts
          ? (result.opportunityCosts ?? [])
          : (econResult.opportunityCosts ?? []).filter(
              (oc) => (resultFracMap.get(oc.ingredientId) ?? 0) <= 1e-6,
            );

        // Hanya pertahankan boundDuals untuk bahan yang benar-benar menyentuh batas min/max pada komposisi hasil aktual.
        const alignedBoundDuals = (econResult.boundDuals ?? []).filter((bd) => {
          const rawIng = rawIngMap.get(bd.ingredientId);
          if (!rawIng) return false;
          const eff = resolveEffectiveInclusion(rawIng, config);
          const fracPct = (resultFracMap.get(bd.ingredientId) ?? 0) * 100;
          return bd.boundHit === "min"
            ? Math.abs(fracPct - eff.minPct) <= 1e-3
            : Math.abs(fracPct - eff.maxPct) <= 1e-3;
        });

        result = {
          ...result,
          nutrients: result.nutrients.map((n) => {
            const {
              shadowPrice: _sp,
              shadowPriceUp: _spu,
              shadowPriceDown: _spd,
              isDegenerate: _deg,
              rhsRange: _rr,
              ...cleanNut
            } = n;
            void _sp;
            void _spu;
            void _spd;
            void _deg;
            void _rr;
            const econNut = econNutMap.get(n.nutrientId);
            if (!econNut) return cleanNut;
            const econRhsRange = econNut.rhsRange;
            // Jangan cangkokkan rhsRange bila batas aktif / nilai aktual nutrien jelas berada di luar rentang valid econPass.
            const activeAnchor =
              n.min !== undefined && n.max === undefined
                ? n.min
                : n.max !== undefined && n.min === undefined
                  ? n.max
                  : n.value;
            const rhsRangeCompatible =
              econRhsRange !== undefined &&
              (econRhsRange.min === null || activeAnchor >= econRhsRange.min - 1e-4) &&
              (econRhsRange.max === null || activeAnchor <= econRhsRange.max + 1e-4);
            return {
              ...cleanNut,
              ...(econNut.shadowPrice !== undefined ? { shadowPrice: econNut.shadowPrice } : {}),
              ...(econNut.shadowPriceUp !== undefined
                ? { shadowPriceUp: econNut.shadowPriceUp }
                : {}),
              ...(econNut.shadowPriceDown !== undefined
                ? { shadowPriceDown: econNut.shadowPriceDown }
                : {}),
              ...(econNut.isDegenerate !== undefined ? { isDegenerate: econNut.isDegenerate } : {}),
              ...(rhsRangeCompatible ? { rhsRange: econRhsRange } : {}),
            };
          }),
          composition: result.composition.map((c) => {
            // Bila komposisi sudah memiliki priceRange langsung (mis. Mode 1 + Rubber Band), pertahankan
            // agar tetap koheren dengan basis komposisi aktual; untuk Mode 2–5, hanya salin econPass
            // bila status aktif/nol bahan selaras antara dua basis.
            if (c.priceRange) return c;
            const econComp = econCompMap.get(c.ingredientId);
            if (!econComp?.priceRange) return c;
            const sameBasisPresence = c.fraction > 1e-6 === econComp.fraction > 1e-6;
            return sameBasisPresence ? { ...c, priceRange: econComp.priceRange } : c;
          }),
          opportunityCosts: alignedOpportunityCosts,
          boundDuals: alignedBoundDuals,
          ...(econResult.costPerKg !== null ? { pureCostPerKg: econResult.costPerKg } : {}),
        };
      }
    } else if (
      // PR-02: pada Mode 1 murni (range), hitung directional shadow price (±δ) langsung pada result.
      !skipSensitivity &&
      result.status === "optimal" &&
      result.costPerKg !== null &&
      r.model.isPureCostObjective &&
      !config.fractionalObjective &&
      !useSlp &&
      result.nutrients.some((n) => n.isDegenerate)
    ) {
      result = await attachDirectionalShadowPrices(
        ingredients,
        requirement,
        config,
        solveLp,
        groupLimits,
        result,
      );
    }

    return slp.iterations !== undefined
      ? { ...result, stochasticIterations: slp.iterations }
      : result;
  };

  const hard = await solveOne(false);
  if (hard.parsed.status === "optimal" || !config.enableElasticFallback) {
    if (hard.parsed.status === "infeasible") {
      const baseRes = await finalize(hard);
      return {
        ...baseRes,
        ...(skipSensitivity
          ? {}
          : await withIis(ingredients, requirement, config, solveLp, groupLimits, false)),
      };
    }
    return finalize(hard);
  }

  const elastic = await solveOne(true);
  if (elastic.parsed.status === "infeasible") {
    const baseRes = await finalize(elastic);
    return {
      ...baseRes,
      ...(skipSensitivity
        ? {}
        : await withIis(ingredients, requirement, config, solveLp, groupLimits, true)),
    };
  }
  return finalize(elastic);
}

/**
 * PR-02: Hitung directional shadow price (shadowPriceUp / shadowPriceDown)
 * melalui perturbasi RHS ±δ khusus untuk kendala nutrien yang terdeteksi degenerat.
 * `baseResult` HARUS berasal dari konfigurasi objektif yang sama (`config`) agar tidak terjadi
 * bias konstanta (C_mode - C_econ) / δ maupun pembalikan tanda.
 */
async function attachDirectionalShadowPrices(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  solveLp: LpRunner,
  groupLimits: readonly GroupLimitRule[],
  baseResult: FormulationResult,
): Promise<FormulationResult> {
  const baseCost = baseResult.costPerKg;
  if (baseCost === null) return baseResult;

  const updatedNutrients = await Promise.all(
    baseResult.nutrients.map(async (nutRes) => {
      if (!nutRes.isDegenerate) return nutRes;
      const constraint = requirement.constraints.find((c) => c.nutrientId === nutRes.nutrientId);
      if (!constraint) return nutRes;

      const minVal = constraint.min;
      const maxVal = constraint.max;
      const isEq =
        minVal !== undefined && maxVal !== undefined && Math.abs(minVal - maxVal) <= 1e-6;
      const atMin = minVal !== undefined && Math.abs(nutRes.value - minVal) <= 1e-4;
      const atMax = maxVal !== undefined && Math.abs(nutRes.value - maxVal) <= 1e-4;

      let ref: number | undefined;
      if ((isEq || atMin) && minVal !== undefined) {
        ref = minVal;
      } else if (atMax && maxVal !== undefined) {
        ref = maxVal;
      }
      if (ref === undefined) return nutRes;

      let delta = Math.max(1e-3, Math.abs(ref) * 1e-3);
      // Jepit delta <= (max - min) / 2 agar perturbasi min+delta tidak melintasi max (dan sebaliknya).
      if (!isEq && minVal !== undefined && maxVal !== undefined) {
        const halfGap = (maxVal - minVal) / 2;
        if (halfGap <= 1e-9) return nutRes;
        delta = Math.min(delta, halfGap * 0.5);
      }
      if (delta <= 1e-9) return nutRes;

      const probeCost = async (shift: number): Promise<number | null> => {
        const nextReq: Requirement = {
          ...requirement,
          constraints: requirement.constraints.map((c) => {
            if (c.nutrientId !== nutRes.nutrientId) return c;
            if (isEq) {
              return { ...c, min: (c.min ?? 0) + shift, max: (c.max ?? 0) + shift };
            }
            if (atMin) {
              return { ...c, min: (c.min ?? 0) + shift };
            }
            return { ...c, max: (c.max ?? 0) + shift };
          }),
        };
        const pass = await runPass(
          ingredients,
          nextReq,
          config,
          solveLp,
          groupLimits,
          [],
          false,
          undefined,
          undefined,
          false,
        );
        return pass.parsed.status === "optimal" ? pass.parsed.costPerKg : null;
      };

      const [costUp, costDown] = await Promise.all([probeCost(delta), probeCost(-delta)]);
      const shadowPriceUp = costUp !== null ? (costUp - baseCost) / delta : null;
      const shadowPriceDown = costDown !== null ? (baseCost - costDown) / delta : null;

      return {
        ...nutRes,
        shadowPriceUp,
        shadowPriceDown,
      };
    }),
  );

  return {
    ...baseResult,
    nutrients: updatedNutrients,
  };
}
