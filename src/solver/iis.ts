import type { ConstraintTier, FormulationConfig, IisItem, Ingredient, Requirement } from "../types";
import { buildLpModel } from "./buildModel";
import type { LpRunner } from "./highsTypes";
import {
  normalizeConstraintTier,
  resolveActiveConstraints,
  resolveEffectiveConstraintBounds,
} from "./modelHelpers";
import { parseHighsResult } from "./parseResult";
import { toLpString } from "./toLpString";
import type { GroupLimitRule, LpModel, LpRow } from "./types";

interface IisWorkState {
  readonly ingredients: readonly Ingredient[];
  readonly requirement: Requirement;
  readonly config: FormulationConfig;
  readonly groupLimits: readonly GroupLimitRule[];
}

export interface IisCandidate {
  readonly id: string;
  readonly item: IisItem;
  readonly drop: (state: IisWorkState) => IisWorkState;
}

const EQ_EPS = 1e-9;

function rowToCandidate(row: LpRow, singleTargetMode: boolean): IisCandidate | null {
  const m = row.meta;
  if (m.kind === "sum_to_one" || m.kind === "denominator_floor") return null;

  if (m.kind === "ratio_denominator_floor") {
    const targetId = `${m.numeratorId}:${m.denominatorId}`;
    return {
      id: `ratio_den:${m.denominatorId}`,
      item: {
        kind: "ratio",
        targetId,
        bound: "min",
        message: `Penyebut rasio ${targetId} (${m.denominatorId}) bernilai <= 0 pada solusi.`,
      },
      drop: (state) => ({
        ...state,
        requirement: {
          ...state.requirement,
          // Buang seluruh rasio yang berbagi penyebut bermasalah agar baris ratio_den tidak tetap muncul.
          ratios: (state.requirement.ratios ?? []).filter((r) => r.denominator !== m.denominatorId),
        },
      }),
    };
  }

  if (m.kind === "nutrient_min" || m.kind === "nutrient_max" || m.kind === "nutrient_eq") {
    const bound = m.kind === "nutrient_min" ? "min" : m.kind === "nutrient_max" ? "max" : "eq";
    return {
      id: `nut:${m.nutrientId}:${bound}`,
      item: {
        kind: "nutrient",
        targetId: m.nutrientId,
        bound,
        message: `Kendala nutrien ${m.nutrientId} (${bound}) berkonflik.`,
      },
      drop: (state) => ({
        ...state,
        requirement: {
          ...state.requirement,
          constraints: state.requirement.constraints.flatMap((c) => {
            if (c.nutrientId !== m.nutrientId) return [c];
            if (singleTargetMode) {
              const eff = resolveEffectiveConstraintBounds(c, true, state.requirement.species);
              const matchesBound =
                (bound === "min" && eff.min !== undefined) ||
                (bound === "max" && eff.max !== undefined) ||
                (bound === "eq" &&
                  eff.min !== undefined &&
                  eff.max !== undefined &&
                  Math.abs(eff.min - eff.max) <= EQ_EPS);
              return matchesBound ? [] : [c];
            }
            if (bound === "eq") {
              if (c.min !== undefined && c.max !== undefined && Math.abs(c.min - c.max) <= EQ_EPS) {
                return [];
              }
              return [c];
            }
            // Mode range: buang hanya sisi yang diuji (min atau max), pertahankan sisi lainnya.
            if (bound === "min") {
              if (c.min === undefined) return [c];
              if (c.max === undefined) return [];
              const { min: _dropMin, ...rest } = c;
              void _dropMin;
              return [rest];
            }
            if (c.max === undefined) return [c];
            if (c.min === undefined) return [];
            const { max: _dropMax, ...rest } = c;
            void _dropMax;
            return [rest];
          }),
        },
      }),
    };
  }

  if (m.kind === "ratio_min" || m.kind === "ratio_max") {
    const bound = m.kind === "ratio_min" ? "min" : "max";
    const targetId = `${m.numeratorId}:${m.denominatorId}`;
    return {
      id: `ratio:${targetId}:${bound}`,
      item: {
        kind: "ratio",
        targetId,
        bound,
        message: `Kendala rasio ${targetId} (${bound} ${m.targetRatio}) berkonflik.`,
      },
      drop: (state) => ({
        ...state,
        requirement: {
          ...state.requirement,
          ratios: (state.requirement.ratios ?? []).flatMap((r) => {
            if (!(r.numerator === m.numeratorId && r.denominator === m.denominatorId)) return [r];
            const kept = {
              numerator: r.numerator,
              denominator: r.denominator,
              ...(r.id !== undefined ? { id: r.id } : {}),
              ...(r.label !== undefined ? { label: r.label } : {}),
              ...(r.tier !== undefined ? { tier: r.tier } : {}),
              ...(bound === "max" && r.min !== undefined ? { min: r.min } : {}),
              ...(bound === "min" && r.max !== undefined ? { max: r.max } : {}),
            };
            if (kept.min === undefined && kept.max === undefined) return [];
            return [kept];
          }),
        },
      }),
    };
  }

  if ((m.kind === "group_min" || m.kind === "group_max") && m.groupId) {
    const bound = m.kind === "group_min" ? "min" : "max";
    const groupId = m.groupId;

    if (groupId.startsWith("cat:")) {
      const cat = m.category;
      return {
        id: `group:${groupId}:${bound}`,
        item: {
          kind: "group",
          targetId: groupId,
          bound,
          message: `Kendala grup kategori "${cat}" (${bound} ${m.boundPct}%) berkonflik.`,
        },
        drop: (state) => ({
          ...state,
          groupLimits: state.groupLimits.flatMap((g) => {
            if (g.category !== cat) return [g];
            const kept: GroupLimitRule = {
              category: g.category,
              ...(bound === "max" && g.minPct !== undefined ? { minPct: g.minPct } : {}),
              ...(bound === "min" && g.maxPct !== undefined ? { maxPct: g.maxPct } : {}),
            };
            if (kept.minPct === undefined && kept.maxPct === undefined) return [];
            return [kept];
          }),
        }),
      };
    }

    const label = m.groupName ?? groupId;
    return {
      id: `group:${groupId}:${bound}`,
      item: {
        kind: "group",
        targetId: groupId,
        bound,
        message: `Kendala grup "${label}" (${bound} ${m.boundPct}%) berkonflik.`,
      },
      drop: (state) => ({
        ...state,
        requirement: {
          ...state.requirement,
          ingredientGroups: (state.requirement.ingredientGroups ?? []).flatMap((g) => {
            if (g.id !== groupId) return [g];
            const kept = {
              id: g.id,
              name: g.name,
              ingredientIds: g.ingredientIds,
              ...(g.tier !== undefined ? { tier: g.tier } : {}),
              ...(bound === "max" && g.min !== undefined ? { min: g.min } : {}),
              ...(bound === "min" && g.max !== undefined ? { max: g.max } : {}),
            };
            if (kept.min === undefined && kept.max === undefined) return [];
            return [kept];
          }),
        },
      }),
    };
  }

  return null;
}

