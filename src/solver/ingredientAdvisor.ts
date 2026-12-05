import { resolveFeedClass } from "../data/feed-classes";
import type {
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
import { computeIngredientEnzymeUplift } from "./enzymes";
import {
  getPriorityGoalWeight,
  isUpperBoundOnlyNutrient,
  normalizeConstraintTier,
  resolveActiveConstraints,
  resolveEffectiveConstraintBounds,
  resolveEffectiveInclusion,
  resolveEffectivePricePerKg,
  resolveNutrientGoalTarget,
  resolveSingleTargetValue,
} from "./modelHelpers";
import {
  computeConstraintRubberBand,
  DEFAULT_RUBBER_BAND_STRENGTH,
  resolveNutrientRubberBandProfile,
  RUBBER_BAND_STRENGTH_MULTIPLIERS,
} from "./rubberBand";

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

/** Mengklasifikasikan tingkat kemudahan memperoleh bahan pakan di Indonesia. */
export function getIndonesiaAvailabilityTier(ingredient: Ingredient): IndonesiaAvailabilityTier {
  if (HIGH_AVAILABILITY_IDS.has(ingredient.id)) return "high";
  if (MEDIUM_AVAILABILITY_IDS.has(ingredient.id)) return "medium";

  const fullText = `${ingredient.name} ${ingredient.nameEn ?? ""}`;
  if (REAGENT_OR_RARE_RE.test(fullText)) return "low";
  if (HIGH_AVAILABILITY_NAME_RE.test(fullText)) return "high";
  if (MEDIUM_AVAILABILITY_NAME_RE.test(fullText)) return "medium";
  return "low";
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
function resolveFamilyKey(ingredient: Ingredient): string {
  const n = ingredient.name.toLowerCase();
  if (n.includes("jagung") && n.includes("kuning")) return "jagung-kuning";
  if ((n.includes("dedak") && n.includes("padi")) || n.includes("bekatul")) return "dedak-padi";
  if (n.includes("bungkil kedelai") || n.includes("biji kedelai") || n.includes("sbm"))
    return "sbm";
  if (n.includes("inti sawit") || /\bbis\b/.test(n)) return "bis";
  if (n.includes("bungkil kelapa") || (n.includes("daging buah kelapa") && n.includes("ekstraksi")))
    return "bungkil-kelapa";
  if (/tepung[\s,]+ikan|konsentrat\s+protein\s+ikan|ikan\s+(kecil|putih|merah|tuna)/.test(n))
    return "tepung-ikan";
  if (n.includes("kapur") || n.includes("caco3") || n.includes("kalsium karbonat")) return "kapur";
  if (
    n.includes("dikalsium fosfat") ||
    /\bdcp\b/.test(n) ||
    n.includes("cahpo4") ||
    (n.includes("kalsium fosfat") && n.includes("dibasik"))
  ) {
    return "dcp";
  }
  if (n.includes("tepung tulang")) return "tepung-tulang";
  if (n.includes("rumput gajah")) return "rumput-gajah";
  if (n.includes("pollard") || n.includes("wheat bran") || n.includes("pecahan gandum"))
    return "pollard";
  return ingredient.id;
}

const NAMELESS_OCR_RE = /^\(\d+\)$/;
const RUMINANT_BLOCKED_ANIMAL_RE =
  /\b(tepung[\s,]+ikan|ikan\s+(kecil|putih|merah|tuna)|konsentrat\s+protein\s+ikan|(?:calran|cairan)\s+ikan|darah\s+hewan|tepung\s+darah|kepiting|bekicot|keong|mbm)\b/i;

function isSpeciesCompatible(ingredient: Ingredient, species: string): boolean {
  const trimmedName = ingredient.name.trim();
  if (trimmedName.length === 0 || NAMELESS_OCR_RE.test(trimmedName)) {
    return false;
  }

  const isPoultry = isPoultrySpecies(species);
  const isRuminant = isRuminantSpecies(species);
  const feedClass = resolveFeedClass(ingredient);
  const nameLower = trimmedName.toLowerCase();

  if (isPoultry) {
    // Unggas tidak cocok memakai hijauan segar, jerami, atau silase berserat tinggi (> 22% BK)
    if (ingredient.category === "forage" || feedClass === 1 || feedClass === 2 || feedClass === 3) {
      return false;
    }
    const cfRaw = ingredient.nutrients.cf;
    if (cfRaw !== null && cfRaw !== undefined) {
      const cfDm =
        ingredient.basis === "dry_matter"
          ? cfRaw
          : (convertNutrientValue(cfRaw, "as_fed", "dry_matter", ingredient.dryMatter) ?? cfRaw);
      if (cfDm > 22) return false;
    }
  }

  if (isRuminant) {
    // Hindari menyarankan protein hewani (tepung darah/daging/ikan/kepiting) untuk ruminansia,
    // namun tetap izinkan bungkil/tepung daging buah kelapa (kopra).
    if (RUMINANT_BLOCKED_ANIMAL_RE.test(nameLower)) {
      return false;
    }
    if (
      nameLower.includes("tepung daging") &&
      !nameLower.includes("kelapa") &&
      !nameLower.includes("buah")
    ) {
      return false;
    }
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
        ing: normalizeIngredientToBasis(i, config.activeBasis),
        bounds: resolveEffectiveInclusion(i, config),
      }));

    if (activeNorm.length === 0) {
      for (const c of activeConstraints) {
        const eff = resolveEffectiveConstraintBounds(c, singleMode);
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
      const eff = resolveEffectiveConstraintBounds(c, singleMode);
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
        }
      }
      const conflictTargets = new Set(
        (result.conflicts ?? []).map((c) => c.targetId).filter((v): v is string => Boolean(v)),
      );
      const fallbackIds = new Set([...iisNutrientBounds.keys(), ...conflictTargets]);
      for (const c of activeConstraints) {
        if (fallbackIds.size > 0 && !fallbackIds.has(c.nutrientId)) continue;
        const eff = resolveEffectiveConstraintBounds(c, singleMode);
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

    if (res.status === "below_min" && res.min !== undefined) {
      const scale = Math.max(Math.abs(res.min), 1e-3);
      gaps.push({
        nutrientId: c.nutrientId,
        direction: "increase",
        currentValue: res.value,
        targetValue: res.min,
        relativeGap: Math.max(0, (res.min - res.value) / scale),
        isViolation: true,
        domainWeight: Math.max(1, profile.overWeightMultiplier),
        priorityWeight,
      });
      continue;
    }

    if (res.status === "above_max" && res.max !== undefined) {
      const scale = Math.max(Math.abs(res.max), 1e-3);
      gaps.push({
        nutrientId: c.nutrientId,
        direction: "decrease",
        currentValue: res.value,
        targetValue: res.max,
        relativeGap: Math.max(0, (res.value - res.max) / scale),
        isViolation: true,
        domainWeight: Math.max(1, profile.overWeightMultiplier),
        priorityWeight,
      });
      continue;
    }

    // Deteksi deviasi zona lunak Rubber Band (berlaku pada Mode Rentang maupun Mode 1 Angka):
    // - Memakai profil domain per nutrien (EM ketat +4%, PK +10%, Ca +8% / P +10% 1.45x, SK ruminansia 75% vs layer 55%, broiler bebas under-pull).
    // - Kadar Air, Abu, Tanin, Lemak Cair Mixer & ANF (penalizeOver/Under = false) tidak pernah dipicu.
    const shouldCheckSoftBand =
      rubberBandStrength !== "off" || (singleMode && resolveSingleTargetValue(c) !== null);
    if (!shouldCheckSoftBand) continue;

    const eff = resolveEffectiveConstraintBounds(c, singleMode);
    const effectiveStrength = rubberBandStrength === "off" ? "gentle" : rubberBandStrength;
    const stochasticMinShift =
      res.stochasticMargin !== undefined && res.stochasticMargin > 0 ? res.stochasticMargin : 0;
    const goalTarget = useGoals ? (resolveNutrientGoalTarget(c) ?? undefined) : undefined;
    const rb = computeConstraintRubberBand({
      constraint: c,
      ...(eff.min !== undefined ? { effMin: eff.min } : {}),
      ...(eff.max !== undefined ? { effMax: eff.max } : {}),
      ...(stochasticMinShift > 0 ? { stochasticMinShift } : {}),
      ...(goalTarget !== undefined ? { goalTarget } : {}),
      profile,
      priceAnchor: 1,
      costObjFactor: 1,
      strength: effectiveStrength,
    });

    const effectiveStrengthMult = rubberBandStrength === "off" ? 0.5 : rubberBandMult;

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
        gaps.push({
          nutrientId: c.nutrientId,
          direction: "increase",
          currentValue: res.value,
          targetValue: rb.under.threshold,
          relativeGap: relDeficit,
          isViolation: false,
          isRubberBandGap: true,
          domainWeight: profile.underWeightMultiplier * effectiveStrengthMult,
          priorityWeight,
        });
      }
    }
  }

  return gaps;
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

  const gaps = detectNutrientGaps(allIngredients, requirement, config, result);
  if (gaps.length === 0) return [];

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
    const eff = resolveEffectiveConstraintBounds(c, singleMode);
    const profile = resolveNutrientRubberBandProfile(
      c.nutrientId,
      requirement.species,
      customNutrientMap.get(c.nutrientId),
      config.rubberBandOverrides?.[c.nutrientId],
    );
    const resEntry = resMap.get(c.nutrientId);
    const guardHasRb =
      rubberBandStrength !== "off" || (singleMode && resolveSingleTargetValue(c) !== null);
    const stochasticMinShift =
      resEntry?.stochasticMargin !== undefined && resEntry.stochasticMargin > 0
        ? resEntry.stochasticMargin
        : 0;
    const goalTarget = useGoals ? (resolveNutrientGoalTarget(c) ?? undefined) : undefined;
    const rb = guardHasRb
      ? computeConstraintRubberBand({
          constraint: c,
          ...(eff.min !== undefined ? { effMin: eff.min } : {}),
          ...(eff.max !== undefined ? { effMax: eff.max } : {}),
          ...(stochasticMinShift > 0 ? { stochasticMinShift } : {}),
          ...(goalTarget !== undefined ? { goalTarget } : {}),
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

  const inactiveCandidates = allIngredients.filter((ing) => {
    if (ing.isActive !== false) return false;
    if (EXCLUDED_ADVISOR_IDS.has(ing.id)) return false;
    if (EXCLUDED_ADVISOR_NAME_RE.test(`${ing.name} ${ing.nameEn ?? ""}`)) return false;
    if (dismissedIds.has(ing.id)) return false;
    if ((ing.inclusion?.max ?? 100) <= 0) return false;
    if (activeFamilies.has(resolveFamilyKey(ing))) return false;
    return isSpeciesCompatible(ing, requirement.species);
  });

  if (inactiveCandidates.length === 0) return [];

  const scored: IngredientSuggestion[] = [];

  for (const rawIng of inactiveCandidates) {
    const normIng = normalizeIngredientToBasis(rawIng, config.activeBasis);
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
      const priorityW = (gap.isViolation ? 2.4 : 1.15) * domainW * tierW;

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
      const candVal = resolveNutrientValue(normIng, nutId);
      if (candVal === null || !Number.isFinite(candVal)) continue;

      const matchedDir = matchedDirByNutrient.get(nutId);
      const guardTierW = getPriorityGoalWeight(normalizeConstraintTier(guard.constraint.tier));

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

  // Prioritaskan bahan mudah/cukup mudah didapat di Indonesia; hanya tampilkan tier "low" bila tidak ada alternatif
  const hasAccessibleOption = scored.some((s) => s.availabilityTier !== "low");
  const filteredPool = hasAccessibleOption
    ? scored.filter((s) => s.availabilityTier !== "low")
    : scored;

  filteredPool.sort((a, b) => b.score - a.score);

  const uniqueByFamily: IngredientSuggestion[] = [];
  const seenFamilies = new Set<string>();
  for (const item of filteredPool) {
    const family = resolveFamilyKey(item.ingredient);
    if (seenFamilies.has(family)) continue;
    seenFamilies.add(family);
    uniqueByFamily.push(item);
    if (uniqueByFamily.length >= maxSuggestions) break;
  }

  return uniqueByFamily;
}
