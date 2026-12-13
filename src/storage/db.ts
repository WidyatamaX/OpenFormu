import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  DEFAULT_CONFIG,
  DEFAULT_PREFERENCES,
  MOCK_INGREDIENTS,
  MOCK_REQUIREMENTS,
  MOCK_SAVED_RECIPES,
} from "../data/mock-state";
import type { FormulationConfig, Ingredient, Recipe, Requirement, UserPreferences } from "../types";
import {
  validateFeedJson,
  validateFormulationConfig,
  validateIngredient,
  validateRequirement,
  validateSessionBasisConversionSnapshot,
  validateSessionIngredientOverrides,
  validateUserPreferences,
  type SessionBasisConversionSnapshot,
  type SessionIngredientOverride,
} from "../utils/validators";

export type { SessionBasisConversionSnapshot, SessionIngredientOverride };

export const OPEN_FORMU_DB_NAME = "openformu-db";
export const OPEN_FORMU_DB_VERSION = 1;

export interface ActiveSessionRecord {
  readonly id: "current";
  readonly activeRequirementId: string;
  readonly activeRequirementOverride?: Requirement;
  readonly config: FormulationConfig;
  readonly sessionIngredientOverrides?: Readonly<Record<string, SessionIngredientOverride>>;
  readonly sessionExtraIngredients?: readonly Ingredient[];
  readonly basisConversionSnapshot?: SessionBasisConversionSnapshot;
  readonly updatedAt: string;
}

export interface StorageStats {
  readonly storageMode: "indexeddb" | "memory";
  readonly ingredientCount: number;
  readonly requirementCount: number;
  readonly recipeCount: number;
  readonly estimatedBytes: number;
}

export interface HydratedDatabaseState {
  readonly ingredients: readonly Ingredient[];
  readonly requirements: readonly Requirement[];
  readonly savedRecipes: readonly Recipe[];
  readonly activeSession: ActiveSessionRecord;
  readonly preferences: UserPreferences;
  readonly storageMode: "indexeddb" | "memory";
  readonly warnings: readonly string[];
}

interface OpenFormuDbSchema extends DBSchema {
  ingredients: {
    key: string;
    value: Ingredient;
  };
  requirements: {
    key: string;
    value: Requirement;
  };
  recipes: {
    key: string;
    value: Recipe;
  };
  active_session: {
    key: "current";
    value: ActiveSessionRecord;
  };
  preferences: {
    key: "user";
    value: UserPreferences;
  };
}

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

