import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_CONFIG,
  DEFAULT_PREFERENCES,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  MOCK_SAVED_RECIPES,
  evaluateMockFormulation,
} from "../data/mock-state";
import { pickLang } from "../i18n";
import {
  prewarmSolver,
  recommendVerifiedIngredients,
  solveFormulation,
  type IngredientSuggestion,
} from "../solver";
import { isCustomIngredient } from "../storage/catalogSync";
import {
  clearAllUserData as clearAllUserDataDb,
  estimateSnapshotBytes,
  hydrateOrSeedDatabase,
  resetAllSampleData as resetAllSampleDataDb,
  saveActiveSessionToDb,
  saveIngredientsToDb,
  savePreferencesToDb,
  saveRecipesToDb,
  saveRequirementsToDb,
  type SessionBasisConversionSnapshot,
  type SessionIngredientOverride,
  type StorageStats,
} from "../storage/db";
import { parseFeedJson } from "../storage/recipeTransfer";
import type {
  AppLanguage,
  Basis,
  Bounds,
  ConstraintTier,
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Nutrient,
  NutrientConstraint,
  NutrientUnit,
  OptimizationMode,
  Recipe,
  Requirement,
  TableViewTier,
  TargetInputMode,
  ThemeMode,
  UserPreferences,
} from "../types";
import { convertNutrientValue, convertRequirementToBasis } from "../utils/basis";
import { resolveNutrientValue } from "../utils/equations";
import { notifySessionReset } from "../utils/session-reset-bus";
import { isPoultrySpecies, isRuminantSpecies } from "../utils/species";
import type { ValidationResult } from "../utils/validators";

export type AppRoute =
  "formulation" | "ingredients" | "requirements" | "recipes" | "advanced" | "settings";

export interface ConstraintPatch {
  readonly min?: number | null;
  readonly max?: number | null;
  readonly idealTarget?: number | null;
  readonly enabled?: boolean;
  readonly tier?: ConstraintTier;
  readonly requirementStdDev?: number | null;
  readonly targetProbability?: number | null;
  readonly useCantelli?: boolean;
}

const KEARL_HARTADI_STARTER_IDS = new Set([
  "hartadi-rumput-gajah",
  "hartadi-jerami-padi",
  "hartadi-lamtoro",
  "hartadi-bungkil-kelapa",
  "hartadi-pollard",
  "hartadi-onggok-kering",
  "hartadi-molases",
  "hartadi-bis-ekspeller",
]);

const RUMINANT_CONCENTRATE_STARTER_IDS = new Set([
  "hartadi-jagung-kuning-bk",
  "rice-bran",
  "hartadi-pollard",
  "hartadi-onggok-kering",
  "hartadi-molases",
  "hartadi-bungkil-kelapa",
  "hartadi-bis-ekspeller",
  "sbm-44",
  "limestone",
  "dcp-mineral",
]);

const POULTRY_STARTER_IDS = new Set([
  "corn-ground",
  "sbm-44",
  "rice-bran",
  "fish-meal-local",
  "cpo-oil",
  "limestone",
  "dcp-mineral",
  "dl-methionine",
  "premix-vitmin",
]);

const SESSION_VALUE_OVERRIDE_KEYS = [
  "pricePerKg",
  "priceOverride",
  "dryMatter",
  "inclusion",
  "nutrients",
  "stdDev",
  "phytateP",
  "zeroInclusionRule",
] as const;

function applySessionOverride(
  base: Ingredient,
  override: SessionIngredientOverride | undefined,
): Ingredient {
  if (!override) return base;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, val] of Object.entries(override)) {
    if (key === "inclusion") {
      if (val !== undefined) {
        merged.inclusion = { ...(base.inclusion ?? {}), ...(val as Bounds) };
      }
      continue;
    }
    if (key === "nutrients") {
      if (val !== undefined) {
        merged.nutrients = {
          ...base.nutrients,
          ...(val as Readonly<Record<string, number | null>>),
        };
      }
      continue;
    }
    if (
      key === "stdDev" ||
      key === "priceOverride" ||
      key === "phytateP" ||
      key === "zeroInclusionRule"
    ) {
      if (val === null || val === undefined) {
        delete merged[key];
      } else {
        merged[key] = val;
      }
      continue;
    }
    if (val !== undefined) {
      merged[key] = val;
    }
  }
  return merged as unknown as Ingredient;
}

const SESSION_OVERRIDE_CACHE = new WeakMap<
  Ingredient,
  WeakMap<SessionIngredientOverride, Ingredient>
>();

function applySessionOverrideCached(
  base: Ingredient,
  override: SessionIngredientOverride | undefined,
): Ingredient {
  if (!override) return base;
  let byOverride = SESSION_OVERRIDE_CACHE.get(base);
  const cached = byOverride?.get(override);
  if (cached) return cached;
  const merged = applySessionOverride(base, override);
  if (!byOverride) {
    byOverride = new WeakMap<SessionIngredientOverride, Ingredient>();
    SESSION_OVERRIDE_CACHE.set(base, byOverride);
  }
  byOverride.set(override, merged);
  return merged;
}

