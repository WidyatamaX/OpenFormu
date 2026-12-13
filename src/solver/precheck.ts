import type { ConflictDiagnostic, FormulationConfig, Ingredient, Requirement } from "../types";
import { normalizeIngredientToBasis } from "../utils/basis";
import { isDerivedNutrient, resolveNutrientValue } from "../utils/equations";
import { RATIO_DENOMINATOR_FLOOR } from "./buildModel";
import { computeIngredientEnzymeUplift } from "./enzymes";
import {
  resolveActiveConstraints,
  resolveEffectiveConstraintBounds,
  resolveEffectiveInclusion,
  resolveEffectivePricePerKg,
  type EffectiveInclusionBounds,
} from "./modelHelpers";
import type { GroupLimitRule, PrecheckResult } from "./types";

const EPS = 1e-7;

interface BoundPair {
  readonly ing: Ingredient;
  readonly bounds: EffectiveInclusionBounds;
}

/** Menghitung batas min/maks tercapai untuk Σ a_j x_j pada simpleks [l_j, u_j], Σ x_j = 1 (termasuk uplift enzim). */
function computeKnapsackExtrema(
  items: readonly BoundPair[],
  nutrientId: string,
  config: FormulationConfig,
): { readonly minAchievable: number; readonly maxAchievable: number } {
  const entries = items.map(({ ing, bounds }) => ({
    val:
      (resolveNutrientValue(ing, nutrientId) ?? 0) +
      computeIngredientEnzymeUplift(ing, nutrientId, config.enzymes, config.enzymeSubAdditiveCap),
    minFrac: bounds.minPct / 100,
    maxFrac: bounds.maxPct / 100,
  }));

  const minSum = entries.reduce((acc, e) => acc + e.minFrac, 0);
  const rem = Math.max(0, 1 - minSum);

  const solveGreedy = (descending: boolean): number => {
    const sorted = [...entries].sort((a, b) => (descending ? b.val - a.val : a.val - b.val));
    let total = 0;
    let slackLeft = rem;
    for (const item of sorted) {
      const add = Math.min(slackLeft, Math.max(0, item.maxFrac - item.minFrac));
      total += (item.minFrac + add) * item.val;
      slackLeft -= add;
    }
    return total;
  };

  return {
    minAchievable: solveGreedy(false),
    maxAchievable: solveGreedy(true),
  };
}

