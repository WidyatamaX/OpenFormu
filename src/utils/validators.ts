import { isValidRawConstraintTier, normalizeConstraintTier } from "./priorityTier";
import type {
  AppLanguage,
  Basis,
  BoundDualItem,
  Bounds,
  CompositionItem,
  ConflictDiagnostic,
  ConstraintTier,
  DynamicCalculationBreakdown,
  DynamicCalculationStep,
  EnzymeConfig,
  FeedClassCode,
  FormulationConfig,
  FormulationResult,
  FormulationStatus,
  FractionalObjective,
  IisItem,
  Ingredient,
  IngredientCategory,
  IngredientGroupConstraint,
  MotionEngineMode,
  Nutrient,
  NutrientConstraint,
  NutrientResult,
  NutrientRubberBandProfile,
  NutrientStatus,
  NutrientTier,
  NutrientUnit,
  OpportunityCostItem,
  OptimizationMode,
  PriceRange,
  RatioConstraint,
  Recipe,
  RenderingEngineMode,
  Requirement,
  RubberBandStrength,
  RumenEvaluation,
  TableViewTier,
  ThemeModeSetting,
  ThemePaletteId,
  UiMode,
  UserPreferences,
  ZeroInclusionRule,
} from "../types";

export type ValidationResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly errors: readonly string[] };

const VALID_CATEGORIES = new Set<IngredientCategory>([
  "energy",
  "protein",
  "mineral",
  "premix",
  "forage",
  "additive",
  "enzyme",
]);

const VALID_BASES = new Set<Basis>(["as_fed", "dry_matter"]);
const VALID_NUTRIENT_UNITS = new Set<NutrientUnit>([
  "%",
  "kcal/kg",
  "MJ/kg",
  "mg/kg",
  "IU/kg",
  "mEq/kg",
]);
const VALID_NUTRIENT_TIERS = new Set<NutrientTier>([
  "basic",
  "amino_acid",
  "fiber_carb",
  "mineral_electrolyte",
  "anf_physical",
]);
const SIGNED_NUTRIENT_IDS = new Set<string>(["dcad", "deb"]);
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSignedNutrientId(nutrientId: string): boolean {
  return SIGNED_NUTRIENT_IDS.has(nutrientId) || nutrientId.startsWith("custom_");
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  if (Object.prototype.toString.call(value) !== "[object Object]") {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === null || proto === Object.prototype || Object.getPrototypeOf(proto) === null;
}

function stripControlCharacters(raw: string, allowNewlines: boolean): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const isLineBreak = code === 10 || code === 13;
    if ((code <= 31 || code === 127) && !(allowNewlines && isLineBreak)) {
      continue;
    }
    out += raw[i]!;
  }
  return out;
}

export function sanitizeText(
  value: unknown,
  options?: { maxLength?: number; allowNewlines?: boolean },
): string {
  if (typeof value !== "string") return "";
  const cleaned = stripControlCharacters(value, options?.allowNewlines === true).trim();
  const limit = options?.maxLength ?? 500;
  return cleaned.length > limit ? cleaned.slice(0, limit) : cleaned;
}

export function parseFiniteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return value;
}

function validateCategory(value: unknown): IngredientCategory | null {
  if (typeof value !== "string") return null;
  return VALID_CATEGORIES.has(value as IngredientCategory) ? (value as IngredientCategory) : null;
}

function validateBasis(value: unknown): Basis | null {
  if (typeof value !== "string") return null;
  return VALID_BASES.has(value as Basis) ? (value as Basis) : null;
}

function parseOptionalBounds(raw: unknown, label: string, errors: string[]): Bounds | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) {
    errors.push(`${label} harus berupa objek.`);
    return undefined;
  }
  let minVal: number | undefined;
  let maxVal: number | undefined;

  if (raw.min !== undefined) {
    const parsedMin = parseFiniteNumber(raw.min);
    if (parsedMin === null || parsedMin < 0 || parsedMin > 100) {
      errors.push(`${label}.min harus angka pada rentang 0-100.`);
    } else {
      minVal = parsedMin;
    }
  }
  if (raw.max !== undefined) {
    const parsedMax = parseFiniteNumber(raw.max);
    if (parsedMax === null || parsedMax < 0 || parsedMax > 100) {
      errors.push(`${label}.max harus angka pada rentang 0-100.`);
    } else {
      maxVal = parsedMax;
    }
  }
  if (minVal !== undefined && maxVal !== undefined && minVal > maxVal) {
    errors.push(`${label}.min (${minVal}) tidak boleh lebih besar dari max (${maxVal}).`);
  }

  return {
    ...(minVal !== undefined ? { min: minVal } : {}),
    ...(maxVal !== undefined ? { max: maxVal } : {}),
  };
}

function parseZeroInclusion(
  raw: unknown,
  label: string,
  errors: string[],
): ZeroInclusionRule | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw) || typeof raw.enforceNonZero !== "boolean") {
    errors.push(`${label}.enforceNonZero harus boolean.`);
    return undefined;
  }
  let minIfSelected: number | undefined;
  if (raw.minIfSelected !== undefined) {
    const parsed = parseFiniteNumber(raw.minIfSelected);
    if (parsed === null || parsed < 0 || parsed > 100) {
      errors.push(`${label}.minIfSelected harus angka 0-100.`);
    } else {
      minIfSelected = parsed;
    }
  }
  return {
    enforceNonZero: raw.enforceNonZero,
    ...(minIfSelected !== undefined ? { minIfSelected } : {}),
  };
}

export function validateIngredient(
  raw: unknown,
  contextLabel = "Bahan",
): ValidationResult<Ingredient> {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: [`${contextLabel} harus berupa objek JSON.`] };
  }

  const errors: string[] = [];
  const id = sanitizeText(raw.id, { maxLength: 100 });
  if (!id || FORBIDDEN_KEYS.has(id)) {
    errors.push(`${contextLabel}: id wajib terisi string yang valid.`);
  }

  const name = sanitizeText(raw.name, { maxLength: 160 });
  if (!name) {
    errors.push(`${contextLabel}: nama bahan wajib terisi.`);
  }

  const nameEn = sanitizeText(raw.nameEn, { maxLength: 160 });
  const category = validateCategory(raw.category);
  if (!category) {
    errors.push(`${contextLabel}: kategori tidak valid.`);
  }

  const pricePerKg = parseFiniteNumber(raw.pricePerKg);
  if (pricePerKg === null || pricePerKg < 0) {
    errors.push(`${contextLabel}: pricePerKg harus angka >= 0.`);
  }

  let priceOverride: number | undefined;
  if (raw.priceOverride !== undefined) {
    const parsedOverride = parseFiniteNumber(raw.priceOverride);
    if (parsedOverride === null || parsedOverride < 0) {
      errors.push(`${contextLabel}: priceOverride harus angka >= 0.`);
    } else {
      priceOverride = parsedOverride;
    }
  }

  const dryMatter = parseFiniteNumber(raw.dryMatter);
  if (dryMatter === null || dryMatter <= 0 || dryMatter > 100) {
    errors.push(`${contextLabel}: dryMatter (BK %) harus > 0 dan <= 100.`);
  }

  const basis = validateBasis(raw.basis);
  if (!basis) {
    errors.push(`${contextLabel}: basis harus 'as_fed' atau 'dry_matter'.`);
  }

  let isActive: boolean | undefined;
  if (raw.isActive !== undefined) {
    if (typeof raw.isActive !== "boolean") {
      errors.push(`${contextLabel}: isActive harus boolean.`);
    } else {
      isActive = raw.isActive;
    }
  }

  const nutrients: Record<string, number | null> = {};
  if (!isPlainObject(raw.nutrients)) {
    errors.push(`${contextLabel}: nutrients harus berupa peta nilai nutrien.`);
  } else {
    for (const [k, v] of Object.entries(raw.nutrients)) {
      const cleanKey = sanitizeText(k, { maxLength: 60 });
      if (!cleanKey || FORBIDDEN_KEYS.has(cleanKey)) continue;
      if (v === null) {
        nutrients[cleanKey] = null;
      } else if (v === undefined) {
        continue;
      } else {
        const num = parseFiniteNumber(v);
        const allowNegative = isSignedNutrientId(cleanKey);
        if (num === null || (!allowNegative && num < 0)) {
          errors.push(
            `${contextLabel}: nilai nutrien '${cleanKey}' tidak valid (< 0 atau bukan angka).`,
          );
        } else {
          nutrients[cleanKey] = num;
        }
      }
    }
  }

  let stdDev: Record<string, number> | undefined;
  if (raw.stdDev !== undefined) {
    if (!isPlainObject(raw.stdDev)) {
      errors.push(`${contextLabel}: stdDev harus berupa objek.`);
    } else {
      stdDev = {};
      for (const [k, v] of Object.entries(raw.stdDev)) {
        if (FORBIDDEN_KEYS.has(k)) continue;
        const num = parseFiniteNumber(v);
        if (num === null || num < 0) {
          errors.push(`${contextLabel}: stdDev['${k}'] tidak valid.`);
        } else {
          stdDev[k] = num;
        }
      }
    }
  }

  const inclusion = parseOptionalBounds(raw.inclusion, `${contextLabel}.inclusion`, errors);
  const zeroInclusionRule = parseZeroInclusion(
    raw.zeroInclusionRule,
    `${contextLabel}.zeroInclusionRule`,
    errors,
  );

  const groupId = sanitizeText(raw.groupId, { maxLength: 100 });
  let phytateP: number | undefined;
  if (raw.phytateP !== undefined) {
    const parsed = parseFiniteNumber(raw.phytateP);
    if (parsed === null || parsed < 0 || parsed > 100) {
      errors.push(`${contextLabel}: phytateP harus pada rentang 0-100.`);
    } else {
      phytateP = parsed;
    }
  }

  let feedClass: FeedClassCode | undefined;
  if (raw.feedClass !== undefined) {
    const parsedFc = parseFiniteNumber(raw.feedClass);
    if (parsedFc !== null && Number.isInteger(parsedFc) && parsedFc >= 1 && parsedFc <= 8) {
      feedClass = parsedFc as FeedClassCode;
    }
  }

  const source = sanitizeText(raw.source, { maxLength: 400 }) || "Impor JSON";

  if (errors.length > 0 || !category || pricePerKg === null || dryMatter === null || !basis) {
    return { ok: false, errors };
  }

  const validated: Ingredient = {
    id,
    name,
    category,
    pricePerKg,
    dryMatter,
    basis,
    nutrients,
    source,
    ...(feedClass !== undefined ? { feedClass } : {}),
    ...(nameEn ? { nameEn } : {}),
    ...(priceOverride !== undefined ? { priceOverride } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
    ...(stdDev ? { stdDev } : {}),
    ...(inclusion ? { inclusion } : {}),
    ...(zeroInclusionRule ? { zeroInclusionRule } : {}),
    ...(groupId ? { groupId } : {}),
    ...(phytateP !== undefined ? { phytateP } : {}),
    ...(typeof raw.isCustom === "boolean" ? { isCustom: raw.isCustom } : {}),
  };

  return { ok: true, data: validated };
}