function buildInclusionCandidates(model: LpModel): readonly IisCandidate[] {
  const out: IisCandidate[] = [];
  for (const v of model.variables) {
    if (v.role !== "ingredient" || !v.ingredientId) continue;
    const ingId = v.ingredientId;
    const ingName = model.normalizedIngredients.find((i) => i.id === ingId)?.name ?? ingId;
    const lo = v.effectiveLowerPct ?? 0;
    const hi = v.effectiveUpperPct ?? 100;

    if (lo > 1e-6) {
      out.push({
        id: `inc:${ingId}:min`,
        item: {
          kind: "inclusion",
          targetId: ingId,
          bound: "min",
          message: `Batas Min inklusi bahan "${ingName}" (${lo}%) berkonflik.`,
        },
        drop: (state) => {
          const lockedPct = state.config.manualLocks?.[ingId];
          const nextLocks = state.config.manualLocks
            ? Object.fromEntries(
                Object.entries(state.config.manualLocks).filter(([k]) => k !== ingId),
              )
            : undefined;
          return {
            ...state,
            config: {
              ...state.config,
              ...(nextLocks !== undefined ? { manualLocks: nextLocks } : {}),
            },
            ingredients: state.ingredients.map((ing) => {
              if (ing.id !== ingId) return ing;
              // Saat melepas sisi min dari manualLock, pertahankan sisi max sebesar nilai kunci agar sisi max tetap diuji terpisah.
              const preservedMax =
                lockedPct !== undefined && Number.isFinite(lockedPct)
                  ? Math.min(ing.inclusion?.max ?? 100, lockedPct)
                  : ing.inclusion?.max;
              return {
                ...ing,
                inclusion: {
                  ...(preservedMax !== undefined ? { max: preservedMax } : {}),
                  min: 0,
                },
                zeroInclusionRule: { enforceNonZero: false },
              };
            }),
          };
        },
      });
    }

    if (hi < 100 - 1e-6) {
      out.push({
        id: `inc:${ingId}:max`,
        item: {
          kind: "inclusion",
          targetId: ingId,
          bound: "max",
          message: `Batas Max inklusi bahan "${ingName}" (${hi}%) berkonflik.`,
        },
        drop: (state) => {
          const lockedPct = state.config.manualLocks?.[ingId];
          const nextLocks = state.config.manualLocks
            ? Object.fromEntries(
                Object.entries(state.config.manualLocks).filter(([k]) => k !== ingId),
              )
            : undefined;
          return {
            ...state,
            config: {
              ...state.config,
              ...(nextLocks !== undefined ? { manualLocks: nextLocks } : {}),
            },
            ingredients: state.ingredients.map((ing) => {
              if (ing.id !== ingId) return ing;
              // Saat melepas sisi max dari manualLock, pertahankan sisi min sebesar nilai kunci agar sisi min tetap diuji terpisah.
              const preservedMin =
                lockedPct !== undefined && Number.isFinite(lockedPct)
                  ? Math.max(ing.inclusion?.min ?? 0, lockedPct)
                  : ing.inclusion?.min;
              return {
                ...ing,
                inclusion: {
                  ...(preservedMin !== undefined ? { min: preservedMin } : {}),
                  max: 100,
                },
                ...(lo <= 1e-6 ? { zeroInclusionRule: { enforceNonZero: false } } : {}),
              };
            }),
          };
        },
      });
    }
  }
  return out;
}