export function createDefaultSession(): ActiveSessionRecord {
  return {
    id: "current",
    activeRequirementId: MOCK_REQUIREMENTS[0]!.id,
    config: DEFAULT_CONFIG,
    sessionIngredientOverrides: {},
    sessionExtraIngredients: [],
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultState(
  storageMode: "indexeddb" | "memory",
  warnings: readonly string[] = [],
): HydratedDatabaseState {
  return {
    ingredients: MOCK_INGREDIENTS,
    requirements: MOCK_REQUIREMENTS,
    savedRecipes: MOCK_SAVED_RECIPES,
    activeSession: createDefaultSession(),
    preferences: DEFAULT_PREFERENCES,
    storageMode,
    warnings,
  };
}

async function openOpenFormuDb(dbName: string): Promise<IDBPDatabase<OpenFormuDbSchema>> {
  return openDB<OpenFormuDbSchema>(dbName, OPEN_FORMU_DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("ingredients")) {
        db.createObjectStore("ingredients", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("requirements")) {
        db.createObjectStore("requirements", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("recipes")) {
        db.createObjectStore("recipes", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("active_session")) {
        db.createObjectStore("active_session");
      }
      if (!db.objectStoreNames.contains("preferences")) {
        db.createObjectStore("preferences");
      }
    },
  });
}

async function seedDatabase(
  db: IDBPDatabase<OpenFormuDbSchema>,
  options: { readonly includeRecipesAndPrefs: boolean },
): Promise<HydratedDatabaseState> {
  const defaultSession = createDefaultSession();
  const stores = options.includeRecipesAndPrefs
    ? (["ingredients", "requirements", "recipes", "active_session", "preferences"] as const)
    : (["ingredients", "requirements", "active_session"] as const);

  const tx = db.transaction([...stores], "readwrite");

  const ingStore = tx.objectStore("ingredients");
  const pendingOps: Array<Promise<unknown>> = [ingStore.clear()];
  for (const item of MOCK_INGREDIENTS) {
    pendingOps.push(ingStore.put(item));
  }

  const reqStore = tx.objectStore("requirements");
  pendingOps.push(reqStore.clear());
  for (const req of MOCK_REQUIREMENTS) {
    pendingOps.push(reqStore.put(req));
  }

  const sessionStore = tx.objectStore("active_session");
  pendingOps.push(sessionStore.put(defaultSession, "current"));

  let savedRecipes: readonly Recipe[] = MOCK_SAVED_RECIPES;
  let preferences: UserPreferences = DEFAULT_PREFERENCES;

  if (options.includeRecipesAndPrefs) {
    const recStore = tx.objectStore("recipes");
    pendingOps.push(recStore.clear());
    for (const rec of MOCK_SAVED_RECIPES) {
      pendingOps.push(recStore.put(rec));
    }
    const prefStore = tx.objectStore("preferences");
    pendingOps.push(prefStore.put(DEFAULT_PREFERENCES, "user"));
  }

  await Promise.all(pendingOps);
  await tx.done;

  if (!options.includeRecipesAndPrefs) {
    savedRecipes = await db.getAll("recipes");
    const existingPrefs = await db.get("preferences", "user");
    preferences = existingPrefs ?? DEFAULT_PREFERENCES;
  }

  return {
    ingredients: MOCK_INGREDIENTS,
    requirements: MOCK_REQUIREMENTS,
    savedRecipes,
    activeSession: defaultSession,
    preferences,
    storageMode: "indexeddb",
    warnings: [],
  };
}

function parseSessionRecord(
  raw: unknown,
  fallbackRequirementId: string,
  warnings: string[],
): ActiveSessionRecord {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return createDefaultSession();
  }
  const obj = raw as Record<string, unknown>;
  const reqId =
    typeof obj.activeRequirementId === "string" && obj.activeRequirementId.trim()
      ? obj.activeRequirementId
      : fallbackRequirementId;

  const cfgRes = validateFormulationConfig(obj.config);
  const config = cfgRes.ok ? cfgRes.data : DEFAULT_CONFIG;
  if (!cfgRes.ok) {
    warnings.push("Konfigurasi sesi tersimpan tidak valid dan dipulihkan ke standar.");
  }

  let overrideReq: Requirement | undefined;
  if (obj.activeRequirementOverride !== undefined) {
    const ovRes = validateRequirement(obj.activeRequirementOverride, "Override Kebutuhan Sesi");
    if (ovRes.ok) {
      overrideReq = ovRes.data;
    } else {
      warnings.push("Override target kebutuhan sesi rusak dan diabaikan.");
    }
  }

  let sessionIngredientOverrides: Readonly<Record<string, SessionIngredientOverride>> | undefined;
  if (
    Object.prototype.hasOwnProperty.call(obj, "sessionIngredientOverrides") &&
    obj.sessionIngredientOverrides !== undefined
  ) {
    const ovCheck = validateSessionIngredientOverrides(obj.sessionIngredientOverrides);
    warnings.push(...ovCheck.warnings);
    if (ovCheck.ok) {
      sessionIngredientOverrides = ovCheck.data;
    }
  }

  let sessionExtraIngredients: readonly Ingredient[] | undefined;
  if (
    Object.prototype.hasOwnProperty.call(obj, "sessionExtraIngredients") &&
    obj.sessionExtraIngredients !== undefined
  ) {
    if (!Array.isArray(obj.sessionExtraIngredients)) {
      warnings.push("Daftar bahan tambahan sesi rusak dan diabaikan.");
    } else {
      const validExtras: Ingredient[] = [];
      const seenIds = new Set<string>();
      for (const row of obj.sessionExtraIngredients) {
        const ingCheck = validateIngredient(row, "Bahan Tambahan Sesi");
        if (ingCheck.ok) {
          if (!seenIds.has(ingCheck.data.id)) {
            seenIds.add(ingCheck.data.id);
            validExtras.push(ingCheck.data);
          }
        } else {
          warnings.push(
            `Bahan tambahan sesi korup dilewati (${ingCheck.errors[0] ?? "tidak valid"}).`,
          );
        }
      }
      sessionExtraIngredients = validExtras;
    }
  }

  let basisConversionSnapshot: SessionBasisConversionSnapshot | undefined;
  if (
    Object.prototype.hasOwnProperty.call(obj, "basisConversionSnapshot") &&
    obj.basisConversionSnapshot !== undefined
  ) {
    const basisCheck = validateSessionBasisConversionSnapshot(obj.basisConversionSnapshot);
    if (basisCheck.ok) {
      basisConversionSnapshot = basisCheck.data;
    } else {
      warnings.push("Snapshot konversi basis sesi rusak dan diabaikan.");
    }
  }

  const updatedAt =
    typeof obj.updatedAt === "string" && obj.updatedAt.trim()
      ? obj.updatedAt
      : new Date().toISOString();

  return {
    id: "current",
    activeRequirementId: reqId,
    config,
    updatedAt,
    ...(overrideReq ? { activeRequirementOverride: overrideReq } : {}),
    ...(sessionIngredientOverrides !== undefined ? { sessionIngredientOverrides } : {}),
    ...(sessionExtraIngredients !== undefined ? { sessionExtraIngredients } : {}),
    ...(basisConversionSnapshot !== undefined ? { basisConversionSnapshot } : {}),
  };
}

const LEGACY_CORRUPT_FEED_MATCHERS: Readonly<Record<string, (ing: Ingredient) => boolean>> = {
  "hartadi-t12-0009": (ing) => ing.nutrients["betn"] === 19.7,
  "hartadi-t12-0019": (ing) => ing.nutrients["adf"] === 11.5 && ing.nutrients["cf"] === 12.8,
  "hartadi-t12-0035": (ing) => ing.nutrients["ee"] === 28.5,
  "hartadi-t12-0039": (ing) => ing.nutrients["cp"] === 37,
  "hartadi-t12-0043": (ing) => ing.dryMatter === 86 && ing.nutrients["betn"] === 88.5,
  "hartadi-t12-0071": (ing) => ing.nutrients["ee"] === 15.3,
  "hartadi-t12-0083": (ing) => ing.nutrients["tdn"] === 8,
  "hartadi-t12-0159": (ing) => ing.nutrients["ee"] === 35.5,
  "hartadi-t12-0251": (ing) => ing.nutrients["ee"] === 46.1 && ing.nutrients["cf"] === 1.3,
  "hartadi-t12-0283": (ing) => ing.name.toLowerCase().includes("kering"),
  "hartadi-t12-0303": (ing) => ing.nutrients["ee"] === 13,
  "hartadi-t12-0327": (ing) => ing.nutrients["adf"] === 1.2 && ing.nutrients["cf"] === 2.9,
  "hartadi-t12-0375": (ing) => ing.nutrients["ee"] === 32.1 && ing.nutrients["cf"] === 59.3,
  "hartadi-t12-0385": (ing) => ing.nutrients["ee"] === 40.3,
  "hartadi-t12-0387": (ing) => ing.nutrients["tdn"] === 99,
  "hartadi-t12-0407": (ing) => ing.nutrients["cf"] === 10 && ing.nutrients["tdn"] === 53,
  "hartadi-t12-0459": (ing) => ing.nutrients["ee"] === 52.3,
  "cpo-oil": (ing) =>
    ing.basis === "as_fed" && ing.dryMatter === 99.5 && ing.nutrients["liquid_fat"] === 100,
};

const LEGACY_ANIMAL_PHYTATE_REPAIR_IDS = new Set<string>([
  "hartadi-t12-0009",
  "hartadi-t12-0035",
  "hartadi-t12-0039",
  "hartadi-t12-0069",
  "hartadi-t12-0125",
  "hartadi-t12-0175",
  "hartadi-t12-0177",
  "hartadi-t12-0179",
  "hartadi-t12-0181",
  "hartadi-t12-0183",
  "hartadi-t12-0343",
  "hartadi-t12-0345",
  "hartadi-t12-0381",
  "hartadi-t12-0385",
  "hartadi-t12-0387",
  "hartadi-t12-0409",
  "hartadi-t12-0455",
  "kearl-t26-silkworm-pupae",
]);

function migrateLegacyBuiltInIngredient(
  ing: Ingredient,
  seed: Ingredient | undefined,
): { readonly ingredient: Ingredient; readonly changed: boolean } {
  if (!seed || ing.isCustom) {
    return { ingredient: ing, changed: false };
  }

  let next = ing;
  let changed = false;

  // 1. Backfill kolom BETN pada record lama yang belum memilikinya
  if (next.nutrients["betn"] === undefined && seed.nutrients["betn"] !== undefined) {
    next = {
      ...next,
      nutrients: {
        ...next.nutrients,
        betn: seed.nutrients["betn"],
      },
    };
    changed = true;
  }

  // 2. Perbaiki entri katalog bawaan yang memiliki signature korup versi pra-audit
  //    (harga, priceOverride, isActive, inclusion, zeroInclusionRule, & custom_* tetap dijaga)
  const corruptMatcher = LEGACY_CORRUPT_FEED_MATCHERS[next.id];
  const isLegacyCorrupt = corruptMatcher !== undefined && corruptMatcher(next);

  const pVal = next.nutrients["p"];
  const avpVal = next.nutrients["avp"];
  const ndfVal = next.nutrients["ndf"];
  const adfVal = next.nutrients["adf"];
  const isLegacyAnimalPhytateOrFiber =
    LEGACY_ANIMAL_PHYTATE_REPAIR_IDS.has(next.id) &&
    ((typeof pVal === "number" &&
      pVal > 0 &&
      typeof avpVal === "number" &&
      avpVal < pVal * 0.5 &&
      typeof seed.nutrients["avp"] === "number" &&
      seed.nutrients["avp"] >= pVal * 0.5) ||
      (typeof ndfVal === "number" &&
        ndfVal > 0 &&
        (seed.nutrients["ndf"] === null || seed.nutrients["ndf"] === 0)) ||
      (typeof adfVal === "number" &&
        adfVal > 0 &&
        (seed.nutrients["adf"] === null || seed.nutrients["adf"] === 0)));

  if (isLegacyCorrupt || isLegacyAnimalPhytateOrFiber) {
    const preservedCustomNutrients: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(next.nutrients)) {
      if (k.startsWith("custom_")) {
        preservedCustomNutrients[k] = v;
      }
    }
    const mergedNutrients: Record<string, number | null> = isLegacyCorrupt
      ? {
          ...seed.nutrients,
          ...preservedCustomNutrients,
        }
      : {
          ...next.nutrients,
          avp: seed.nutrients["avp"] ?? null,
          ndf: seed.nutrients["ndf"] ?? null,
          adf: seed.nutrients["adf"] ?? null,
        };

    next = {
      ...next,
      ...(next.id === "hartadi-t12-0043" && next.dryMatter === 86
        ? { dryMatter: seed.dryMatter }
        : {}),
      ...(next.id === "hartadi-t12-0283" && next.name.toLowerCase().includes("kering")
        ? { name: seed.name }
        : {}),
      nutrients: mergedNutrients,
    };
    changed = true;
  }

  return { ingredient: next, changed };
}