export function validateIngredientPackJson(raw: unknown): ValidationResult<readonly Ingredient[]> {
  if (!Array.isArray(raw)) {
    return { ok: false, errors: ["File pack bahan harus berupa array JSON bahan pakan."] };
  }
  if (raw.length === 0) {
    return { ok: false, errors: ["Array bahan pakan kosong."] };
  }
  if (raw.length > 500) {
    return { ok: false, errors: ["Jumlah bahan dalam satu impor dibatasi maksimal 500 entri."] };
  }
  const errors: string[] = [];
  const items: Ingredient[] = [];
  raw.forEach((entry, idx) => {
    const res = validateIngredient(entry, `Bahan #${idx + 1}`);
    if (!res.ok) {
      errors.push(...res.errors);
    } else {
      items.push(res.data);
    }
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, data: items };
}

export function validateRequirement(
  raw: unknown,
  contextLabel = "Standar Kebutuhan",
): ValidationResult<Requirement> {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: [`${contextLabel} harus berupa objek JSON.`] };
  }
  const errors: string[] = [];
  const id = sanitizeText(raw.id, { maxLength: 100 });
  const name = sanitizeText(raw.name, { maxLength: 160 });
  const nameEn = sanitizeText(raw.nameEn, { maxLength: 160 });
  const species = sanitizeText(raw.species, { maxLength: 60 });
  const phase = sanitizeText(raw.phase, { maxLength: 100 });
  const basis = validateBasis(raw.basis);
  const source = sanitizeText(raw.source, { maxLength: 400 });

  if (!id || FORBIDDEN_KEYS.has(id)) errors.push(`${contextLabel}: id tidak valid.`);
  if (!name) errors.push(`${contextLabel}: nama wajib terisi.`);
  if (!species) errors.push(`${contextLabel}: species wajib terisi.`);
  if (!basis) errors.push(`${contextLabel}: basis harus 'as_fed' atau 'dry_matter'.`);

  const constraints: NutrientConstraint[] = [];
  if (!Array.isArray(raw.constraints)) {
    errors.push(`${contextLabel}: constraints harus berupa array.`);
  } else {
    raw.constraints.forEach((cRaw, idx) => {
      if (!isPlainObject(cRaw)) {
        errors.push(`${contextLabel}.constraints[${idx}] harus berupa objek.`);
        return;
      }
      const nutrientId = sanitizeText(cRaw.nutrientId, { maxLength: 60 });
      if (!nutrientId || FORBIDDEN_KEYS.has(nutrientId)) {
        errors.push(`${contextLabel}.constraints[${idx}].nutrientId tidak valid.`);
        return;
      }
      const allowNegative = isSignedNutrientId(nutrientId);
      let minVal: number | undefined;
      let maxVal: number | undefined;
      let idealTarget: number | undefined;
      if (cRaw.min !== undefined) {
        const parsed = parseFiniteNumber(cRaw.min);
        if (parsed === null || (!allowNegative && parsed < 0)) {
          errors.push(`${contextLabel}.constraints[${idx}].min tidak valid.`);
        } else {
          minVal = parsed;
        }
      }
      if (cRaw.max !== undefined) {
        const parsed = parseFiniteNumber(cRaw.max);
        if (parsed === null || (!allowNegative && parsed < 0)) {
          errors.push(`${contextLabel}.constraints[${idx}].max tidak valid.`);
        } else {
          maxVal = parsed;
        }
      }
      if (cRaw.idealTarget !== undefined) {
        const parsed = parseFiniteNumber(cRaw.idealTarget);
        if (parsed === null || (!allowNegative && parsed < 0)) {
          errors.push(`${contextLabel}.constraints[${idx}].idealTarget tidak valid.`);
        } else {
          idealTarget = parsed;
        }
      }
      if (minVal !== undefined && maxVal !== undefined && minVal > maxVal) {
        errors.push(`${contextLabel}.constraints[${idx}]: min (${minVal}) > max (${maxVal}).`);
      }

      let tier: ConstraintTier | undefined;
      if (cRaw.tier !== undefined) {
        if (isValidRawConstraintTier(cRaw.tier)) {
          tier = normalizeConstraintTier(cRaw.tier);
        } else {
          errors.push(`${contextLabel}.constraints[${idx}].tier tidak valid.`);
        }
      }

      let requirementStdDev: number | undefined;
      if (cRaw.requirementStdDev !== undefined) {
        const parsed = parseFiniteNumber(cRaw.requirementStdDev);
        if (parsed === null || parsed < 0) {
          errors.push(`${contextLabel}.constraints[${idx}].requirementStdDev tidak valid.`);
        } else {
          requirementStdDev = parsed;
        }
      }

      let targetProbability: number | undefined;
      if (cRaw.targetProbability !== undefined) {
        const parsed = parseFiniteNumber(cRaw.targetProbability);
        if (parsed === null || parsed <= 0 || parsed >= 1) {
          errors.push(`${contextLabel}.constraints[${idx}].targetProbability harus pada (0, 1).`);
        } else {
          targetProbability = parsed;
        }
      }

      let sourceType: "primary" | "literature_range" | undefined;
      if (cRaw.sourceType !== undefined) {
        if (cRaw.sourceType === "primary" || cRaw.sourceType === "literature_range") {
          sourceType = cRaw.sourceType;
        } else {
          errors.push(`${contextLabel}.constraints[${idx}].sourceType tidak valid.`);
        }
      }
      const sourceCitation = sanitizeText(cRaw.sourceCitation, { maxLength: 400 });

      constraints.push({
        nutrientId,
        ...(minVal !== undefined ? { min: minVal } : {}),
        ...(maxVal !== undefined ? { max: maxVal } : {}),
        ...(idealTarget !== undefined ? { idealTarget } : {}),
        ...(typeof cRaw.isAdvance === "boolean" ? { isAdvance: cRaw.isAdvance } : {}),
        ...(typeof cRaw.enabled === "boolean" ? { enabled: cRaw.enabled } : {}),
        ...(tier !== undefined ? { tier } : {}),
        ...(requirementStdDev !== undefined ? { requirementStdDev } : {}),
        ...(targetProbability !== undefined ? { targetProbability } : {}),
        ...(typeof cRaw.useCantelli === "boolean" ? { useCantelli: cRaw.useCantelli } : {}),
        ...(sourceType !== undefined ? { sourceType } : {}),
        ...(sourceCitation ? { sourceCitation } : {}),
      });
    });
  }

  let ratios: RatioConstraint[] | undefined;
  if (raw.ratios !== undefined) {
    if (!Array.isArray(raw.ratios)) {
      errors.push(`${contextLabel}.ratios harus berupa array.`);
    } else {
      ratios = [];
      raw.ratios.forEach((rRaw, idx) => {
        if (!isPlainObject(rRaw)) {
          errors.push(`${contextLabel}.ratios[${idx}] harus berupa objek.`);
          return;
        }
        const numerator = sanitizeText(rRaw.numerator, { maxLength: 60 });
        const denominator = sanitizeText(rRaw.denominator, { maxLength: 60 });
        if (!numerator || !denominator) {
          errors.push(`${contextLabel}.ratios[${idx}] numerator/denominator wajib terisi.`);
          return;
        }
        const rId = sanitizeText(rRaw.id, { maxLength: 60 });
        const rLabel = sanitizeText(rRaw.label, { maxLength: 120 });
        let rMin: number | undefined;
        let rMax: number | undefined;
        if (rRaw.min !== undefined) {
          const parsed = parseFiniteNumber(rRaw.min);
          if (parsed === null || parsed < 0)
            errors.push(`${contextLabel}.ratios[${idx}].min tidak valid.`);
          else rMin = parsed;
        }
        if (rRaw.max !== undefined) {
          const parsed = parseFiniteNumber(rRaw.max);
          if (parsed === null || parsed < 0)
            errors.push(`${contextLabel}.ratios[${idx}].max tidak valid.`);
          else rMax = parsed;
        }
        if (rMin !== undefined && rMax !== undefined && rMin > rMax) {
          errors.push(`${contextLabel}.ratios[${idx}]: min > max.`);
        }
        let rTier: ConstraintTier | undefined;
        if (rRaw.tier !== undefined) {
          if (isValidRawConstraintTier(rRaw.tier)) {
            rTier = normalizeConstraintTier(rRaw.tier);
          } else {
            errors.push(`${contextLabel}.ratios[${idx}].tier tidak valid.`);
          }
        }
        ratios?.push({
          numerator,
          denominator,
          ...(rId ? { id: rId } : {}),
          ...(rLabel ? { label: rLabel } : {}),
          ...(rMin !== undefined ? { min: rMin } : {}),
          ...(rMax !== undefined ? { max: rMax } : {}),
          ...(rTier !== undefined ? { tier: rTier } : {}),
        });
      });
    }
  }

  let ingredientGroups: IngredientGroupConstraint[] | undefined;
  if (raw.ingredientGroups !== undefined) {
    if (!Array.isArray(raw.ingredientGroups)) {
      errors.push(`${contextLabel}.ingredientGroups harus berupa array.`);
    } else {
      ingredientGroups = [];
      raw.ingredientGroups.forEach((gRaw, idx) => {
        if (!isPlainObject(gRaw)) {
          errors.push(`${contextLabel}.ingredientGroups[${idx}] harus berupa objek.`);
          return;
        }
        const gId = sanitizeText(gRaw.id, { maxLength: 80 });
        const gName = sanitizeText(gRaw.name, { maxLength: 120 });
        const ids = Array.isArray(gRaw.ingredientIds)
          ? gRaw.ingredientIds.map((item) => sanitizeText(item, { maxLength: 100 })).filter(Boolean)
          : [];
        if (!gId || !gName) {
          errors.push(`${contextLabel}.ingredientGroups[${idx}] id dan name wajib terisi.`);
          return;
        }
        const bounds = parseOptionalBounds(
          {
            ...(gRaw.min !== undefined ? { min: gRaw.min } : {}),
            ...(gRaw.max !== undefined ? { max: gRaw.max } : {}),
          },
          `${contextLabel}.ingredientGroups[${idx}]`,
          errors,
        );
        let gTier: ConstraintTier | undefined;
        if (gRaw.tier !== undefined) {
          if (isValidRawConstraintTier(gRaw.tier)) {
            gTier = normalizeConstraintTier(gRaw.tier);
          } else {
            errors.push(`${contextLabel}.ingredientGroups[${idx}].tier tidak valid.`);
          }
        }
        ingredientGroups?.push({
          id: gId,
          name: gName,
          ingredientIds: ids,
          ...(bounds?.min !== undefined ? { min: bounds.min } : {}),
          ...(bounds?.max !== undefined ? { max: bounds.max } : {}),
          ...(gTier !== undefined ? { tier: gTier } : {}),
        });
      });
    }
  }

  let dynamicCalculation: DynamicCalculationBreakdown | undefined;
  if (raw.dynamicCalculation !== undefined) {
    if (isPlainObject(raw.dynamicCalculation)) {
      const dc = raw.dynamicCalculation;
      const standardName = sanitizeText(dc.standardName, { maxLength: 160 });
      const method =
        dc.method === "interpolated" || dc.method === "extrapolated" ? dc.method : null;
      const inputsSummaryId = sanitizeText(dc.inputsSummaryId, { maxLength: 240 });
      const inputsSummaryEn = sanitizeText(dc.inputsSummaryEn, { maxLength: 240 });
      const dmiKg = parseFiniteNumber(dc.dmiKg);
      const fcm4PctKg = dc.fcm4PctKg !== undefined ? parseFiniteNumber(dc.fcm4PctKg) : undefined;
      if (standardName && method && dmiKg !== null && dmiKg > 0 && Array.isArray(dc.steps)) {
        const steps: DynamicCalculationStep[] = [];
        for (const sRaw of dc.steps.slice(0, 32)) {
          if (!isPlainObject(sRaw)) continue;
          const sNutrientId = sanitizeText(sRaw.nutrientId, { maxLength: 60 });
          const labelId = sanitizeText(sRaw.labelId, { maxLength: 160 });
          const labelEn = sanitizeText(sRaw.labelEn, { maxLength: 160 });
          const dailyAmountLabel = sanitizeText(sRaw.dailyAmountLabel, { maxLength: 120 });
          const formulaText = sanitizeText(sRaw.formulaText, { maxLength: 240 });
          const resultLabel = sanitizeText(sRaw.resultLabel, { maxLength: 120 });
          if (sNutrientId && labelId) {
            steps.push({
              nutrientId: sNutrientId,
              labelId,
              labelEn: labelEn || labelId,
              dailyAmountLabel,
              formulaText,
              resultLabel,
            });
          }
        }
        dynamicCalculation = {
          standardName,
          method,
          inputsSummaryId,
          inputsSummaryEn,
          dmiKg,
          ...(fcm4PctKg !== undefined && fcm4PctKg !== null && fcm4PctKg >= 0 ? { fcm4PctKg } : {}),
          steps,
        };
      }
    }
  }

  if (errors.length > 0 || !basis) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      id,
      name,
      species,
      basis,
      constraints,
      ...(nameEn ? { nameEn } : {}),
      ...(phase ? { phase } : {}),
      ...(ratios ? { ratios } : {}),
      ...(ingredientGroups ? { ingredientGroups } : {}),
      ...(source ? { source } : {}),
      ...(dynamicCalculation ? { dynamicCalculation } : {}),
    },
  };
}