function mergeSessionOverridePatch(
  base: Ingredient | undefined,
  prevOverride: SessionIngredientOverride | undefined,
  patch: Partial<Ingredient>,
): SessionIngredientOverride | undefined {
  if ("id" in patch && base) {
    return diffIngredientAgainstBase(base, patch as Ingredient);
  }

  const next: Record<string, unknown> = { ...(prevOverride ?? {}) };

  if (patch.isActive !== undefined) {
    next.isActive = patch.isActive;
  }
  if (patch.pricePerKg !== undefined) {
    next.pricePerKg = patch.pricePerKg;
  }
  if (patch.dryMatter !== undefined) {
    next.dryMatter = patch.dryMatter;
  }
  if (patch.inclusion !== undefined) {
    const prevInc = prevOverride?.inclusion ?? base?.inclusion;
    next.inclusion = { ...(prevInc ?? {}), ...patch.inclusion };
  }
  if (patch.nutrients !== undefined) {
    const prevNut = prevOverride?.nutrients ?? {};
    next.nutrients = {
      ...prevNut,
      ...patch.nutrients,
    };
  }

  if (Object.prototype.hasOwnProperty.call(patch, "priceOverride")) {
    if (patch.priceOverride === undefined) {
      if (base && base.priceOverride !== undefined) {
        next.priceOverride = null;
      } else {
        delete next.priceOverride;
      }
    } else {
      next.priceOverride = patch.priceOverride;
    }
  }

  if (Object.prototype.hasOwnProperty.call(patch, "phytateP")) {
    if (patch.phytateP === undefined) {
      if (base && base.phytateP !== undefined) {
        next.phytateP = null;
      } else {
        delete next.phytateP;
      }
    } else {
      next.phytateP = patch.phytateP;
    }
  } else if ("id" in patch) {
    delete next.phytateP;
  }

  if (Object.prototype.hasOwnProperty.call(patch, "stdDev")) {
    if (patch.stdDev === undefined) {
      if (base && base.stdDev !== undefined) {
        next.stdDev = null;
      } else {
        delete next.stdDev;
      }
    } else {
      next.stdDev = patch.stdDev;
    }
  }

  if (Object.prototype.hasOwnProperty.call(patch, "zeroInclusionRule")) {
    if (patch.zeroInclusionRule === undefined) {
      if (base && base.zeroInclusionRule !== undefined) {
        next.zeroInclusionRule = null;
      } else {
        delete next.zeroInclusionRule;
      }
    } else {
      next.zeroInclusionRule = patch.zeroInclusionRule;
    }
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

function stripSessionValueOverrides(
  override: SessionIngredientOverride | undefined,
): SessionIngredientOverride | undefined {
  if (!override) return undefined;
  if (override.isActive !== undefined) {
    return { isActive: override.isActive };
  }
  return undefined;
}

function isIngredientSessionValueModified(base: Ingredient, effective: Ingredient): boolean {
  if (base === effective) return false;
  if (effective.pricePerKg !== base.pricePerKg) return true;
  if ("priceOverride" in effective !== "priceOverride" in base) return true;
  if (effective.priceOverride !== base.priceOverride) return true;
  if (effective.dryMatter !== base.dryMatter) return true;
  if (effective.phytateP !== base.phytateP) return true;

  if ((effective.inclusion?.min ?? 0) !== (base.inclusion?.min ?? 0)) return true;
  if ((effective.inclusion?.max ?? 100) !== (base.inclusion?.max ?? 100)) return true;

  if (
    Boolean(effective.zeroInclusionRule?.enforceNonZero) !==
      Boolean(base.zeroInclusionRule?.enforceNonZero) ||
    (effective.zeroInclusionRule?.minIfSelected ?? undefined) !==
      (base.zeroInclusionRule?.minIfSelected ?? undefined)
  ) {
    return true;
  }

  const nutrientKeys = new Set([
    ...Object.keys(base.nutrients),
    ...Object.keys(effective.nutrients),
  ]);
  for (const key of nutrientKeys) {
    if ((effective.nutrients[key] ?? null) !== (base.nutrients[key] ?? null)) {
      return true;
    }
  }

  const baseStd = base.stdDev ?? {};
  const effStd = effective.stdDev ?? {};
  const stdKeys = new Set([...Object.keys(baseStd), ...Object.keys(effStd)]);
  for (const key of stdKeys) {
    if ((effStd[key] ?? undefined) !== (baseStd[key] ?? undefined)) {
      return true;
    }
  }

  return false;
}

function diffIngredientAgainstBase(
  base: Ingredient,
  nextIng: Ingredient,
): SessionIngredientOverride | undefined {
  const diff: Record<string, unknown> = {};

  if ((nextIng.isActive ?? true) !== (base.isActive ?? true)) {
    diff.isActive = nextIng.isActive ?? true;
  }
  if (nextIng.pricePerKg !== base.pricePerKg) {
    diff.pricePerKg = nextIng.pricePerKg;
  }
  if ("priceOverride" in nextIng || "priceOverride" in base) {
    if (nextIng.priceOverride !== base.priceOverride) {
      diff.priceOverride = nextIng.priceOverride ?? null;
    }
  }
  if (nextIng.dryMatter !== base.dryMatter) {
    diff.dryMatter = nextIng.dryMatter;
  }
  if (nextIng.phytateP !== base.phytateP) {
    diff.phytateP = nextIng.phytateP ?? null;
  }
  if (
    (nextIng.inclusion?.min ?? 0) !== (base.inclusion?.min ?? 0) ||
    (nextIng.inclusion?.max ?? 100) !== (base.inclusion?.max ?? 100)
  ) {
    diff.inclusion = {
      min: nextIng.inclusion?.min ?? 0,
      max: nextIng.inclusion?.max ?? 100,
    };
  }
  if (
    Boolean(nextIng.zeroInclusionRule?.enforceNonZero) !==
      Boolean(base.zeroInclusionRule?.enforceNonZero) ||
    (nextIng.zeroInclusionRule?.minIfSelected ?? undefined) !==
      (base.zeroInclusionRule?.minIfSelected ?? undefined)
  ) {
    diff.zeroInclusionRule = nextIng.zeroInclusionRule ?? null;
  }

  const changedNutrients: Record<string, number | null> = {};
  const nutKeys = new Set([...Object.keys(base.nutrients), ...Object.keys(nextIng.nutrients)]);
  for (const key of nutKeys) {
    const nextVal = nextIng.nutrients[key] ?? null;
    const baseVal = base.nutrients[key] ?? null;
    if (nextVal !== baseVal) {
      changedNutrients[key] = nextVal;
    }
  }
  if (Object.keys(changedNutrients).length > 0) {
    diff.nutrients = changedNutrients;
  }

  const baseStd = base.stdDev ?? {};
  const nextStd = nextIng.stdDev ?? {};
  const stdKeys = new Set([...Object.keys(baseStd), ...Object.keys(nextStd)]);
  let stdChanged = false;
  for (const key of stdKeys) {
    if ((nextStd[key] ?? undefined) !== (baseStd[key] ?? undefined)) {
      stdChanged = true;
      break;
    }
  }
  if (stdChanged) {
    diff.stdDev = nextIng.stdDev ?? null;
  }

  return Object.keys(diff).length > 0 ? diff : undefined;
}

function hasSuitableRuminantDmPool(pool: readonly Ingredient[]): boolean {
  return pool.some(
    (i) =>
      i.isActive !== false &&
      (i.category === "forage" || (i.nutrients.tdn ?? 0) > 0) &&
      i.basis === "dry_matter",
  );
}

function hasSuitablePoultryPool(pool: readonly Ingredient[]): boolean {
  return pool.some((i) => i.isActive !== false && (i.nutrients.me_poultry ?? 0) > 0);
}

function needsLegacyActivePoolSelfHeal(pool: readonly Ingredient[], target: Requirement): boolean {
  if (target.id.startsWith("sni-3148") || target.id.startsWith("sni-8819")) {
    const hasForage = pool.some((i) => i.isActive !== false && i.category === "forage");
    const hasDmConcentrate = pool.some(
      (i) =>
        i.isActive !== false &&
        RUMINANT_CONCENTRATE_STARTER_IDS.has(i.id) &&
        i.basis === "dry_matter",
    );
    return hasForage || !hasDmConcentrate;
  }
  if (
    target.id.startsWith("kearl") ||
    target.id.startsWith("nrc88-") ||
    (target.id.startsWith("dynamic-") && isRuminantSpecies(target.species))
  ) {
    return !hasSuitableRuminantDmPool(pool);
  }
  if (target.species.startsWith("cattle")) {
    return !pool.some((i) => i.isActive !== false && i.category === "forage");
  }
  if (isPoultrySpecies(target.species)) {
    return !hasSuitablePoultryPool(pool);
  }
  return false;
}

function buildStarterIsActiveOverrides(
  catalog: readonly Ingredient[],
  target: Requirement,
  mode: "preset" | "dynamic",
): Readonly<Record<string, SessionIngredientOverride>> {
  const next: Record<string, SessionIngredientOverride> = {};
  if (mode === "preset") {
    if (target.id.startsWith("sni-3148") || target.id.startsWith("sni-8819")) {
      for (const ing of catalog) {
        const desired = RUMINANT_CONCENTRATE_STARTER_IDS.has(ing.id);
        if ((ing.isActive !== false) !== desired) {
          next[ing.id] = { isActive: desired };
        }
      }
    } else if (target.id.startsWith("kearl") || target.id.startsWith("nrc88-")) {
      for (const ing of catalog) {
        const desired = KEARL_HARTADI_STARTER_IDS.has(ing.id);
        if ((ing.isActive !== false) !== desired) {
          next[ing.id] = { isActive: desired };
        }
      }
    } else if (target.species.startsWith("cattle")) {
      const napier = catalog.find((ing) => ing.id === "napier-grass");
      if (napier && napier.isActive === false) {
        next["napier-grass"] = { isActive: true };
      }
    } else if (isPoultrySpecies(target.species)) {
      const hasPoultryEnergy = catalog.some(
        (i) => i.isActive !== false && (i.nutrients.me_poultry ?? 0) > 0,
      );
      if (!hasPoultryEnergy) {
        for (const ing of catalog) {
          const desired = POULTRY_STARTER_IDS.has(ing.id);
          if ((ing.isActive !== false) !== desired) {
            next[ing.id] = { isActive: desired };
          }
        }
      }
    }
    return next;
  }

  if (isRuminantSpecies(target.species)) {
    const hasRuminantForage = catalog.some(
      (i) =>
        i.isActive !== false &&
        (i.category === "forage" || (i.nutrients.tdn ?? 0) > 0) &&
        i.basis === "dry_matter",
    );
    if (!hasRuminantForage) {
      for (const ing of catalog) {
        const desired = KEARL_HARTADI_STARTER_IDS.has(ing.id);
        if ((ing.isActive !== false) !== desired) {
          next[ing.id] = { isActive: desired };
        }
      }
    }
  } else if (isPoultrySpecies(target.species)) {
    const hasPoultryEnergy = catalog.some(
      (i) => i.isActive !== false && (i.nutrients.me_poultry ?? 0) > 0,
    );
    if (!hasPoultryEnergy) {
      for (const ing of catalog) {
        const desired = POULTRY_STARTER_IDS.has(ing.id);
        if ((ing.isActive !== false) !== desired) {
          next[ing.id] = { isActive: desired };
        }
      }
    }
  }
  return next;
}

export interface PrototypeStore {
  readonly route: AppRoute;
  readonly setRoute: (route: AppRoute) => void;
  readonly ingredients: readonly Ingredient[];
  readonly databaseIngredients: readonly Ingredient[];
  readonly sessionModifiedIngredientIds: ReadonlySet<string>;
  readonly requirements: readonly Requirement[];
  readonly allNutrients: readonly Nutrient[];
  readonly activeRequirement: Requirement;
  readonly hasActiveRequirementOverride: boolean;
  readonly config: FormulationConfig;
  readonly result: ReturnType<typeof evaluateMockFormulation>;
  readonly verifiedSuggestions?: readonly IngredientSuggestion[] | null;
  readonly isSolving: boolean;
  readonly recalculate: () => void;
  readonly isHydrated: boolean;
  readonly storageMode: "indexeddb" | "memory";
  readonly storageStats: StorageStats;
  readonly storageWarnings: readonly string[];
  readonly recipes: readonly Recipe[];
  readonly preferences: UserPreferences;
  readonly demoScenario: "auto" | "optimal" | "near_feasible" | "infeasible";
  readonly setDemoScenario: (scenario: "auto" | "optimal" | "near_feasible" | "infeasible") => void;
  readonly selectPreset: (requirementId: string) => void;
  readonly applyDynamicRequirement: (requirement: Requirement) => void;
  readonly updateIngredient: (id: string, patch: Partial<Ingredient>) => void;
  readonly batchUpdateSessionIngredients: (nextIngredients: readonly Ingredient[]) => void;
  readonly resetIngredientSessionEdit: (id: string) => void;
  readonly resetAllSessionIngredientEdits: () => void;
  readonly toggleIngredientActive: (id: string, active: boolean) => void;
  readonly saveDatabaseIngredientEdit: (
    ingredient: Ingredient,
    originalIngredient?: Ingredient | null,
  ) => void;
  readonly importIngredients: (nextIngredients: readonly Ingredient[]) => void;
  readonly addIngredient: (ingredient: Ingredient) => void;
  readonly deleteIngredient?: (id: string) => void;
  readonly resetPriceOverride: (id: string) => void;
  readonly updateConstraint: (nutrientId: string, patch: ConstraintPatch) => void;
  readonly addCustomNutrient: (input: {
    readonly name: string;
    readonly unit: NutrientUnit;
    readonly defaultBasis?: Basis;
    readonly min?: number;
    readonly max?: number;
  }) => { readonly ok: boolean; readonly error?: string };
  readonly removeCustomNutrient: (nutrientId: string) => void;
  readonly updateCustomNutrientBasis: (nutrientId: string, defaultBasis: Basis) => void;
  readonly addRequirement: (requirement: Requirement) => void;
  readonly setActiveBasis: (basis: Basis) => void;
  readonly setOptimizationMode: (mode: OptimizationMode) => void;
  readonly setTargetInputMode: (mode: TargetInputMode) => void;
  readonly setBatchSizeKg: (kg: number) => void;
  readonly toggleAdvanceNutrients: (enabled: boolean) => void;
  readonly toggleShowNdf: (enabled: boolean) => void;
  readonly toggleShowBetn: (enabled: boolean) => void;
  readonly setDecimalPlaces: (decimalPlaces: 0 | 1 | 2) => void;
  readonly setTableViewTier: (tier: TableViewTier) => void;
  readonly toggleDigestibleBasis: (enabled: boolean) => void;
  readonly toggleElasticFallback: (enabled: boolean) => void;
  readonly updatePrecisionConfig: (patch: {
    readonly fractionalObjective?: FormulationConfig["fractionalObjective"] | null;
    readonly enableStochasticSlp?: boolean;
    readonly stochasticMaxIter?: number;
    readonly stochasticDamping?: number;
    readonly stochasticTolerance?: number;
    readonly enzymes?: FormulationConfig["enzymes"] | null;
    readonly enzymeSubAdditiveCap?: number | null;
    readonly rubberBandStrength?: FormulationConfig["rubberBandStrength"];
  }) => void;
  readonly setGlobalZeroInclusion: (enforceNonZero: boolean, minIfSelected?: number) => void;
  readonly setManualLock: (ingredientId: string, pct: number | null) => void;
  readonly clearManualLocks: () => void;
  readonly saveCurrentRecipe: (name: string, notes?: string) => void;
  readonly loadRecipe: (recipeId: string) => void;
  readonly importFeedJson: (
    rawText: string,
  ) => ValidationResult<{ readonly recipe: Recipe; readonly wasIdRenamed: boolean }>;
  readonly deleteRecipe: (recipeId: string) => void;
  readonly exportAllBackupJson: () => string;
  readonly setLanguage: (language: AppLanguage) => void;
  readonly setTheme: (theme: ThemeMode) => void;
  readonly updatePreferences: (patch: Partial<UserPreferences>) => void;
  readonly resetAllMock: () => void;
  readonly resetAllSampleData: () => Promise<void>;
  readonly clearAllUserData: () => Promise<void>;
}

export function usePrototypeStore(): PrototypeStore {
  const [route, setRoute] = useState<AppRoute>("formulation");
  const [databaseIngredients, setDatabaseIngredients] =
    useState<readonly Ingredient[]>(MOCK_INGREDIENTS);
  const [sessionIngredientOverrides, setSessionIngredientOverrides] = useState<
    Readonly<Record<string, SessionIngredientOverride>>
  >({});
  const [sessionExtraIngredients, setSessionExtraIngredients] = useState<readonly Ingredient[]>([]);
  const [requirements, setRequirements] = useState<readonly Requirement[]>(MOCK_REQUIREMENTS);
  const [activeReqId, setActiveReqId] = useState<string>(MOCK_REQUIREMENTS[0]!.id);
  const [activeRequirementOverride, setActiveRequirementOverride] = useState<Requirement | null>(
    null,
  );
  const [config, setConfig] = useState<FormulationConfig>(DEFAULT_CONFIG);
  const [recipes, setRecipes] = useState<readonly Recipe[]>(MOCK_SAVED_RECIPES);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [demoScenario, setDemoScenario] = useState<
    "auto" | "optimal" | "near_feasible" | "infeasible"
  >("auto");

  const [isHydrated, setIsHydrated] = useState(false);
  const [storageMode, setStorageMode] = useState<"indexeddb" | "memory">("memory");
  const [storageWarnings, setStorageWarnings] = useState<readonly string[]>([]);
  const [sessionDirty, setSessionDirty] = useState(false);
  const hasExplicitSimpleModeRef = useRef(false);
  const hasCustomSessionBatchRef = useRef(false);
  const [basisConversionSnapshot, setBasisConversionSnapshot] =
    useState<SessionBasisConversionSnapshot | null>(null);
  const basisConversionRef = useRef<SessionBasisConversionSnapshot | null>(null);
  const updateBasisConversion = useCallback((next: SessionBasisConversionSnapshot | null) => {
    basisConversionRef.current = next;
    setBasisConversionSnapshot(next);
  }, []);
  const latestCompositionRef = useRef<{
    readonly composition: FormulationResult["composition"];
    readonly basis: Basis;
    readonly requirementId: string;
  }>({
    composition: [],
    basis: DEFAULT_CONFIG.activeBasis,
    requirementId: MOCK_REQUIREMENTS[0]!.id,
  });

  const ingredients = useMemo<readonly Ingredient[]>(() => {
    const mergedBase = databaseIngredients.map((base) =>
      applySessionOverrideCached(base, sessionIngredientOverrides[base.id]),
    );
    if (sessionExtraIngredients.length === 0) return mergedBase;
    const dbIds = new Set(databaseIngredients.map((item) => item.id));
    const extras = sessionExtraIngredients
      .filter((extra) => !dbIds.has(extra.id))
      .map((extra) => applySessionOverrideCached(extra, sessionIngredientOverrides[extra.id]));
    return [...mergedBase, ...extras];
  }, [databaseIngredients, sessionIngredientOverrides, sessionExtraIngredients]);

  const sessionModifiedIngredientIds = useMemo<ReadonlySet<string>>(() => {
    const modified = new Set<string>();
    if (Object.keys(sessionIngredientOverrides).length === 0) return modified;
    const dbById = new Map(databaseIngredients.map((item) => [item.id, item]));
    for (const [id, override] of Object.entries(sessionIngredientOverrides)) {
      const hasAnyValueKey = SESSION_VALUE_OVERRIDE_KEYS.some((k) => k in override);
      if (!hasAnyValueKey) continue;
      const base = dbById.get(id);
      if (!base) {
        modified.add(id);
        continue;
      }
      const effective = applySessionOverride(base, override);
      if (isIngredientSessionValueModified(base, effective)) {
        modified.add(id);
      }
    }
    return modified;
  }, [databaseIngredients, sessionIngredientOverrides]);

  const lastPersistedIngredientsRef = useRef<readonly Ingredient[] | null>(null);
  const lastPersistedRequirementsRef = useRef<readonly Requirement[] | null>(null);
  const lastPersistedRecipesRef = useRef<readonly Recipe[] | null>(null);
  const lastPersistedPreferencesRef = useRef<UserPreferences | null>(null);
  const skipNextSessionPersistRef = useRef(false);

  // Hidrasi asinkron awal dari IndexedDB (graceful fallback bila IDB tidak tersedia)
  useEffect(() => {
    let active = true;
    void hydrateOrSeedDatabase().then((snapshot) => {
      if (!active) return;
      const hydratedActiveReq =
        snapshot.activeSession.activeRequirementOverride ??
        snapshot.requirements.find((r) => r.id === snapshot.activeSession.activeRequirementId) ??
        snapshot.requirements[0]!;

      let restoredOverrides: Readonly<Record<string, SessionIngredientOverride>>;
      let didHealOverrides = false;
      if (snapshot.activeSession.sessionIngredientOverrides !== undefined) {
        restoredOverrides = snapshot.activeSession.sessionIngredientOverrides;
      } else if (needsLegacyActivePoolSelfHeal(snapshot.ingredients, hydratedActiveReq)) {
        // Migrasi mandiri sesi v1.2.1/v1.3.0 yang belum menyimpan sessionIngredientOverrides
        restoredOverrides = buildStarterIsActiveOverrides(
          snapshot.ingredients,
          hydratedActiveReq,
          hydratedActiveReq.id.startsWith("dynamic-") ? "dynamic" : "preset",
        );
        didHealOverrides = true;
      } else {
        restoredOverrides = {};
      }

      const restoredBasisSnapshot =
        snapshot.activeSession.basisConversionSnapshot &&
        snapshot.activeSession.basisConversionSnapshot.baseReq.basis !== hydratedActiveReq.basis
          ? snapshot.activeSession.basisConversionSnapshot
          : null;

      lastPersistedIngredientsRef.current = snapshot.ingredients;
      lastPersistedRequirementsRef.current = snapshot.requirements;
      lastPersistedRecipesRef.current = snapshot.savedRecipes;
      lastPersistedPreferencesRef.current = snapshot.preferences;
      skipNextSessionPersistRef.current = !didHealOverrides;

      basisConversionRef.current = restoredBasisSnapshot;
      setBasisConversionSnapshot(restoredBasisSnapshot);
      setDatabaseIngredients(snapshot.ingredients);
      setSessionIngredientOverrides(restoredOverrides);
      setSessionExtraIngredients(snapshot.activeSession.sessionExtraIngredients ?? []);
      setRequirements(snapshot.requirements);
      setRecipes(snapshot.savedRecipes);
      setActiveReqId(snapshot.activeSession.activeRequirementId);
      setActiveRequirementOverride(snapshot.activeSession.activeRequirementOverride ?? null);
      setConfig(snapshot.activeSession.config);
      setPreferences(snapshot.preferences);
      setStorageMode(snapshot.storageMode);
      setStorageWarnings(snapshot.warnings);
      setIsHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Persistensi katalog permanen ke IndexedDB hanya sesudah hidrasi awal selesai (terisolasi dari edit sesi formulasi)
  useEffect(() => {
    if (!isHydrated || storageMode !== "indexeddb") return;
    if (lastPersistedIngredientsRef.current === databaseIngredients) return;
    const timer = setTimeout(() => {
      lastPersistedIngredientsRef.current = databaseIngredients;
      void saveIngredientsToDb(databaseIngredients);
    }, 200);
    return () => clearTimeout(timer);
  }, [isHydrated, storageMode, databaseIngredients]);

  useEffect(() => {
    if (!isHydrated || storageMode !== "indexeddb") return;
    if (lastPersistedRequirementsRef.current === requirements) return;
    const timer = setTimeout(() => {
      lastPersistedRequirementsRef.current = requirements;
      void saveRequirementsToDb(requirements);
    }, 200);
    return () => clearTimeout(timer);
  }, [isHydrated, storageMode, requirements]);

  useEffect(() => {
    if (!isHydrated || storageMode !== "indexeddb") return;
    if (lastPersistedRecipesRef.current === recipes) return;
    const timer = setTimeout(() => {
      lastPersistedRecipesRef.current = recipes;
      void saveRecipesToDb(recipes);
    }, 200);
    return () => clearTimeout(timer);
  }, [isHydrated, storageMode, recipes]);

  useEffect(() => {
    if (!isHydrated || storageMode !== "indexeddb") return;
    if (skipNextSessionPersistRef.current) {
      skipNextSessionPersistRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void saveActiveSessionToDb({
        id: "current",
        activeRequirementId: activeReqId,
        config,
        sessionIngredientOverrides,
        sessionExtraIngredients,
        updatedAt: new Date().toISOString(),
        ...(activeRequirementOverride ? { activeRequirementOverride } : {}),
        ...(basisConversionSnapshot ? { basisConversionSnapshot } : {}),
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [
    isHydrated,
    storageMode,
    activeReqId,
    activeRequirementOverride,
    config,
    sessionIngredientOverrides,
    sessionExtraIngredients,
    basisConversionSnapshot,
  ]);

  useEffect(() => {
    if (!isHydrated || storageMode !== "indexeddb") return;
    if (lastPersistedPreferencesRef.current === preferences) return;
    const timer = setTimeout(() => {
      lastPersistedPreferencesRef.current = preferences;
      void savePreferencesToDb(preferences);
    }, 200);
    return () => clearTimeout(timer);
  }, [isHydrated, storageMode, preferences]);

  const activeRequirement = useMemo(
    () =>
      activeRequirementOverride ??
      requirements.find((r) => r.id === activeReqId) ??
      requirements[0]!,
    [activeRequirementOverride, requirements, activeReqId],
  );

  const storageStats = useMemo<StorageStats>(
    () => ({
      storageMode,
      ingredientCount: databaseIngredients.length,
      requirementCount: requirements.length,
      recipeCount: recipes.length,
      estimatedBytes: estimateSnapshotBytes({
        ingredients: databaseIngredients,
        requirements,
        savedRecipes: recipes,
        preferences,
      }),
    }),
    [storageMode, databaseIngredients, requirements, recipes, preferences],
  );

  const selectPreset = useCallback(
    (requirementId: string) => {
      const target = requirements.find((r) => r.id === requirementId);
      if (!target) return;
      updateBasisConversion(null);
      latestCompositionRef.current = {
        composition: [],
        basis: target.basis,
        requirementId: target.id,
      };
      const nextOverrides = buildStarterIsActiveOverrides(databaseIngredients, target, "preset");
      const nextActivePool = databaseIngredients
        .map((base) => applySessionOverride(base, nextOverrides[base.id]))
        .filter((ing) => ing.isActive !== false);
      setActiveRequirementOverride(null);
      setActiveReqId(target.id);
      hasCustomSessionBatchRef.current = false;
      setConfig((prev) => {
        let keepFractional = true;
        if (prev.fractionalObjective) {
          const fracId = prev.fractionalObjective.nutrientId;
          keepFractional = nextActivePool.some(
            (ing) => (resolveNutrientValue(ing, fracId) ?? 0) > 1e-9,
          );
        }
        const { fractionalObjective: _droppedFrac, ...restPrev } = prev;
        void _droppedFrac;
        return {
          ...(keepFractional ? prev : restPrev),
          activeBasis: target.basis,
          batchSizeKg: Math.max(1, preferences.defaultBatchKg),
          manualLocks: {},
        };
      });
      setSessionDirty(false);
      setSessionExtraIngredients([]);
      setSessionIngredientOverrides(nextOverrides);
      notifySessionReset();
    },
    [requirements, databaseIngredients, preferences.defaultBatchKg, updateBasisConversion],
  );

  const applyDynamicRequirement = useCallback(
    (requirement: Requirement) => {
      const isSameDynamicPreset = activeRequirement.id === requirement.id;
      updateBasisConversion(null);
      setActiveRequirementOverride(requirement);
      setActiveReqId(requirement.id);
      setSessionDirty(true);

      if (isSameDynamicPreset) {
        const hasSuitableActivePool = isRuminantSpecies(requirement.species)
          ? hasSuitableRuminantDmPool(ingredients)
          : isPoultrySpecies(requirement.species)
            ? hasSuitablePoultryPool(ingredients)
            : true;

        if (!hasSuitableActivePool) {
          latestCompositionRef.current = {
            composition: [],
            basis: requirement.basis,
            requirementId: requirement.id,
          };
          const recoveredOverrides = buildStarterIsActiveOverrides(
            databaseIngredients,
            requirement,
            "dynamic",
          );
          const nextActivePool = databaseIngredients
            .map((base) => applySessionOverride(base, recoveredOverrides[base.id]))
            .filter((ing) => ing.isActive !== false);
          setConfig((prev) => {
            let keepFractional = true;
            if (prev.fractionalObjective) {
              const fracId = prev.fractionalObjective.nutrientId;
              keepFractional = nextActivePool.some(
                (ing) => (resolveNutrientValue(ing, fracId) ?? 0) > 1e-9,
              );
            }
            const { fractionalObjective: _droppedFrac, ...restPrev } = prev;
            void _droppedFrac;
            return {
              ...(keepFractional ? prev : restPrev),
              activeBasis: requirement.basis,
              manualLocks: {},
            };
          });
          setSessionExtraIngredients([]);
          setSessionIngredientOverrides(recoveredOverrides);
          return;
        }

        setConfig((prev) => ({
          ...prev,
          activeBasis: requirement.basis,
        }));
        return;
      }

      latestCompositionRef.current = {
        composition: [],
        basis: requirement.basis,
        requirementId: requirement.id,
      };
      const nextOverrides = buildStarterIsActiveOverrides(
        databaseIngredients,
        requirement,
        "dynamic",
      );
      const nextActivePool = databaseIngredients
        .map((base) => applySessionOverride(base, nextOverrides[base.id]))
        .filter((ing) => ing.isActive !== false);

      setConfig((prev) => {
        let keepFractional = true;
        if (prev.fractionalObjective) {
          const fracId = prev.fractionalObjective.nutrientId;
          keepFractional = nextActivePool.some(
            (ing) => (resolveNutrientValue(ing, fracId) ?? 0) > 1e-9,
          );
        }
        const { fractionalObjective: _droppedFrac, ...restPrev } = prev;
        void _droppedFrac;
        return {
          ...(keepFractional ? prev : restPrev),
          activeBasis: requirement.basis,
          manualLocks: {},
        };
      });
      setSessionExtraIngredients([]);
      setSessionIngredientOverrides(nextOverrides);
    },
    [activeRequirement.id, databaseIngredients, ingredients, updateBasisConversion],
  );

  const updateIngredient = useCallback(
    (id: string, patch: Partial<Ingredient>) => {
      if (
        patch.inclusion !== undefined ||
        patch.dryMatter !== undefined ||
        patch.isActive !== undefined
      ) {
        updateBasisConversion(null);
      }
      setSessionDirty(true);
      const base =
        databaseIngredients.find((item) => item.id === id) ??
        sessionExtraIngredients.find((item) => item.id === id);
      setSessionIngredientOverrides((prev) => {
        const merged = mergeSessionOverridePatch(base, prev[id], patch);
        if (!merged) {
          if (!(id in prev)) return prev;
          const copy = { ...prev };
          delete copy[id];
          return copy;
        }
        return { ...prev, [id]: merged };
      });
      if (patch.isActive === false) {
        setConfig((prev) => {
          if (!prev.manualLocks || !(id in prev.manualLocks)) return prev;
          const nextLocks = { ...prev.manualLocks };
          delete nextLocks[id];
          return { ...prev, manualLocks: nextLocks };
        });
      }
    },
    [databaseIngredients, sessionExtraIngredients, updateBasisConversion],
  );

  const batchUpdateSessionIngredients = useCallback(
    (nextIngredients: readonly Ingredient[]) => {
      updateBasisConversion(null);
      setSessionDirty(true);
      const dbById = new Map(databaseIngredients.map((item) => [item.id, item]));
      const extraById = new Map(sessionExtraIngredients.map((item) => [item.id, item]));
      setSessionIngredientOverrides((prev) => {
        const nextOverrides: Record<string, SessionIngredientOverride> = { ...prev };
        for (const nextIng of nextIngredients) {
          const base = dbById.get(nextIng.id) ?? extraById.get(nextIng.id);
          if (!base) continue;
          const diff = diffIngredientAgainstBase(base, nextIng);
          if (diff) {
            nextOverrides[nextIng.id] = diff;
          } else {
            delete nextOverrides[nextIng.id];
          }
        }
        return nextOverrides;
      });
      const activeIds = new Set(
        nextIngredients.filter((ing) => ing.isActive !== false).map((ing) => ing.id),
      );
      setConfig((prev) => {
        if (!prev.manualLocks) return prev;
        const entries = Object.entries(prev.manualLocks);
        const filtered = entries.filter(([k]) => activeIds.has(k));
        if (filtered.length === entries.length) return prev;
        return { ...prev, manualLocks: Object.fromEntries(filtered) };
      });
    },
    [databaseIngredients, sessionExtraIngredients, updateBasisConversion],
  );

  const resetIngredientSessionEdit = useCallback((id: string) => {
    setSessionIngredientOverrides((prev) => {
      const existing = prev[id];
      if (!existing) return prev;
      const stripped = stripSessionValueOverrides(existing);
      const next = { ...prev };
      if (stripped) {
        next[id] = stripped;
      } else {
        delete next[id];
      }
      return next;
    });
  }, []);

  const resetAllSessionIngredientEdits = useCallback(() => {
    setSessionIngredientOverrides((prev) => {
      const next: Record<string, SessionIngredientOverride> = {};
      for (const [id, existing] of Object.entries(prev)) {
        const stripped = stripSessionValueOverrides(existing);
        if (stripped) {
          next[id] = stripped;
        }
      }
      return next;
    });
  }, []);

  const toggleIngredientActive = useCallback((id: string, active: boolean) => {
    setDatabaseIngredients((prev) =>
      prev.map((ing) => (ing.id === id ? { ...ing, isActive: active } : ing)),
    );
    setSessionIngredientOverrides((prev) => {
      const existing = prev[id];
      if (!existing || existing.isActive === undefined) return prev;
      const { isActive: _removed, ...rest } = existing;
      void _removed;
      const next = { ...prev };
      if (Object.keys(rest).length > 0) {
        next[id] = rest;
      } else {
        delete next[id];
      }
      return next;
    });
    if (!active) {
      setConfig((prev) => {
        if (!prev.manualLocks || !(id in prev.manualLocks)) return prev;
        const nextLocks = { ...prev.manualLocks };
        delete nextLocks[id];
        return { ...prev, manualLocks: nextLocks };
      });
    }
  }, []);

  const saveDatabaseIngredientEdit = useCallback(
    (ingredient: Ingredient, originalIngredient?: Ingredient | null) => {
      const isExistingCustom =
        (originalIngredient !== undefined &&
          originalIngredient !== null &&
          isCustomIngredient(originalIngredient)) ||
        databaseIngredients.some((item) => item.id === ingredient.id && isCustomIngredient(item));

      if (isExistingCustom) {
        setDatabaseIngredients((prev) =>
          prev.map((item) => (item.id === ingredient.id ? ingredient : item)),
        );
        setSessionIngredientOverrides((prev) => {
          const existing = prev[ingredient.id];
          if (!existing) return prev;
          const stripped = stripSessionValueOverrides(existing);
          const next = { ...prev };
          if (stripped) {
            next[ingredient.id] = stripped;
          } else {
            delete next[ingredient.id];
          }
          return next;
        });
      } else {
        setDatabaseIngredients((prev) => [ingredient, ...prev]);
      }
    },
    [databaseIngredients],
  );

  const importIngredients = useCallback(
    (nextIngredients: readonly Ingredient[]) => {
      updateBasisConversion(null);
      setSessionDirty(true);
      setDatabaseIngredients(nextIngredients);
      setSessionIngredientOverrides({});
      setSessionExtraIngredients([]);
      const activeIds = new Set(
        nextIngredients.filter((ing) => ing.isActive !== false).map((ing) => ing.id),
      );
      setConfig((prev) => {
        if (!prev.manualLocks) return prev;
        const entries = Object.entries(prev.manualLocks);
        const filtered = entries.filter(([k]) => activeIds.has(k));
        if (filtered.length === entries.length) return prev;
        return { ...prev, manualLocks: Object.fromEntries(filtered) };
      });
    },
    [updateBasisConversion],
  );

  const addIngredient = useCallback((ingredient: Ingredient) => {
    setSessionDirty(true);
    setDatabaseIngredients((prev) => [ingredient, ...prev]);
  }, []);

  const deleteIngredient = useCallback(
    (id: string) => {
      const target = databaseIngredients.find((item) => item.id === id);
      if (!target || !isCustomIngredient(target)) {
        return;
      }
      updateBasisConversion(null);
      setSessionDirty(true);
      setDatabaseIngredients((prev) => prev.filter((item) => item.id !== id));
      setSessionIngredientOverrides((prev) => {
        if (!(id in prev)) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setConfig((prev) => {
        if (!prev.manualLocks || !(id in prev.manualLocks)) return prev;
        const nextLocks = { ...prev.manualLocks };
        delete nextLocks[id];
        return { ...prev, manualLocks: nextLocks };
      });
    },
    [databaseIngredients, updateBasisConversion],
  );

  const resetPriceOverride = useCallback(
    (id: string) => {
      setSessionDirty(true);
      const base =
        databaseIngredients.find((item) => item.id === id) ??
        sessionExtraIngredients.find((item) => item.id === id);
      setSessionIngredientOverrides((prev) => {
        const existing = prev[id];
        const hasBaseOverride = base !== undefined && base.priceOverride !== undefined;
        if (!existing && !hasBaseOverride) return prev;

        const nextOverride: Record<string, unknown> = { ...(existing ?? {}) };
        if (hasBaseOverride) {
          nextOverride.priceOverride = null;
        } else {
          delete nextOverride.priceOverride;
        }

        const next = { ...prev };
        if (Object.keys(nextOverride).length > 0) {
          next[id] = nextOverride;
        } else {
          delete next[id];
        }
        return next;
      });
    },
    [databaseIngredients, sessionExtraIngredients],
  );

  const updateConstraint = useCallback(
    (nutrientId: string, patch: ConstraintPatch) => {
      updateBasisConversion(null);
      setSessionDirty(true);
      const mergeConstraint = (existing?: NutrientConstraint): NutrientConstraint => {
        const nextMin = patch.min === null ? undefined : (patch.min ?? existing?.min);
        const nextMax = patch.max === null ? undefined : (patch.max ?? existing?.max);
        const nextIdeal =
          patch.idealTarget === null ? undefined : (patch.idealTarget ?? existing?.idealTarget);
        const nextEnabled = patch.enabled ?? existing?.enabled ?? true;
        const nextTier = patch.tier ?? existing?.tier;
        const nextReqStd =
          patch.requirementStdDev === null
            ? undefined
            : (patch.requirementStdDev ?? existing?.requirementStdDev);
        const nextTargetProb =
          patch.targetProbability === null
            ? undefined
            : (patch.targetProbability ?? existing?.targetProbability);
        const nextUseCantelli = patch.useCantelli ?? existing?.useCantelli;
        return {
          nutrientId,
          enabled: nextEnabled,
          ...(nextMin !== undefined ? { min: nextMin } : {}),
          ...(nextMax !== undefined ? { max: nextMax } : {}),
          ...(existing?.isAdvance !== undefined ? { isAdvance: existing.isAdvance } : {}),
          ...(nextIdeal !== undefined ? { idealTarget: nextIdeal } : {}),
          ...(nextTier !== undefined ? { tier: nextTier } : {}),
          ...(nextReqStd !== undefined ? { requirementStdDev: nextReqStd } : {}),
          ...(nextTargetProb !== undefined ? { targetProbability: nextTargetProb } : {}),
          ...(nextUseCantelli !== undefined ? { useCantelli: nextUseCantelli } : {}),
        };
      };

      const applyToRequirement = (req: Requirement): Requirement => {
        const exists = req.constraints.some((c) => c.nutrientId === nutrientId);
        const nextConstraints = exists
          ? req.constraints.map((c) => (c.nutrientId === nutrientId ? mergeConstraint(c) : c))
          : [...req.constraints, mergeConstraint()];
        return { ...req, constraints: nextConstraints };
      };

      if (activeRequirementOverride !== null) {
        setActiveRequirementOverride((prev) => (prev ? applyToRequirement(prev) : null));
        return;
      }

      setRequirements((prev) =>
        prev.map((req) => (req.id === activeRequirement.id ? applyToRequirement(req) : req)),
      );
    },
    [activeRequirement.id, activeRequirementOverride, updateBasisConversion],
  );

  const addRequirement = useCallback(
    (requirement: Requirement) => {
      updateBasisConversion(null);
      latestCompositionRef.current = {
        composition: [],
        basis: requirement.basis,
        requirementId: requirement.id,
      };
      const nextActivePool = databaseIngredients.filter((ing) => ing.isActive !== false);
      setActiveRequirementOverride(null);
      setRequirements((prev) => [requirement, ...prev]);
      setActiveReqId(requirement.id);
      setConfig((prev) => {
        let keepFractional = true;
        if (prev.fractionalObjective) {
          const fracId = prev.fractionalObjective.nutrientId;
          keepFractional = nextActivePool.some(
            (ing) => (resolveNutrientValue(ing, fracId) ?? 0) > 1e-9,
          );
        }
        const { fractionalObjective: _droppedFrac, ...restPrev } = prev;
        void _droppedFrac;
        return {
          ...(keepFractional ? prev : restPrev),
          activeBasis: requirement.basis,
          manualLocks: {},
        };
      });
      setSessionIngredientOverrides({});
      setSessionExtraIngredients([]);
      setSessionDirty(false);
    },
    [databaseIngredients, updateBasisConversion],
  );

  const allNutrients = useMemo<readonly Nutrient[]>(
    () => [...MOCK_NUTRIENTS, ...(config.customNutrients ?? [])],
    [config.customNutrients],
  );

  const addCustomNutrient = useCallback(
    (input: {
      readonly name: string;
      readonly unit: NutrientUnit;
      readonly defaultBasis?: Basis;
      readonly min?: number;
      readonly max?: number;
    }): { readonly ok: boolean; readonly error?: string } => {
      const trimmedName = input.name.trim().slice(0, 100);
      if (!trimmedName) {
        return {
          ok: false,
          error: pickLang(
            preferences.language,
            "Nama nutrien kustom wajib diisi.",
            "Custom nutrient name is required.",
          ),
        };
      }
      if (input.min !== undefined && input.max !== undefined && input.min > input.max) {
        return {
          ok: false,
          error: pickLang(
            preferences.language,
            "Nilai Min tidak boleh lebih besar dari Max.",
            "Min value cannot exceed Max.",
          ),
        };
      }
      const existingCustom = config.customNutrients ?? [];
      if (existingCustom.length >= 50) {
        return {
          ok: false,
          error: pickLang(
            preferences.language,
            "Batas maksimal 50 nutrien kustom tercapai.",
            "Maximum limit of 50 custom nutrients reached.",
          ),
        };
      }

      const baseSlug =
        trimmedName
          .toLowerCase()
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 40) || "item";
      const usedIds = new Set([
        ...MOCK_NUTRIENTS.map((n) => n.id),
        ...existingCustom.map((n) => n.id),
      ]);
      let slug = `custom_${baseSlug}`;
      let seq = 2;
      while (usedIds.has(slug)) {
        slug = `custom_${baseSlug}_${seq}`;
        seq += 1;
      }

      const basisToUse = input.defaultBasis ?? config.activeBasis;
      const newNutrient: Nutrient = {
        id: slug,
        name: trimmedName,
        unit: input.unit,
        tier: "basic",
        isCustom: true,
        defaultBasis: basisToUse,
      };
      const convertInitialBound = (val: number | undefined): number | undefined => {
        if (val === undefined) return undefined;
        if (basisToUse === activeRequirement.basis) return val;
        const activeIngs = ingredients.filter((i) => i.isActive !== false && i.dryMatter > 0);
        const refDm =
          activeIngs.length > 0
            ? Math.min(
                100,
                Math.max(15, activeIngs.reduce((s, i) => s + i.dryMatter, 0) / activeIngs.length),
              )
            : 88;
        const converted = convertNutrientValue(val, basisToUse, activeRequirement.basis, refDm);
        return converted !== null ? Number(converted.toPrecision(12)) : val;
      };
      const alignedMin = convertInitialBound(input.min);
      const alignedMax = convertInitialBound(input.max);
      const newConstraint: NutrientConstraint = {
        nutrientId: slug,
        enabled: true,
        isAdvance: false,
        ...(alignedMin !== undefined ? { min: alignedMin } : {}),
        ...(alignedMax !== undefined ? { max: alignedMax } : {}),
      };

      updateBasisConversion(null);
      setSessionDirty(true);
      setConfig((prev) => ({
        ...prev,
        customNutrients: [...(prev.customNutrients ?? []), newNutrient],
      }));

      const applyConstraint = (req: Requirement): Requirement => ({
        ...req,
        constraints: [...req.constraints, newConstraint],
      });
      if (activeRequirementOverride !== null) {
        setActiveRequirementOverride((prev) => (prev ? applyConstraint(prev) : null));
      } else {
        setRequirements((prev) =>
          prev.map((req) => (req.id === activeRequirement.id ? applyConstraint(req) : req)),
        );
      }
      return { ok: true };
    },
    [
      activeRequirement.basis,
      activeRequirement.id,
      activeRequirementOverride,
      config.activeBasis,
      config.customNutrients,
      ingredients,
      preferences.language,
      updateBasisConversion,
    ],
  );

  const removeCustomNutrient = useCallback(
    (nutrientId: string) => {
      updateBasisConversion(null);
      setSessionDirty(true);
      setConfig((prev) => ({
        ...prev,
        customNutrients: (prev.customNutrients ?? []).filter((n) => n.id !== nutrientId),
      }));
      const stripConstraint = (req: Requirement): Requirement => ({
        ...req,
        constraints: req.constraints.filter((c) => c.nutrientId !== nutrientId),
      });
      if (activeRequirementOverride !== null) {
        setActiveRequirementOverride((prev) => (prev ? stripConstraint(prev) : null));
      } else {
        setRequirements((prev) =>
          prev.map((req) => (req.id === activeRequirement.id ? stripConstraint(req) : req)),
        );
      }
    },
    [activeRequirement.id, activeRequirementOverride, updateBasisConversion],
  );

  const updateCustomNutrientBasis = useCallback((nutrientId: string, defaultBasis: Basis) => {
    setSessionDirty(true);
    setConfig((prev) => ({
      ...prev,
      customNutrients: (prev.customNutrients ?? []).map((n) =>
        n.id === nutrientId ? { ...n, defaultBasis } : n,
      ),
    }));
  }, []);

  const setActiveBasis = useCallback(
    (basis: Basis) => {
      setSessionDirty(true);
      if (activeRequirement.basis === basis) {
        setConfig((prev) => ({ ...prev, activeBasis: basis }));
        return;
      }
      setConfig((prev) => ({ ...prev, activeBasis: basis, manualLocks: {} }));

      const cached = basisConversionRef.current;
      if (cached && cached.baseReq.basis === basis) {
        updateBasisConversion(null);
        const baseFromList = requirements.find((r) => r.id === activeReqId);
        const isSamePreset =
          baseFromList !== undefined &&
          (cached.baseReq === baseFromList ||
            JSON.stringify(cached.baseReq) === JSON.stringify(baseFromList));
        setActiveRequirementOverride(isSamePreset ? null : cached.baseReq);
        if (cached.prevInclusionById && Object.keys(cached.prevInclusionById).length > 0) {
          const prevIncMap = cached.prevInclusionById;
          setSessionIngredientOverrides((prev) => {
            const next: Record<string, SessionIngredientOverride> = { ...prev };
            for (const [id, restoredInc] of Object.entries(prevIncMap)) {
              const existing = next[id];
              if (restoredInc !== null && restoredInc !== undefined) {
                next[id] = { ...(existing ?? {}), inclusion: restoredInc };
              } else if (existing) {
                const { inclusion: _removed, ...rest } = existing;
                void _removed;
                if (Object.keys(rest).length > 0) {
                  next[id] = rest;
                } else {
                  delete next[id];
                }
              }
            }
            return next;
          });
        }
        return;
      }

      // Konversi target kebutuhan ternak secara konsisten memakai BK aktual ransum (atau estimasi tertimbang bahan aktif)
      const ingMap = new Map(ingredients.map((i) => [i.id, i]));
      const latestComp = latestCompositionRef.current;
      const comp =
        latestComp.requirementId === activeRequirement.id &&
        latestComp.basis === activeRequirement.basis
          ? latestComp.composition
          : [];
      let totalAf = 0;
      let totalDm = 0;
      for (const item of comp) {
        const ing = ingMap.get(item.ingredientId);
        if (!ing) continue;
        const af = item.asFedFraction ?? item.fraction;
        totalAf += af;
        totalDm += af * ing.dryMatter;
      }
      const activeIngs = ingredients.filter((i) => i.isActive !== false && i.dryMatter > 0);
      let refDmPct: number;
      if (totalAf > 1e-6) {
        refDmPct = totalDm / totalAf;
      } else if (activeIngs.length > 0 && activeRequirement.basis === "dry_matter") {
        // Estimasi harmonik berbasis batas min inklusi BK agar hijauan basah (mis. 22% BK, min 30%) terefleksi akurat
        let assignedDm = 0;
        let afFromAssigned = 0;
        const flexIngs: Ingredient[] = [];
        for (const ing of activeIngs) {
          const minFrac = Math.max(0, Math.min(1, (ing.inclusion?.min ?? 0) / 100));
          if (minFrac > 0) {
            assignedDm += minFrac;
            afFromAssigned += minFrac / (Math.max(1, ing.dryMatter) / 100);
          } else {
            flexIngs.push(ing);
          }
        }
        const remDm = Math.max(0, 1 - assignedDm);
        const flexAvgDm =
          flexIngs.length > 0
            ? flexIngs.reduce((s, i) => s + i.dryMatter, 0) / flexIngs.length
            : activeIngs.reduce((s, i) => s + i.dryMatter, 0) / activeIngs.length;
        const totalAfEst = afFromAssigned + remDm / (Math.max(1, flexAvgDm) / 100);
        refDmPct = totalAfEst > 1e-6 ? 100 / totalAfEst : flexAvgDm;
      } else {
        refDmPct =
          activeIngs.length > 0
            ? activeIngs.reduce((s, i) => s + i.dryMatter, 0) / activeIngs.length
            : 88;
      }
      const clampedDm = Math.min(100, Math.max(15, refDmPct));

      // Jika bahan aktif memiliki rentang kadar BK lebar (mis. hijauan segar 22% vs konsentrat 89%),
      // skalakan batas inklusi secara proporsional antar-basis BK <-> As-Fed agar TMR tetap layak.
      let minActiveDm = Infinity;
      let maxActiveDm = -Infinity;
      for (const ing of activeIngs) {
        if (ing.dryMatter < minActiveDm) minActiveDm = ing.dryMatter;
        if (ing.dryMatter > maxActiveDm) maxActiveDm = ing.dryMatter;
      }
      const hasWideDmSpread = activeIngs.length > 0 && maxActiveDm - minActiveDm > 15;

      let prevInclusionById: Record<string, Bounds | null> | undefined;
      if (hasWideDmSpread) {
        const scaledEntries: Array<{ readonly id: string; min: number; max: number }> = [];
        const savedPrev: Record<string, Bounds | null> = {};
        let sumScaledMin = 0;

        for (const ing of activeIngs) {
          const rawMin = ing.inclusion?.min ?? 0;
          const rawMax = ing.inclusion?.max ?? 100;
          if (rawMin <= 0 && rawMax >= 100) continue;
          const ingDm = Math.max(1, ing.dryMatter);
          const factor = basis === "as_fed" ? clampedDm / ingDm : ingDm / clampedDm;
          const nextMax = rawMax < 100 ? Math.min(100, Number((rawMax * factor).toFixed(2))) : 100;
          const nextMin = rawMin > 0 ? Math.min(nextMax, Number((rawMin * factor).toFixed(2))) : 0;
          scaledEntries.push({ id: ing.id, min: nextMin, max: nextMax });
          savedPrev[ing.id] = sessionIngredientOverrides[ing.id]?.inclusion ?? null;
          sumScaledMin += nextMin;
        }

        if (sumScaledMin > 99.5) {
          const normScale = 99.5 / sumScaledMin;
          for (const entry of scaledEntries) {
            entry.min = Number((entry.min * normScale).toFixed(2));
          }
        }

        if (scaledEntries.length > 0) {
          prevInclusionById = savedPrev;
          setSessionIngredientOverrides((prev) => {
            const next: Record<string, SessionIngredientOverride> = { ...prev };
            for (const entry of scaledEntries) {
              next[entry.id] = {
                ...(next[entry.id] ?? {}),
                inclusion: { min: entry.min, max: entry.max },
              };
            }
            return next;
          });
        }
      }

      updateBasisConversion({
        baseReq: activeRequirement,
        refDmPct: clampedDm,
        ...(prevInclusionById ? { prevInclusionById } : {}),
      });
      setActiveRequirementOverride(convertRequirementToBasis(activeRequirement, basis, clampedDm));
    },
    [
      activeRequirement,
      activeReqId,
      ingredients,
      requirements,
      sessionIngredientOverrides,
      updateBasisConversion,
    ],
  );

  const setOptimizationMode = useCallback((optimizationMode: OptimizationMode) => {
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, optimizationMode }));
  }, []);

  const setTargetInputMode = useCallback((targetInputMode: TargetInputMode) => {
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, targetInputMode }));
  }, []);

  const setBatchSizeKg = useCallback((batchSizeKg: number) => {
    hasCustomSessionBatchRef.current = true;
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, batchSizeKg: Math.max(1, batchSizeKg) }));
  }, []);

  const toggleAdvanceNutrients = useCallback((enableAdvanceNutrients: boolean) => {
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, enableAdvanceNutrients }));
    setPreferences((prev) => ({
      ...prev,
      ...(hasExplicitSimpleModeRef.current ? {} : { simpleMode: !enableAdvanceNutrients }),
      tableViewTier: enableAdvanceNutrients
        ? "advanced"
        : prev.tableViewTier === "advanced"
          ? "basic"
          : (prev.tableViewTier ?? "basic"),
    }));
  }, []);

  const toggleShowNdf = useCallback((showNdf: boolean) => {
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, showNdf }));
  }, []);

  const toggleShowBetn = useCallback((showBetn: boolean) => {
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, showBetn }));
  }, []);

  const setDecimalPlaces = useCallback((decimalPlaces: 0 | 1 | 2) => {
    setPreferences((prev) => ({ ...prev, decimalPlaces }));
  }, []);

  const setTableViewTier = useCallback((tableViewTier: TableViewTier) => {
    const enableAdvance = tableViewTier === "advanced";
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, enableAdvanceNutrients: enableAdvance }));
    setPreferences((prev) => ({
      ...prev,
      tableViewTier,
      ...(hasExplicitSimpleModeRef.current ? {} : { simpleMode: !enableAdvance }),
    }));
  }, []);

  const toggleDigestibleBasis = useCallback((enableDigestibleBasis: boolean) => {
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, enableDigestibleBasis }));
  }, []);

  const toggleElasticFallback = useCallback((enableElasticFallback: boolean) => {
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, enableElasticFallback }));
  }, []);

  const updatePrecisionConfig = useCallback(
    (patch: {
      readonly fractionalObjective?: FormulationConfig["fractionalObjective"] | null;
      readonly enableStochasticSlp?: boolean;
      readonly stochasticMaxIter?: number;
      readonly stochasticDamping?: number;
      readonly stochasticTolerance?: number;
      readonly enzymes?: FormulationConfig["enzymes"] | null;
      readonly enzymeSubAdditiveCap?: number | null;
      readonly rubberBandStrength?: FormulationConfig["rubberBandStrength"];
    }) => {
      setSessionDirty(true);
      setConfig((prev) => {
        const {
          fractionalObjective: prevFractional,
          enzymes: prevEnzymes,
          enzymeSubAdditiveCap: prevCap,
          ...rest
        } = prev;

        const nextFractional =
          "fractionalObjective" in patch
            ? (patch.fractionalObjective ?? undefined)
            : prevFractional;
        const nextEnzymes =
          "enzymes" in patch
            ? patch.enzymes && patch.enzymes.length > 0
              ? patch.enzymes
              : undefined
            : prevEnzymes;
        const nextCap =
          "enzymeSubAdditiveCap" in patch ? (patch.enzymeSubAdditiveCap ?? undefined) : prevCap;

        return {
          ...rest,
          ...(patch.enableStochasticSlp !== undefined
            ? { enableStochasticSlp: patch.enableStochasticSlp }
            : {}),
          ...(patch.stochasticMaxIter !== undefined
            ? { stochasticMaxIter: patch.stochasticMaxIter }
            : {}),
          ...(patch.stochasticDamping !== undefined
            ? { stochasticDamping: patch.stochasticDamping }
            : {}),
          ...(patch.stochasticTolerance !== undefined
            ? { stochasticTolerance: patch.stochasticTolerance }
            : {}),
          ...(patch.rubberBandStrength !== undefined
            ? { rubberBandStrength: patch.rubberBandStrength }
            : {}),
          ...(nextFractional !== undefined ? { fractionalObjective: nextFractional } : {}),
          ...(nextEnzymes !== undefined ? { enzymes: nextEnzymes } : {}),
          ...(nextCap !== undefined ? { enzymeSubAdditiveCap: nextCap } : {}),
        };
      });
    },
    [],
  );

  const setGlobalZeroInclusion = useCallback((enforceNonZero: boolean, minIfSelected?: number) => {
    setSessionDirty(true);
    setConfig((prev) => ({
      ...prev,
      globalZeroInclusion: {
        enforceNonZero,
        ...(minIfSelected !== undefined
          ? { minIfSelected }
          : prev.globalZeroInclusion.minIfSelected !== undefined
            ? { minIfSelected: prev.globalZeroInclusion.minIfSelected }
            : {}),
      },
    }));
  }, []);

  const setManualLock = useCallback((ingredientId: string, pct: number | null) => {
    setSessionDirty(true);
    setConfig((prev) => {
      const current = { ...(prev.manualLocks ?? {}) };
      if (pct === null) {
        delete current[ingredientId];
      } else {
        current[ingredientId] = Math.max(0, Math.min(100, pct));
      }
      return { ...prev, manualLocks: current };
    });
  }, []);

  const clearManualLocks = useCallback(() => {
    setSessionDirty(true);
    setConfig((prev) => ({ ...prev, manualLocks: {} }));
  }, []);

  const overrideResult = useMemo<FormulationResult | null>(() => {
    if (demoScenario === "infeasible") {
      return {
        ...evaluateMockFormulation(ingredients, activeRequirement, {
          ...config,
          enableElasticFallback: false,
        }),
        status: "infeasible" as const,
        costPerKg: null,
        costPerKgAsFed: null,
        batchTotalCost: null,
        composition: [],
        conflicts: [
          {
            code: "NUTRIENT_UNREACHABLE" as const,
            severity: "error" as const,
            message:
              "Simulasi Infeasible: Target Protein Kasar (Min 26%) melampaui kapasitas campuran bahan aktif (batas Max SBM 40%).",
            suggestion:
              "Naikkan batas Max Bungkil Kedelai, aktifkan Tepung Ikan, atau nyalakan Mode Toleransi Target.",
          },
        ],
        messages: ["Target nutrisi terlalu tinggi untuk kombinasi bahan aktif saat ini."],
      };
    }

    if (demoScenario === "near_feasible") {
      const base = evaluateMockFormulation(ingredients, activeRequirement, {
        ...config,
        enableElasticFallback: true,
      });
      return {
        ...base,
        status: "near_feasible" as const,
        nutrients: base.nutrients.map((n, idx) =>
          idx === 0
            ? {
                ...n,
                value: (n.min ?? n.value) - 0.85,
                status: "below_min" as const,
                deviation: -0.85,
              }
            : n,
        ),
        conflicts: [
          ...(base.conflicts ?? []),
          {
            code: "SOLVER_INFEASIBLE" as const,
            severity: "warning" as const,
            message:
              "Mode Toleransi Target aktif: Protein Kasar meleset -0,85% di bawah batas minimal.",
            suggestion: "Tambahkan sumber protein konsentrat atau longgarkan target PK.",
          },
        ],
        messages: ["Formula terdekat ditemukan via Mode Toleransi Target (periksa penanda merah)."],
      };
    }

    if (demoScenario === "optimal") {
      const base = evaluateMockFormulation(ingredients, activeRequirement, config);
      return {
        ...base,
        status: "optimal" as const,
        nutrients: base.nutrients.map((n) => {
          let adjustedVal = n.value;
          if (n.min !== undefined && n.max !== undefined) {
            adjustedVal = Math.min(n.max, Math.max(n.min, n.value));
          } else if (n.min !== undefined) {
            adjustedVal = n.min;
          } else if (n.max !== undefined) {
            adjustedVal = Math.min(n.max, n.value);
          }
          return {
            ...n,
            value: adjustedVal,
            status: n.min !== undefined || n.max !== undefined ? ("met" as const) : n.status,
            deviation: 0,
          };
        }),
        messages: [],
      };
    }

    return null;
  }, [ingredients, activeRequirement, config, demoScenario]);

  const [liveResult, setLiveResult] = useState<FormulationResult>(() =>
    evaluateMockFormulation(MOCK_INGREDIENTS, MOCK_REQUIREMENTS[0]!, DEFAULT_CONFIG),
  );
  const [solveNonce, setSolveNonce] = useState(0);
  const immediateSolveRef = useRef(false);
  const solveInputsToken = useMemo(
    () => ({ ingredients, activeRequirement, config, demoScenario, allNutrients, solveNonce }),
    [ingredients, activeRequirement, config, demoScenario, allNutrients, solveNonce],
  );
  const [verifiedSuggestionsState, setVerifiedSuggestionsState] = useState<{
    readonly token: object;
    readonly items: readonly IngredientSuggestion[] | null;
  } | null>(null);
  const [isSolvingAsync, setIsSolvingAsync] = useState(false);
  const solveTicketRef = useRef(0);
  const isFirstSolveRef = useRef(true);

  const recalculate = useCallback(() => {
    if (demoScenario !== "auto") return;
    immediateSolveRef.current = true;
    setSolveNonce((n) => n + 1);
  }, [demoScenario]);

  useEffect(() => {
    prewarmSolver();
  }, []);

  useEffect(() => {
    if (!isHydrated) return;
    if (demoScenario !== "auto") {
      solveTicketRef.current += 1;
      return;
    }

    const ticket = ++solveTicketRef.current;
    let cancelled = false;
    const abortController = new AbortController();

    const delayMs = isFirstSolveRef.current || immediateSolveRef.current ? 0 : 120;
    isFirstSolveRef.current = false;
    immediateSolveRef.current = false;

    const timer = setTimeout(() => {
      if (cancelled || solveTicketRef.current !== ticket) return;
      setIsSolvingAsync(true);
      void solveFormulation(ingredients, activeRequirement, config)
        .then((solved) => {
          if (cancelled || solveTicketRef.current !== ticket) return;
          setLiveResult(solved);
          setIsSolvingAsync(false);
          setVerifiedSuggestionsState(null);
          void recommendVerifiedIngredients(
            ingredients,
            activeRequirement,
            config,
            solved,
            allNutrients,
            { maxSuggestions: 10, signal: abortController.signal },
          )
            .then((verified) => {
              if (cancelled || solveTicketRef.current !== ticket) return;
              setVerifiedSuggestionsState({ token: solveInputsToken, items: verified });
            })
            .catch(() => {
              if (cancelled || solveTicketRef.current !== ticket) return;
              setVerifiedSuggestionsState(null);
            });
        })
        .catch((err: unknown) => {
          if (cancelled || solveTicketRef.current !== ticket) return;
          setIsSolvingAsync(false);
          setVerifiedSuggestionsState(null);
          const errorMessage =
            err instanceof Error && err.message.trim()
              ? err.message
              : "Terjadi kesalahan tak terduga saat menjalankan solver LP.";
          setLiveResult({
            status: "error",
            basis: config.activeBasis,
            costPerKg: null,
            costPerKgAsFed: null,
            batchTotalCost: null,
            batchSizeKg: config.batchSizeKg,
            composition: [],
            nutrients: [],
            conflicts: [],
            messages: [errorMessage],
            solvedAt: new Date().toISOString(),
          });
        });
    }, delayMs);

    return () => {
      cancelled = true;
      abortController.abort();
      clearTimeout(timer);
    };
  }, [
    isHydrated,
    ingredients,
    activeRequirement,
    config,
    demoScenario,
    allNutrients,
    solveInputsToken,
  ]);

  const verifiedSuggestions =
    demoScenario === "auto" && verifiedSuggestionsState?.token === solveInputsToken
      ? verifiedSuggestionsState.items
      : null;

  const result = overrideResult ?? liveResult;
  const isSolving = demoScenario === "auto" && isSolvingAsync;

  useEffect(() => {
    latestCompositionRef.current = {
      composition: result.composition,
      basis: result.basis,
      requirementId: activeRequirement.id,
    };
  }, [result.composition, result.basis, activeRequirement.id]);

  const saveCurrentRecipe = useCallback(
    (name: string, notes?: string) => {
      const now = new Date().toISOString();
      const newRecipe: Recipe = {
        schemaVersion: 1,
        id: `recipe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        ...(notes ? { notes } : {}),
        ingredients,
        requirement: activeRequirement,
        config,
        result,
        createdAt: now,
        updatedAt: now,
      };
      setRecipes((prev) => [newRecipe, ...prev]);
      setSessionDirty(false);
    },
    [ingredients, activeRequirement, config, result],
  );

  // 1A Non-destructive load: auto-backup sesi bila kotor, terapkan override sesi non-destruktif tanpa mutasi databaseIngredients
  const loadRecipe = useCallback(
    (recipeId: string) => {
      const found = recipes.find((r) => r.id === recipeId);
      if (!found) return;

      const now = new Date().toISOString();
      if (sessionDirty) {
        const backupRecipe: Recipe = {
          schemaVersion: 1,
          id: `recipe-backup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: `Backup Sesi (${activeRequirement.name})`,
          notes: "Snapshot otomatis sebelum memuat formula lain.",
          ingredients,
          requirement: activeRequirement,
          config,
          result,
          createdAt: now,
          updatedAt: now,
        };
        setRecipes((prev) => [backupRecipe, ...prev]);
      }

      updateBasisConversion(null);
      latestCompositionRef.current = {
        composition: [],
        basis: found.requirement.basis,
        requirementId: found.requirement.id,
      };
      const byRecipeId = new Map(found.ingredients.map((item) => [item.id, item]));
      const nextOverrides: Record<string, SessionIngredientOverride> = {};
      for (const catItem of databaseIngredients) {
        const match = byRecipeId.get(catItem.id);
        if (!match) {
          if (catItem.isActive !== false) {
            nextOverrides[catItem.id] = { isActive: false };
          }
          continue;
        }
        const desiredMatch: Ingredient = {
          ...catItem,
          ...match,
          isActive: match.isActive ?? true,
        };
        const diff = diffIngredientAgainstBase(catItem, desiredMatch);
        if (diff) {
          nextOverrides[catItem.id] = diff;
        }
      }
      const existingIds = new Set(databaseIngredients.map((c) => c.id));
      const extras: Ingredient[] = found.ingredients
        .filter((rItem) => !existingIds.has(rItem.id))
        .map((rItem) => ({
          ...rItem,
          isActive: rItem.isActive ?? true,
        }));

      hasCustomSessionBatchRef.current = false;
      setSessionIngredientOverrides(nextOverrides);
      setSessionExtraIngredients(extras);
      setActiveRequirementOverride(found.requirement);
      if (requirements.some((r) => r.id === found.requirement.id)) {
        setActiveReqId(found.requirement.id);
      }
      setConfig(found.config ?? { ...DEFAULT_CONFIG, activeBasis: found.requirement.basis });
      setSessionDirty(false);
      notifySessionReset();
      setRoute("formulation");
    },
    [
      recipes,
      sessionDirty,
      ingredients,
      databaseIngredients,
      activeRequirement,
      config,
      result,
      requirements,
      updateBasisConversion,
    ],
  );

  const importFeedJson = useCallback(
    (
      rawText: string,
    ): ValidationResult<{ readonly recipe: Recipe; readonly wasIdRenamed: boolean }> => {
      const parsed = parseFeedJson(rawText);
      if (!parsed.ok) return parsed;

      const existingIds = new Set(recipes.map((r) => r.id));
      let nextId = parsed.data.id;
      let wasIdRenamed = false;
      if (existingIds.has(nextId)) {
        wasIdRenamed = true;
        let suffix = 1;
        let candidate = `${parsed.data.id}-import-${Date.now()}`;
        while (existingIds.has(candidate)) {
          suffix += 1;
          candidate = `${parsed.data.id}-import-${Date.now()}-${suffix}`;
        }
        nextId = candidate;
      }

      const finalRecipe: Recipe = {
        ...parsed.data,
        id: nextId,
        config: parsed.data.config ?? DEFAULT_CONFIG,
      };

      setRecipes((prev) => [finalRecipe, ...prev]);
      return {
        ok: true,
        data: { recipe: finalRecipe, wasIdRenamed },
      };
    },
    [recipes],
  );

  const deleteRecipe = useCallback((recipeId: string) => {
    setRecipes((prev) => prev.filter((r) => r.id !== recipeId));
  }, []);

  const exportAllBackupJson = useCallback(() => {
    return JSON.stringify(
      {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        app: "OpenFormu",
        ingredients,
        requirements,
        recipes,
        preferences,
        activeSession: {
          activeRequirementId: activeReqId,
          config,
          sessionIngredientOverrides,
          sessionExtraIngredients,
          ...(activeRequirementOverride ? { activeRequirementOverride } : {}),
          ...(basisConversionSnapshot ? { basisConversionSnapshot } : {}),
        },
      },
      null,
      2,
    );
  }, [
    ingredients,
    requirements,
    recipes,
    preferences,
    activeReqId,
    config,
    activeRequirementOverride,
    sessionIngredientOverrides,
    sessionExtraIngredients,
    basisConversionSnapshot,
  ]);

  const setLanguage = useCallback((language: AppLanguage) => {
    setPreferences((prev) => ({ ...prev, language }));
  }, []);

  const setTheme = useCallback((theme: ThemeMode) => {
    setPreferences((prev) => ({ ...prev, theme }));
  }, []);

  const updatePreferences = useCallback(
    (patch: Partial<UserPreferences>) => {
      if (patch.simpleMode !== undefined) {
        hasExplicitSimpleModeRef.current = true;
      }
      setPreferences((prev) => {
        const nextTableTier = patch.tableViewTier ?? prev.tableViewTier;
        return {
          ...prev,
          ...patch,
          ...(nextTableTier !== undefined ? { tableViewTier: nextTableTier } : {}),
        };
      });
      if (patch.tableViewTier !== undefined) {
        setSessionDirty(true);
        setConfig((prev) => ({
          ...prev,
          enableAdvanceNutrients: patch.tableViewTier === "advanced",
        }));
      }
      if (patch.defaultBatchKg !== undefined && !hasCustomSessionBatchRef.current) {
        const nextBatchKg = Math.max(1, patch.defaultBatchKg);
        setConfig((prev) => ({
          ...prev,
          batchSizeKg: nextBatchKg,
        }));
      }
      if (patch.defaultBasis !== undefined && !sessionDirty) {
        setActiveBasis(patch.defaultBasis);
      }
    },
    [sessionDirty, setActiveBasis],
  );

  const resetAllSampleData = useCallback(async () => {
    hasExplicitSimpleModeRef.current = false;
    hasCustomSessionBatchRef.current = false;
    updateBasisConversion(null);
    const snapshot = await resetAllSampleDataDb();
    lastPersistedIngredientsRef.current = snapshot.ingredients;
    lastPersistedRequirementsRef.current = snapshot.requirements;
    lastPersistedRecipesRef.current = snapshot.savedRecipes;
    lastPersistedPreferencesRef.current = snapshot.preferences;
    skipNextSessionPersistRef.current = true;
    setDatabaseIngredients(snapshot.ingredients);
    setSessionIngredientOverrides({});
    setSessionExtraIngredients([]);
    setRequirements(snapshot.requirements);
    setRecipes(snapshot.savedRecipes);
    setActiveReqId(snapshot.activeSession.activeRequirementId);
    setActiveRequirementOverride(null);
    setConfig(snapshot.activeSession.config);
    setPreferences(snapshot.preferences);
    setStorageMode(snapshot.storageMode);
    setDemoScenario("auto");
    setSessionDirty(false);
    notifySessionReset();
  }, [updateBasisConversion]);

  const resetAllMock = useCallback(() => {
    hasExplicitSimpleModeRef.current = false;
    hasCustomSessionBatchRef.current = false;
    updateBasisConversion(null);

    // Pertahankan bahan custom & profil kebutuhan kustom pengguna saat reset sesi workbench.
    const preservedCustomFeeds = databaseIngredients.filter(isCustomIngredient);
    const preservedCustomIds = new Set(preservedCustomFeeds.map((f) => f.id));
    const nextDatabaseIngredients: readonly Ingredient[] = [
      ...preservedCustomFeeds,
      ...MOCK_INGREDIENTS.filter((f) => !preservedCustomIds.has(f.id)),
    ];

    const builtInReqIds = new Set(MOCK_REQUIREMENTS.map((r) => r.id));
    const preservedCustomReqs = requirements.filter(
      (r) => r.id.startsWith("custom-") && !builtInReqIds.has(r.id),
    );
    const nextRequirements: readonly Requirement[] = [...MOCK_REQUIREMENTS, ...preservedCustomReqs];

    const baseDefaultReq = MOCK_REQUIREMENTS[0]!;
    const prefBasis = preferences.defaultBasis;
    const prefBatchKg = Math.max(1, preferences.defaultBatchKg);
    const nextReqOverride =
      prefBasis !== baseDefaultReq.basis
        ? convertRequirementToBasis(baseDefaultReq, prefBasis, 88)
        : null;

    setDatabaseIngredients(nextDatabaseIngredients);
    setSessionIngredientOverrides({});
    setSessionExtraIngredients([]);
    setRequirements(nextRequirements);
    setActiveReqId(baseDefaultReq.id);
    setActiveRequirementOverride(nextReqOverride);
    setConfig({
      ...DEFAULT_CONFIG,
      activeBasis: prefBasis,
      batchSizeKg: prefBatchKg,
    });
    setDemoScenario("auto");
    setSessionDirty(false);
    notifySessionReset();
  }, [
    databaseIngredients,
    preferences.defaultBasis,
    preferences.defaultBatchKg,
    requirements,
    updateBasisConversion,
  ]);

  const clearAllUserData = useCallback(async () => {
    hasExplicitSimpleModeRef.current = false;
    hasCustomSessionBatchRef.current = false;
    updateBasisConversion(null);
    const snapshot = await clearAllUserDataDb();
    lastPersistedIngredientsRef.current = snapshot.ingredients;
    lastPersistedRequirementsRef.current = snapshot.requirements;
    lastPersistedRecipesRef.current = snapshot.savedRecipes;
    lastPersistedPreferencesRef.current = snapshot.preferences;
    skipNextSessionPersistRef.current = true;
    setDatabaseIngredients(snapshot.ingredients);
    setSessionIngredientOverrides({});
    setSessionExtraIngredients([]);
    setRequirements(snapshot.requirements);
    setRecipes(snapshot.savedRecipes);
    setActiveReqId(snapshot.activeSession.activeRequirementId);
    setActiveRequirementOverride(null);
    setConfig(snapshot.activeSession.config);
    setPreferences(snapshot.preferences);
    setStorageMode(snapshot.storageMode);
    setDemoScenario("auto");
    setSessionDirty(false);
    notifySessionReset();
  }, [updateBasisConversion]);

  const resolvedVerifiedSuggestions = demoScenario === "auto" ? verifiedSuggestions : null;
  const hasActiveRequirementOverride = activeRequirementOverride !== null;

  return useMemo(
    () => ({
      route,
      setRoute,
      ingredients,
      databaseIngredients,
      sessionModifiedIngredientIds,
      requirements,
      allNutrients,
      activeRequirement,
      hasActiveRequirementOverride,
      config,
      result,
      verifiedSuggestions: resolvedVerifiedSuggestions,
      isSolving,
      recalculate,
      isHydrated,
      storageMode,
      storageStats,
      storageWarnings,
      recipes,
      preferences,
      demoScenario,
      setDemoScenario,
      selectPreset,
      applyDynamicRequirement,
      updateIngredient,
      batchUpdateSessionIngredients,
      resetIngredientSessionEdit,
      resetAllSessionIngredientEdits,
      toggleIngredientActive,
      saveDatabaseIngredientEdit,
      importIngredients,
      addIngredient,
      deleteIngredient,
      resetPriceOverride,
      updateConstraint,
      addCustomNutrient,
      removeCustomNutrient,
      updateCustomNutrientBasis,
      addRequirement,
      setActiveBasis,
      setOptimizationMode,
      setTargetInputMode,
      setBatchSizeKg,
      toggleAdvanceNutrients,
      toggleShowNdf,
      toggleShowBetn,
      setDecimalPlaces,
      setTableViewTier,
      toggleDigestibleBasis,
      toggleElasticFallback,
      updatePrecisionConfig,
      setGlobalZeroInclusion,
      setManualLock,
      clearManualLocks,
      saveCurrentRecipe,
      loadRecipe,
      importFeedJson,
      deleteRecipe,
      exportAllBackupJson,
      setLanguage,
      setTheme,
      updatePreferences,
      resetAllMock,
      resetAllSampleData,
      clearAllUserData,
    }),
    [
      route,
      ingredients,
      databaseIngredients,
      sessionModifiedIngredientIds,
      requirements,
      allNutrients,
      activeRequirement,
      hasActiveRequirementOverride,
      config,
      result,
      resolvedVerifiedSuggestions,
      isSolving,
      recalculate,
      isHydrated,
      storageMode,
      storageStats,
      storageWarnings,
      recipes,
      preferences,
      demoScenario,
      selectPreset,
      applyDynamicRequirement,
      updateIngredient,
      batchUpdateSessionIngredients,
      resetIngredientSessionEdit,
      resetAllSessionIngredientEdits,
      toggleIngredientActive,
      saveDatabaseIngredientEdit,
      importIngredients,
      addIngredient,
      deleteIngredient,
      resetPriceOverride,
      updateConstraint,
      addCustomNutrient,
      removeCustomNutrient,
      updateCustomNutrientBasis,
      addRequirement,
      setActiveBasis,
      setOptimizationMode,
      setTargetInputMode,
      setBatchSizeKg,
      toggleAdvanceNutrients,
      toggleShowNdf,
      toggleShowBetn,
      setDecimalPlaces,
      setTableViewTier,
      toggleDigestibleBasis,
      toggleElasticFallback,
      updatePrecisionConfig,
      setGlobalZeroInclusion,
      setManualLock,
      clearManualLocks,
      saveCurrentRecipe,
      loadRecipe,
      importFeedJson,
      deleteRecipe,
      exportAllBackupJson,
      setLanguage,
      setTheme,
      updatePreferences,
      resetAllMock,
      resetAllSampleData,
      clearAllUserData,
    ],
  );
}

export { MOCK_NUTRIENTS };