function migrateLegacyBuiltInRequirement(
  req: Requirement,
  seed: Requirement | undefined,
): { readonly requirement: Requirement; readonly changed: boolean } {
  if (!seed) {
    return { requirement: req, changed: false };
  }

  const caPRatio = req.ratios?.find(
    (r) => r.numerator === "ca" && r.denominator === "p" && r.min !== undefined && r.min > 0,
  );
  if (!caPRatio || caPRatio.min === undefined) {
    return { requirement: req, changed: false };
  }

  const caC = req.constraints.find((c) => c.nutrientId === "ca");
  const pC = req.constraints.find((c) => c.nutrientId === "p");
  const seedCa = seed.constraints.find((c) => c.nutrientId === "ca");
  if (
    !caC ||
    !pC ||
    !seedCa ||
    caC.idealTarget === undefined ||
    pC.idealTarget === undefined ||
    seedCa.idealTarget === undefined ||
    pC.idealTarget <= 0
  ) {
    return { requirement: req, changed: false };
  }

  const requiredCaIdeal = Math.round(pC.idealTarget * caPRatio.min * 100) / 100;
  if (caC.idealTarget + 1e-6 >= requiredCaIdeal || seedCa.idealTarget <= caC.idealTarget + 1e-6) {
    return { requirement: req, changed: false };
  }

  const targetCaIdeal =
    caC.max !== undefined ? Math.min(seedCa.idealTarget, caC.max) : seedCa.idealTarget;
  if (targetCaIdeal <= caC.idealTarget + 1e-6) {
    return { requirement: req, changed: false };
  }

  return {
    requirement: {
      ...req,
      constraints: req.constraints.map((c) =>
        c.nutrientId === "ca" ? { ...c, idealTarget: targetCaIdeal } : c,
      ),
    },
    changed: true,
  };
}

