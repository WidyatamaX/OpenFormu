import { resolveFeedClass } from "../data/feed-classes";
import type {
  Basis,
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Nutrient,
  Requirement,
} from "../types";
import {
  convertNutrientValue,
  convertPriceToModelBasis,
  normalizeIngredientToBasis,
} from "../utils/basis";
import { isDerivedNutrient, resolveNutrientValue } from "../utils/equations";
import { isPoultrySpecies, isRuminantSpecies } from "../utils/species";
import { buildLpModel } from "./buildModel";
import { computeIngredientEnzymeUplift } from "./enzymes";
import type { LpRunner } from "./highsTypes";
import {
  getPriorityGoalWeight,
  isUpperBoundOnlyNutrient,
  normalizeConstraintTier,
  resolveActiveConstraints,
  resolveEffectiveConstraintBounds,
  resolveEffectiveInclusion,
  resolveEffectivePricePerKg,
  resolveNutrientGoalTarget,
  resolveSafeNutrientValue,
  resolveSingleTargetValue,
} from "./modelHelpers";
import {
  computeConstraintRubberBand,
  DEFAULT_RUBBER_BAND_STRENGTH,
  resolveNutrientRubberBandProfile,
  RUBBER_BAND_STRENGTH_MULTIPLIERS,
} from "./rubberBand";
import {
  computeSingleTargetFiberBand,
  resolveSingleTargetFiberCommodity,
} from "./singleTargetFiberBand";
import { solveFormulationWithRunner } from "./solveFormulation";

import type { LpModel, LpRowMeta } from "./types";

export type IndonesiaAvailabilityTier = "high" | "medium" | "low";

export interface NutrientGapInfo {
  readonly nutrientId: string;
  readonly direction: "increase" | "decrease";
  readonly currentValue: number;
  readonly targetValue: number;
  readonly relativeGap: number;
  readonly isViolation: boolean;
  /** True bila celah berasal dari zona lunak Rubber Band (melampaui soft_max atau di bawah soft_min). */
  readonly isRubberBandGap?: boolean;
  /** Bobot domain nutrien dari profil Rubber Band (mis. mineral 1.45, energi 1.25, serat ruminansia 1.15). */
  readonly domainWeight?: number;
  /** Bobot prioritas kendala (P1=2.25 .. P5=0.30) dari ConstraintTier. */
  readonly priorityWeight?: number;
}

export interface IngredientSuggestion {
  readonly ingredient: Ingredient;
  readonly availabilityTier: IndonesiaAvailabilityTier;
  readonly score: number;
  readonly targetNutrientIds: readonly string[];
  readonly reasonId: string;
  readonly reasonEn: string;
  /** Estimasi inklusi aktual (%) hasil simulasi solver HiGHS bila sudah terverifikasi LP. */
  readonly estimatedInclusionPct?: number;
  /** True bila kandidat hanya terverifikasi pada simulasi toleransi elastik (mode No Toleransi tetap infeasible jika 1 bahan saja). */
  readonly estimatedOnlyInElastic?: boolean;
  /** Jumlah nutrien merah (below_min/above_max) tersisa pasca penambahan bahan (hasil simulasi HiGHS). */
  readonly projectedRedCount?: number;
  /** True bila penambahan bahan ini (atau pasangan 2-langkahnya) membawa seluruh nutrien menjadi HIJAU (0 merah). */
  readonly achievesAllGreen?: boolean;
  /** Bahan komplementer kedua (Langkah 2/2) apabila 1 bahan tunggal belum cukup menutup 2 arah gap sekaligus. */
  readonly companionIngredient?: Ingredient;
  /** Estimasi inklusi (%) bahan komplementer kedua hasil simulasi pasangan HiGHS. */
  readonly companionInclusionPct?: number;
  /** True bila kandidat optimal di bawah 1% sehingga saat diaktifkan perlu kelonggaran Anti-Nol (`minIfSelected: 0`). */
  readonly relaxAntiZeroOnInclude?: boolean;
}

export interface AdvisorBottleneckReport {
  readonly redNutrientIds: readonly string[];
  readonly reasonsId: readonly string[];
  readonly reasonsEn: readonly string[];
}

const normalizedBasisCache = new WeakMap<Ingredient, Partial<Record<Basis, Ingredient>>>();

function getNormalizedIngredientCached(
  ingredient: Ingredient,
  basis: Basis,
  customNutrients?: readonly Nutrient[],
): Ingredient {
  if (customNutrients && customNutrients.some((n) => n.defaultBasis !== undefined)) {
    return normalizeIngredientToBasis(ingredient, basis, customNutrients);
  }
  if (ingredient.basis === basis) return ingredient;
  let entry = normalizedBasisCache.get(ingredient);
  if (!entry) {
    entry = {};
    normalizedBasisCache.set(ingredient, entry);
  }
  const cached = entry[basis];
  if (cached) return cached;
  const normalized = normalizeIngredientToBasis(ingredient, basis);
  entry[basis] = normalized;
  return normalized;
}

/**
 * ID bahan pakan yang sangat mudah ditemukan di pasar lokal, poultry shop, KUD,
 * dan sentra peternakan Indonesia (prioritas utama rekomendasi).
 */
const HIGH_AVAILABILITY_IDS: ReadonlySet<string> = new Set([
  "corn-ground",
  "sbm-44",
  "rice-bran",
  "fish-meal-local",
  "palm-kernel-meal",
  "cpo-oil",
  "limestone",
  "dcp-mineral",
  "premix-vitmin",
  "napier-grass",
  "hartadi-rumput-gajah",
  "hartadi-jerami-padi",
  "hartadi-lamtoro",
  "hartadi-kaliandra",
  "hartadi-gamal",
  "hartadi-bungkil-kelapa",
  "hartadi-pollard",
  "hartadi-onggok-kering",
  "hartadi-ampas-tahu",
  "hartadi-molases",
  "hartadi-ampas-bir",
  "hartadi-dedak-kasar",
  "hartadi-jagung-kuning-bk",
  "hartadi-bis-ekspeller",
  "hartadi-t12-0491", // Jagung kuning giling
  "hartadi-t15-005", // Tepung tulang
  "hartadi-t15-007", // Tepung tulang dikukus
  "hartadi-t15-009", // Kalsium karbonat CaCO3
  "hartadi-t15-013", // Dikalsium fosfat DCP
  "hartadi-t15-035", // Batu kapur
  "hartadi-t15-043", // Kulit kerang
  "hartadi-t15-063", // Garam NaCl
]);

const MEDIUM_AVAILABILITY_IDS: ReadonlySet<string> = new Set([
  "hartadi-t12-0007", // Tepung darah
  "hartadi-t12-0009", // Tepung daging
  "hartadi-t12-0011", // Tepung daging dan tulang (MBM)
  "hartadi-t12-0017", // Bungkil kacang tanah mekanis
  "hartadi-t12-0019", // Bungkil kacang tanah solven
  "hartadi-t12-0489", // Jagung putih
  "hartadi-t15-037", // Dolomit
  "hartadi-t15-061", // Natrium bikarbonat
]);

const REAGENT_OR_RARE_RE =
  /\b(cp\b|kobalt|selenit|fluorida|yodida|yodat|tripolifosfat|etilen|kurasao|bekicot|keong|sukun|nanas|tanah-liat|monobasik|belerang|seng asetat|seng klorida|kalium bikarbonat|kalium karbonat)/i;

const HIGH_AVAILABILITY_NAME_RE =
  /\b(jagung kuning|bungkil kedelai|sbm|dedak padi|bekatul|pollard|wheat bran|tepung ikan|bungkil inti sawit|bungkil kelapa|minyak sawit|cpo|onggok|molases|tetes tebu|ampas tahu|rumput gajah|jerami padi|lamtoro|gamal|kaliandra|tepung kapur|batu kapur|kalsium karbonat|dikalsium fosfat|\bdcp\b|tepung tulang|kulit kerang|garam|nacl|premix|lisin)\b/i;

const EXCLUDED_ADVISOR_IDS: ReadonlySet<string> = new Set(["dl-methionine"]);
const EXCLUDED_ADVISOR_NAME_RE = /\b(dl[-\s]?met(?:h)?ionin(?:e)?|metionin)\b/i;

const MEDIUM_AVAILABILITY_NAME_RE =
  /\b(bungkil kacang|tepung daging|mbm|tepung darah|singkong|gaplek|sorgum|ampas bir|ampas kecap|dolomit|kulit kopi|kulit kakao|jagung putih)\b/i;

interface IngredientAdvisorMeta {
  readonly availabilityTier: IndonesiaAvailabilityTier;
  readonly familyKey: string;
  readonly isExcluded: boolean;
  readonly hasValidName: boolean;
  poultryCompatible?: boolean;
  ruminantCompatible?: boolean;
}

const ingredientAdvisorMetaCache = new WeakMap<Ingredient, IngredientAdvisorMeta>();

function getIngredientAdvisorMeta(ingredient: Ingredient): IngredientAdvisorMeta {
  const cached = ingredientAdvisorMetaCache.get(ingredient);
  if (cached) return cached;
  const trimmedName = ingredient.name.trim();
  const fullText = `${trimmedName} ${ingredient.nameEn ?? ""}`;
  const fullLower = fullText.toLowerCase();
  const meta: IngredientAdvisorMeta = {
    availabilityTier: computeIndonesiaAvailabilityTier(ingredient, fullText),
    familyKey: computeFamilyKey(ingredient, fullLower),
    isExcluded: EXCLUDED_ADVISOR_IDS.has(ingredient.id) || EXCLUDED_ADVISOR_NAME_RE.test(fullText),
    hasValidName: trimmedName.length > 0 && !NAMELESS_OCR_RE.test(trimmedName),
  };
  ingredientAdvisorMetaCache.set(ingredient, meta);
  return meta;
}

function computeIndonesiaAvailabilityTier(
  ingredient: Ingredient,
  fullText: string,
): IndonesiaAvailabilityTier {
  if (HIGH_AVAILABILITY_IDS.has(ingredient.id)) return "high";
  if (MEDIUM_AVAILABILITY_IDS.has(ingredient.id)) return "medium";

  if (REAGENT_OR_RARE_RE.test(fullText)) return "low";
  if (HIGH_AVAILABILITY_NAME_RE.test(fullText)) return "high";
  if (MEDIUM_AVAILABILITY_NAME_RE.test(fullText)) return "medium";
  return "low";
}

/** Mengklasifikasikan tingkat kemudahan memperoleh bahan pakan di Indonesia. */
export function getIndonesiaAvailabilityTier(ingredient: Ingredient): IndonesiaAvailabilityTier {
  return getIngredientAdvisorMeta(ingredient).availabilityTier;
}

function availabilityWeight(tier: IndonesiaAvailabilityTier): number {
  switch (tier) {
    case "high":
      return 1.0;
    case "medium":
      return 0.58;
    case "low":
      return 0.08;
  }
}

/** Kunci deduplikasi keluarga bahan agar tidak menyarankan dua varian bahan identik sekaligus. */
function computeFamilyKey(ingredient: Ingredient, n: string): string {
  if (n.includes("jagung") && n.includes("kuning")) return "jagung-kuning";
  if ((n.includes("dedak") && n.includes("padi")) || n.includes("bekatul")) return "dedak-padi";
  if (n.includes("bungkil kedelai") || n.includes("biji kedelai") || n.includes("sbm"))
    return "sbm";
  if (n.includes("inti sawit") || /\bbis\b/.test(n)) return "bis";
  if (n.includes("bungkil kelapa") || (n.includes("daging buah kelapa") && n.includes("ekstraksi")))
    return "bungkil-kelapa";
  if (
    /tepung[\s,]+ikan|konsentrat\s+protein\s+ikan|ikan\s+(kecil|putih|merah|tuna)|fish\s+meal/.test(
      n,
    )
  ) {
    return "tepung-ikan";
  }
  if (n.includes("kapur") || n.includes("caco3") || n.includes("kalsium karbonat")) return "kapur";
  if (
    n.includes("dikalsium fosfat") ||
    /\bdcp\b/.test(n) ||
    n.includes("cahpo4") ||
    (n.includes("kalsium fosfat") && n.includes("dibasik"))
  ) {
    return "dcp";
  }
  if (n.includes("tepung tulang") || n.includes("bone meal")) return "tepung-tulang";
  if (n.includes("rumput gajah") || n.includes("napier")) return "rumput-gajah";
  if (n.includes("pollard") || n.includes("wheat bran") || n.includes("pecahan gandum"))
    return "pollard";
  if (n.includes("lamtoro") || n.includes("leucaena")) return "lamtoro";
  if (n.includes("gamal") || n.includes("gliricidia")) return "gamal";
  if (n.includes("kacang tanah") || /\b(peanut|groundnut)\b/.test(n)) {
    return ingredient.category === "forage" ? "kacang-tanah-hijauan" : "kacang-tanah";
  }
  if (
    n.includes("jerami padi") ||
    n.includes("rice straw") ||
    n.includes("rice, hay without heads") ||
    n.includes("rice, aerial part without heads") ||
    (n.includes("jerami") && n.includes("padi"))
  ) {
    return "jerami-padi";
  }
  if (ingredient.category !== "forage" && /\b(molases|melase|molasses|tetes\s+tebu)\b/.test(n)) {
    return "molases";
  }
  return ingredient.id;
}

function resolveFamilyKey(ingredient: Ingredient): string {
  return getIngredientAdvisorMeta(ingredient).familyKey;
}

const NAMELESS_OCR_RE = /^\(\d+\)$/;
const RUMINANT_BLOCKED_ANIMAL_RE =
  /\b(tepung[\s,]+ikan|ikan\s+(kecil|putih|merah|tuna)|konsentrat\s+protein\s+ikan|(?:calran|cairan)\s+ikan|fish[\s,]+(?:meal|whole|sardine|anchovy|protein|solubles|white|redfish|tuna)|darah\s+hewan|tepung\s+darah|blood\s+meal|animal,\s*(?:blood|meat)|meat\s+(?:with|and)\s+bone|meat,\s*meal|kepiting|crab|bekicot|keong|snail|mbm|tepung[\s,]+bulu|feather(?:s)?|penetasan\s+unggas|hatchery|viscera|alat[-\s]?al(?:at)?\s+dalam|poultry\s+by[-\s]?product|hasil\s+ikutan\s+unggas|lemak\s+ayam|poultry\s+fat|udang|shrimp|ulat\s+sutra|silkworm|tepung[\s,]+tulang|bone\s+meal)\b/i;