export function validateCustomNutrient(
  raw: unknown,
  contextLabel = "CustomNutrient",
): ValidationResult<Nutrient> {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: [`${contextLabel}: harus berupa objek JSON.`] };
  }
  const errors: string[] = [];
  const id = sanitizeText(raw.id, { maxLength: 60 });
  if (!id || FORBIDDEN_KEYS.has(id)) {
    errors.push(`${contextLabel}: id nutrien kustom tidak valid.`);
  }
  const name = sanitizeText(raw.name, { maxLength: 100 });
  if (!name) {
    errors.push(`${contextLabel}: nama nutrien wajib terisi.`);
  }
  const nameEn = sanitizeText(raw.nameEn, { maxLength: 100 });
  const unitRaw = typeof raw.unit === "string" ? raw.unit.trim() : "";
  const unit = VALID_NUTRIENT_UNITS.has(unitRaw as NutrientUnit) ? (unitRaw as NutrientUnit) : null;
  if (!unit) {
    errors.push(
      `${contextLabel}: satuan tidak valid (pilih %, kcal/kg, MJ/kg, mg/kg, IU/kg, atau mEq/kg).`,
    );
  }
  let tier: NutrientTier | undefined;
  if (raw.tier !== undefined) {
    if (typeof raw.tier !== "string" || !VALID_NUTRIENT_TIERS.has(raw.tier as NutrientTier)) {
      errors.push(`${contextLabel}: tier nutrien tidak valid.`);
    } else {
      tier = raw.tier as NutrientTier;
    }
  }
  let defaultBasis: Basis | undefined;
  if (raw.defaultBasis !== undefined) {
    const parsedBasis = validateBasis(raw.defaultBasis);
    if (!parsedBasis) {
      errors.push(`${contextLabel}: defaultBasis harus 'as_fed' atau 'dry_matter'.`);
    } else {
      defaultBasis = parsedBasis;
    }
  }
  if (errors.length > 0 || !unit) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    data: {
      id,
      name,
      unit,
      isCustom: true,
      ...(nameEn ? { nameEn } : {}),
      ...(tier ? { tier } : {}),
      ...(raw.isDigestibleVariant === true ? { isDigestibleVariant: true } : {}),
      ...(defaultBasis ? { defaultBasis } : {}),
    },
  };
}