export async function hydrateOrSeedDatabase(
  dbName = OPEN_FORMU_DB_NAME,
): Promise<HydratedDatabaseState> {
  if (!isIndexedDbAvailable()) {
    return createDefaultState("memory", [
      "IndexedDB tidak tersedia pada lingkungan ini; berjalan dalam mode memori sementara.",
    ]);
  }

  let db: IDBPDatabase<OpenFormuDbSchema> | null = null;
  try {
    db = await openOpenFormuDb(dbName);
    const [rawIngs, rawReqs, rawRecipes, rawSession, rawPrefs] = await Promise.all([
      db.getAll("ingredients"),
      db.getAll("requirements"),
      db.getAll("recipes"),
      db.get("active_session", "current"),
      db.get("preferences", "user"),
    ]);

    if (rawIngs.length === 0 && rawReqs.length === 0 && rawSession === undefined) {
      return await seedDatabase(db, { includeRecipesAndPrefs: true });
    }

    const warnings: string[] = [];

    const validIngredients: Ingredient[] = [];
    for (const row of rawIngs) {
      const check = validateIngredient(row);
      if (check.ok) {
        validIngredients.push(check.data);
      } else {
        warnings.push(`Data bahan korup dilewati (${check.errors[0] ?? "tidak valid"}).`);
      }
    }

    const validRequirements: Requirement[] = [];
    for (const row of rawReqs) {
      const check = validateRequirement(row);
      if (check.ok) {
        validRequirements.push(check.data);
      } else {
        warnings.push(`Standar kebutuhan korup dilewati (${check.errors[0] ?? "tidak valid"}).`);
      }
    }

    const validRecipes: Recipe[] = [];
    for (const row of rawRecipes) {
      const check = validateFeedJson(row);
      if (check.ok) {
        validRecipes.push(check.data);
      } else {
        warnings.push(`Resep tersimpan korup dilewati (${check.errors[0] ?? "tidak valid"}).`);
      }
    }

    const seedById = new Map(MOCK_INGREDIENTS.map((ing) => [ing.id, ing]));
    const migratedIngredientsToPersist: Ingredient[] = [];
    const finalIngredients: readonly Ingredient[] =
      validIngredients.length > 0
        ? validIngredients.map((ing) => {
            const migrated = migrateLegacyBuiltInIngredient(ing, seedById.get(ing.id));
            if (migrated.changed) {
              migratedIngredientsToPersist.push(migrated.ingredient);
            }
            return migrated.ingredient;
          })
        : MOCK_INGREDIENTS;

    const reqSeedById = new Map(MOCK_REQUIREMENTS.map((req) => [req.id, req]));
    const migratedRequirementsToPersist: Requirement[] = [];
    let finalRequirements: readonly Requirement[] =
      validRequirements.length > 0
        ? validRequirements.map((req) => {
            const migrated = migrateLegacyBuiltInRequirement(req, reqSeedById.get(req.id));
            if (migrated.changed) {
              migratedRequirementsToPersist.push(migrated.requirement);
            }
            return migrated.requirement;
          })
        : MOCK_REQUIREMENTS;
    if (validRequirements.length > 0) {
      const existingReqIds = new Set(finalRequirements.map((r) => r.id));
      const missingSni = MOCK_REQUIREMENTS.filter(
        (r) => r.id.startsWith("sni-") && !existingReqIds.has(r.id),
      );
      if (missingSni.length > 0) {
        finalRequirements = [...finalRequirements, ...missingSni];
        migratedRequirementsToPersist.push(...missingSni);
      }
    }

    if (migratedIngredientsToPersist.length > 0 || migratedRequirementsToPersist.length > 0) {
      try {
        const storesToWrite: ("ingredients" | "requirements")[] = [];
        if (migratedIngredientsToPersist.length > 0) storesToWrite.push("ingredients");
        if (migratedRequirementsToPersist.length > 0) storesToWrite.push("requirements");
        const migrateTx = db.transaction(storesToWrite, "readwrite");
        if (migratedIngredientsToPersist.length > 0) {
          const ingStore = migrateTx.objectStore("ingredients");
          for (const item of migratedIngredientsToPersist) {
            await ingStore.put(item);
          }
        }
        if (migratedRequirementsToPersist.length > 0) {
          const reqStore = migrateTx.objectStore("requirements");
          for (const req of migratedRequirementsToPersist) {
            await reqStore.put(req);
          }
        }
        await migrateTx.done;
      } catch {
        // Graceful no-op bila IndexedDB read-only / kuota penuh
      }
    }
    if (validIngredients.length === 0 && rawIngs.length > 0) {
      warnings.push("Seluruh data bahan korup; katalog awal dipulihkan.");
    }
    if (validRequirements.length === 0 && rawReqs.length > 0) {
      warnings.push("Seluruh standar kebutuhan korup; preset bawaan dipulihkan.");
    }

    const activeSession = parseSessionRecord(rawSession, finalRequirements[0]!.id, warnings);

    let preferences = DEFAULT_PREFERENCES;
    if (rawPrefs !== undefined) {
      const prefCheck = validateUserPreferences(rawPrefs);
      if (prefCheck.ok) {
        preferences = prefCheck.data;
      } else {
        warnings.push("Preferensi pengguna rusak dan dipulihkan ke standar.");
      }
    }

    return {
      ingredients: finalIngredients,
      requirements: finalRequirements,
      savedRecipes: validRecipes,
      activeSession,
      preferences,
      storageMode: "indexeddb",
      warnings,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal membuka IndexedDB";
    return createDefaultState("memory", [
      `IndexedDB tidak dapat diakses (${message}); memakai mode memori sementara.`,
    ]);
  } finally {
    db?.close();
  }
}

export async function saveIngredientsToDb(
  items: readonly Ingredient[],
  dbName = OPEN_FORMU_DB_NAME,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  let db: IDBPDatabase<OpenFormuDbSchema> | null = null;
  try {
    db = await openOpenFormuDb(dbName);
    const tx = db.transaction("ingredients", "readwrite");
    const ops: Array<Promise<unknown>> = [tx.store.clear()];
    for (const item of items) {
      ops.push(tx.store.put(item));
    }
    await Promise.all(ops);
    await tx.done;
  } catch {
    // Graceful no-op pada lingkungan privat / kuota penuh
  } finally {
    db?.close();
  }
}

export async function saveRequirementsToDb(
  items: readonly Requirement[],
  dbName = OPEN_FORMU_DB_NAME,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  let db: IDBPDatabase<OpenFormuDbSchema> | null = null;
  try {
    db = await openOpenFormuDb(dbName);
    const tx = db.transaction("requirements", "readwrite");
    const ops: Array<Promise<unknown>> = [tx.store.clear()];
    for (const item of items) {
      ops.push(tx.store.put(item));
    }
    await Promise.all(ops);
    await tx.done;
  } catch {
    // Graceful no-op
  } finally {
    db?.close();
  }
}

export async function saveRecipesToDb(
  items: readonly Recipe[],
  dbName = OPEN_FORMU_DB_NAME,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  let db: IDBPDatabase<OpenFormuDbSchema> | null = null;
  try {
    db = await openOpenFormuDb(dbName);
    const tx = db.transaction("recipes", "readwrite");
    const ops: Array<Promise<unknown>> = [tx.store.clear()];
    for (const item of items) {
      ops.push(tx.store.put(item));
    }
    await Promise.all(ops);
    await tx.done;
  } catch {
    // Graceful no-op
  } finally {
    db?.close();
  }
}

export async function saveActiveSessionToDb(
  session: ActiveSessionRecord,
  dbName = OPEN_FORMU_DB_NAME,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  let db: IDBPDatabase<OpenFormuDbSchema> | null = null;
  try {
    db = await openOpenFormuDb(dbName);
    await db.put("active_session", session, "current");
  } catch {
    // Graceful no-op
  } finally {
    db?.close();
  }
}

export async function savePreferencesToDb(
  prefs: UserPreferences,
  dbName = OPEN_FORMU_DB_NAME,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  let db: IDBPDatabase<OpenFormuDbSchema> | null = null;
  try {
    db = await openOpenFormuDb(dbName);
    await db.put("preferences", prefs, "user");
  } catch {
    // Graceful no-op
  } finally {
    db?.close();
  }
}

const snapshotSliceBytesCache = new WeakMap<object, number>();
let sharedTextEncoder: TextEncoder | null = null;

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    if (!sharedTextEncoder) {
      sharedTextEncoder = new TextEncoder();
    }
    return sharedTextEncoder.encode(text).length;
  }
  return text.length;
}