function isSpeciesCompatible(ingredient: Ingredient, species: string): boolean {
  const meta = getIngredientAdvisorMeta(ingredient);
  if (!meta.hasValidName) {
    return false;
  }

  if (isPoultrySpecies(species)) {
    if (meta.poultryCompatible === undefined) {
      const feedClass = resolveFeedClass(ingredient);
      let ok = true;
      // Unggas tidak cocok memakai hijauan segar, jerami, atau silase berserat tinggi (> 22% BK)
      if (
        ingredient.category === "forage" ||
        feedClass === 1 ||
        feedClass === 2 ||
        feedClass === 3
      ) {
        ok = false;
      } else {
        const cfRaw = ingredient.nutrients.cf;
        if (cfRaw !== null && cfRaw !== undefined) {
          const cfDm =
            ingredient.basis === "dry_matter"
              ? cfRaw
              : (convertNutrientValue(cfRaw, "as_fed", "dry_matter", ingredient.dryMatter) ??
                cfRaw);
          if (cfDm > 22) ok = false;
        }
      }
      meta.poultryCompatible = ok;
    }
    return meta.poultryCompatible;
  }

  if (isRuminantSpecies(species)) {
    if (meta.ruminantCompatible === undefined) {
      const fullNameLower = `${ingredient.name.trim()} ${ingredient.nameEn ?? ""}`.toLowerCase();
      // Hindari menyarankan protein/lemak/tulang hewani (ikan, darah, daging, bulu/unggas, udang, pupa, tulang) untuk ruminansia,
      // namun tetap izinkan bungkil/tepung daging buah kelapa (kopra).
      let ok = !RUMINANT_BLOCKED_ANIMAL_RE.test(fullNameLower);
      if (
        ok &&
        (fullNameLower.includes("tepung daging") || /\bmeat\s+meal\b/.test(fullNameLower)) &&
        !fullNameLower.includes("kelapa") &&
        !fullNameLower.includes("buah") &&
        !fullNameLower.includes("coconut")
      ) {
        ok = false;
      }
      meta.ruminantCompatible = ok;
    }
    return meta.ruminantCompatible;
  }

  return true;
}