export function validateFormulationConfig(raw: unknown): ValidationResult<FormulationConfig> {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: ["Konfigurasi formulasi harus berupa objek JSON."] };
  }
  const errors: string[] = [];
  const modeNum = parseFiniteNumber(raw.optimizationMode);
  const optimizationMode: OptimizationMode =
    modeNum === 1 || modeNum === 2 || modeNum === 3 || modeNum === 4 || modeNum === 5 ? modeNum : 3;
  if (modeNum !== optimizationMode) {
    errors.push("optimizationMode harus antara 1 sampai 5.");
  }

  const activeBasis = validateBasis(raw.activeBasis) ?? "as_fed";
  if (!validateBasis(raw.activeBasis)) {
    errors.push("activeBasis harus 'as_fed' atau 'dry_matter'.");
  }

  const batchSizeKg = parseFiniteNumber(raw.batchSizeKg);
  if (batchSizeKg === null || batchSizeKg <= 0 || batchSizeKg > 1_000_000) {
    errors.push("batchSizeKg harus angka > 0.");
  }

  const zeroRule = parseZeroInclusion(
    raw.globalZeroInclusion,
    "config.globalZeroInclusion",
    errors,
  ) ?? {
    enforceNonZero: false,
    minIfSelected: 1,
  };

  let manualLocks: Record<string, number> | undefined;
  if (raw.manualLocks !== undefined) {
    if (!isPlainObject(raw.manualLocks)) {
      errors.push("manualLocks harus berupa objek.");
    } else {
      manualLocks = {};
      for (const [k, v] of Object.entries(raw.manualLocks)) {
        if (FORBIDDEN_KEYS.has(k)) continue;
        const parsed = parseFiniteNumber(v);
        if (parsed === null || parsed < 0 || parsed > 100) {
          errors.push(`manualLocks['${k}'] harus angka 0-100.`);
        } else {
          manualLocks[k] = parsed;
        }
      }
    }
  }

  let customNutrients: Nutrient[] | undefined;
  if (raw.customNutrients !== undefined) {
    if (!Array.isArray(raw.customNutrients)) {
      errors.push("customNutrients harus berupa array.");
    } else if (raw.customNutrients.length > 50) {
      errors.push("Jumlah nutrien kustom melebihi batas maksimal (50).");
    } else {
      customNutrients = [];
      const seenCustomIds = new Set<string>();
      raw.customNutrients.forEach((item, idx) => {
        const res = validateCustomNutrient(item, `customNutrients[${idx}]`);
        if (!res.ok) {
          errors.push(...res.errors);
        } else if (seenCustomIds.has(res.data.id)) {
          errors.push(`customNutrients[${idx}]: duplikasi id '${res.data.id}'.`);
        } else {
          seenCustomIds.add(res.data.id);
          customNutrients!.push(res.data);
        }
      });
    }
  }

  if (errors.length > 0 || batchSizeKg === null) {
    return { ok: false, errors };
  }

  let fractionalObjective: FractionalObjective | undefined;
  if (
    isPlainObject(raw.fractionalObjective) &&
    raw.fractionalObjective.mode === "cost_per_nutrient"
  ) {
    const nutId = sanitizeText(raw.fractionalObjective.nutrientId, { maxLength: 80 });
    if (nutId && !FORBIDDEN_KEYS.has(nutId)) {
      const eps = parseFiniteNumber(raw.fractionalObjective.denominatorEpsilon);
      fractionalObjective = {
        mode: "cost_per_nutrient",
        nutrientId: nutId,
        ...(eps !== null && eps > 0 ? { denominatorEpsilon: eps } : {}),
      };
    }
  }

  let enzymes: EnzymeConfig[] | undefined;
  if (Array.isArray(raw.enzymes)) {
    const parsedEnzymes: EnzymeConfig[] = [];
    for (const item of raw.enzymes.slice(0, 12)) {
      if (!isPlainObject(item)) continue;
      const eid = sanitizeText(item.id, { maxLength: 80 });
      const etype =
        item.type === "phytase" || item.type === "xylanase" || item.type === "protease"
          ? item.type
          : null;
      if (!eid || !etype || !isPlainObject(item.matrix)) continue;
      const matrix: Record<string, number> = {};
      for (const [mk, mv] of Object.entries(item.matrix)) {
        if (FORBIDDEN_KEYS.has(mk)) continue;
        const num = parseFiniteNumber(mv);
        if (num !== null) matrix[mk] = num;
      }
      const retention = parseFiniteNumber(item.thermalRetention);
      const incl = parseFiniteNumber(item.inclusionFraction);
      const subId = sanitizeText(item.substrateNutrientId, { maxLength: 80 });
      const enzymeBasis = validateBasis(item.basis);
      parsedEnzymes.push({
        id: eid,
        type: etype,
        matrix,
        ...(enzymeBasis !== null ? { basis: enzymeBasis } : {}),
        ...(retention !== null ? { thermalRetention: Math.min(1, Math.max(0, retention)) } : {}),
        ...(incl !== null ? { inclusionFraction: Math.min(1, Math.max(0, incl)) } : {}),
        ...(subId ? { substrateNutrientId: subId } : {}),
      });
    }
    if (parsedEnzymes.length > 0) {
      enzymes = parsedEnzymes;
    }
  }

  const stochasticMaxIter = parseFiniteNumber(raw.stochasticMaxIter);
  const stochasticDamping = parseFiniteNumber(raw.stochasticDamping);
  const stochasticTolerance = parseFiniteNumber(raw.stochasticTolerance);
  const enzymeSubAdditiveCap = parseFiniteNumber(raw.enzymeSubAdditiveCap);

  const targetInputMode =
    raw.targetInputMode === "single"
      ? ("single" as const)
      : raw.targetInputMode === "range"
        ? ("range" as const)
        : undefined;

  const rubberBandStrength: RubberBandStrength | undefined =
    raw.rubberBandStrength === "off" ||
    raw.rubberBandStrength === "gentle" ||
    raw.rubberBandStrength === "balanced"
      ? raw.rubberBandStrength
      : undefined;

  let rubberBandOverrides: Record<string, Partial<NutrientRubberBandProfile>> | undefined;
  if (isPlainObject(raw.rubberBandOverrides)) {
    const parsedOverrides: Record<string, Partial<NutrientRubberBandProfile>> = {};
    for (const [k, v] of Object.entries(raw.rubberBandOverrides)) {
      const cleanKey = sanitizeText(k, { maxLength: 60 });
      if (!cleanKey || FORBIDDEN_KEYS.has(cleanKey) || !isPlainObject(v)) continue;
      const overBufferRatio = parseFiniteNumber(v.overBufferRatio);
      const overWeightMultiplier = parseFiniteNumber(v.overWeightMultiplier);
      const underFloorRatio = parseFiniteNumber(v.underFloorRatio);
      const underWeightMultiplier = parseFiniteNumber(v.underWeightMultiplier);
      const entry: Partial<NutrientRubberBandProfile> = {
        ...(typeof v.penalizeOver === "boolean" ? { penalizeOver: v.penalizeOver } : {}),
        ...(overBufferRatio !== null && overBufferRatio >= 0 ? { overBufferRatio } : {}),
        ...(overWeightMultiplier !== null && overWeightMultiplier >= 0
          ? { overWeightMultiplier }
          : {}),
        ...(typeof v.penalizeUnder === "boolean" ? { penalizeUnder: v.penalizeUnder } : {}),
        ...(underFloorRatio !== null && underFloorRatio >= 0 && underFloorRatio < 1
          ? { underFloorRatio }
          : {}),
        ...(underWeightMultiplier !== null && underWeightMultiplier >= 0
          ? { underWeightMultiplier }
          : {}),
      };
      if (Object.keys(entry).length > 0) {
        parsedOverrides[cleanKey] = entry;
      }
    }
    if (Object.keys(parsedOverrides).length > 0) {
      rubberBandOverrides = parsedOverrides;
    }
  }

  return {
    ok: true,
    data: {
      optimizationMode,
      activeBasis,
      batchSizeKg,
      ...(targetInputMode !== undefined ? { targetInputMode } : {}),
      enableAdvanceNutrients: Boolean(raw.enableAdvanceNutrients),
      ...(raw.showNdf !== undefined ? { showNdf: Boolean(raw.showNdf) } : {}),
      ...(raw.showBetn !== undefined ? { showBetn: Boolean(raw.showBetn) } : {}),
      enableDigestibleBasis: Boolean(raw.enableDigestibleBasis),
      enableElasticFallback: raw.enableElasticFallback !== false,
      globalZeroInclusion: zeroRule,
      ...(manualLocks ? { manualLocks } : {}),
      ...(customNutrients !== undefined ? { customNutrients } : {}),
      ...(fractionalObjective ? { fractionalObjective } : {}),
      ...(raw.enableStochasticSlp !== undefined
        ? { enableStochasticSlp: Boolean(raw.enableStochasticSlp) }
        : {}),
      ...(stochasticMaxIter !== null
        ? { stochasticMaxIter: Math.max(1, Math.min(40, Math.round(stochasticMaxIter))) }
        : {}),
      ...(stochasticDamping !== null
        ? { stochasticDamping: Math.min(1, Math.max(0.1, stochasticDamping)) }
        : {}),
      ...(stochasticTolerance !== null && stochasticTolerance > 0 ? { stochasticTolerance } : {}),
      ...(enzymes ? { enzymes } : {}),
      ...(enzymeSubAdditiveCap !== null
        ? { enzymeSubAdditiveCap: Math.min(1, Math.max(0.1, enzymeSubAdditiveCap)) }
        : {}),
      ...(rubberBandStrength !== undefined ? { rubberBandStrength } : {}),
      ...(rubberBandOverrides ? { rubberBandOverrides } : {}),
    },
  };
}