function stateHasStochasticData(state: IisWorkState): boolean {
  if (state.config.enableStochasticSlp !== true || state.config.fractionalObjective !== undefined) {
    return false;
  }
  const activeConstraints = resolveActiveConstraints(state.requirement, state.config);
  if (activeConstraints.length === 0) return false;
  const activeNutIds = new Set(activeConstraints.map((c) => c.nutrientId));
  const anyReq = activeConstraints.some(
    (c) => typeof c.requirementStdDev === "number" && c.requirementStdDev > 0,
  );
  if (anyReq) return true;
  return state.ingredients.some(
    (ing) =>
      ing.isActive !== false &&
      ing.stdDev !== undefined &&
      Object.entries(ing.stdDev).some(
        ([nutId, v]) => activeNutIds.has(nutId) && typeof v === "number" && v > 0,
      ),
  );
}

async function isStateInfeasible(
  state: IisWorkState,
  solveLp: LpRunner,
  elastic: boolean,
): Promise<boolean> {
  const buildOpts = {
    elastic,
    ...(state.groupLimits.length > 0 ? { groupLimits: state.groupLimits } : {}),
  };

  if (!stateHasStochasticData(state)) {
    const model = buildLpModel(state.ingredients, state.requirement, state.config, buildOpts);
    const out = await solveLp(toLpString(model), { includeRanging: false });
    if (out.solution.Status !== "Optimal") {
      return true;
    }
    const parsed = parseHighsResult(
      model,
      out,
      state.ingredients,
      state.requirement,
      state.config,
      [],
    );
    return parsed.status === "infeasible";
  }

  // PR-04: cek kelayakan SLP stokastik (seed deterministik + iterasi linearisasi Munford).
  const seedModel = buildLpModel(state.ingredients, state.requirement, state.config, buildOpts);
  const seedOut = await solveLp(toLpString(seedModel), { includeRanging: false });
  if (seedOut.solution.Status !== "Optimal") {
    return true;
  }
  const maxIter = Math.max(1, state.config.stochasticMaxIter ?? 12);
  const alpha = Math.min(1, Math.max(0, state.config.stochasticDamping ?? 0.5)) || 0.5;
  const tol = state.config.stochasticTolerance ?? 1e-5;

  const extractX = (model: LpModel, cols: typeof seedOut.solution.Columns) => {
    const x = new Map<string, number>();
    for (const ing of model.normalizedIngredients) {
      const varName = model.ingredientVarMap.get(ing.id);
      if (!varName) continue;
      const col = cols[varName];
      x.set(varName, col && "Primal" in col && Number.isFinite(col.Primal) ? col.Primal : 0);
    }
    return x;
  };

  const seedX = extractX(seedModel, seedOut.solution.Columns);
  let xPrev = seedX;
  let lastModel: LpModel = seedModel;
  let lastOut = seedOut;
  for (let t = 0; t < maxIter; t++) {
    const linModel = buildLpModel(state.ingredients, state.requirement, state.config, {
      ...buildOpts,
      stochastic: { xPrev, rubberBandAnchorX: seedX },
    });
    const linOut = await solveLp(toLpString(linModel), { includeRanging: false });
    lastModel = linModel;
    lastOut = linOut;
    if (linOut.solution.Status !== "Optimal") {
      return true;
    }
    const xHat = extractX(linModel, linOut.solution.Columns);
    let maxDelta = 0;
    const next = new Map<string, number>();
    for (const [varName, vHat] of xHat) {
      const vPrev = xPrev.get(varName) ?? 0;
      maxDelta = Math.max(maxDelta, Math.abs(vHat - vPrev));
      next.set(varName, (1 - alpha) * vPrev + alpha * vHat);
    }
    xPrev = next;
    if (maxDelta < tol) break;
  }

  // Verifikasi kelayakan nonlinear (val +- stochasticMargin) pada iterasi terakhir agar SOCP
  // yang tak layak / belum konvergen tetap terdeteksi infeasible oleh Deletion Filter.
  const finalParsed = parseHighsResult(
    lastModel,
    lastOut,
    state.ingredients,
    state.requirement,
    state.config,
    [],
  );
  return finalParsed.status === "infeasible";
}