/** Menghitung batas min/maks tercapai Σ a_j x_j pada simpleks [l_j, u_j], Σ x_j = 1 (termasuk uplift enzim). */
function computeAchievableExtrema(
  items: readonly {
    readonly ing: Ingredient;
    readonly bounds: ReturnType<typeof resolveEffectiveInclusion>;
  }[],
  nutrientId: string,
  config: FormulationConfig,
): { readonly minAchievable: number; readonly maxAchievable: number } {
  const entries = items.map(({ ing, bounds }) => ({
    val:
      (resolveNutrientValue(ing, nutrientId) ?? 0) +
      computeIngredientEnzymeUplift(ing, nutrientId, config.enzymes, config.enzymeSubAdditiveCap),
    minFrac: Math.max(0, Math.min(1, bounds.minPct / 100)),
    maxFrac: Math.max(0, Math.min(1, bounds.maxPct / 100)),
  }));

  const minSum = entries.reduce((acc, e) => acc + e.minFrac, 0);
  const maxSum = entries.reduce((acc, e) => acc + e.maxFrac, 0);
  const rem = Math.max(0, 1 - minSum);

  // Jika ruang batas inklusi sendiri mustahil (minSum > 1 atau maxSum < 1), jatuhkan ke ekstrem kasar berkapasitas > 0
  if (minSum > 1 + 1e-4 || maxSum < 1 - 1e-4) {
    const usable = entries.filter((e) => e.maxFrac > 1e-6);
    const vals = (usable.length > 0 ? usable : entries).map((e) => e.val);
    return {
      minAchievable: Math.min(...vals),
      maxAchievable: Math.max(...vals),
    };
  }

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

/** Mendeteksi kesenjangan nutrien yang jauh dari standar atau belum terpenuhi. */
export function detectNutrientGaps(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  result: FormulationResult,
): readonly NutrientGapInfo[] {
  const singleMode = config.targetInputMode === "single";
  const activeConstraints = resolveActiveConstraints(requirement, config);
  const gaps: NutrientGapInfo[] = [];

  if (result.status === "infeasible" || result.nutrients.length === 0) {
    const activeNorm = ingredients
      .filter((i) => i.isActive !== false)
      .map((i) => ({
        ing: getNormalizedIngredientCached(i, config.activeBasis, config.customNutrients),
        bounds: resolveEffectiveInclusion(i, config),
      }));

    if (activeNorm.length === 0) {
      for (const c of activeConstraints) {
        const eff = resolveEffectiveConstraintBounds(c, singleMode, requirement.species);
        if (eff.min !== undefined) {
          gaps.push({
            nutrientId: c.nutrientId,
            direction: "increase",
            currentValue: 0,
            targetValue: eff.min,
            relativeGap: 1,
            isViolation: true,
            priorityWeight: getPriorityGoalWeight(normalizeConstraintTier(c.tier)),
          });
        }
      }
      return gaps;
    }

    for (const c of activeConstraints) {
      const eff = resolveEffectiveConstraintBounds(c, singleMode, requirement.species);
      const { minAchievable, maxAchievable } = computeAchievableExtrema(
        activeNorm,
        c.nutrientId,
        config,
      );
      const priorityWeight = getPriorityGoalWeight(normalizeConstraintTier(c.tier));

      if (eff.min !== undefined && maxAchievable + 1e-4 < eff.min) {
        const scale = Math.max(Math.abs(eff.min), 1e-3);
        gaps.push({
          nutrientId: c.nutrientId,
          direction: "increase",
          currentValue: maxAchievable,
          targetValue: eff.min,
          relativeGap: (eff.min - maxAchievable) / scale,
          isViolation: true,
          priorityWeight,
        });
      } else if (eff.max !== undefined && minAchievable - 1e-4 > eff.max) {
        const scale = Math.max(Math.abs(eff.max), 1e-3);
        gaps.push({
          nutrientId: c.nutrientId,
          direction: "decrease",
          currentValue: minAchievable,
          targetValue: eff.max,
          relativeGap: (minAchievable - eff.max) / scale,
          isViolation: true,
          priorityWeight,
        });
      }
    }

    // Jika infeasible karena interaksi multi-kendala (tidak terdeteksi satu-per-satu),
    // ambil target & arah utama dari IIS ("max" -> decrease, "min" -> increase) atau perbandingan avgVal.
    if (gaps.length === 0) {
      const iisNutrientBounds = new Map<string, "min" | "max" | "eq">();
      for (const it of result.iis ?? []) {
        if (
          it.kind === "nutrient" &&
          (it.bound === "min" || it.bound === "max" || it.bound === "eq")
        ) {
          iisNutrientBounds.set(it.targetId, it.bound);
        } else if (it.kind === "ratio" && it.targetId.includes(":")) {
          const [numId, denId] = it.targetId.split(":");
          if (numId && it.bound === "min" && !iisNutrientBounds.has(numId)) {
            iisNutrientBounds.set(numId, "min");
          } else if (numId && it.bound === "max" && !iisNutrientBounds.has(numId)) {
            iisNutrientBounds.set(numId, "max");
          }
          if (denId && it.bound === "min" && !iisNutrientBounds.has(denId)) {
            iisNutrientBounds.set(denId, "max");
          } else if (denId && it.bound === "max" && !iisNutrientBounds.has(denId)) {
            iisNutrientBounds.set(denId, "min");
          }
        }
      }
      const conflictTargets = new Set(
        (result.conflicts ?? []).map((c) => c.targetId).filter((v): v is string => Boolean(v)),
      );
      const fallbackIds = new Set([...iisNutrientBounds.keys(), ...conflictTargets]);
      const hasMatchingFallback =
        fallbackIds.size > 0 && activeConstraints.some((c) => fallbackIds.has(c.nutrientId));
      for (const c of activeConstraints) {
        if (hasMatchingFallback && !fallbackIds.has(c.nutrientId)) continue;
        const eff = resolveEffectiveConstraintBounds(c, singleMode, requirement.species);
        const vals = activeNorm.map(
          ({ ing }) =>
            (resolveNutrientValue(ing, c.nutrientId) ?? 0) +
            computeIngredientEnzymeUplift(
              ing,
              c.nutrientId,
              config.enzymes,
              config.enzymeSubAdditiveCap,
            ),
        );
        const avgVal = vals.reduce((s, v) => s + v, 0) / Math.max(vals.length, 1);
        const iisBound = iisNutrientBounds.get(c.nutrientId);

        let chosenSide: "min" | "max" | null = null;
        if (iisBound === "max" && eff.max !== undefined) {
          chosenSide = "max";
        } else if (iisBound === "min" && eff.min !== undefined) {
          chosenSide = "min";
        } else if (eff.max !== undefined && (eff.min === undefined || avgVal > eff.max)) {
          chosenSide = "max";
        } else if (eff.min !== undefined) {
          chosenSide = "min";
        } else if (eff.max !== undefined) {
          chosenSide = "max";
        }

        if (chosenSide === "min" && eff.min !== undefined) {
          gaps.push({
            nutrientId: c.nutrientId,
            direction: "increase",
            currentValue: avgVal,
            targetValue: eff.min,
            relativeGap: Math.max(
              0.2,
              Math.abs(eff.min - avgVal) / Math.max(Math.abs(eff.min), 1e-3),
            ),
            isViolation: true,
            priorityWeight: getPriorityGoalWeight(normalizeConstraintTier(c.tier)),
          });
        } else if (chosenSide === "max" && eff.max !== undefined) {
          gaps.push({
            nutrientId: c.nutrientId,
            direction: "decrease",
            currentValue: avgVal,
            targetValue: eff.max,
            relativeGap: Math.max(
              0.2,
              Math.abs(avgVal - eff.max) / Math.max(Math.abs(eff.max), 1e-3),
            ),
            isViolation: true,
            priorityWeight: getPriorityGoalWeight(normalizeConstraintTier(c.tier)),
          });
        }
      }
    }
    return gaps;
  }

  const resMap = new Map(result.nutrients.map((r) => [r.nutrientId, r]));
  const customNutrientMap = new Map((config.customNutrients ?? []).map((n) => [n.id, n]));
  const rubberBandStrength = config.rubberBandStrength ?? DEFAULT_RUBBER_BAND_STRENGTH;
  const rubberBandMult = RUBBER_BAND_STRENGTH_MULTIPLIERS[rubberBandStrength];
  const isPoultry = isPoultrySpecies(requirement.species);
  const useGoals =
    !config.fractionalObjective &&
    config.optimizationMode >= 2 &&
    config.optimizationMode <= 4 &&
    !singleMode;

  for (const c of activeConstraints) {
    const res = resMap.get(c.nutrientId);
    if (!res) continue;

    const profile = resolveNutrientRubberBandProfile(
      c.nutrientId,
      requirement.species,
      customNutrientMap.get(c.nutrientId),
      config.rubberBandOverrides?.[c.nutrientId],
    );

    const priorityWeight = getPriorityGoalWeight(normalizeConstraintTier(c.tier));
    const stochasticMinShift =
      res.stochasticMargin !== undefined && res.stochasticMargin > 0 ? res.stochasticMargin : 0;
    const effectiveStrengthMult = rubberBandStrength === "off" ? 0.5 : rubberBandMult;

    if (res.status === "below_min") {
      const targetVal = res.min ?? res.max;
      if (targetVal !== undefined) {
        const isHardMinViolation = res.min !== undefined;
        const scale = Math.max(Math.abs(targetVal), 1e-3);
        gaps.push({
          nutrientId: c.nutrientId,
          direction: "increase",
          currentValue: res.value,
          targetValue: targetVal,
          relativeGap: Math.max(0, (targetVal - res.value) / scale),
          isViolation: isHardMinViolation,
          ...(isHardMinViolation ? {} : { isRubberBandGap: true }),
          domainWeight: isHardMinViolation
            ? Math.max(1, profile.overWeightMultiplier)
            : Math.max(0.75, profile.underWeightMultiplier || 1.0) * effectiveStrengthMult,
          priorityWeight,
        });
        continue;
      }
    }

    if (res.status === "above_max") {
      const targetVal =
        res.max !== undefined
          ? res.max
          : res.min !== undefined
            ? res.min + stochasticMinShift
            : undefined;
      if (targetVal !== undefined) {
        const isHardMaxViolation = res.max !== undefined;
        const scale = Math.max(Math.abs(targetVal), 1e-3);
        gaps.push({
          nutrientId: c.nutrientId,
          direction: "decrease",
          currentValue: res.value,
          targetValue: targetVal,
          relativeGap: Math.max(0, (res.value - targetVal) / scale),
          isViolation: isHardMaxViolation,
          ...(isHardMaxViolation ? {} : { isRubberBandGap: true }),
          domainWeight: isHardMaxViolation
            ? Math.max(1, profile.overWeightMultiplier)
            : Math.max(0.75, profile.overWeightMultiplier) * effectiveStrengthMult,
          priorityWeight,
        });
        continue;
      }
    }

    // Deteksi deviasi zona lunak Rubber Band (berlaku pada Mode Rentang maupun Mode 1 Angka):
    // - Memakai profil domain per nutrien (EM ketat +4%, PK +10%, Ca +8% / P +10% 1.45x, SK ruminansia 75% vs layer 55%, broiler bebas under-pull).
    // - Kadar Air, Abu, Tanin, Lemak Cair Mixer & ANF (penalizeOver/Under = false) tidak pernah dipicu.
    const shouldCheckSoftBand =
      rubberBandStrength !== "off" || (singleMode && resolveSingleTargetValue(c) !== null);
    if (!shouldCheckSoftBand) continue;

    const eff = resolveEffectiveConstraintBounds(c, singleMode, requirement.species);
    const customMeta = customNutrientMap.get(c.nutrientId);
    const effectiveStrength = rubberBandStrength === "off" ? "gentle" : rubberBandStrength;
    const constraintTier = normalizeConstraintTier(c.tier);

    // Selaraskan deteksi celah lunak SK Mode 1 Angka dengan zona band internal (83%–93%/97% unggas, 88%–98% ruminansia)
    // agar tidak memakai jangkar rubber band lama berbasis eff.max (mis. max=30% pada TMR ruminansia saat T=18%).
    if (
      singleMode &&
      c.nutrientId === "cf" &&
      resolveSingleTargetFiberCommodity(requirement.species) !== null
    ) {
      const singleTarget = resolveSingleTargetValue(c);
      const fiberBand =
        singleTarget !== null
          ? computeSingleTargetFiberBand({
              singleTargetMode: true,
              nutrientId: c.nutrientId,
              isUpperOnly: isUpperBoundOnlyNutrient(c.nutrientId, c),
              target: singleTarget,
              species: requirement.species,
              tier: constraintTier,
              useChebyshev: false,
              effGoalWeight: 0.35,
              wCost: 0.125,
            })
          : null;
      if (fiberBand !== null) {
        const refVal = Math.max(Math.abs(fiberBand.target), 1e-3);
        const upperLimit = fiberBand.upperMediumMax ?? fiberBand.primaryMax;
        if (res.value < fiberBand.primaryMin - 1e-4) {
          const relDeficit = (fiberBand.primaryMin - res.value) / refVal;
          gaps.push({
            nutrientId: c.nutrientId,
            direction: "increase",
            currentValue: res.value,
            targetValue: fiberBand.primaryMin,
            relativeGap: relDeficit,
            isViolation: false,
            isRubberBandGap: true,
            domainWeight: Math.max(profile.underWeightMultiplier, 1.0) * effectiveStrengthMult,
            priorityWeight,
          });
        } else if (res.value > upperLimit + 1e-4) {
          const relExcess = (res.value - upperLimit) / refVal;
          gaps.push({
            nutrientId: c.nutrientId,
            direction: "decrease",
            currentValue: res.value,
            targetValue: upperLimit,
            relativeGap: relExcess,
            isViolation: false,
            isRubberBandGap: true,
            domainWeight: Math.max(profile.overWeightMultiplier, 1.0) * effectiveStrengthMult,
            priorityWeight,
          });
        }
        continue;
      }
    }
    const goalTarget = useGoals
      ? (resolveNutrientGoalTarget(c, requirement.species, customMeta) ?? undefined)
      : undefined;
    const rb = computeConstraintRubberBand({
      constraint: c,
      ...(eff.min !== undefined ? { effMin: eff.min } : {}),
      ...(eff.max !== undefined ? { effMax: eff.max } : {}),
      ...(stochasticMinShift > 0 ? { stochasticMinShift } : {}),
      ...(goalTarget !== undefined ? { goalTarget } : {}),
      tier: constraintTier,
      profile,
      priceAnchor: 1,
      costObjFactor: 1,
      strength: effectiveStrength,
    });

    if (rb.over) {
      const relExcess = (res.value - rb.over.threshold) / rb.over.referenceValue;
      const isBoundedBoth = eff.min !== undefined && eff.max !== undefined;
      const triggerMargin = isBoundedBoth ? 0.05 : 0.02;
      if (relExcess > triggerMargin) {
        gaps.push({
          nutrientId: c.nutrientId,
          direction: "decrease",
          currentValue: res.value,
          targetValue: rb.over.threshold,
          relativeGap: relExcess,
          isViolation: false,
          isRubberBandGap: true,
          domainWeight: profile.overWeightMultiplier * effectiveStrengthMult,
          priorityWeight,
        });
        continue;
      }
    }

    if (rb.under) {
      const relDeficit = (rb.under.threshold - res.value) / rb.under.referenceValue;
      // Unggas diberi ambang picu lebih longgar agar ransum broiler normal tidak terlalu sensitif pada SK rendah
      const triggerMargin = isPoultry ? 0.08 : 0.03;
      if (relDeficit > triggerMargin) {
        const effUnderW =
          constraintTier === "P1"
            ? Math.max(profile.underWeightMultiplier, 1.8)
            : constraintTier === "P2"
              ? Math.max(profile.underWeightMultiplier, 1.0)
              : Math.max(profile.underWeightMultiplier, 0.5);
        gaps.push({
          nutrientId: c.nutrientId,
          direction: "increase",
          currentValue: res.value,
          targetValue: rb.under.threshold,
          relativeGap: relDeficit,
          isViolation: false,
          isRubberBandGap: true,
          domainWeight: effUnderW * effectiveStrengthMult,
          priorityWeight,
        });
      }
    }
  }

  return gaps;
}

interface LpStateEval {
  readonly hardViolation: number;
  readonly objective: number;
}

interface CompiledGoalRow {
  readonly meta: LpRowMeta;
  readonly coeffs: Float64Array;
  readonly rhs: number;
  readonly dpCoeff: number;
  readonly dnCoeff: number;
  readonly chebScale: number;
  readonly chebIncludeDn: boolean;
}

interface CompiledRbRow {
  readonly meta: LpRowMeta;
  readonly coeffs: Float64Array;
  readonly rhs: number;
  readonly cap1: number;
  readonly c1: number;
  readonly c2: number;
}

interface CompiledBoundRow {
  readonly meta: LpRowMeta;
  readonly coeffs: Float64Array;
  readonly sense: ">=" | "<=" | "=";
  readonly rhs: number;
  readonly scale: number;
  readonly hasNegSlack: boolean;
  readonly negCoeff: number;
  readonly negCap: number;
  readonly hasPosSlack: boolean;
  readonly posCoeff: number;
  readonly posCap: number;
}

interface CompiledLpEvaluator {
  readonly ingCount: number;
  readonly objCoeffs: Float64Array;
  readonly varLower: Float64Array;
  readonly varUpper: Float64Array;
  readonly goalRows: readonly CompiledGoalRow[];
  readonly rbOverRows: readonly CompiledRbRow[];
  readonly rbUnderRows: readonly CompiledRbRow[];
  readonly boundRows: readonly CompiledBoundRow[];
  readonly chebDWeight: number;
}

function compileLpEvaluator(model: LpModel, extraSlots = 0): CompiledLpEvaluator {
  const ingVars = model.variables.filter((v) => v.role === "ingredient");
  const baseCount = ingVars.length;
  const n = baseCount + extraSlots;
  const ingIdxMap = new Map<string, number>();
  const objCoeffs = new Float64Array(n);
  const varLower = new Float64Array(n);
  const varUpper = new Float64Array(n);
  for (let i = 0; i < baseCount; i++) {
    const v = ingVars[i]!;
    ingIdxMap.set(v.varName, i);
    objCoeffs[i] = v.objectiveCoeff;
    varLower[i] = v.lower;
    varUpper[i] = v.upper ?? Number.POSITIVE_INFINITY;
  }

  const varByName = new Map(model.variables.map((v) => [v.varName, v]));
  const chebByDpVar = new Map<string, { readonly scale: number; readonly includeDn: boolean }>();
  for (const row of model.rows) {
    if (row.meta.kind !== "chebyshev") continue;
    let dScale = 1;
    let dpName: string | undefined;
    let hasDn = false;
    for (const t of row.terms) {
      if (t.varName === "D") {
        dScale = Math.max(Math.abs(t.coeff), 1e-9);
      } else if (t.varName.startsWith("dp")) {
        dpName = t.varName;
      } else if (t.varName.startsWith("dn")) {
        hasDn = true;
      }
    }
    if (dpName) {
      chebByDpVar.set(dpName, { scale: dScale, includeDn: hasDn });
    }
  }

  const goalRows: CompiledGoalRow[] = [];
  const rbOverRows: CompiledRbRow[] = [];
  const rbUnderRows: CompiledRbRow[] = [];
  const boundRows: CompiledBoundRow[] = [];

  for (const row of model.rows) {
    if (row.meta.kind === "chebyshev") continue;
    const coeffs = new Float64Array(n);
    for (const t of row.terms) {
      const idx = ingIdxMap.get(t.varName);
      if (idx !== undefined) {
        coeffs[idx] = (coeffs[idx] ?? 0) + t.coeff;
      }
    }

    if (row.meta.kind === "goal_deviation") {
      const dpTerm = row.terms.find((t) => t.coeff === -1 && !ingIdxMap.has(t.varName));
      const dnTerm = row.terms.find((t) => t.coeff === 1 && !ingIdxMap.has(t.varName));
      const chebInfo = dpTerm ? chebByDpVar.get(dpTerm.varName) : undefined;
      goalRows.push({
        meta: row.meta,
        coeffs,
        rhs: row.rhs,
        dpCoeff: dpTerm ? (varByName.get(dpTerm.varName)?.objectiveCoeff ?? 0) : 0,
        dnCoeff: dnTerm ? (varByName.get(dnTerm.varName)?.objectiveCoeff ?? 0) : 0,
        chebScale: chebInfo?.scale ?? 0,
        chebIncludeDn: chebInfo?.includeDn ?? false,
      });
      continue;
    }

    if (
      row.meta.kind === "rubber_band_over" ||
      row.meta.kind === "rubber_band_under" ||
      row.meta.kind === "single_target_fiber_band_over" ||
      row.meta.kind === "single_target_fiber_band_under"
    ) {
      let hasBounded = false;
      let cap1 = 0;
      let c1 = 0;
      let c2 = 0;
      for (const t of row.terms) {
        if (ingIdxMap.has(t.varName)) continue;
        const v = varByName.get(t.varName);
        if (!v) continue;
        if (v.upper !== null) {
          hasBounded = true;
          cap1 = v.upper;
          c1 = v.objectiveCoeff;
        } else {
          c2 = v.objectiveCoeff;
        }
      }
      if (!hasBounded) {
        cap1 = 0;
      }
      const entry: CompiledRbRow = { meta: row.meta, coeffs, rhs: row.rhs, cap1, c1, c2 };
      if (
        row.meta.kind === "rubber_band_over" ||
        row.meta.kind === "single_target_fiber_band_over"
      ) {
        rbOverRows.push(entry);
      } else {
        rbUnderRows.push(entry);
      }
      continue;
    }

    const negVar = row.slackNegVar ? varByName.get(row.slackNegVar) : undefined;
    const posVar = row.slackPosVar ? varByName.get(row.slackPosVar) : undefined;
    boundRows.push({
      meta: row.meta,
      coeffs,
      sense: row.sense,
      rhs: row.rhs,
      scale: Math.max(Math.abs(row.rhs), 1),
      hasNegSlack: negVar !== undefined,
      negCoeff: negVar?.objectiveCoeff ?? 0,
      negCap: negVar?.upper ?? Number.POSITIVE_INFINITY,
      hasPosSlack: posVar !== undefined,
      posCoeff: posVar?.objectiveCoeff ?? 0,
      posCap: posVar?.upper ?? Number.POSITIVE_INFINITY,
    });
  }

  return {
    ingCount: n,
    objCoeffs,
    varLower,
    varUpper,
    goalRows,
    rbOverRows,
    rbUnderRows,
    boundRows,
    chebDWeight: varByName.get("D")?.objectiveCoeff ?? 0,
  };
}

function evalCompiledLp(
  compiled: CompiledLpEvaluator,
  vec: ArrayLike<number>,
  skipLowerIdx = -1,
): LpStateEval {
  const n = compiled.ingCount;
  let objective = 0;
  let hardViolation = 0;

  for (let i = 0; i < n; i++) {
    const f = vec[i] ?? 0;
    objective += compiled.objCoeffs[i]! * f;
    const lo = compiled.varLower[i]!;
    const hi = compiled.varUpper[i]!;
    if (i !== skipLowerIdx && f < lo - 1e-6) hardViolation += lo - f;
    else if (f > hi + 1e-6) hardViolation += f - hi;
  }

  let dMax = 0;
  for (let r = 0; r < compiled.goalRows.length; r++) {
    const row = compiled.goalRows[r]!;
    let sum = 0;
    const c = row.coeffs;
    for (let i = 0; i < n; i++) sum += c[i]! * (vec[i] ?? 0);
    const diff = sum - row.rhs;
    const dp = diff > 0 ? diff : 0;
    const dn = diff < 0 ? -diff : 0;
    objective += row.dpCoeff * dp + row.dnCoeff * dn;
    if (row.chebScale > 0) {
      const dev = row.chebIncludeDn ? dp + dn : dp;
      const scaled = dev / row.chebScale;
      if (scaled > dMax) dMax = scaled;
    }
  }
  if (compiled.chebDWeight > 0) {
    objective += compiled.chebDWeight * dMax;
  }

  for (let r = 0; r < compiled.rbOverRows.length; r++) {
    const row = compiled.rbOverRows[r]!;
    let sum = 0;
    const c = row.coeffs;
    for (let i = 0; i < n; i++) sum += c[i]! * (vec[i] ?? 0);
    const excess = sum - row.rhs;
    if (excess > 0) {
      const v1 = excess < row.cap1 ? excess : row.cap1;
      const v2 = excess - v1;
      objective += row.c1 * v1 + row.c2 * v2;
    }
  }

  for (let r = 0; r < compiled.rbUnderRows.length; r++) {
    const row = compiled.rbUnderRows[r]!;
    let sum = 0;
    const c = row.coeffs;
    for (let i = 0; i < n; i++) sum += c[i]! * (vec[i] ?? 0);
    const deficit = row.rhs - sum;
    if (deficit > 0) {
      const v1 = deficit < row.cap1 ? deficit : row.cap1;
      const v2 = deficit - v1;
      objective += row.c1 * v1 + row.c2 * v2;
    }
  }

  for (let r = 0; r < compiled.boundRows.length; r++) {
    const row = compiled.boundRows[r]!;
    let sum = 0;
    const c = row.coeffs;
    for (let i = 0; i < n; i++) sum += c[i]! * (vec[i] ?? 0);
    if (row.sense === ">=" || row.sense === "=") {
      const deficit = row.rhs - sum;
      if (deficit > 1e-7) {
        if (row.hasNegSlack) {
          const covered = deficit < row.negCap ? deficit : row.negCap;
          objective += row.negCoeff * covered;
          if (deficit > row.negCap + 1e-7) {
            hardViolation += (deficit - row.negCap) / row.scale;
          }
        } else {
          hardViolation += deficit / row.scale;
        }
      }
    }
    if (row.sense === "<=" || row.sense === "=") {
      const excess = sum - row.rhs;
      if (excess > 1e-7) {
        if (row.hasPosSlack) {
          const covered = excess < row.posCap ? excess : row.posCap;
          objective += row.posCoeff * covered;
          if (excess > row.posCap + 1e-7) {
            hardViolation += (excess - row.posCap) / row.scale;
          }
        } else {
          hardViolation += excess / row.scale;
        }
      }
    }
  }

  return { hardViolation, objective };
}

function isBetterLpEval(candidate: LpStateEval, baseline: LpStateEval): boolean {
  if (candidate.hardViolation < baseline.hardViolation - 1e-6) {
    return true;
  }
  if (candidate.hardViolation > baseline.hardViolation + 1e-6) {
    return false;
  }
  const objTol = Math.max(1e-7, Math.abs(baseline.objective) * 1e-6);
  return candidate.objective < baseline.objective - objTol;
}

interface PreparedFastLpContext {
  readonly compiled: CompiledLpEvaluator;
  readonly baseModel: LpModel;
  readonly candVarIdx: number;
  readonly baseVec: Float64Array;
  readonly scratchVec: Float64Array;
  readonly baselineEval: LpStateEval;
  readonly lowers: Float64Array;
  readonly uppers: Float64Array;
  readonly maxDisplaceable: number;
  readonly activeOrder: readonly number[];
  readonly groupMembersById: ReadonlyMap<string, ReadonlySet<string>>;
  readonly fractionalLambda: number;
}

function computeCandidateRowCoeff(
  meta: LpRowMeta,
  candNorm: Ingredient,
  candRaw: Ingredient,
  config: FormulationConfig,
  groupMembersById: ReadonlyMap<string, ReadonlySet<string>>,
): number {
  const nutVal = (nutId: string): number =>
    resolveSafeNutrientValue(candNorm, nutId) +
    computeIngredientEnzymeUplift(candNorm, nutId, config.enzymes, config.enzymeSubAdditiveCap);

  switch (meta.kind) {
    case "sum_to_one":
      return 1;
    case "nutrient_min":
    case "nutrient_max":
    case "nutrient_eq":
    case "goal_deviation":
    case "rubber_band_over":
    case "rubber_band_under":
    case "single_target_fiber_band_over":
    case "single_target_fiber_band_under":
    case "denominator_floor":
      return nutVal(meta.nutrientId);
    case "ratio_denominator_floor":
      return nutVal(meta.denominatorId);
    case "ratio_min":
    case "ratio_max":
      return nutVal(meta.numeratorId) - meta.targetRatio * nutVal(meta.denominatorId);
    case "group_min":
    case "group_max": {
      if (meta.groupId?.startsWith("cat:")) {
        return candRaw.category === meta.category ? 1 : 0;
      }
      if (meta.groupId) {
        return groupMembersById.get(meta.groupId)?.has(candRaw.id) ? 1 : 0;
      }
      return candRaw.category === meta.category ? 1 : 0;
    }
    case "chebyshev":
      return 0;
  }
}

function prepareFastLpContext(
  activeIngs: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  result: FormulationResult,
): PreparedFastLpContext | null {
  if (activeIngs.length === 0) return null;
  const compSum = result.composition.reduce((s, c) => s + c.fraction, 0);
  if (
    result.status === "infeasible" ||
    result.composition.length === 0 ||
    Math.abs(compSum - 1) > 1e-2
  ) {
    return null;
  }

  const hasElasticBoundSlack =
    config.enableElasticFallback !== false &&
    result.nutrients.some(
      (n) =>
        (n.min !== undefined && n.value < n.min - 1e-5) ||
        (n.max !== undefined && n.value > n.max + 1e-5),
    );
  const elastic =
    result.status === "near_feasible" ||
    (result.relaxationPenalty ?? 0) > 1e-6 ||
    hasElasticBoundSlack;

  const baseModel = buildLpModel(activeIngs, requirement, config, { elastic });
  const compiled = compileLpEvaluator(baseModel, 1);
  const baseIngVars = baseModel.variables.filter((v) => v.role === "ingredient");
  const candVarIdx = baseIngVars.length;
  const compMap = new Map(result.composition.map((c) => [c.ingredientId, c.fraction]));

  const baseVec = new Float64Array(candVarIdx + 1);
  const lowers = new Float64Array(candVarIdx + 1);
  const uppers = new Float64Array(candVarIdx + 1);
  let maxDisplaceable = 0;

  for (let i = 0; i < candVarIdx; i++) {
    const v = baseIngVars[i]!;
    const frac = Math.max(0, compMap.get(v.ingredientId ?? "") ?? 0);
    baseVec[i] = frac;
    const lo = Math.min(v.lower, frac);
    lowers[i] = lo;
    uppers[i] = Math.max(v.upper ?? 1, frac);
    maxDisplaceable += Math.max(0, frac - lo);
  }
  baseVec[candVarIdx] = 0;

  const baselineEval = evalCompiledLp(compiled, baseVec, candVarIdx);
  const activeOrder = Array.from({ length: candVarIdx }, (_, idx) => idx)
    .sort((a, b) => (baseVec[b] ?? 0) - (baseVec[a] ?? 0))
    .slice(0, 5);

  const groupMembersById = new Map<string, ReadonlySet<string>>();
  for (const grp of requirement.ingredientGroups ?? []) {
    groupMembersById.set(grp.id, new Set(grp.ingredientIds));
  }

  const fractionalLambda =
    baseModel.fractionalActive &&
    result.fractionalCost !== undefined &&
    result.fractionalCost !== null &&
    Number.isFinite(result.fractionalCost)
      ? result.fractionalCost
      : 0;

  return {
    compiled,
    baseModel,
    candVarIdx,
    baseVec,
    scratchVec: new Float64Array(candVarIdx + 1),
    baselineEval,
    lowers,
    uppers,
    maxDisplaceable,
    activeOrder,
    groupMembersById,
    fractionalLambda,
  };
}

/**
 * Memverifikasi cepat (< 0,1 ms/kandidat) apakah kandidat bahan dapat masuk (`fraction > 0`)
 * dan memperbaiki model LP tanpa paksaan Anti-Nol pada kandidat (sambil mempertahankan batas Anti-Nol bahan aktif),
 * memakai evaluator flat-array terkompilasi bersama (1x buildLpModel per panggilan advisor).
 */
function verifyCandidateWillEnterFormulation(
  activeIngs: readonly Ingredient[],
  totalActiveMinPct: number,
  candidateRaw: Ingredient,
  requirement: Requirement,
  config: FormulationConfig,
  result: FormulationResult,
  preparedCtx: PreparedFastLpContext | null,
): { readonly willEnter: boolean; readonly relativeGainBoost: number } {
  if (activeIngs.length === 0) {
    return { willEnter: true, relativeGainBoost: 1.0 };
  }

  const effectiveCandBounds = resolveEffectiveInclusion(candidateRaw, config);
  const candMinFrac = Math.max(0, (candidateRaw.inclusion?.min ?? 0) / 100);
  let candMaxFrac = Math.min(1, Math.max(0, effectiveCandBounds.maxPct / 100));
  const effectiveCandMinFrac = Math.min(1, Math.max(0, effectiveCandBounds.minPct / 100));
  if (
    effectiveCandBounds.maxPct <= 1e-3 ||
    effectiveCandBounds.minPct > effectiveCandBounds.maxPct + 1e-6 ||
    candMinFrac > candMaxFrac + 1e-6
  ) {
    return { willEnter: false, relativeGainBoost: 0 };
  }

  if (totalActiveMinPct + effectiveCandBounds.minPct > 100 + 1e-6) {
    return { willEnter: false, relativeGainBoost: 0 };
  }

  // Bila status saat ini infeasible (belum ada vektor komposisi valid), cek dominasi ketat terhadap bahan aktif yang masih punya ruang.
  if (preparedCtx === null) {
    const compMap = new Map(result.composition.map((c) => [c.ingredientId, c.fraction]));
    const candNorm = getNormalizedIngredientCached(
      candidateRaw,
      config.activeBasis,
      config.customNutrients,
    );
    const candPrice = convertPriceToModelBasis(
      resolveEffectivePricePerKg(candidateRaw),
      config.activeBasis,
      candidateRaw.dryMatter,
    );
    const activeConstraints = resolveActiveConstraints(requirement, config);
    const singleMode = config.targetInputMode === "single";

    for (const actRaw of activeIngs) {
      const actBounds = resolveEffectiveInclusion(actRaw, config);
      const usedFrac = compMap.get(actRaw.id) ?? 0;
      if (actBounds.maxPct / 100 - usedFrac < 0.05) continue;
      const actNorm = getNormalizedIngredientCached(
        actRaw,
        config.activeBasis,
        config.customNutrients,
      );
      const actPrice = convertPriceToModelBasis(
        resolveEffectivePricePerKg(actRaw),
        config.activeBasis,
        actRaw.dryMatter,
      );
      if (actPrice > candPrice * 1.001) continue;

      let dominatesAll = true;
      for (const c of activeConstraints) {
        const eff = resolveEffectiveConstraintBounds(c, singleMode, requirement.species);
        const vAct =
          resolveSafeNutrientValue(actNorm, c.nutrientId) +
          computeIngredientEnzymeUplift(
            actNorm,
            c.nutrientId,
            config.enzymes,
            config.enzymeSubAdditiveCap,
          );
        const vCand =
          resolveSafeNutrientValue(candNorm, c.nutrientId) +
          computeIngredientEnzymeUplift(
            candNorm,
            c.nutrientId,
            config.enzymes,
            config.enzymeSubAdditiveCap,
          );
        if (eff.min !== undefined && vAct < vCand - 1e-5) {
          dominatesAll = false;
          break;
        }
        if (eff.max !== undefined && vAct > vCand + 1e-5) {
          dominatesAll = false;
          break;
        }
      }
      if (dominatesAll) {
        return { willEnter: false, relativeGainBoost: 0 };
      }
    }
    return { willEnter: true, relativeGainBoost: 1.0 };
  }

  for (const grp of requirement.ingredientGroups ?? []) {
    if (grp.max !== undefined && preparedCtx.groupMembersById.get(grp.id)?.has(candidateRaw.id)) {
      candMaxFrac = Math.min(candMaxFrac, Math.max(0, grp.max / 100));
    }
  }

  const {
    compiled,
    baseModel,
    candVarIdx,
    baseVec,
    scratchVec,
    baselineEval,
    lowers,
    uppers,
    maxDisplaceable,
    activeOrder,
    groupMembersById,
    fractionalLambda,
  } = preparedCtx;

  const minRequiredDelta = Math.max(1e-3, candMinFrac);
  const effectiveMaxDelta = Math.min(candMaxFrac, maxDisplaceable);
  if (effectiveMaxDelta < minRequiredDelta - 1e-6) {
    return { willEnter: false, relativeGainBoost: 0 };
  }

  // Isi HANYA kolom kandidat `candVarIdx` pada evaluator terkompilasi bersama (tanpa rebuild LP)
  const candNorm = getNormalizedIngredientCached(
    candidateRaw,
    config.activeBasis,
    config.customNutrients,
  );
  const candModelPrice = convertPriceToModelBasis(
    resolveEffectivePricePerKg(candidateRaw),
    config.activeBasis,
    candidateRaw.dryMatter,
  );
  if (baseModel.fractionalActive && config.fractionalObjective) {
    const denVal =
      resolveSafeNutrientValue(candNorm, config.fractionalObjective.nutrientId) +
      computeIngredientEnzymeUplift(
        candNorm,
        config.fractionalObjective.nutrientId,
        config.enzymes,
        config.enzymeSubAdditiveCap,
      );
    compiled.objCoeffs[candVarIdx] =
      (candModelPrice - fractionalLambda * denVal) * baseModel.costObjFactor;
  } else {
    compiled.objCoeffs[candVarIdx] = candModelPrice * baseModel.costObjFactor;
  }
  compiled.varLower[candVarIdx] = candMinFrac;
  compiled.varUpper[candVarIdx] = candMaxFrac;
  lowers[candVarIdx] = Math.max(candMinFrac, 1e-3);
  uppers[candVarIdx] = candMaxFrac;

  for (let r = 0; r < compiled.goalRows.length; r++) {
    const row = compiled.goalRows[r]!;
    row.coeffs[candVarIdx] = computeCandidateRowCoeff(
      row.meta,
      candNorm,
      candidateRaw,
      config,
      groupMembersById,
    );
  }
  for (let r = 0; r < compiled.rbOverRows.length; r++) {
    const row = compiled.rbOverRows[r]!;
    row.coeffs[candVarIdx] = computeCandidateRowCoeff(
      row.meta,
      candNorm,
      candidateRaw,
      config,
      groupMembersById,
    );
  }
  for (let r = 0; r < compiled.rbUnderRows.length; r++) {
    const row = compiled.rbUnderRows[r]!;
    row.coeffs[candVarIdx] = computeCandidateRowCoeff(
      row.meta,
      candNorm,
      candidateRaw,
      config,
      groupMembersById,
    );
  }
  for (let r = 0; r < compiled.boundRows.length; r++) {
    const row = compiled.boundRows[r]!;
    row.coeffs[candVarIdx] = computeCandidateRowCoeff(
      row.meta,
      candNorm,
      candidateRaw,
      config,
      groupMembersById,
    );
  }

  const rawDeltas = [0.005, 0.025, 0.08, 0.16, minRequiredDelta];
  const testDeltas = Array.from(
    new Set(
      rawDeltas
        .map((d) => Math.min(effectiveMaxDelta, Math.max(minRequiredDelta, d)))
        .filter((d) => d >= minRequiredDelta - 1e-9 && d <= effectiveMaxDelta + 1e-9),
    ),
  );

  let bestEval: LpStateEval | null = null;
  let bestSeedVec: Float64Array | null = null;
  const nVars = compiled.ingCount;

  const evalSeedsAtDelta = (
    delta: number,
    onEval: (ev: LpStateEval, vec: Float64Array) => void,
  ): void => {
    if (maxDisplaceable >= delta - 1e-7) {
      scratchVec.set(baseVec);
      scratchVec[candVarIdx] = delta;
      let rem = delta;
      for (let i = 0; i < nVars; i++) {
        if (i === candVarIdx) continue;
        const room = Math.max(0, (baseVec[i] ?? 0) - (lowers[i] ?? 0));
        const cut = maxDisplaceable > 1e-9 ? Math.min(room, (delta * room) / maxDisplaceable) : 0;
        scratchVec[i] = (baseVec[i] ?? 0) - cut;
        rem -= cut;
      }
      if (Math.abs(rem) <= 1e-5) {
        onEval(evalCompiledLp(compiled, scratchVec), scratchVec);
      }
    }

    scratchVec.set(baseVec);
    scratchVec[candVarIdx] = delta;
    for (let j = 0; j < nVars; j++) {
      if (j === candVarIdx) continue;
      const baseJ = baseVec[j] ?? 0;
      if (baseJ - (lowers[j] ?? 0) < delta - 1e-7) continue;
      scratchVec[j] = baseJ - delta;
      onEval(evalCompiledLp(compiled, scratchVec), scratchVec);
      scratchVec[j] = baseJ;
    }
  };

  for (const delta of testDeltas) {
    evalSeedsAtDelta(delta, (ev, vec) => {
      if (bestEval === null || isBetterLpEval(ev, bestEval)) {
        bestEval = ev;
        bestSeedVec = Float64Array.from(vec);
      }
    });
  }

  // Poles 1 sapuan cepat hanya jika seed awal belum langsung membaik dari baseline (menjaga latensi sinkron < 5 ms)
  if (bestSeedVec !== null && bestEval !== null && !isBetterLpEval(bestEval, baselineEval)) {
    const workVec: Float64Array = bestSeedVec;
    let curEval: LpStateEval = bestEval;
    const pivotIndices = [candVarIdx, ...activeOrder];
    const stepRatios = [-0.35, -0.08, 0.08, 0.35];

    outerPolish: for (let pa = 0; pa < pivotIndices.length; pa++) {
      const a = pivotIndices[pa]!;
      for (let pb = pa + 1; pb < pivotIndices.length; pb++) {
        const b = pivotIndices[pb]!;
        const xa = workVec[a]!;
        const xb = workVec[b]!;
        const maxPos = Math.min((uppers[a] ?? 1) - xa, xb - (lowers[b] ?? 0));
        const maxNeg = Math.min(xa - (lowers[a] ?? 0), (uppers[b] ?? 1) - xb);
        if (maxPos <= 1e-6 && maxNeg <= 1e-6) continue;

        let bestShift = 0;
        let bestLocal = curEval;
        for (const r of stepRatios) {
          const shift = r > 0 ? r * maxPos : r * maxNeg;
          if (Math.abs(shift) <= 1e-7) continue;
          workVec[a] = xa + shift;
          workVec[b] = xb - shift;
          const ev = evalCompiledLp(compiled, workVec);
          if (isBetterLpEval(ev, bestLocal)) {
            bestLocal = ev;
            bestShift = shift;
          }
        }
        workVec[a] = xa + bestShift;
        workVec[b] = xb - bestShift;
        if (bestShift !== 0) {
          curEval = bestLocal;
          if (isBetterLpEval(curEval, baselineEval)) {
            break outerPolish;
          }
        }
      }
    }
    bestEval = curEval;
    bestSeedVec = workVec;
  }

  if (bestEval === null || bestSeedVec === null || !isBetterLpEval(bestEval, baselineEval)) {
    return { willEnter: false, relativeGainBoost: 0 };
  }

  // Jika Anti-Nol nyata memaksa batas bawah kandidat lebih besar dari proporsi uji terbaik, pastikan
  // pada proporsi Anti-Nol tersebut tidak menambah pelanggaran batas keras (mis. batas max ketat).
  const bestCandFrac = bestSeedVec[candVarIdx] ?? 0;
  if (effectiveCandMinFrac > candMinFrac + 1e-5 && bestCandFrac < effectiveCandMinFrac - 1e-4) {
    if (effectiveCandMinFrac > effectiveMaxDelta + 1e-6) {
      return { willEnter: false, relativeGainBoost: 0 };
    }
    let realMinSafe = false;
    evalSeedsAtDelta(effectiveCandMinFrac, (ev) => {
      if (ev.hardViolation <= baselineEval.hardViolation + 1e-5) {
        realMinSafe = true;
      }
    });
    if (!realMinSafe) {
      return { willEnter: false, relativeGainBoost: 0 };
    }
  }

  const finalBest: LpStateEval = bestEval;
  const violGain = Math.max(0, baselineEval.hardViolation - finalBest.hardViolation);
  const objDenom = Math.max(Math.abs(baselineEval.objective), 1e-3);
  const objRelGain = Math.max(0, (baselineEval.objective - finalBest.objective) / objDenom);
  const boost = 1 + Math.min(0.85, violGain * 2.5 + objRelGain * 1.5);
  return { willEnter: true, relativeGainBoost: boost };
}

function getNutrientShortLabel(
  nutrientId: string,
  allNutrients: readonly Nutrient[],
  lang: "id" | "en",
): string {
  const shortMap: Record<string, { readonly id: string; readonly en: string }> = {
    cp: { id: "PK", en: "CP" },
    me_poultry: { id: "EM", en: "ME" },
    tdn: { id: "TDN", en: "TDN" },
    ee: { id: "LK", en: "EE" },
    cf: { id: "SK", en: "CF" },
    ca: { id: "Ca", en: "Ca" },
    p: { id: "P", en: "P" },
    lys: { id: "Lisin", en: "Lysine" },
    met: { id: "Metionin", en: "Methionine" },
  };
  const preset = shortMap[nutrientId];
  if (preset) return lang === "id" ? preset.id : preset.en;
  const meta = allNutrients.find((n) => n.id === nutrientId);
  if (!meta) return nutrientId.toUpperCase();
  return lang === "id" ? meta.name : (meta.nameEn ?? meta.name);
}

/**
 * Pemeringkatan cepat kandidat bahan non-aktif (murni heuristik sadar Rubber Band + ketersediaan Indonesia, < 1 ms)
 * tanpa menjalankan verifikasi LP sinkron. Dipakai bersama oleh saran cepat maupun verifikasi HiGHS.
 */
function rankCandidatesForGaps(
  allIngredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  result: FormulationResult,
  allNutrients: readonly Nutrient[],
  dismissedIds: ReadonlySet<string>,
  options?: { readonly allowActiveFamily?: boolean },
): readonly IngredientSuggestion[] {
  const gaps = detectNutrientGaps(allIngredients, requirement, config, result);
  if (gaps.length === 0) return [];
  const allowActiveFamily = options?.allowActiveFamily === true;

  const singleMode = config.targetInputMode === "single";
  const activeConstraints = resolveActiveConstraints(requirement, config);
  const resMap = new Map(result.nutrients.map((r) => [r.nutrientId, r]));
  const customNutrientMap = new Map((config.customNutrients ?? []).map((n) => [n.id, n]));
  const rubberBandStrength = config.rubberBandStrength ?? DEFAULT_RUBBER_BAND_STRENGTH;
  const effectiveStrength =
    rubberBandStrength === "off" && singleMode ? "gentle" : rubberBandStrength;
  const rubberBandActiveForAdvisor = effectiveStrength !== "off";
  const rubberBandMult = RUBBER_BAND_STRENGTH_MULTIPLIERS[effectiveStrength];
  const useGoals =
    !config.fractionalObjective &&
    config.optimizationMode >= 2 &&
    config.optimizationMode <= 4 &&
    !singleMode;

  // Pra-hitung batas keras & batas lunak Rubber Band untuk seluruh kendala aktif guna evaluasi efek samping multi-nutrien
  const constraintGuards = activeConstraints.map((c) => {
    const eff = resolveEffectiveConstraintBounds(c, singleMode, requirement.species);
    const customMeta = customNutrientMap.get(c.nutrientId);
    const profile = resolveNutrientRubberBandProfile(
      c.nutrientId,
      requirement.species,
      customMeta,
      config.rubberBandOverrides?.[c.nutrientId],
    );
    const resEntry = resMap.get(c.nutrientId);
    const guardHasRb =
      rubberBandStrength !== "off" || (singleMode && resolveSingleTargetValue(c) !== null);
    const stochasticMinShift =
      resEntry?.stochasticMargin !== undefined && resEntry.stochasticMargin > 0
        ? resEntry.stochasticMargin
        : 0;
    const constraintTier = normalizeConstraintTier(c.tier);
    const goalTarget = useGoals
      ? (resolveNutrientGoalTarget(c, requirement.species, customMeta) ?? undefined)
      : undefined;
    const isSingleTargetFiberBandCf =
      singleMode &&
      c.nutrientId === "cf" &&
      computeSingleTargetFiberBand({
        singleTargetMode: true,
        nutrientId: c.nutrientId,
        isUpperOnly: isUpperBoundOnlyNutrient(c.nutrientId, c),
        target: resolveSingleTargetValue(c) ?? 0,
        species: requirement.species,
        tier: constraintTier,
        useChebyshev: false,
        effGoalWeight: 0.35,
        wCost: 0.125,
      }) !== null;
    const rb =
      guardHasRb && !isSingleTargetFiberBandCf
        ? computeConstraintRubberBand({
            constraint: c,
            ...(eff.min !== undefined ? { effMin: eff.min } : {}),
            ...(eff.max !== undefined ? { effMax: eff.max } : {}),
            ...(stochasticMinShift > 0 ? { stochasticMinShift } : {}),
            ...(goalTarget !== undefined ? { goalTarget } : {}),
            tier: constraintTier,
            profile,
            priceAnchor: 1,
            costObjFactor: 1,
            strength: effectiveStrength,
          })
        : {};
    return {
      constraint: c,
      eff,
      profile,
      rb,
      currentValue: resEntry?.value,
    };
  });

  // Catat keluarga bahan yang SUDAH aktif (kapasitas > 0) serta skala harga bahan aktif pada basis model aktif
  const activeFamilies = new Set<string>();
  let weightedPriceSum = 0;
  let capWeightSum = 0;
  for (const ing of allIngredients) {
    if (ing.isActive !== false && (ing.inclusion?.max ?? 100) > 0) {
      activeFamilies.add(resolveFamilyKey(ing));
      const effInc = resolveEffectiveInclusion(ing, config);
      const cap = Math.max(0, effInc.maxPct);
      if (cap > 1e-6) {
        const basisPrice = convertPriceToModelBasis(
          resolveEffectivePricePerKg(ing),
          config.activeBasis,
          ing.dryMatter,
        );
        weightedPriceSum += basisPrice * cap;
        capWeightSum += cap;
      }
    }
  }
  const activePriceAnchor = capWeightSum > 1e-6 ? weightedPriceSum / capWeightSum : 6000;

  const MACRO_FEED_CATEGORIES = new Set(["energy", "protein", "forage"]);
  const requiresPoultryMe = activeConstraints.some((c) => {
    if (c.nutrientId !== "me_poultry") return false;
    const eff = resolveEffectiveConstraintBounds(c, singleMode, requirement.species);
    return eff.min !== undefined && eff.min > 0;
  });
  const requiresRuminantTdn = activeConstraints.some((c) => {
    if (c.nutrientId !== "tdn") return false;
    const eff = resolveEffectiveConstraintBounds(c, singleMode, requirement.species);
    return eff.min !== undefined && eff.min > 0;
  });

  const baseInactiveCandidates = allIngredients.filter((ing) => {
    if (ing.isActive !== false) return false;
    if (dismissedIds.has(ing.id)) return false;
    if ((ing.inclusion?.max ?? 100) <= 0) return false;
    const meta = getIngredientAdvisorMeta(ing);
    if (meta.isExcluded) return false;
    if (!allowActiveFamily && activeFamilies.has(meta.familyKey)) return false;
    return isSpeciesCompatible(ing, requirement.species);
  });

  if (baseInactiveCandidates.length === 0) return [];

  // Hindari menyarankan bahan makro berenergi 0 (data null) HANYA jika ada defisit energi utama
  // dan tidak ada celah pengenceran surplus (karena bahan rendah/nol energi justru efektif mengencerkan surplus EM/TDN/LK).
  const hasSurplusRedGap = gaps.some((g) => g.isViolation && g.direction === "decrease");
  const hasEnergyDeficitGap = gaps.some(
    (g) => g.direction === "increase" && (g.nutrientId === "me_poultry" || g.nutrientId === "tdn"),
  );
  const filterZeroEnergyMacros =
    !hasSurplusRedGap && (hasEnergyDeficitGap || requiresPoultryMe || requiresRuminantTdn);
  const hasEnergyCompleteCandidate =
    filterZeroEnergyMacros &&
    baseInactiveCandidates.some((ing) => {
      if (!MACRO_FEED_CATEGORIES.has(ing.category)) return false;
      const norm = getNormalizedIngredientCached(ing, config.activeBasis, config.customNutrients);
      if (requiresPoultryMe && (resolveNutrientValue(norm, "me_poultry") ?? 0) <= 0) return false;
      if (requiresRuminantTdn && (resolveNutrientValue(norm, "tdn") ?? 0) <= 0) return false;
      return true;
    });

  const inactiveCandidates = hasEnergyCompleteCandidate
    ? baseInactiveCandidates.filter((ing) => {
        if (!MACRO_FEED_CATEGORIES.has(ing.category)) return true;
        const norm = getNormalizedIngredientCached(ing, config.activeBasis, config.customNutrients);
        if (requiresPoultryMe && (resolveNutrientValue(norm, "me_poultry") ?? 0) <= 0) {
          return false;
        }
        if (requiresRuminantTdn && (resolveNutrientValue(norm, "tdn") ?? 0) <= 0) {
          return false;
        }
        return true;
      })
    : baseInactiveCandidates;

  const scored: IngredientSuggestion[] = [];

  for (const rawIng of inactiveCandidates) {
    const normIng = getNormalizedIngredientCached(
      rawIng,
      config.activeBasis,
      config.customNutrients,
    );
    const tier = getIndonesiaAvailabilityTier(rawIng);
    const availW = availabilityWeight(tier);

    let totalGain = 0;
    const matchedGaps: {
      readonly gap: NutrientGapInfo;
      readonly candVal: number;
      readonly contrib: number;
    }[] = [];

    for (const gap of gaps) {
      const candVal = resolveNutrientValue(normIng, gap.nutrientId);
      if (candVal === null || !Number.isFinite(candVal)) continue;

      const scale = Math.max(Math.abs(gap.targetValue), 1e-3);
      const domainW = Math.max(0.35, gap.domainWeight ?? 1.0);
      const tierW = gap.priorityWeight ?? 1.0;
      const dualBoost = (() => {
        const sp = resMap.get(gap.nutrientId)?.shadowPrice;
        if (sp === undefined || sp === null || !Number.isFinite(sp) || Math.abs(sp) <= 1e-6) {
          return 1.0;
        }
        return 1.0 + Math.min(0.45, Math.log10(1 + Math.abs(sp)) * 0.15);
      })();
      const priorityW = (gap.isViolation ? 2.6 : 1.15) * domainW * tierW * dualBoost;

      if (gap.direction === "increase") {
        // Kandidat harus lebih kaya dari kondisi saat ini & mampu menarik rata-rata naik
        const aboveTarget = candVal - gap.targetValue;
        const aboveCurrent = candVal - gap.currentValue;
        if (aboveCurrent <= 0) continue;

        const isUpperMaxOnly = isUpperBoundOnlyNutrient(gap.nutrientId);
        // Untuk batas maksimal (mis. SK yang terlalu rendah), jangan sarankan bahan yang terlalu ekstrem seratnya
        if (isUpperMaxOnly && candVal > gap.targetValue * 3.8) {
          continue;
        }

        let effectiveLift: number;
        if (gap.isRubberBandGap && isUpperMaxOnly) {
          // Skoring proporsional Rubber Band: hargai bahan serat seimbang (1.0x–2.2x soft_min),
          // dan kurangi skor secara halus bila terlalu ekstrem agar tidak memicu lonjakan serat kasar.
          const ratioToTarget = candVal / scale;
          if (aboveTarget > 0) {
            const rawLift = Math.min(1.6, aboveCurrent / scale);
            const overshootDamping =
              ratioToTarget > 2.2 ? Math.max(0.45, 1 - (ratioToTarget - 2.2) * 0.35) : 1.0;
            effectiveLift = rawLift * overshootDamping;
          } else {
            effectiveLift = Math.min(0.6, (aboveCurrent / scale) * 0.45);
          }
        } else {
          effectiveLift =
            aboveTarget > 0
              ? Math.min(2.5, aboveCurrent / scale)
              : Math.min(0.6, (aboveCurrent / scale) * 0.45);
        }

        if (effectiveLift <= 0.05) continue;
        const contrib = effectiveLift * Math.min(2.0, Math.max(0.25, gap.relativeGap)) * priorityW;
        totalGain += contrib;
        matchedGaps.push({ gap, candVal, contrib });
      } else {
        // Direction "decrease": kandidat harus lebih rendah dari target agar bisa mengencerkan kelebihan
        if (candVal >= gap.targetValue) continue;
        const dilution = Math.min(1.8, (gap.currentValue - candVal) / scale);
        if (dilution <= 0.08) continue;
        // Untuk pengenceran makro (PK/SK/EM/TDN), bahan energi/hijauan berguna; hindari menyarankan mineral/premix murni
        if (
          (gap.nutrientId === "cp" ||
            gap.nutrientId === "cf" ||
            gap.nutrientId === "me_poultry" ||
            gap.nutrientId === "tdn") &&
          (rawIng.category === "mineral" ||
            rawIng.category === "premix" ||
            rawIng.category === "additive")
        ) {
          continue;
        }
        const contrib = dilution * Math.min(2.0, Math.max(0.25, gap.relativeGap)) * priorityW;
        totalGain += contrib;
        matchedGaps.push({ gap, candVal, contrib });
      }
    }

    if (totalGain <= 0 || matchedGaps.length === 0) continue;

    // Evaluasi efek samping multi-nutrien sadar Rubber Band:
    // Menghukum kandidat yang berisiko mendorong nutrien lain melampaui soft_max/hard max
    // atau menjatuhkan serat (SK/NDF/ADF) di bawah soft_min.
    const matchedDirByNutrient = new Map(
      matchedGaps.map((m) => [m.gap.nutrientId, m.gap.direction]),
    );
    let sidePenalty = 0;

    for (const guard of constraintGuards) {
      const nutId = guard.constraint.nutrientId;
      const rawCandVal = resolveNutrientValue(normIng, nutId);
      const candVal =
        rawCandVal !== null
          ? rawCandVal
          : guard.eff.min !== undefined &&
              guard.eff.min > 0 &&
              MACRO_FEED_CATEGORIES.has(rawIng.category)
            ? 0
            : null;
      if (candVal === null || !Number.isFinite(candVal)) continue;

      const matchedDir = matchedDirByNutrient.get(nutId);
      const guardTierW = getPriorityGoalWeight(normalizeConstraintTier(guard.constraint.tier));

      // Penalti bila bahan makro memiliki kandungan jauh di bawah batas minimum aktif (mis. data N/A -> 0 di LP)
      if (
        matchedDir !== "increase" &&
        guard.eff.min !== undefined &&
        guard.eff.min > 0 &&
        MACRO_FEED_CATEGORIES.has(rawIng.category) &&
        candVal < guard.eff.min * 0.25
      ) {
        const deficitRatio = (guard.eff.min - candVal) / Math.max(Math.abs(guard.eff.min), 1e-3);
        sidePenalty += Math.min(1.1, deficitRatio * 0.35) * guardTierW;
      }

      // 1. Efek samping kelebihan (melewati hard max atau soft_max Rubber Band)
      if (matchedDir !== "increase") {
        const hardMax = guard.eff.max;
        const softMax = guard.rb.over?.threshold;
        const upperLimit =
          softMax !== undefined && hardMax !== undefined
            ? Math.min(softMax, hardMax)
            : (softMax ?? hardMax);

        if (upperLimit !== undefined && candVal > upperLimit) {
          const refScale =
            guard.rb.over?.referenceValue ??
            Math.max(Math.abs(upperLimit), isDerivedNutrient(nutId) ? 50 : 1e-3);
          const relOver = (candVal - upperLimit) / refScale;
          const isAnfOrHardOnly =
            !guard.profile.penalizeOver && !guard.profile.penalizeUnder && hardMax !== undefined;

          if (nutId === "cf" && hardMax !== undefined) {
            if (candVal > hardMax * 2.2) {
              sidePenalty += Math.min(1.0, 0.55 + Math.max(0, relOver - 1.2) * 0.25) * guardTierW;
            }
          } else if (isAnfOrHardOnly && hardMax !== undefined && relOver > 0.5) {
            sidePenalty += Math.min(1.2, relOver * 0.4) * guardTierW;
          } else if (softMax === undefined && hardMax !== undefined && relOver > 0.5) {
            // Kendala hard-max tanpa soft_max (mis. DCAD negatif close-up dairy <= -50 mEq/kg)
            const currentNearOrOver =
              guard.currentValue !== undefined && guard.currentValue >= hardMax - 0.1 * refScale;
            const urgency = currentNearOrOver ? 0.45 : 0.25;
            sidePenalty +=
              Math.min(1.2, relOver * urgency) * guard.profile.overWeightMultiplier * guardTierW;
          } else if (rubberBandActiveForAdvisor && softMax !== undefined && relOver > 0.35) {
            // Penalti lebih kuat bila kondisi ransum saat ini sudah dekat atau melewati soft_max
            const currentNearOrOver =
              guard.currentValue !== undefined && guard.currentValue >= softMax - 0.08 * refScale;
            const urgency = currentNearOrOver ? 0.45 : 0.16;
            sidePenalty +=
              Math.min(1.2, (relOver - 0.35) * urgency) *
              guard.profile.overWeightMultiplier *
              rubberBandMult *
              guardTierW;
          }
        }
      }

      // 2. Efek samping kekurangan serat (menjatuhkan SK/NDF/ADF di bawah soft_min)
      if (
        matchedDir !== "decrease" &&
        rubberBandActiveForAdvisor &&
        guard.rb.under !== undefined &&
        guard.profile.penalizeUnder
      ) {
        const softMin = guard.rb.under.threshold;
        const currentNearOrUnder =
          guard.currentValue !== undefined && guard.currentValue <= softMin * 1.08;
        if (currentNearOrUnder && candVal < softMin * 0.7) {
          const relUnder = (softMin - candVal) / guard.rb.under.referenceValue;
          sidePenalty +=
            Math.min(0.9, relUnder * 0.45) *
            guard.profile.underWeightMultiplier *
            rubberBandMult *
            guardTierW;
        }
      }
    }

    const sideEffectFactor = Math.max(0.25, 1 / (1 + sidePenalty));

    // Faktor keekonomisan relatif terhadap skala harga bahan aktif pada basis model aktif (DM atau As-Fed)
    const basisPrice = convertPriceToModelBasis(
      resolveEffectivePricePerKg(rawIng),
      config.activeBasis,
      rawIng.dryMatter,
    );
    const priceRatio = activePriceAnchor > 1e-3 ? basisPrice / activePriceAnchor : 1;
    const priceFactor =
      basisPrice > 45000 || priceRatio > 5.5
        ? 0.72
        : basisPrice > 20000 || priceRatio > 3.2
          ? 0.86
          : priceRatio > 2.2
            ? 0.94
            : 1.0;

    const finalScore = totalGain * availW * sideEffectFactor * priceFactor;
    if (finalScore <= 0.02) continue;

    matchedGaps.sort((a, b) => b.contrib - a.contrib);
    const primary = matchedGaps[0]!;
    const nutLabelId = getNutrientShortLabel(primary.gap.nutrientId, allNutrients, "id");
    const nutLabelEn = getNutrientShortLabel(primary.gap.nutrientId, allNutrients, "en");
    const nutMeta = allNutrients.find((n) => n.id === primary.gap.nutrientId);
    const unit = nutMeta?.unit ?? "%";
    const candDisplay =
      unit === "kcal/kg" ? Math.round(primary.candVal).toString() : primary.candVal.toFixed(1);

    const actionId =
      primary.gap.isRubberBandGap === true
        ? primary.gap.direction === "increase"
          ? `membantu menjaga ${nutLabelId} tetap di zona aman (${candDisplay} ${unit})`
          : `membantu menyeimbangkan ${nutLabelId} agar tidak terlalu berlebih (${candDisplay} ${unit})`
        : primary.gap.direction === "increase"
          ? `membantu menaikkan ${nutLabelId} (kandungan ${candDisplay} ${unit})`
          : `membantu menurunkan ${nutLabelId} mendekati standar (${candDisplay} ${unit})`;
    const actionEn =
      primary.gap.isRubberBandGap === true
        ? primary.gap.direction === "increase"
          ? `helps keep ${nutLabelEn} within the comfort zone (${candDisplay} ${unit})`
          : `helps balance ${nutLabelEn} to prevent excess over-formulation (${candDisplay} ${unit})`
        : primary.gap.direction === "increase"
          ? `helps raise ${nutLabelEn} (contains ${candDisplay} ${unit})`
          : `helps bring ${nutLabelEn} closer to target (${candDisplay} ${unit})`;

    const tierHintId =
      tier === "high"
        ? "mudah didapat di pasar pakan Indonesia"
        : tier === "medium"
          ? "tersedia di distributor pakan daerah"
          : "bahan alternatif khusus";
    const tierHintEn =
      tier === "high"
        ? "widely available in Indonesia"
        : tier === "medium"
          ? "available via regional suppliers"
          : "specialty alternative";

    scored.push({
      ingredient: rawIng,
      availabilityTier: tier,
      score: finalScore,
      targetNutrientIds: matchedGaps.map((m) => m.gap.nutrientId),
      reasonId: `${actionId[0]!.toUpperCase()}${actionId.slice(1)} - ${tierHintId}.`,
      reasonEn: `${actionEn[0]!.toUpperCase()}${actionEn.slice(1)} - ${tierHintEn}.`,
    });
  }

  const sortedAll = [...scored].sort((a, b) => {
    const aAcc = a.availabilityTier !== "low" ? 1 : 0;
    const bAcc = b.availabilityTier !== "low" ? 1 : 0;
    if (aAcc !== bAcc) return bAcc - aAcc;
    return b.score - a.score;
  });

  const deduplicated: IngredientSuggestion[] = [];
  const seenFamilies = new Set<string>();
  for (const item of sortedAll) {
    const family = resolveFamilyKey(item.ingredient);
    if (seenFamilies.has(family)) continue;
    seenFamilies.add(family);
    deduplicated.push(item);
  }
  return deduplicated;
}

/**
 * Algoritma Rekomendasi Bahan Pakan Prioritas Indonesia:
 * Menyarankan 1-3 bahan non-aktif yang paling efektif menutup celah/deviasi nutrien,
 * dengan prioritas ketat pada bahan yang mudah diperoleh peternak di Indonesia.
 */
export function recommendIngredientsForGaps(
  allIngredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  result: FormulationResult,
  allNutrients: readonly Nutrient[],
  options?: {
    readonly maxSuggestions?: number;
    readonly dismissedIds?: ReadonlySet<string>;
  },
): readonly IngredientSuggestion[] {
  const maxSuggestions = options?.maxSuggestions ?? 3;
  const dismissedIds = options?.dismissedIds ?? new Set<string>();

  const ranked = rankCandidatesForGaps(
    allIngredients,
    requirement,
    config,
    result,
    allNutrients,
    dismissedIds,
  );
  if (ranked.length === 0) return [];

  const activeIngs = allIngredients.filter((ing) => ing.isActive !== false);
  const totalActiveMinPct = activeIngs.reduce(
    (sum, ing) => sum + resolveEffectiveInclusion(ing, config).minPct,
    0,
  );
  const preparedCtx = prepareFastLpContext(activeIngs, requirement, config, result);

  // Verifikasi kelayakan LP cepat pada kandidat teratas agar bahan benar-benar berpeluang terpakai (> 0% inklusi)
  const verifiedPool: IngredientSuggestion[] = [];
  let checkedCount = 0;
  const MAX_LP_VERIFICATIONS = Math.min(6, Math.max(4, maxSuggestions * 2));
  const targetPoolSize = maxSuggestions;

  for (const item of ranked) {
    if (item.availabilityTier === "low" && verifiedPool.some((s) => s.availabilityTier !== "low")) {
      break;
    }
    if (checkedCount >= MAX_LP_VERIFICATIONS || verifiedPool.length >= targetPoolSize) {
      break;
    }
    checkedCount++;
    const check = verifyCandidateWillEnterFormulation(
      activeIngs,
      totalActiveMinPct,
      item.ingredient,
      requirement,
      config,
      result,
      preparedCtx,
    );
    if (!check.willEnter) continue;

    verifiedPool.push({
      ...item,
      score: item.score * check.relativeGainBoost,
    });
  }

  const hasAccessibleVerified = verifiedPool.some((s) => s.availabilityTier !== "low");
  const finalFiltered = hasAccessibleVerified
    ? verifiedPool.filter((s) => s.availabilityTier !== "low")
    : verifiedPool;

  finalFiltered.sort((a, b) => b.score - a.score);
  return finalFiltered.slice(0, maxSuggestions);
}

const MICRO_ADVISOR_CATEGORIES = new Set(["mineral", "premix", "additive", "enzyme"]);

interface GapSeverity {
  readonly unmetCount: number;
  readonly redWeightedError: number;
  readonly totalRelGap: number;
}

function computeResultGapSeverity(
  ingredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  res: FormulationResult,
): GapSeverity {
  if (res.status === "infeasible" || res.nutrients.length === 0) {
    return {
      unmetCount: Number.POSITIVE_INFINITY,
      redWeightedError: Number.POSITIVE_INFINITY,
      totalRelGap: Number.POSITIVE_INFINITY,
    };
  }
  const unmetCount = res.nutrients.filter(
    (n) => n.status === "below_min" || n.status === "above_max",
  ).length;
  const gaps = detectNutrientGaps(ingredients, requirement, config, res);
  let redWeightedError = 0;
  let totalRelGap = 0;
  for (const g of gaps) {
    const w = g.priorityWeight ?? 1.0;
    if (g.isViolation) {
      redWeightedError += g.relativeGap * w;
      totalRelGap += g.relativeGap * 2.5 * w;
    } else {
      totalRelGap += g.relativeGap * w;
    }
  }
  return { unmetCount, redWeightedError, totalRelGap };
}

function passesVerifiedAcceptanceGate(params: {
  readonly compareBaseRes: FormulationResult;
  readonly compareBaseline: GapSeverity;
  readonly trial: FormulationResult;
  readonly trialSeverity: GapSeverity;
  readonly becameFeasible: boolean;
  readonly becameElasticFeasible: boolean;
}): boolean {
  const {
    compareBaseRes,
    compareBaseline,
    trial,
    trialSeverity,
    becameFeasible,
    becameElasticFeasible,
  } = params;

  if (trial.status === "infeasible" || trial.status === "error") {
    return false;
  }

  // 1. Jangan pernah menambah jumlah nutrien merah
  if (trialSeverity.unmetCount > compareBaseline.unmetCount) {
    return false;
  }

  // 2. Saat masih ada nutrien merah (atau baseline infeasible), WAJIB ada perbaikan merah yang nyata
  // (hapus improvedCostAtEqualFit agar tidak pernah menyarankan bahan yang hanya menghemat Rp 2/kg tanpa memperbaiki merah).
  if (compareBaseline.unmetCount > 0 || !Number.isFinite(compareBaseline.unmetCount)) {
    if (becameFeasible || becameElasticFeasible) return true;
    if (trialSeverity.unmetCount < compareBaseline.unmetCount) return true;
    if (
      trialSeverity.unmetCount === compareBaseline.unmetCount &&
      Number.isFinite(compareBaseline.redWeightedError) &&
      compareBaseline.redWeightedError > 1e-6 &&
      trialSeverity.redWeightedError < compareBaseline.redWeightedError * 0.92
    ) {
      return true;
    }
    return false;
  }

  // 3. Saat baseline sudah 0 merah (saran soft rubber-band/keseimbangan): lindungi dari lonjakan biaya ekstrem
  if (trialSeverity.totalRelGap > compareBaseline.totalRelGap + 1e-4) {
    return false;
  }
  const baseCost = compareBaseRes.costPerKg;
  const trialCost = trial.costPerKg;
  if (baseCost !== null && baseCost > 1e-3 && trialCost !== null) {
    const relCostJump = (trialCost - baseCost) / baseCost;
    if (relCostJump > 0.25) return false;
  }

  return trialSeverity.totalRelGap < compareBaseline.totalRelGap - 1e-3;
}

class AdvisorAbortedError extends Error {
  constructor() {
    super("Advisor verification aborted");
    this.name = "AdvisorAbortedError";
  }
}

function buildDiverseShortlist(
  ranked: readonly IngredientSuggestion[],
  limit: number,
): readonly IngredientSuggestion[] {
  if (ranked.length <= limit) return ranked;
  const selected: IngredientSuggestion[] = [];
  const seen = new Set<string>();
  const add = (item: IngredientSuggestion) => {
    if (seen.has(item.ingredient.id) || selected.length >= limit) return;
    seen.add(item.ingredient.id);
    selected.push(item);
  };

  // 1. Ambil 2 kandidat terbaik untuk setiap nutrien target berbeda agar gap defisit & surplus sama-sama terwakili
  const perNutrientCount = new Map<string, number>();
  for (const item of ranked) {
    const primaryNut = item.targetNutrientIds[0];
    if (!primaryNut) continue;
    const count = perNutrientCount.get(primaryNut) ?? 0;
    if (count < 2) {
      add(item);
      perNutrientCount.set(primaryNut, count + 1);
    }
  }

  // 2. Isi sisanya dengan skor heuristik tertinggi (termasuk high/medium serta top specialty terbaik)
  const byRawScore = [...ranked].sort((a, b) => b.score - a.score);
  for (const item of ranked.slice(0, Math.ceil(limit * 0.7))) {
    add(item);
  }
  for (const item of byRawScore) {
    add(item);
  }
  return selected;
}

interface VerifiedCandidateRecord {
  readonly suggestion: IngredientSuggestion;
  readonly projectedRedCount: number;
  readonly achievesAllGreen: boolean;
  readonly redErrorReduction: number;
  readonly costDelta: number;
  readonly trialResult: FormulationResult;
  readonly trialPool: readonly Ingredient[];
}

function availabilityRank(tier: IndonesiaAvailabilityTier): number {
  if (tier === "high") return 2;
  if (tier === "medium") return 1;
  return 0;
}

function sortVerifiedRecords(
  records: readonly VerifiedCandidateRecord[],
): VerifiedCandidateRecord[] {
  return [...records].sort((a, b) => {
    // 1. 1-klik ALL GREEN (tanpa pasangan) selalu menang di atas 2-klik atau parsial
    const aOneClickGreen = a.achievesAllGreen && !a.suggestion.companionIngredient ? 1 : 0;
    const bOneClickGreen = b.achievesAllGreen && !b.suggestion.companionIngredient ? 1 : 0;
    if (aOneClickGreen !== bOneClickGreen) return bOneClickGreen - aOneClickGreen;

    // 2. 2-klik ALL GREEN di atas perbaikan parsial yang tetap merah
    const aGreen = a.achievesAllGreen ? 1 : 0;
    const bGreen = b.achievesAllGreen ? 1 : 0;
    if (aGreen !== bGreen) return bGreen - aGreen;

    // 3. Jumlah nutrien merah tersisa lebih sedikit
    if (a.projectedRedCount !== b.projectedRedCount) {
      return a.projectedRedCount - b.projectedRedCount;
    }

    // 4. Jika sama-sama mencapai jumlah merah identik, utamakan ketersediaan Indonesia
    //    kecuali kandidat lain menurunkan error merah >25% lebih besar
    const errDiffSignificant =
      Math.max(a.redErrorReduction, b.redErrorReduction) > 1e-4 &&
      Math.abs(a.redErrorReduction - b.redErrorReduction) /
        Math.max(a.redErrorReduction, b.redErrorReduction, 1e-6) >
        0.25;
    if (errDiffSignificant) {
      return b.redErrorReduction - a.redErrorReduction;
    }
    const availDiff =
      availabilityRank(b.suggestion.availabilityTier) -
      availabilityRank(a.suggestion.availabilityTier);
    if (availDiff !== 0) return availDiff;

    if (Math.abs(b.redErrorReduction - a.redErrorReduction) > 1e-4) {
      return b.redErrorReduction - a.redErrorReduction;
    }
    return a.costDelta - b.costDelta;
  });
}

/**
 * Mendiagnosis bottleneck matematis spesifik ketika seluruh database tidak memiliki bahan
 * yang bisa memperbaiki nutrien merah / infeasible (menghilangkan dead-end senyap di UI).
 */
export function diagnoseAdvisorBottleneck(
  allIngredients: readonly Ingredient[],
  _requirement: Requirement,
  config: FormulationConfig,
  result: FormulationResult,
  allNutrients: readonly Nutrient[],
): AdvisorBottleneckReport | null {
  const redNuts = result.nutrients.filter(
    (n) => n.status === "below_min" || n.status === "above_max",
  );
  if (result.status !== "infeasible" && redNuts.length === 0) {
    return null;
  }

  const activeIngs = allIngredients.filter((ing) => ing.isActive !== false);
  const compMap = new Map(result.composition.map((c) => [c.ingredientId, c.fraction * 100]));
  const reasonsId: string[] = [];
  const reasonsEn: string[] = [];

  // 1. Deteksi bahan aktif terkunci pada batas Max ketat (< 100%)
  const cappedActive = activeIngs
    .map((ing) => {
      const bounds = resolveEffectiveInclusion(ing, config);
      const usedPct = compMap.get(ing.id) ?? 0;
      return { ing, bounds, usedPct };
    })
    .filter(
      ({ bounds, usedPct }) =>
        !bounds.isLocked &&
        bounds.maxPct < 99.5 &&
        usedPct >= bounds.maxPct - 0.15 &&
        usedPct > 0.1,
    )
    .sort((a, b) => b.usedPct - a.usedPct)
    .slice(0, 2);

  if (cappedActive.length > 0) {
    const namesId = cappedActive
      .map((x) => `${x.ing.name} (maks ${x.bounds.maxPct.toFixed(0)}%)`)
      .join(", ");
    const namesEn = cappedActive
      .map((x) => `${x.ing.nameEn ?? x.ing.name} (max ${x.bounds.maxPct.toFixed(0)}%)`)
      .join(", ");
    reasonsId.push(
      `Ruang formulasi tertahan batas maksimum bahan aktif: ${namesId}. Naikkan batas Max atau aktifkan bahan komplementer lain.`,
    );
    reasonsEn.push(
      `Formulation headroom is capped by active ingredient max bounds: ${namesEn}. Raise max limits or unlock alternatives.`,
    );
  }

  // 2. Deteksi Manual Locks
  const lockIds = Object.keys(config.manualLocks ?? {});
  if (lockIds.length > 0) {
    const lockNames = lockIds
      .slice(0, 3)
      .map((id) => activeIngs.find((i) => i.id === id)?.name ?? id)
      .join(", ");
    reasonsId.push(
      `Terdapat ${lockIds.length} bahan terkunci manual (${lockNames}) yang mempersempit ruang optimasi.`,
    );
    reasonsEn.push(
      `${lockIds.length} manually locked ingredient(s) (${lockNames}) restrict feasible combinations.`,
    );
  }

  // 3. Deteksi Anti-Nol menahan bahan penyumbang surplus
  const antiZero = config.globalZeroInclusion;
  const hasAboveMax = redNuts.some((n) => n.status === "above_max");
  if (antiZero?.enforceNonZero && (antiZero.minIfSelected ?? 0) > 0 && hasAboveMax) {
    const minPct = antiZero.minIfSelected;
    const pinnedAtMin = activeIngs
      .filter((ing) => {
        const b = resolveEffectiveInclusion(ing, config);
        const used = compMap.get(ing.id) ?? 0;
        return b.antiNolApplied && used <= b.minPct + 0.15 && used > 0;
      })
      .slice(0, 2);
    if (pinnedAtMin.length > 0) {
      const listId = pinnedAtMin.map((i) => i.name).join(", ");
      const listEn = pinnedAtMin.map((i) => i.nameEn ?? i.name).join(", ");
      reasonsId.push(
        `Aturan Anti-Nol (min ${minPct}%) menahan ${listId} tetap masuk dan menyumbang kelebihan nutrien. Nonaktifkan bahan tsb atau turunkan Anti-Nol.`,
      );
      reasonsEn.push(
        `Anti-Zero rule (min ${minPct}%) keeps ${listEn} active and contributing excess nutrients. Disable them or relax Anti-Zero.`,
      );
    }
  }

  // 4. Deteksi Mode No Toleransi atau konflik target fisik
  if (!config.enableElasticFallback && result.status === "infeasible") {
    reasonsId.push(
      "Mode Ketat (No Toleransi) aktif sehingga target tidak boleh meleset sedikit pun. Aktifkan Mode Toleransi Target atau longgarkan target.",
    );
    reasonsEn.push(
      "Strict No-Tolerance mode is active. Enable Target Tolerance mode or widen conflicting nutrient bounds.",
    );
  }

  if (reasonsId.length === 0) {
    const redLabelsId = redNuts
      .slice(0, 3)
      .map((n) => getNutrientShortLabel(n.nutrientId, allNutrients, "id"))
      .join(", ");
    const redLabelsEn = redNuts
      .slice(0, 3)
      .map((n) => getNutrientShortLabel(n.nutrientId, allNutrients, "en"))
      .join(", ");
    reasonsId.push(
      redLabelsId
        ? `Target ${redLabelsId} saling bertarik secara fisik pada batas inklusi saat ini; sesuaikan prioritas (P1–P5), target, atau nonaktifkan bahan penyumbang berlebih.`
        : "Kombinasi target dan batas bahan saat ini saling bertentangan secara fisik; periksa batas Min/Max bahan atau nonaktifkan bahan berlebih.",
    );
    reasonsEn.push(
      redLabelsEn
        ? `Targets for ${redLabelsEn} physically conflict under current inclusion caps; adjust priorities (P1–P5), targets, or disable excess-contributing feeds.`
        : "Current nutrient targets and ingredient limits physically conflict; review inclusion bounds or disable surplus-heavy feeds.",
    );
  }

  return {
    redNutrientIds: redNuts.map((n) => n.nutrientId),
    reasonsId,
    reasonsEn,
  };
}

/**
 * Verifikasi saran bahan 3-tahap langsung memakai solver LP HiGHS aktual:
 * - Tahap 1: Pra-ranking berbasis gap multi-nutrien (defisit & surplus) + shadow price dual + pengenceran 100%.
 * - Tahap 2: Batch lookahead LP solve & re-ranking ketat berdasarkan reduksi nutrien merah aktual (1-klik ALL GREEN teratas).
 * - Tahap 3: Beam search pasangan komplementer 2-langkah (A + B) apabila 1 bahan tunggal belum mampu membawa ke 0 merah.
 */
export async function recommendIngredientsForGapsVerified(
  allIngredients: readonly Ingredient[],
  requirement: Requirement,
  config: FormulationConfig,
  result: FormulationResult,
  allNutrients: readonly Nutrient[],
  solveLp: LpRunner,
  options?: {
    readonly maxSuggestions?: number;
    readonly dismissedIds?: ReadonlySet<string>;
    readonly signal?: AbortSignal;
  },
): Promise<readonly IngredientSuggestion[]> {
  const signal = options?.signal;
  if (signal?.aborted) return [];

  const guardedSolveLp: LpRunner = signal
    ? async (lpString, runOptions) => {
        if (signal.aborted) {
          throw new AdvisorAbortedError();
        }
        const out = await solveLp(lpString, runOptions);
        if (signal.aborted) {
          throw new AdvisorAbortedError();
        }
        return out;
      }
    : solveLp;

  const maxSuggestions = options?.maxSuggestions ?? 3;
  const dismissedIds = options?.dismissedIds ?? new Set<string>();
  const activeIngs = allIngredients.filter((ing) => ing.isActive !== false);
  const totalActiveMinPct = activeIngs.reduce(
    (sum, ing) => sum + resolveEffectiveInclusion(ing, config).minPct,
    0,
  );
  const baselineSeverity = computeResultGapSeverity(allIngredients, requirement, config, result);
  let elasticBaseline: {
    readonly result: FormulationResult;
    readonly severity: GapSeverity;
  } | null = null;

  const evaluateSingleCandidate = async (
    cand: IngredientSuggestion,
  ): Promise<VerifiedCandidateRecord | null> => {
    const realCandBounds = resolveEffectiveInclusion(cand.ingredient, config);
    if (
      realCandBounds.maxPct <= 1e-3 ||
      (cand.ingredient.inclusion?.min ?? 0) > realCandBounds.maxPct + 1e-6
    ) {
      return null;
    }
    if (totalActiveMinPct + (cand.ingredient.inclusion?.min ?? 0) > 100 + 1e-6) {
      return null;
    }

    const naturalProbePool: readonly Ingredient[] = [
      ...activeIngs,
      {
        ...cand.ingredient,
        isActive: true,
        zeroInclusionRule: { enforceNonZero: false, minIfSelected: 0 },
      },
    ];
    const minEnterFrac = MICRO_ADVISOR_CATEGORIES.has(cand.ingredient.category) ? 5e-4 : 3e-3;

    let trial = await solveFormulationWithRunner(
      naturalProbePool,
      requirement,
      config,
      guardedSolveLp,
      { skipSensitivity: true },
    );
    if (signal?.aborted) return null;
    let usedElasticFallback = false;
    let compareBaseline = baselineSeverity;
    let compareBaseRes = result;
    let compareConfig = config;

    if (
      trial.status === "infeasible" &&
      result.status === "infeasible" &&
      !config.enableElasticFallback
    ) {
      const elasticCfg: FormulationConfig = { ...config, enableElasticFallback: true };
      if (elasticBaseline === null) {
        const baseElasticRes = await solveFormulationWithRunner(
          activeIngs,
          requirement,
          elasticCfg,
          guardedSolveLp,
          { skipSensitivity: true },
        );
        if (signal?.aborted) return null;
        elasticBaseline = {
          result: baseElasticRes,
          severity: computeResultGapSeverity(activeIngs, requirement, elasticCfg, baseElasticRes),
        };
      }
      trial = await solveFormulationWithRunner(
        naturalProbePool,
        requirement,
        elasticCfg,
        guardedSolveLp,
        { skipSensitivity: true },
      );
      if (signal?.aborted) return null;
      usedElasticFallback = true;
      compareBaseline = elasticBaseline.severity;
      compareBaseRes = elasticBaseline.result;
      compareConfig = elasticCfg;
    }

    if (trial.status === "infeasible" || trial.status === "error") return null;
    const naturalCandFrac =
      trial.composition.find((c) => c.ingredientId === cand.ingredient.id)?.fraction ?? 0;
    if (naturalCandFrac < minEnterFrac) return null;

    let finalTrial = trial;
    let finalPool = naturalProbePool;
    let finalCandFrac = naturalCandFrac;
    const effectiveMinPct = realCandBounds.minPct;

    if (
      effectiveMinPct > 0 &&
      (naturalCandFrac * 100 < effectiveMinPct - 1e-4 ||
        totalActiveMinPct + effectiveMinPct > 100 + 1e-6)
    ) {
      const canTestRealClick =
        realCandBounds.minPct <= realCandBounds.maxPct + 1e-6 &&
        totalActiveMinPct + effectiveMinPct <= 100 + 1e-6;
      let realAccepted = false;
      if (canTestRealClick) {
        const realClickPool: readonly Ingredient[] = [
          ...activeIngs,
          { ...cand.ingredient, isActive: true },
        ];
        const realTrial = await solveFormulationWithRunner(
          realClickPool,
          requirement,
          compareConfig,
          guardedSolveLp,
          { skipSensitivity: true },
        );
        if (signal?.aborted) return null;
        const realFrac =
          realTrial.composition.find((c) => c.ingredientId === cand.ingredient.id)?.fraction ?? 0;
        const realSev = computeResultGapSeverity(
          realClickPool,
          requirement,
          compareConfig,
          realTrial,
        );
        if (
          realTrial.status !== "infeasible" &&
          realFrac >= minEnterFrac &&
          passesVerifiedAcceptanceGate({
            compareBaseRes,
            compareBaseline,
            trial: realTrial,
            trialSeverity: realSev,
            becameFeasible: result.status === "infeasible" && !usedElasticFallback,
            becameElasticFeasible: usedElasticFallback && compareBaseRes.status === "infeasible",
          })
        ) {
          finalTrial = realTrial;
          finalPool = realClickPool;
          finalCandFrac = realFrac;
          realAccepted = true;
        }
      }
      if (!realAccepted) {
        // Hormati aturan Anti-Nol global & lokal pengguna: jangan sarankan kandidat yang akan gagal/infeasible saat diklik nyata.
        return null;
      }
    }

    const trialSeverity = computeResultGapSeverity(
      finalPool,
      requirement,
      compareConfig,
      finalTrial,
    );
    const becameFeasible = result.status === "infeasible" && !usedElasticFallback;
    const becameElasticFeasible =
      usedElasticFallback &&
      compareBaseRes.status === "infeasible" &&
      finalTrial.status !== "infeasible";

    if (
      !passesVerifiedAcceptanceGate({
        compareBaseRes,
        compareBaseline,
        trial: finalTrial,
        trialSeverity,
        becameFeasible,
        becameElasticFeasible,
      })
    ) {
      return null;
    }

    const achievesAllGreen =
      !usedElasticFallback && finalTrial.status === "optimal" && trialSeverity.unmetCount === 0;
    const redErrorReduction =
      Number.isFinite(compareBaseline.redWeightedError) &&
      Number.isFinite(trialSeverity.redWeightedError)
        ? Math.max(0, compareBaseline.redWeightedError - trialSeverity.redWeightedError)
        : becameFeasible || becameElasticFeasible
          ? 10
          : 0;
    const costDelta =
      compareBaseRes.costPerKg !== null && finalTrial.costPerKg !== null
        ? finalTrial.costPerKg - compareBaseRes.costPerKg
        : 0;

    return {
      suggestion: {
        ...cand,
        ...(usedElasticFallback
          ? { estimatedOnlyInElastic: true }
          : { estimatedInclusionPct: finalCandFrac * 100 }),
        projectedRedCount: trialSeverity.unmetCount,
        achievesAllGreen,
      },
      projectedRedCount: trialSeverity.unmetCount,
      achievesAllGreen,
      redErrorReduction,
      costDelta,
      trialResult: finalTrial,
      trialPool: finalPool,
    };
  };

  try {
    const rankedPrimary = rankCandidatesForGaps(
      allIngredients,
      requirement,
      config,
      result,
      allNutrients,
      dismissedIds,
      { allowActiveFamily: false },
    );
    const shortlist = buildDiverseShortlist(
      rankedPrimary,
      Math.min(20, Math.max(12, maxSuggestions * 4)),
    );

    const records: VerifiedCandidateRecord[] = [];
    let greenHighCount = 0;

    for (const cand of shortlist) {
      if (signal?.aborted) return [];
      const rec = await evaluateSingleCandidate(cand);
      if (rec) {
        records.push(rec);
        if (rec.achievesAllGreen && rec.suggestion.availabilityTier !== "low") {
          greenHighCount++;
          if (greenHighCount >= maxSuggestions) break;
        }
      }
    }

    const hasUnmetReds =
      result.status === "infeasible" ||
      (Number.isFinite(baselineSeverity.unmetCount) && baselineSeverity.unmetCount > 0);

    // Fallback keluarga sama (varian profil nutrien berbeda) bila 0 kandidat lolos namun masih ada nutrien merah
    if (records.length === 0 && hasUnmetReds) {
      const rankedExpanded = rankCandidatesForGaps(
        allIngredients,
        requirement,
        config,
        result,
        allNutrients,
        dismissedIds,
        { allowActiveFamily: true },
      );
      const testedIds = new Set(shortlist.map((c) => c.ingredient.id));
      const fallbackList = buildDiverseShortlist(
        rankedExpanded.filter((c) => !testedIds.has(c.ingredient.id)),
        8,
      );
      for (const cand of fallbackList) {
        if (signal?.aborted) return [];
        const rec = await evaluateSingleCandidate(cand);
        if (rec) records.push(rec);
      }
    }

    // Tahap 3: Pencarian Pasangan Komplementer 2-Langkah (A + B -> 0 Merah)
    // Dijalankan hanya jika masih ada nutrien merah, belum ada kandidat 1-klik ALL GREEN,
    // dan bukan mode No Toleransi infeasible (agar saran elastis-saja tidak memalsukan estimasi inklusi 1-klik).
    const hasOneClickGreen = records.some((r) => r.achievesAllGreen);
    const isStrictInfeasibleElasticHint =
      config.enableElasticFallback === false && result.status === "infeasible";
    if (hasUnmetReds && !hasOneClickGreen && !isStrictInfeasibleElasticHint) {
      const sortedSingle = sortVerifiedRecords(records);
      const seedRecords: VerifiedCandidateRecord[] = sortedSingle.slice(0, 3);
      const fallbackSeeds: IngredientSuggestion[] =
        seedRecords.length === 0 ? shortlist.slice(0, 2) : [];

      const pairSeeds: Array<{
        readonly candA: IngredientSuggestion;
        readonly poolA: readonly Ingredient[];
        readonly resA: FormulationResult;
        readonly baseRecordIdx: number | null;
      }> = [];

      for (let i = 0; i < seedRecords.length; i++) {
        const rec = seedRecords[i]!;
        const idxInRecords = records.indexOf(rec);
        pairSeeds.push({
          candA: rec.suggestion,
          poolA: rec.trialPool,
          resA: rec.trialResult,
          baseRecordIdx: idxInRecords >= 0 ? idxInRecords : null,
        });
      }

      for (const seedA of fallbackSeeds) {
        if (signal?.aborted) return [];
        const poolA: readonly Ingredient[] = [
          ...activeIngs,
          { ...seedA.ingredient, isActive: true },
        ];
        const resA = await solveFormulationWithRunner(poolA, requirement, config, guardedSolveLp, {
          skipSensitivity: true,
        });
        pairSeeds.push({ candA: seedA, poolA, resA, baseRecordIdx: null });
      }

      const bestSingleRedCount =
        sortedSingle.length > 0 ? sortedSingle[0]!.projectedRedCount : baselineSeverity.unmetCount;

      for (const seed of pairSeeds) {
        if (signal?.aborted) return [];
        const allWithA = allIngredients.map((ing) =>
          ing.id === seed.candA.ingredient.id ? { ...ing, isActive: true } : ing,
        );
        const partnersRanked = rankCandidatesForGaps(
          allWithA,
          requirement,
          config,
          seed.resA,
          allNutrients,
          dismissedIds,
          { allowActiveFamily: false },
        );
        const partnerShortlist = buildDiverseShortlist(partnersRanked, 4);

        let bestPair: {
          readonly partner: IngredientSuggestion;
          readonly fracA: number;
          readonly fracB: number;
          readonly pairRes: FormulationResult;
          readonly pairSev: GapSeverity;
        } | null = null;

        for (const candB of partnerShortlist) {
          if (signal?.aborted) return [];
          const pairPool: readonly Ingredient[] = [
            ...seed.poolA,
            { ...candB.ingredient, isActive: true },
          ];
          const pairRes = await solveFormulationWithRunner(
            pairPool,
            requirement,
            config,
            guardedSolveLp,
            { skipSensitivity: true },
          );
          if (pairRes.status === "infeasible" || pairRes.status === "error") continue;
          const fracA =
            pairRes.composition.find((c) => c.ingredientId === seed.candA.ingredient.id)
              ?.fraction ?? 0;
          const fracB =
            pairRes.composition.find((c) => c.ingredientId === candB.ingredient.id)?.fraction ?? 0;
          const minA = MICRO_ADVISOR_CATEGORIES.has(seed.candA.ingredient.category) ? 5e-4 : 3e-3;
          const minB = MICRO_ADVISOR_CATEGORIES.has(candB.ingredient.category) ? 5e-4 : 3e-3;
          if (fracA < minA || fracB < minB) continue;

          const pairSev = computeResultGapSeverity(pairPool, requirement, config, pairRes);
          const improvesOverSingle =
            pairSev.unmetCount === 0 || pairSev.unmetCount < bestSingleRedCount;
          if (!improvesOverSingle) continue;

          if (
            bestPair === null ||
            pairSev.unmetCount < bestPair.pairSev.unmetCount ||
            (pairSev.unmetCount === bestPair.pairSev.unmetCount &&
              pairSev.redWeightedError < bestPair.pairSev.redWeightedError - 1e-4)
          ) {
            bestPair = { partner: candB, fracA, fracB, pairRes, pairSev };
            if (pairSev.unmetCount === 0 && pairRes.status === "optimal") break;
          }
        }

        if (bestPair !== null) {
          const pairAllGreen =
            bestPair.pairRes.status === "optimal" && bestPair.pairSev.unmetCount === 0;
          const bNameId = bestPair.partner.ingredient.name;
          const bNameEn = bestPair.partner.ingredient.nameEn ?? bNameId;
          const pairNoteId = pairAllGreen
            ? `Langkah 1/2: kombinasikan dengan ${bNameId} (~${(bestPair.fracB * 100).toFixed(1)}%) → semua nutrien HIJAU.`
            : `Langkah 1/2: kombinasikan dengan ${bNameId} (~${(bestPair.fracB * 100).toFixed(1)}%) → sisa ${bestPair.pairSev.unmetCount} merah.`;
          const pairNoteEn = pairAllGreen
            ? `Step 1/2: pair with ${bNameEn} (~${(bestPair.fracB * 100).toFixed(1)}%) → all nutrients GREEN.`
            : `Step 1/2: pair with ${bNameEn} (~${(bestPair.fracB * 100).toFixed(1)}%) → ${bestPair.pairSev.unmetCount} red remaining.`;

          const upgradedSuggestion: IngredientSuggestion = {
            ...seed.candA,
            estimatedInclusionPct: bestPair.fracA * 100,
            projectedRedCount: bestPair.pairSev.unmetCount,
            achievesAllGreen: pairAllGreen,
            companionIngredient: bestPair.partner.ingredient,
            companionInclusionPct: bestPair.fracB * 100,
            reasonId: `${seed.candA.reasonId} ${pairNoteId}`,
            reasonEn: `${seed.candA.reasonEn} ${pairNoteEn}`,
          };

          const pairRec: VerifiedCandidateRecord = {
            suggestion: upgradedSuggestion,
            projectedRedCount: bestPair.pairSev.unmetCount,
            achievesAllGreen: pairAllGreen,
            redErrorReduction:
              Number.isFinite(baselineSeverity.redWeightedError) &&
              Number.isFinite(bestPair.pairSev.redWeightedError)
                ? Math.max(0, baselineSeverity.redWeightedError - bestPair.pairSev.redWeightedError)
                : 10,
            costDelta:
              result.costPerKg !== null && bestPair.pairRes.costPerKg !== null
                ? bestPair.pairRes.costPerKg - result.costPerKg
                : 0,
            trialResult: bestPair.pairRes,
            trialPool: seed.poolA,
          };

          if (seed.baseRecordIdx !== null) {
            records[seed.baseRecordIdx] = pairRec;
          } else {
            records.push(pairRec);
          }
          if (pairAllGreen) break;
        }
      }
    }

    const finalSorted = sortVerifiedRecords(records);
    return finalSorted.slice(0, maxSuggestions).map((r) => r.suggestion);
  } catch (err) {
    if (err instanceof AdvisorAbortedError) {
      return [];
    }
    throw err;
  }
}