const VALID_THEME_PALETTES = new Set<ThemePaletteId>([
  "template-04",
  "original-default",
  "template-01",
  "terrakota-lempung",
  "kobalt-pesisir",
  "bordeaux-arsip",
]);
const LEGACY_THEME_PALETTE_MAP: Readonly<Record<string, ThemePaletteId>> = {
  "template-03": "terrakota-lempung",
  "template-05": "original-default",
};
const VALID_APP_LANGUAGES = new Set<AppLanguage>([
  "id",
  "en",
  "es",
  "fr",
  "de",
  "zh-CN",
  "ja",
  "ko",
]);
const VALID_THEME_MODE_SETTINGS = new Set<ThemeModeSetting>(["light", "dark", "system"]);
const VALID_UI_MODES = new Set<UiMode>(["biasa", "enhanced", "profesional"]);

export function validateUserPreferences(raw: unknown): ValidationResult<UserPreferences> {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: ["Preferensi harus berupa objek."] };
  }
  const language: AppLanguage =
    typeof raw.language === "string" && VALID_APP_LANGUAGES.has(raw.language as AppLanguage)
      ? (raw.language as AppLanguage)
      : "id";
  const theme = raw.theme === "dark" ? "dark" : "light";
  const themePalette: ThemePaletteId | undefined =
    typeof raw.themePalette === "string"
      ? VALID_THEME_PALETTES.has(raw.themePalette as ThemePaletteId)
        ? (raw.themePalette as ThemePaletteId)
        : Object.hasOwn(LEGACY_THEME_PALETTE_MAP, raw.themePalette)
          ? LEGACY_THEME_PALETTE_MAP[raw.themePalette]
          : undefined
      : undefined;
  const themeModeSetting =
    typeof raw.themeModeSetting === "string" &&
    VALID_THEME_MODE_SETTINGS.has(raw.themeModeSetting as ThemeModeSetting)
      ? (raw.themeModeSetting as ThemeModeSetting)
      : undefined;
  const amoledPureBlack =
    typeof raw.amoledPureBlack === "boolean" ? raw.amoledPureBlack : undefined;
  const uiMode: UiMode | undefined =
    typeof raw.uiMode === "string"
      ? VALID_UI_MODES.has(raw.uiMode as UiMode)
        ? (raw.uiMode as UiMode)
        : raw.uiMode === "anti-slop"
          ? "profesional"
          : undefined
      : undefined;
  const uiEnhancer = typeof raw.uiEnhancer === "boolean" ? raw.uiEnhancer : undefined;
  const renderingEngine: RenderingEngineMode | undefined =
    raw.renderingEngine === "ultra" ||
    raw.renderingEngine === "balanced" ||
    raw.renderingEngine === "crisp"
      ? raw.renderingEngine
      : undefined;
  const motionEngine: MotionEngineMode | undefined =
    raw.motionEngine === "gpu_flip" || raw.motionEngine === "css_native"
      ? raw.motionEngine
      : undefined;
  const blurRaw = parseFiniteNumber(raw.glassBlurPx);
  const glassBlurPx =
    blurRaw !== null && blurRaw >= 0 && blurRaw <= 32 ? Math.round(blurRaw) : undefined;
  const glowRaw = parseFiniteNumber(raw.glowIntensityPct);
  const glowIntensityPct =
    glowRaw !== null && glowRaw >= 0 && glowRaw <= 150 ? Math.round(glowRaw) : undefined;
  const defaultBasis = validateBasis(raw.defaultBasis) ?? "as_fed";
  const batch = parseFiniteNumber(raw.defaultBatchKg);
  const zeroPct = parseFiniteNumber(raw.zeroInclusionDefaultPct);
  const decRaw = parseFiniteNumber(raw.decimalPlaces);
  const decimalPlaces: 0 | 1 | 2 | undefined =
    decRaw === 0 || decRaw === 1 || decRaw === 2 ? decRaw : undefined;
  const tableViewTier: TableViewTier | undefined =
    raw.tableViewTier === "basic" ||
    raw.tableViewTier === "standard" ||
    raw.tableViewTier === "advanced"
      ? raw.tableViewTier
      : undefined;
  return {
    ok: true,
    data: {
      language,
      theme,
      ...(themePalette !== undefined ? { themePalette } : {}),
      ...(themeModeSetting !== undefined ? { themeModeSetting } : {}),
      ...(amoledPureBlack !== undefined ? { amoledPureBlack } : {}),
      ...(uiMode !== undefined ? { uiMode } : {}),
      ...(uiEnhancer !== undefined ? { uiEnhancer } : {}),
      ...(renderingEngine !== undefined ? { renderingEngine } : {}),
      ...(motionEngine !== undefined ? { motionEngine } : {}),
      ...(glassBlurPx !== undefined ? { glassBlurPx } : {}),
      ...(glowIntensityPct !== undefined ? { glowIntensityPct } : {}),
      defaultBasis,
      defaultBatchKg: batch !== null && batch > 0 ? batch : 100,
      zeroInclusionDefaultPct: zeroPct !== null && zeroPct >= 0 && zeroPct <= 50 ? zeroPct : 1,
      ...(raw.simpleMode !== undefined ? { simpleMode: Boolean(raw.simpleMode) } : {}),
      ...(decimalPlaces !== undefined ? { decimalPlaces } : {}),
      ...(tableViewTier !== undefined ? { tableViewTier } : {}),
    },
  };
}

const VALID_FORMULATION_STATUSES = new Set<FormulationStatus>([
  "optimal",
  "near_feasible",
  "infeasible",
  "error",
]);
const VALID_NUTRIENT_STATUSES = new Set<NutrientStatus>([
  "met",
  "below_min",
  "above_max",
  "unconstrained",
]);
const VALID_CONFLICT_CODES = new Set<ConflictDiagnostic["code"]>([
  "MIN_GT_MAX",
  "INCLUSION_SUM_EXCEEDS_100",
  "INCLUSION_MAX_UNDER_100",
  "NUTRIENT_UNREACHABLE",
  "ANTI_NOL_CONFLICT",
  "ADVANCE_NULL_DATA",
  "SOLVER_INFEASIBLE",
  "FRACTIONAL_DENOMINATOR_ZERO",
  "STOCHASTIC_UNSTABLE",
  "BASIS_MISMATCH",
]);
const VALID_IIS_KINDS = new Set<IisItem["kind"]>([
  "nutrient",
  "ratio",
  "group",
  "inclusion",
  "sum",
]);
const VALID_IIS_BOUNDS = new Set<IisItem["bound"]>(["min", "max", "eq", "sum"]);

function parseOptionalNullableNumber(raw: unknown): number | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const parsed = parseFiniteNumber(raw);
  return parsed !== null ? parsed : undefined;
}