/**
 * Chinneck Deletion Filter: temukan subset kendala minimal pemicu infeasibility.
 * Menghormati mode `elastic` aktif (`config.enableElasticFallback`), SLP stokastik,
 * batas nutrien satu sisi, rasio, grup bahan/kategori, serta batas inklusi bahan.
 */
export async function findMinimalIis(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  solveLp: LpRunner,
  groupLimits: readonly GroupLimitRule[] = [],
  options: { readonly elastic?: boolean } = {},
): Promise<readonly IisItem[]> {
  const elastic = options.elastic ?? config.enableElasticFallback;
  const initialState: IisWorkState = { ingredients, requirement, config, groupLimits };
  const infeasible = await isStateInfeasible(initialState, solveLp, elastic);
  if (!infeasible) return [];

  const fullModel = buildLpModel(ingredients, requirement, config, {
    elastic,
    ...(groupLimits.length > 0 ? { groupLimits } : {}),
  });

  const singleTargetMode = config.targetInputMode === "single";
  const seen = new Set<string>();
  const candidates: IisCandidate[] = [];
  const deferredRatioDenFloors: LpRow[] = [];

  for (const row of fullModel.rows) {
    if (
      row.meta.kind === "goal_deviation" ||
      row.meta.kind === "chebyshev" ||
      row.meta.kind === "rubber_band_over" ||
      row.meta.kind === "rubber_band_under" ||
      row.meta.kind === "single_target_fiber_band_over" ||
      row.meta.kind === "single_target_fiber_band_under"
    ) {
      continue;
    }
    // Pada mode elastik, hanya baris tak terelaksasi (P1) atau berplafon keras (plafon batas maksimal +2,5%)
    // yang secara matematis dapat memicu infeasibility.
    if (elastic) {
      const slackNegVar = row.slackNegVar
        ? fullModel.variables.find((v) => v.varName === row.slackNegVar)
        : undefined;
      const slackPosVar = row.slackPosVar
        ? fullModel.variables.find((v) => v.varName === row.slackPosVar)
        : undefined;
      const negRelaxedUnbounded = slackNegVar !== undefined && slackNegVar.upper === null;
      const posRelaxedUnbounded = slackPosVar !== undefined && slackPosVar.upper === null;
      if (
        (row.sense === ">=" && negRelaxedUnbounded) ||
        (row.sense === "<=" && posRelaxedUnbounded) ||
        (row.sense === "=" && negRelaxedUnbounded && posRelaxedUnbounded)
      ) {
        continue;
      }
    }
    if (row.meta.kind === "ratio_denominator_floor") {
      deferredRatioDenFloors.push(row);
      continue;
    }
    const cand = rowToCandidate(row, singleTargetMode);
    if (!cand || seen.has(cand.id)) continue;
    seen.add(cand.id);
    candidates.push(cand);
  }

  // Hanya lewati baris lantai penyebut jika SEMUA rasio aktif yang berbagi penyebut tersebut
  // sudah memiliki seluruh batas aktifnya di `seen`. Bila ada rasio lain (mis. P2-P5 elastik)
  // yang masih memicu baris keras ratio_den, antrekan ratio_den agar IIS tidak kembali [].
  for (const denRow of deferredRatioDenFloors) {
    if (denRow.meta.kind !== "ratio_denominator_floor") continue;
    const denId = denRow.meta.denominatorId;
    const activeSharingRatios = (requirement.ratios ?? []).filter(
      (r) => r.denominator === denId && (r.min !== undefined || r.max !== undefined),
    );
    const allBoundsCovered =
      activeSharingRatios.length > 0 &&
      activeSharingRatios.every((r) => {
        const key = `${r.numerator}:${r.denominator}`;
        const minCovered = r.min === undefined || seen.has(`ratio:${key}:min`);
        const maxCovered = r.max === undefined || seen.has(`ratio:${key}:max`);
        return minCovered && maxCovered;
      });
    if (allBoundsCovered) continue;
    const cand = rowToCandidate(denRow, singleTargetMode);
    if (!cand || seen.has(cand.id)) continue;
    seen.add(cand.id);
    candidates.push(cand);
  }

  for (const incCand of buildInclusionCandidates(fullModel)) {
    if (seen.has(incCand.id)) continue;
    seen.add(incCand.id);
    candidates.push(incCand);
  }

  const resolveCandidateTier = (cand: IisCandidate): ConstraintTier | undefined => {
    if (cand.id.startsWith("ratio_den:")) {
      return "P1";
    }
    if (cand.item.kind === "nutrient") {
      const c = requirement.constraints.find((item) => item.nutrientId === cand.item.targetId);
      return c ? normalizeConstraintTier(c.tier) : undefined;
    }
    if (cand.item.kind === "ratio") {
      const r = requirement.ratios?.find(
        (item) => `${item.numerator}:${item.denominator}` === cand.item.targetId,
      );
      return r ? normalizeConstraintTier(r.tier ?? "P2") : undefined;
    }
    if (cand.item.kind === "group") {
      if (cand.item.targetId.startsWith("cat:")) return "P4";
      const g = requirement.ingredientGroups?.find((item) => item.id === cand.item.targetId);
      return g ? normalizeConstraintTier(g.tier ?? "P4") : undefined;
    }
    return undefined;
  };

  // Uji/relaksasi dari prioritas terendah ke tertinggi (P5 -> P4 -> P3 -> P2 -> inklusi -> P1 -> ratio_den)
  // agar konflik P1 tidak tertimpa atau tersamarkan oleh kendala lunak yang lebih rendah.
  const tierDeletionRank = (cand: IisCandidate): number => {
    if (cand.id.startsWith("ratio_den:")) return 6;
    if (cand.item.kind === "inclusion") return 4;
    const tier = resolveCandidateTier(cand) ?? "P3";
    switch (tier) {
      case "P5":
        return 0;
      case "P4":
        return 1;
      case "P3":
        return 2;
      case "P2":
        return 3;
      case "P1":
        return 5;
    }
  };
  const orderedCandidates = [...candidates].sort(
    (a, b) => tierDeletionRank(a) - tierDeletionRank(b),
  );

  let workState = initialState;
  const iis: IisItem[] = [];
  for (const cand of orderedCandidates) {
    if (cand.id.startsWith("ratio_den:")) {
      const denId = cand.id.slice("ratio_den:".length);
      const ratioAlreadyInIis = iis.some(
        (it) => it.kind === "ratio" && it.targetId.endsWith(`:${denId}`),
      );
      if (ratioAlreadyInIis) continue;
    }
    const testState = cand.drop(workState);
    if (JSON.stringify(testState) === JSON.stringify(workState)) {
      continue;
    }
    const stillBad = await isStateInfeasible(testState, solveLp, elastic);
    if (stillBad) {
      workState = testState;
    } else {
      const tier = resolveCandidateTier(cand);
      iis.push(tier ? { ...cand.item, tier } : cand.item);
    }
  }

  return iis;
}