function getCachedSliceBytes(value: object): number {
  const cached = snapshotSliceBytesCache.get(value);
  if (cached !== undefined) return cached;
  const bytes = utf8ByteLength(JSON.stringify(value));
  snapshotSliceBytesCache.set(value, bytes);
  return bytes;
}

// Byte overhead of `{"ingredients":,"requirements":,"savedRecipes":,"preferences":}`
const SNAPSHOT_WRAPPER_BYTES = 63;

export function estimateSnapshotBytes(snapshot: {
  readonly ingredients: readonly Ingredient[];
  readonly requirements: readonly Requirement[];
  readonly savedRecipes: readonly Recipe[];
  readonly preferences: UserPreferences;
}): number {
  return (
    SNAPSHOT_WRAPPER_BYTES +
    getCachedSliceBytes(snapshot.ingredients) +
    getCachedSliceBytes(snapshot.requirements) +
    getCachedSliceBytes(snapshot.savedRecipes) +
    getCachedSliceBytes(snapshot.preferences)
  );
}

export async function getStorageStatsFromDb(dbName = OPEN_FORMU_DB_NAME): Promise<StorageStats> {
  if (!isIndexedDbAvailable()) {
    return {
      storageMode: "memory",
      ingredientCount: MOCK_INGREDIENTS.length,
      requirementCount: MOCK_REQUIREMENTS.length,
      recipeCount: MOCK_SAVED_RECIPES.length,
      estimatedBytes: estimateSnapshotBytes({
        ingredients: MOCK_INGREDIENTS,
        requirements: MOCK_REQUIREMENTS,
        savedRecipes: MOCK_SAVED_RECIPES,
        preferences: DEFAULT_PREFERENCES,
      }),
    };
  }

  let db: IDBPDatabase<OpenFormuDbSchema> | null = null;
  try {
    db = await openOpenFormuDb(dbName);
    const [ingredients, requirements, savedRecipes, prefs] = await Promise.all([
      db.getAll("ingredients"),
      db.getAll("requirements"),
      db.getAll("recipes"),
      db.get("preferences", "user"),
    ]);
    return {
      storageMode: "indexeddb",
      ingredientCount: ingredients.length,
      requirementCount: requirements.length,
      recipeCount: savedRecipes.length,
      estimatedBytes: estimateSnapshotBytes({
        ingredients,
        requirements,
        savedRecipes,
        preferences: prefs ?? DEFAULT_PREFERENCES,
      }),
    };
  } catch {
    return {
      storageMode: "memory",
      ingredientCount: MOCK_INGREDIENTS.length,
      requirementCount: MOCK_REQUIREMENTS.length,
      recipeCount: MOCK_SAVED_RECIPES.length,
      estimatedBytes: 0,
    };
  } finally {
    db?.close();
  }
}