export function validateFormulationResult(raw: unknown): ValidationResult<FormulationResult> {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: ["Hasil formulasi harus berupa objek JSON."] };
  }
  const status =
    typeof raw.status === "string" &&
    VALID_FORMULATION_STATUSES.has(raw.status as FormulationStatus)
      ? (raw.status as FormulationStatus)
      : null;
  const basis = validateBasis(raw.basis);
  if (!status || !basis) {
    return { ok: false, errors: ["Status atau basis hasil formulasi tidak valid."] };
  }
  const costPerKg = raw.costPerKg === null ? null : parseFiniteNumber(raw.costPerKg);
  if (raw.costPerKg !== null && costPerKg === null) {
    return { ok: false, errors: ["costPerKg hasil formulasi tidak valid."] };
  }
  if (!Array.isArray(raw.composition) || !Array.isArray(raw.nutrients)) {
    return {
      ok: false,
      errors: ["composition atau nutrients hasil formulasi harus berupa array."],
    };
  }

  const composition: CompositionItem[] = [];
  for (const item of raw.composition) {
    if (!isPlainObject(item)) return { ok: false, errors: ["Item komposisi tidak valid."] };
    const ingredientId = sanitizeText(item.ingredientId, { maxLength: 100 });
    const fraction = parseFiniteNumber(item.fraction);
    if (
      !ingredientId ||
      FORBIDDEN_KEYS.has(ingredientId) ||
      fraction === null ||
      fraction < -1e-6
    ) {
      return { ok: false, errors: ["Item komposisi korup."] };
    }
    const asFedFraction = parseFiniteNumber(item.asFedFraction);
    const weightKg = parseFiniteNumber(item.weightKg);
    const costContribution = parseFiniteNumber(item.costContribution);
    let priceRange: PriceRange | undefined;
    if (isPlainObject(item.priceRange)) {
      const minPrice = parseOptionalNullableNumber(item.priceRange.minPrice);
      const maxPrice = parseOptionalNullableNumber(item.priceRange.maxPrice);
      if (minPrice !== undefined && maxPrice !== undefined) {
        priceRange = { minPrice, maxPrice };
      }
    }
    composition.push({
      ingredientId,
      fraction,
      ...(asFedFraction !== null ? { asFedFraction } : {}),
      ...(weightKg !== null ? { weightKg } : {}),
      ...(costContribution !== null ? { costContribution } : {}),
      ...(priceRange ? { priceRange } : {}),
    });
  }

  const nutrients: NutrientResult[] = [];
  for (const item of raw.nutrients) {
    if (!isPlainObject(item)) return { ok: false, errors: ["Item nutrien tidak valid."] };
    const nutrientId = sanitizeText(item.nutrientId, { maxLength: 60 });
    const value = parseFiniteNumber(item.value);
    const nutStatus =
      typeof item.status === "string" && VALID_NUTRIENT_STATUSES.has(item.status as NutrientStatus)
        ? (item.status as NutrientStatus)
        : null;
    if (!nutrientId || FORBIDDEN_KEYS.has(nutrientId) || value === null || !nutStatus) {
      return { ok: false, errors: ["Item nutrien hasil formulasi korup."] };
    }
    const min = parseFiniteNumber(item.min);
    const max = parseFiniteNumber(item.max);
    const deviation = parseFiniteNumber(item.deviation);
    const shadowPrice = parseOptionalNullableNumber(item.shadowPrice);
    const shadowPriceDown = parseOptionalNullableNumber(item.shadowPriceDown);
    const shadowPriceUp = parseOptionalNullableNumber(item.shadowPriceUp);
    const stochasticMargin = parseFiniteNumber(item.stochasticMargin);
    let rhsRange: { readonly min: number | null; readonly max: number | null } | undefined;
    if (isPlainObject(item.rhsRange)) {
      const rMin = parseOptionalNullableNumber(item.rhsRange.min);
      const rMax = parseOptionalNullableNumber(item.rhsRange.max);
      if (rMin !== undefined && rMax !== undefined) {
        rhsRange = { min: rMin, max: rMax };
      }
    }
    nutrients.push({
      nutrientId,
      value,
      status: nutStatus,
      ...(min !== null ? { min } : {}),
      ...(max !== null ? { max } : {}),
      ...(deviation !== null ? { deviation } : {}),
      ...(shadowPrice !== undefined ? { shadowPrice } : {}),
      ...(shadowPriceDown !== undefined ? { shadowPriceDown } : {}),
      ...(shadowPriceUp !== undefined ? { shadowPriceUp } : {}),
      ...(typeof item.isDegenerate === "boolean" ? { isDegenerate: item.isDegenerate } : {}),
      ...(rhsRange ? { rhsRange } : {}),
      ...(stochasticMargin !== null ? { stochasticMargin } : {}),
    });
  }

  let opportunityCosts: OpportunityCostItem[] | undefined;
  if (Array.isArray(raw.opportunityCosts)) {
    const parsed: OpportunityCostItem[] = [];
    for (const item of raw.opportunityCosts) {
      if (!isPlainObject(item)) continue;
      const ingredientId = sanitizeText(item.ingredientId, { maxLength: 100 });
      const currentPrice = parseFiniteNumber(item.currentPrice);
      const opportunityPrice = parseFiniteNumber(item.opportunityPrice);
      const reducedCost = parseFiniteNumber(item.reducedCost);
      if (
        ingredientId &&
        currentPrice !== null &&
        opportunityPrice !== null &&
        reducedCost !== null
      ) {
        parsed.push({ ingredientId, currentPrice, opportunityPrice, reducedCost });
      }
    }
    opportunityCosts = parsed;
  }

  let boundDuals: BoundDualItem[] | undefined;
  if (Array.isArray(raw.boundDuals)) {
    const parsed: BoundDualItem[] = [];
    for (const item of raw.boundDuals) {
      if (!isPlainObject(item)) continue;
      const ingredientId = sanitizeText(item.ingredientId, { maxLength: 100 });
      const boundHit = item.boundHit === "min" || item.boundHit === "max" ? item.boundHit : null;
      const dualValue = parseFiniteNumber(item.dualValue);
      if (ingredientId && boundHit && dualValue !== null) {
        parsed.push({ ingredientId, boundHit, dualValue });
      }
    }
    boundDuals = parsed;
  }

  let conflicts: ConflictDiagnostic[] | undefined;
  if (Array.isArray(raw.conflicts)) {
    const parsed: ConflictDiagnostic[] = [];
    for (const item of raw.conflicts) {
      if (!isPlainObject(item)) continue;
      const code =
        typeof item.code === "string" &&
        VALID_CONFLICT_CODES.has(item.code as ConflictDiagnostic["code"])
          ? (item.code as ConflictDiagnostic["code"])
          : null;
      const severity =
        item.severity === "error" || item.severity === "warning" ? item.severity : null;
      const message = sanitizeText(item.message, { maxLength: 500 });
      const targetId = sanitizeText(item.targetId, { maxLength: 100 });
      const suggestion = sanitizeText(item.suggestion, { maxLength: 500 });
      if (code && severity && message) {
        parsed.push({
          code,
          severity,
          message,
          ...(targetId ? { targetId } : {}),
          ...(suggestion ? { suggestion } : {}),
        });
      }
    }
    conflicts = parsed;
  }

  let iis: IisItem[] | undefined;
  if (Array.isArray(raw.iis)) {
    const parsed: IisItem[] = [];
    for (const item of raw.iis) {
      if (!isPlainObject(item)) continue;
      const kind =
        typeof item.kind === "string" && VALID_IIS_KINDS.has(item.kind as IisItem["kind"])
          ? (item.kind as IisItem["kind"])
          : null;
      const bound =
        typeof item.bound === "string" && VALID_IIS_BOUNDS.has(item.bound as IisItem["bound"])
          ? (item.bound as IisItem["bound"])
          : null;
      const targetId = sanitizeText(item.targetId, { maxLength: 100 });
      const message = sanitizeText(item.message, { maxLength: 400 });
      const tier = isValidRawConstraintTier(item.tier)
        ? normalizeConstraintTier(item.tier)
        : undefined;
      if (kind && bound && targetId && message) {
        parsed.push({ kind, bound, targetId, message, ...(tier ? { tier } : {}) });
      }
    }
    iis = parsed;
  }

  let rumenEvaluation: RumenEvaluation | undefined;
  if (isPlainObject(raw.rumenEvaluation)) {
    const r = raw.rumenEvaluation;
    const forageFractionPct = parseFiniteNumber(r.forageFractionPct);
    const ndfPct = parseFiniteNumber(r.ndfPct);
    const peuNdf240Pct = parseFiniteNumber(r.peuNdf240Pct);
    const estimatedDmiPctBw = parseFiniteNumber(r.estimatedDmiPctBw);
    const kpForagePctPerH = parseFiniteNumber(r.kpForagePctPerH);
    const kpConcPctPerH = parseFiniteNumber(r.kpConcPctPerH);
    const microbialProteinGPerKgDm = parseFiniteNumber(r.microbialProteinGPerKgDm);
    const predictedMethaneGPerKgDm = parseFiniteNumber(r.predictedMethaneGPerKgDm);
    const acidosisRisk =
      r.acidosisRisk === "low" || r.acidosisRisk === "moderate" || r.acidosisRisk === "high"
        ? r.acidosisRisk
        : null;
    if (
      forageFractionPct !== null &&
      ndfPct !== null &&
      peuNdf240Pct !== null &&
      estimatedDmiPctBw !== null &&
      kpForagePctPerH !== null &&
      kpConcPctPerH !== null &&
      microbialProteinGPerKgDm !== null &&
      predictedMethaneGPerKgDm !== null &&
      acidosisRisk !== null
    ) {
      rumenEvaluation = {
        forageFractionPct,
        ndfPct,
        peuNdf240Pct,
        estimatedDmiPctBw,
        kpForagePctPerH,
        kpConcPctPerH,
        microbialProteinGPerKgDm,
        predictedMethaneGPerKgDm,
        acidosisRisk,
      };
    }
  }

  const costPerKgAsFed = parseOptionalNullableNumber(raw.costPerKgAsFed);
  const batchTotalCost = parseOptionalNullableNumber(raw.batchTotalCost);
  const batchSizeKg = parseFiniteNumber(raw.batchSizeKg);
  const relaxationPenalty = parseFiniteNumber(raw.relaxationPenalty);
  const rubberBandPenalty = parseFiniteNumber(raw.rubberBandPenalty);
  const pureCostPerKg = parseOptionalNullableNumber(raw.pureCostPerKg);
  const fractionalCost = parseOptionalNullableNumber(raw.fractionalCost);
  const stochasticIterations = parseFiniteNumber(raw.stochasticIterations);
  const messages = Array.isArray(raw.messages)
    ? raw.messages.map((m) => sanitizeText(m, { maxLength: 500 })).filter((m) => m.length > 0)
    : [];
  const solvedAt = sanitizeText(raw.solvedAt, { maxLength: 60 }) || new Date().toISOString();

  return {
    ok: true,
    data: {
      status,
      basis,
      costPerKg,
      ...(costPerKgAsFed !== undefined ? { costPerKgAsFed } : {}),
      ...(batchTotalCost !== undefined ? { batchTotalCost } : {}),
      ...(batchSizeKg !== null && batchSizeKg > 0 ? { batchSizeKg } : {}),
      composition,
      nutrients,
      ...(opportunityCosts ? { opportunityCosts } : {}),
      ...(boundDuals ? { boundDuals } : {}),
      ...(conflicts ? { conflicts } : {}),
      ...(iis ? { iis } : {}),
      ...(relaxationPenalty !== null ? { relaxationPenalty } : {}),
      ...(rubberBandPenalty !== null ? { rubberBandPenalty } : {}),
      ...(pureCostPerKg !== undefined ? { pureCostPerKg } : {}),
      ...(fractionalCost !== undefined ? { fractionalCost } : {}),
      ...(stochasticIterations !== null ? { stochasticIterations } : {}),
      ...(rumenEvaluation ? { rumenEvaluation } : {}),
      messages,
      solvedAt,
    },
  };
}