export function runPrecheck(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  groupLimits: readonly GroupLimitRule[] = [],
): PrecheckResult {
  const diagnostics: ConflictDiagnostic[] = [];
  const activeRaw = ingredients.filter((i) => i.isActive !== false);

  if (config.activeBasis !== requirement.basis) {
    diagnostics.push({
      code: "BASIS_MISMATCH",
      severity: "warning",
      message: `Basis formulasi aktif (${config.activeBasis === "dry_matter" ? "BK" : "As-Fed"}) berbeda dengan basis standar kebutuhan (${requirement.basis === "dry_matter" ? "BK" : "As-Fed"}).`,
      suggestion:
        "Konversi target kebutuhan ke basis aktif atau selaraskan basis agar bahan dan target tidak tercampur.",
    });
  }

  if (activeRaw.length === 0) {
    diagnostics.push({
      code: "INCLUSION_MAX_UNDER_100",
      severity: "error",
      message: "Tidak ada bahan pakan yang aktif (total batas maksimal = 0% < 100%).",
      suggestion: "Aktifkan minimal satu sumber energi atau protein terlebih dahulu.",
    });
    return { hasErrors: true, diagnostics };
  }

  let hasStructuralBoundError = false;
  const normalizedPairs: BoundPair[] = [];

  for (const ing of activeRaw) {
    if (!Number.isFinite(ing.dryMatter) || ing.dryMatter <= 0 || ing.dryMatter > 100) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        message: `Bahan "${ing.name}" memiliki Bahan Kering (BK) tidak valid (${ing.dryMatter}%). Harus dalam rentang (0, 100].`,
        suggestion: "Perbaiki nilai BK % pada detail bahan agar > 0 dan <= 100%.",
      });
      continue;
    }

    const effectivePrice = resolveEffectivePricePerKg(ing);
    if (!Number.isFinite(effectivePrice) || effectivePrice < 0) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: ing.id,
        message: `Harga bahan "${ing.name}" tidak valid (${String(effectivePrice)}). Harus angka >= 0.`,
        suggestion: "Masukkan harga bahan yang valid (>= 0).",
      });
    }

    for (const [nutKey, nutVal] of Object.entries(ing.nutrients)) {
      if (typeof nutVal === "number" && !Number.isFinite(nutVal)) {
        hasStructuralBoundError = true;
        diagnostics.push({
          code: "MIN_GT_MAX",
          severity: "error",
          targetId: ing.id,
          message: `Nilai nutrien "${nutKey}" pada bahan "${ing.name}" tidak valid (${String(nutVal)}).`,
          suggestion: "Perbaiki angka nutrien atau kosongkan sebagai N/A.",
        });
      }
    }

    const rawMinPct = ing.inclusion?.min ?? 0;
    const rawMaxPct = ing.inclusion?.max ?? 100;

    if (
      !Number.isFinite(rawMinPct) ||
      !Number.isFinite(rawMaxPct) ||
      rawMinPct < -EPS ||
      rawMinPct > 100 + EPS ||
      rawMaxPct < -EPS ||
      rawMaxPct > 100 + EPS
    ) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: ing.id,
        message: `Batas inklusi bahan "${ing.name}" ([${String(rawMinPct)}%, ${String(rawMaxPct)}%]) berada di luar rentang valid [0%, 100%].`,
        suggestion: "Pastikan Min % dan Max % berada pada rentang 0-100%.",
      });
    } else if (rawMinPct > rawMaxPct + EPS) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: ing.id,
        message: `Inklusi Min bahan "${ing.name}" (${rawMinPct}%) lebih besar daripada Max (${rawMaxPct}%).`,
        suggestion: "Turunkan batas Min atau naikkan batas Max pada tabel bahan.",
      });
    }

    const rawLock = config.manualLocks?.[ing.id];
    if (
      rawLock !== undefined &&
      (!Number.isFinite(rawLock) || rawLock < -EPS || rawLock > 100 + EPS)
    ) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: ing.id,
        message: `Kunci manual "${ing.name}" (${String(rawLock)}%) tidak valid (harus 0-100%).`,
        suggestion: "Perbaiki nilai kunci manual agar berada pada rentang 0-100%.",
      });
    }

    const bounds = resolveEffectiveInclusion(ing, config);
    if (bounds.isLocked && (bounds.minPct < rawMinPct - EPS || bounds.maxPct > rawMaxPct + EPS)) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: ing.id,
        message: `Kunci manual "${ing.name}" (${bounds.minPct}%) berada di luar batas inklusi [${rawMinPct}%, ${rawMaxPct}%].`,
        suggestion: "Lepaskan kunci manual atau sesuaikan batas inklusi bahan.",
      });
    }

    normalizedPairs.push({
      ing: normalizeIngredientToBasis(ing, config.activeBasis, config.customNutrients),
      bounds,
    });
  }

  // PR-03: guard 0/0 pra-solve untuk Fractional LP (memperhitungkan basis aktif & uplift enzim)
  if (config.fractionalObjective?.mode === "cost_per_nutrient") {
    const denId = config.fractionalObjective.nutrientId;
    const maxDen = normalizedPairs.reduce((best, { ing }) => {
      const v =
        (resolveNutrientValue(ing, denId) ?? 0) +
        computeIngredientEnzymeUplift(ing, denId, config.enzymes, config.enzymeSubAdditiveCap);
      return Math.max(best, v);
    }, 0);
    if (maxDen <= 1e-9) {
      diagnostics.push({
        code: "FRACTIONAL_DENOMINATOR_ZERO",
        severity: "error",
        targetId: denId,
        message: `Penyebut sasaran fraksional "${denId}" bernilai 0 pada seluruh bahan aktif.`,
        suggestion: `Tambahkan bahan yang mengandung nutrien "${denId}" atau ubah sasaran fraksional.`,
      });
      return { hasErrors: true, diagnostics };
    }
  }

  // Peringatan Anti-Nol (> 50% total min otomatis pada bahan yang benar-benar terkena aturan Anti-Nol)
  if (config.globalZeroInclusion.enforceNonZero) {
    const antiNolPairs = normalizedPairs.filter(({ bounds }) => bounds.antiNolApplied);
    const antiNolTotalMin = antiNolPairs.reduce((acc, p) => acc + p.bounds.minPct, 0);
    if (antiNolTotalMin > 50 + EPS) {
      diagnostics.push({
        code: "ANTI_NOL_CONFLICT",
        severity: "warning",
        message: `Aturan Anti-Nol memicu minimal total ${antiNolTotalMin.toFixed(1)}% (> 50%) pada ${antiNolPairs.length} bahan aktif.`,
        suggestion:
          "Nonaktifkan Anti-Nol global atau kurangi bahan aktif agar ruang optimasi tetap lega.",
      });
    }
  }

  // Cek total sum batas inklusi efektif [minPct, maxPct]
  const totalMinPct = normalizedPairs.reduce((acc, p) => acc + p.bounds.minPct, 0);
  const totalMaxPct = normalizedPairs.reduce((acc, p) => acc + p.bounds.maxPct, 0);

  if (!hasStructuralBoundError) {
    if (totalMinPct > 100 + 1e-4) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "INCLUSION_SUM_EXCEEDS_100",
        severity: "error",
        message: `Jumlah batas inklusi minimal (${totalMinPct.toFixed(2)}%) melebihi 100%.`,
        suggestion:
          "Kurangi batas minimal beberapa bahan atau aturan Anti-Nol hingga totalnya <= 100%.",
      });
    }
    if (totalMaxPct < 100 - 1e-4) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "INCLUSION_MAX_UNDER_100",
        severity: "error",
        message: `Jumlah batas inklusi maksimal (${totalMaxPct.toFixed(2)}%) kurang dari 100%.`,
        suggestion: "Naikkan batas maksimal bahan pengisi atau aktifkan lebih banyak bahan.",
      });
    }
  }

  // Cek Requirement.ingredientGroups (validasi [0, 100], min <= max, & grup kosong dengan min > 0)
  for (const grp of requirement.ingredientGroups ?? []) {
    if (
      (grp.min !== undefined &&
        (!Number.isFinite(grp.min) || grp.min < -EPS || grp.min > 100 + EPS)) ||
      (grp.max !== undefined &&
        (!Number.isFinite(grp.max) || grp.max < -EPS || grp.max > 100 + EPS))
    ) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: grp.id,
        message: `Grup bahan "${grp.name}" memiliki batas inklusi di luar [0%, 100%].`,
      });
      continue;
    }
    if (grp.min !== undefined && grp.max !== undefined && grp.min > grp.max + EPS) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: grp.id,
        message: `Grup bahan "${grp.name}" memiliki Min (${grp.min}%) > Max (${grp.max}%).`,
      });
      continue;
    }
    if (grp.min !== undefined && grp.min > EPS) {
      const idSet = new Set(grp.ingredientIds);
      const memberMaxSum = normalizedPairs
        .filter(({ ing }) => idSet.has(ing.id))
        .reduce((acc, p) => acc + p.bounds.maxPct, 0);
      if (memberMaxSum + EPS < grp.min) {
        diagnostics.push({
          code: "NUTRIENT_UNREACHABLE",
          severity: "error",
          targetId: grp.id,
          message: `Grup bahan "${grp.name}" menuntut Min ${grp.min}%, tetapi kapasitas bahan aktif dalam grup hanya ${memberMaxSum.toFixed(1)}%.`,
          suggestion: "Aktifkan bahan anggota grup tersebut atau turunkan batas Min grup.",
        });
      }
    }
  }

  // Cek batas grup kategori bahan jika diteruskan ke precheck
  for (const grp of groupLimits) {
    if (
      (grp.minPct !== undefined &&
        (!Number.isFinite(grp.minPct) || grp.minPct < -EPS || grp.minPct > 100 + EPS)) ||
      (grp.maxPct !== undefined &&
        (!Number.isFinite(grp.maxPct) || grp.maxPct < -EPS || grp.maxPct > 100 + EPS))
    ) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: `cat:${grp.category}`,
        message: `Batas grup kategori "${grp.category}" berada di luar rentang [0%, 100%].`,
      });
      continue;
    }
    if (grp.minPct !== undefined && grp.maxPct !== undefined && grp.minPct > grp.maxPct + EPS) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: `cat:${grp.category}`,
        message: `Batas grup kategori "${grp.category}" memiliki Min (${grp.minPct}%) > Max (${grp.maxPct}%).`,
      });
      continue;
    }
    if (grp.minPct !== undefined && grp.minPct > EPS) {
      const memberMaxSum = normalizedPairs
        .filter(({ ing }) => ing.category === grp.category)
        .reduce((acc, p) => acc + p.bounds.maxPct, 0);
      if (memberMaxSum + EPS < grp.minPct) {
        diagnostics.push({
          code: "NUTRIENT_UNREACHABLE",
          severity: "error",
          targetId: `cat:${grp.category}`,
          message: `Batas grup kategori "${grp.category}" menuntut Min ${grp.minPct}%, tetapi kapasitas bahan aktif kategori ini hanya ${memberMaxSum.toFixed(1)}%.`,
          suggestion: `Aktifkan bahan kategori "${grp.category}" atau turunkan batas Min kategori.`,
        });
      }
    }
  }

  // Cek constraint nutrien aktif
  const pairById = new Map(normalizedPairs.map((p) => [p.ing.id, p]));
  const singleTargetMode = config.targetInputMode === "single";
  const activeConstraints = resolveActiveConstraints(requirement, config);
  const missingAdvanceFields: string[] = [];

  for (const c of activeConstraints) {
    if (
      (c.min !== undefined && !Number.isFinite(c.min)) ||
      (c.max !== undefined && !Number.isFinite(c.max))
    ) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: c.nutrientId,
        message: `Target nutrien "${c.nutrientId}" mengandung nilai non-numerik (NaN/Infinity).`,
        suggestion: "Perbaiki input angka batas nutrien pada panel Target Nutrien.",
      });
      continue;
    }
    if (c.min !== undefined && c.max !== undefined && c.min > c.max + EPS) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: c.nutrientId,
        message: `Target nutrien "${c.nutrientId}" memiliki Min (${c.min}) > Max (${c.max}).`,
        suggestion: "Pastikan batas minimum <= batas maksimum pada panel Target Nutrien.",
      });
      continue;
    }
    const eff = resolveEffectiveConstraintBounds(c, singleTargetMode, requirement.species);
    if (eff.min !== undefined && eff.max !== undefined && eff.min > eff.max + EPS) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        targetId: c.nutrientId,
        message: `Target nutrien "${c.nutrientId}" memiliki Min (${eff.min}) > Max (${eff.max}).`,
        suggestion: "Pastikan batas minimum <= batas maksimum pada panel Target Nutrien.",
      });
      continue;
    }

    if (config.enableAdvanceNutrients) {
      const rawNulls = activeRaw.filter((rawIng) => {
        const pair = pairById.get(rawIng.id);
        const hasCapacity = pair ? pair.bounds.maxPct > EPS : true;
        const rawVal = isDerivedNutrient(c.nutrientId)
          ? resolveNutrientValue(rawIng, c.nutrientId)
          : rawIng.nutrients[c.nutrientId];
        return hasCapacity && (rawVal === null || rawVal === undefined);
      });
      if (rawNulls.length > 0) {
        missingAdvanceFields.push(
          `${c.nutrientId} (${rawNulls
            .map((i) => i.name)
            .slice(0, 2)
            .join(", ")}${rawNulls.length > 2 ? ` +${rawNulls.length - 2}` : ""})`,
        );
      }
    }

    if (!hasStructuralBoundError && normalizedPairs.length > 0) {
      const { minAchievable, maxAchievable } = computeKnapsackExtrema(
        normalizedPairs,
        c.nutrientId,
        config,
      );
      if (eff.min !== undefined && maxAchievable + 1e-5 < eff.min) {
        diagnostics.push({
          code: "NUTRIENT_UNREACHABLE",
          severity: "error",
          targetId: c.nutrientId,
          message: `Target Min "${c.nutrientId}" (${eff.min}) mustahil dicapai; maksimum gabungan bahan saat ini hanya ${maxAchievable.toFixed(2)}.`,
          suggestion:
            "Tambahkan bahan kaya nutrien ini, naikkan Max inklusi sumber utama, atau longgarkan target.",
        });
      }
      if (eff.max !== undefined && minAchievable - 1e-5 > eff.max) {
        diagnostics.push({
          code: "NUTRIENT_UNREACHABLE",
          severity: "error",
          targetId: c.nutrientId,
          message: `Target Max "${c.nutrientId}" (${eff.max}) mustahil dicapai; minimum gabungan bahan terpakai adalah ${minAchievable.toFixed(2)}.`,
          suggestion: "Kurangi batas Min bahan penyumbang berlebih atau naikkan batas Max nutrien.",
        });
      }
    }
  }

  if (missingAdvanceFields.length > 0) {
    diagnostics.push({
      code: "ADVANCE_NULL_DATA",
      severity: "warning",
      message: `Mode Advance aktif, namun ada bahan dengan nilai kosong (N/A) pada: ${missingAdvanceFields.slice(0, 3).join("; ")}.`,
      suggestion:
        "Isi data lab bahan (atau perhatikan bahwa nilai kosong diperlakukan sebagai 0 dalam LP).",
    });
  }

  // Cek rasio agar penyebut tidak seluruhnya 0 (hindari 0/0 semu)
  for (const ratio of requirement.ratios ?? []) {
    if (
      (ratio.min !== undefined && (!Number.isFinite(ratio.min) || ratio.min < 0)) ||
      (ratio.max !== undefined && (!Number.isFinite(ratio.max) || ratio.max < 0))
    ) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        message: `Rasio ${ratio.numerator}:${ratio.denominator} memiliki batas tidak valid.`,
      });
      continue;
    }
    if (ratio.min !== undefined && ratio.max !== undefined && ratio.min > ratio.max + EPS) {
      hasStructuralBoundError = true;
      diagnostics.push({
        code: "MIN_GT_MAX",
        severity: "error",
        message: `Rasio ${ratio.numerator}:${ratio.denominator} memiliki Min (${ratio.min}) > Max (${ratio.max}).`,
      });
      continue;
    }

    if (!hasStructuralBoundError && normalizedPairs.length > 0) {
      const denExtrema = computeKnapsackExtrema(normalizedPairs, ratio.denominator, config);
      if (denExtrema.maxAchievable + 1e-9 < RATIO_DENOMINATOR_FLOOR) {
        diagnostics.push({
          code: "NUTRIENT_UNREACHABLE",
          severity: "error",
          message: `Rasio ${ratio.numerator}:${ratio.denominator} tidak terdefinisi karena kandungan "${ratio.denominator}" seluruh bahan aktif terlalu kecil atau <= 0.`,
          suggestion: "Tambahkan bahan sumber mineral atau sesuaikan pengunci rasio.",
        });
      }
    }
  }

  const hasErrors = diagnostics.some((d) => d.severity === "error");
  return { hasErrors, diagnostics };
}