export async function resetAllSampleData(
  dbName = OPEN_FORMU_DB_NAME,
): Promise<HydratedDatabaseState> {
  if (!isIndexedDbAvailable()) {
    return createDefaultState("memory");
  }

  let db: IDBPDatabase<OpenFormuDbSchema> | null = null;
  try {
    db = await openOpenFormuDb(dbName);
    return await seedDatabase(db, { includeRecipesAndPrefs: false });
  } catch {
    return createDefaultState("memory");
  } finally {
    db?.close();
  }
}

export async function clearAllUserData(
  dbName = OPEN_FORMU_DB_NAME,
): Promise<HydratedDatabaseState> {
  if (!isIndexedDbAvailable()) {
    return createDefaultState("memory");
  }

  let db: IDBPDatabase<OpenFormuDbSchema> | null = null;
  try {
    db = await openOpenFormuDb(dbName);
    const tx = db.transaction(
      ["ingredients", "requirements", "recipes", "active_session", "preferences"],
      "readwrite",
    );
    await Promise.all([
      tx.objectStore("ingredients").clear(),
      tx.objectStore("requirements").clear(),
      tx.objectStore("recipes").clear(),
      tx.objectStore("active_session").clear(),
      tx.objectStore("preferences").clear(),
    ]);
    await tx.done;
    return await seedDatabase(db, { includeRecipesAndPrefs: true });
  } catch {
    return createDefaultState("memory");
  } finally {
    db?.close();
  }
}