export function validateFeedJson(raw: unknown): ValidationResult<Recipe> {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: ["Format berkas .feed.json harus berupa objek JSON."] };
  }

  if (raw.schemaVersion !== 1) {
    return {
      ok: false,
      errors: [
        `Versi skema .feed.json tidak didukung (${String(raw.schemaVersion)}). Hanya schemaVersion: 1 yang didukung.`,
      ],
    };
  }

  const errors: string[] = [];
  const id = sanitizeText(raw.id, { maxLength: 100 });
  const name = sanitizeText(raw.name, { maxLength: 180 });
  const notes = sanitizeText(raw.notes, { maxLength: 1000, allowNewlines: true });
  const createdAt = sanitizeText(raw.createdAt, { maxLength: 60 }) || new Date().toISOString();
  const updatedAt = sanitizeText(raw.updatedAt, { maxLength: 60 }) || createdAt;

  if (!id || FORBIDDEN_KEYS.has(id)) errors.push("Recipe id tidak valid.");
  if (!name) errors.push("Nama resep wajib terisi.");

  if (!Array.isArray(raw.ingredients) || raw.ingredients.length === 0) {
    errors.push("Resep wajib memiliki minimal 1 bahan pakan.");
  }

  const ingredients: Ingredient[] = [];
  if (Array.isArray(raw.ingredients)) {
    if (raw.ingredients.length > 500) {
      errors.push("Jumlah bahan pada satu resep melebihi batas maksimal (500).");
    } else {
      raw.ingredients.forEach((item, idx) => {
        const res = validateIngredient(item, `Bahan resep #${idx + 1}`);
        if (!res.ok) errors.push(...res.errors);
        else ingredients.push(res.data);
      });
    }
  }

  const reqCheck = validateRequirement(raw.requirement, "Standar Kebutuhan Resep");
  if (!reqCheck.ok) {
    errors.push(...reqCheck.errors);
  }

  let config: FormulationConfig | undefined;
  if (raw.config !== undefined) {
    const cfgCheck = validateFormulationConfig(raw.config);
    if (!cfgCheck.ok) errors.push(...cfgCheck.errors);
    else config = cfgCheck.data;
  }

  if (errors.length > 0 || !reqCheck.ok) {
    return { ok: false, errors };
  }

  let validatedResult: FormulationResult | null = null;
  if (raw.result !== undefined && raw.result !== null) {
    const resCheck = validateFormulationResult(raw.result);
    if (resCheck.ok) {
      validatedResult = resCheck.data;
    }
  }

  const recipe: Recipe = {
    schemaVersion: 1,
    id,
    name,
    ingredients,
    requirement: reqCheck.data,
    result: validatedResult,
    createdAt,
    updatedAt,
    ...(notes ? { notes } : {}),
    ...(config ? { config } : {}),
  };

  return { ok: true, data: recipe };
}

export interface SessionIngredientOverride {
  readonly isActive?: boolean;
  readonly pricePerKg?: number;
  /** `null` berarti eksplisit menghapus `priceOverride` katalog dasar pada sesi ini. */
  readonly priceOverride?: number | null;
  readonly dryMatter?: number;
  readonly inclusion?: Bounds;
  readonly nutrients?: Readonly<Record<string, number | null>>;
  /** `null` berarti eksplisit menghapus `stdDev` katalog dasar pada sesi ini. */
  readonly stdDev?: Readonly<Record<string, number>> | null;
  /** `null` berarti eksplisit menghapus `phytateP` katalog dasar pada sesi ini. */
  readonly phytateP?: number | null;
  /** `null` berarti eksplisit menghapus `zeroInclusionRule` katalog dasar pada sesi ini. */
  readonly zeroInclusionRule?: ZeroInclusionRule | null;
}

export interface SessionBasisConversionSnapshot {
  readonly baseReq: Requirement;
  readonly refDmPct: number;
  /** `null` berarti sebelumnya tidak ada override inclusion sesi (kembali ke bawaan DB). */
  readonly prevInclusionById?: Readonly<Record<string, Bounds | null>>;
}

function sanitizeSessionIngredientOverrideEntry(
  raw: unknown,
  contextLabel: string,
  warnings: string[],
): SessionIngredientOverride | null {
  if (!isPlainObject(raw)) {
    warnings.push(`${contextLabel} rusak dan dilewati.`);
    return null;
  }

  let isActive: boolean | undefined;
  if (raw.isActive !== undefined) {
    if (typeof raw.isActive === "boolean") {
      isActive = raw.isActive;
    } else {
      warnings.push(`${contextLabel}.isActive tidak valid dan dilewati.`);
    }
  }

  let pricePerKg: number | undefined;
  if (raw.pricePerKg !== undefined) {
    const parsed = parseFiniteNumber(raw.pricePerKg);
    if (parsed !== null && parsed >= 0) {
      pricePerKg = parsed;
    } else {
      warnings.push(`${contextLabel}.pricePerKg tidak valid dan dilewati.`);
    }
  }

  let hasPriceOverride = false;
  let priceOverride: number | null = null;
  if (Object.prototype.hasOwnProperty.call(raw, "priceOverride")) {
    if (raw.priceOverride === null || raw.priceOverride === undefined) {
      hasPriceOverride = true;
      priceOverride = null;
    } else {
      const parsed = parseFiniteNumber(raw.priceOverride);
      if (parsed !== null && parsed >= 0) {
        hasPriceOverride = true;
        priceOverride = parsed;
      } else {
        warnings.push(`${contextLabel}.priceOverride tidak valid dan dilewati.`);
      }
    }
  }

  let dryMatter: number | undefined;
  if (raw.dryMatter !== undefined) {
    const parsed = parseFiniteNumber(raw.dryMatter);
    if (parsed !== null && parsed > 0 && parsed <= 100) {
      dryMatter = parsed;
    } else {
      warnings.push(`${contextLabel}.dryMatter tidak valid dan dilewati.`);
    }
  }

  let inclusion: Bounds | undefined;
  if (raw.inclusion !== undefined) {
    const incErrors: string[] = [];
    const parsedInc = parseOptionalBounds(raw.inclusion, `${contextLabel}.inclusion`, incErrors);
    if (incErrors.length > 0) {
      warnings.push(incErrors[0]!);
    } else if (parsedInc && (parsedInc.min !== undefined || parsedInc.max !== undefined)) {
      inclusion = parsedInc;
    }
  }

  let nutrients: Record<string, number | null> | undefined;
  if (raw.nutrients !== undefined) {
    if (!isPlainObject(raw.nutrients)) {
      warnings.push(`${contextLabel}.nutrients tidak valid dan dilewati.`);
    } else {
      const parsedNutrients: Record<string, number | null> = {};
      for (const [k, v] of Object.entries(raw.nutrients)) {
        const cleanKey = sanitizeText(k, { maxLength: 60 });
        if (!cleanKey || FORBIDDEN_KEYS.has(cleanKey)) continue;
        if (v === null) {
          parsedNutrients[cleanKey] = null;
        } else if (v === undefined) {
          continue;
        } else {
          const num = parseFiniteNumber(v);
          const allowNegative = isSignedNutrientId(cleanKey);
          if (num === null || (!allowNegative && num < 0)) {
            warnings.push(`${contextLabel}.nutrients['${cleanKey}'] tidak valid dan dilewati.`);
          } else {
            parsedNutrients[cleanKey] = num;
          }
        }
      }
      if (Object.keys(parsedNutrients).length > 0) {
        nutrients = parsedNutrients;
      }
    }
  }

  let hasStdDev = false;
  let stdDev: Record<string, number> | null = null;
  if (Object.prototype.hasOwnProperty.call(raw, "stdDev")) {
    if (raw.stdDev === null || raw.stdDev === undefined) {
      hasStdDev = true;
      stdDev = null;
    } else if (!isPlainObject(raw.stdDev)) {
      warnings.push(`${contextLabel}.stdDev tidak valid dan dilewati.`);
    } else {
      const entries = Object.entries(raw.stdDev);
      const parsedStd: Record<string, number> = {};
      let invalidCount = 0;
      for (const [k, v] of entries) {
        const cleanKey = sanitizeText(k, { maxLength: 60 });
        if (!cleanKey || FORBIDDEN_KEYS.has(cleanKey)) {
          invalidCount += 1;
          continue;
        }
        const num = parseFiniteNumber(v);
        if (num === null || num < 0) {
          invalidCount += 1;
          warnings.push(`${contextLabel}.stdDev['${cleanKey}'] tidak valid dan dilewati.`);
        } else {
          parsedStd[cleanKey] = num;
        }
      }
      if (Object.keys(parsedStd).length > 0 || (entries.length === 0 && invalidCount === 0)) {
        hasStdDev = true;
        stdDev = parsedStd;
      }
    }
  }

  let hasPhytateP = false;
  let phytateP: number | null = null;
  if (Object.prototype.hasOwnProperty.call(raw, "phytateP")) {
    if (raw.phytateP === null || raw.phytateP === undefined) {
      hasPhytateP = true;
      phytateP = null;
    } else {
      const parsed = parseFiniteNumber(raw.phytateP);
      if (parsed !== null && parsed >= 0 && parsed <= 100) {
        hasPhytateP = true;
        phytateP = parsed;
      } else {
        warnings.push(`${contextLabel}.phytateP tidak valid dan dilewati.`);
      }
    }
  }

  let hasZeroInclusionRule = false;
  let zeroInclusionRule: ZeroInclusionRule | null = null;
  if (Object.prototype.hasOwnProperty.call(raw, "zeroInclusionRule")) {
    if (raw.zeroInclusionRule === null || raw.zeroInclusionRule === undefined) {
      hasZeroInclusionRule = true;
      zeroInclusionRule = null;
    } else {
      const ruleErrors: string[] = [];
      const parsedRule = parseZeroInclusion(
        raw.zeroInclusionRule,
        `${contextLabel}.zeroInclusionRule`,
        ruleErrors,
      );
      if (ruleErrors.length > 0) {
        warnings.push(ruleErrors[0]!);
      } else if (parsedRule) {
        hasZeroInclusionRule = true;
        zeroInclusionRule = parsedRule;
      }
    }
  }

  const sanitized: SessionIngredientOverride = {
    ...(isActive !== undefined ? { isActive } : {}),
    ...(pricePerKg !== undefined ? { pricePerKg } : {}),
    ...(hasPriceOverride ? { priceOverride } : {}),
    ...(dryMatter !== undefined ? { dryMatter } : {}),
    ...(inclusion !== undefined ? { inclusion } : {}),
    ...(nutrients !== undefined ? { nutrients } : {}),
    ...(hasStdDev ? { stdDev } : {}),
    ...(hasPhytateP ? { phytateP } : {}),
    ...(hasZeroInclusionRule ? { zeroInclusionRule } : {}),
  };

  return Object.keys(sanitized).length > 0 ? sanitized : null;
}

export function validateSessionIngredientOverrides(raw: unknown):
  | {
      readonly ok: true;
      readonly data: Readonly<Record<string, SessionIngredientOverride>>;
      readonly warnings: readonly string[];
    }
  | { readonly ok: false; readonly warnings: readonly string[] } {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      warnings: ["Override bahan sesi tersimpan rusak dan diabaikan."],
    };
  }

  const warnings: string[] = [];
  const overrides: Record<string, SessionIngredientOverride> = {};
  const entries = Object.entries(raw);
  const maxEntries = Math.min(entries.length, 2000);

  for (let i = 0; i < maxEntries; i += 1) {
    const [rawId, rawEntry] = entries[i]!;
    const cleanId = sanitizeText(rawId, { maxLength: 100 });
    if (!cleanId || FORBIDDEN_KEYS.has(cleanId)) {
      warnings.push("ID override bahan sesi tidak valid dan dilewati.");
      continue;
    }
    const sanitized = sanitizeSessionIngredientOverrideEntry(
      rawEntry,
      `Override Sesi (${cleanId})`,
      warnings,
    );
    if (sanitized !== null) {
      overrides[cleanId] = sanitized;
    }
  }

  return { ok: true, data: overrides, warnings };
}

export function validateSessionBasisConversionSnapshot(
  raw: unknown,
): ValidationResult<SessionBasisConversionSnapshot> {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: ["Snapshot konversi basis sesi harus berupa objek."] };
  }

  const reqCheck = validateRequirement(raw.baseReq, "Target Dasar Konversi Basis");
  if (!reqCheck.ok) {
    return { ok: false, errors: reqCheck.errors };
  }

  const refDmPct = parseFiniteNumber(raw.refDmPct);
  if (refDmPct === null || refDmPct <= 0 || refDmPct > 100) {
    return { ok: false, errors: ["refDmPct konversi basis harus > 0 dan <= 100."] };
  }

  let prevInclusionById: Record<string, Bounds | null> | undefined;
  if (raw.prevInclusionById !== undefined) {
    if (!isPlainObject(raw.prevInclusionById)) {
      return { ok: false, errors: ["prevInclusionById harus berupa objek."] };
    }
    prevInclusionById = {};
    for (const [rawId, rawBounds] of Object.entries(raw.prevInclusionById)) {
      const cleanId = sanitizeText(rawId, { maxLength: 100 });
      if (!cleanId || FORBIDDEN_KEYS.has(cleanId)) continue;
      if (rawBounds === null || rawBounds === undefined) {
        prevInclusionById[cleanId] = null;
      } else {
        const boundErrors: string[] = [];
        const parsed = parseOptionalBounds(
          rawBounds,
          `prevInclusionById['${cleanId}']`,
          boundErrors,
        );
        if (boundErrors.length === 0 && parsed) {
          prevInclusionById[cleanId] = parsed;
        }
      }
    }
  }

  return {
    ok: true,
    data: {
      baseReq: reqCheck.data,
      refDmPct,
      ...(prevInclusionById !== undefined && Object.keys(prevInclusionById).length > 0
        ? { prevInclusionById }
        : {}),
    },
  };
}
