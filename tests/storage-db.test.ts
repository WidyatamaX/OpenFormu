import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOCK_INGREDIENTS, MOCK_REQUIREMENTS, MOCK_SAVED_RECIPES } from "../src/data/mock-state";
import type { Ingredient, Requirement } from "../src/types";
import { usePrototypeStore } from "../src/hooks/use-prototype-store";
import {
  clearAllUserData,
  getStorageStatsFromDb,
  hydrateOrSeedDatabase,
  OPEN_FORMU_DB_NAME,
  resetAllSampleData,
  saveActiveSessionToDb,
  saveIngredientsToDb,
  savePreferencesToDb,
  saveRecipesToDb,
} from "../src/storage";
import { serializeRecipeToFeedJson } from "../src/storage/recipeTransfer";
import { parseAndMergeIngredientsCsv } from "../src/utils/ingredientCsvImport";

function makeUniqueDbName(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe("Task 3 — IndexedDB Persistence & Non-Destructive Store Integration (STG-01)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("membuat DB v1 dengan 5 object store & melakukan seed idempoten dataset bawaan termasuk Hartadi + Kearl", async () => {
    const dbName = makeUniqueDbName("openformu-seed");
    const first = await hydrateOrSeedDatabase(dbName);

    expect(first.storageMode).toBe("indexeddb");
    expect(first.ingredients.length).toBe(MOCK_INGREDIENTS.length);
    expect(first.requirements.length).toBe(MOCK_REQUIREMENTS.length);
    expect(first.savedRecipes.length).toBe(MOCK_SAVED_RECIPES.length);

    const rawDb = await openDB(dbName, 1);
    expect(Array.from(rawDb.objectStoreNames).sort()).toEqual([
      "active_session",
      "ingredients",
      "preferences",
      "recipes",
      "requirements",
    ]);
    rawDb.close();

    // Panggilan kedua idempoten — tidak menggandakan record
    const second = await hydrateOrSeedDatabase(dbName);
    expect(second.ingredients.length).toBe(MOCK_INGREDIENTS.length);
    expect(second.requirements.length).toBe(MOCK_REQUIREMENTS.length);
    expect(second.savedRecipes.length).toBe(MOCK_SAVED_RECIPES.length);
  });

  it("menyimpan & memuat ulang perubahan bahan, sesi aktif (override), resep, dan preferensi lintas instansi DB", async () => {
    const dbName = makeUniqueDbName("openformu-persist");
    const initial = await hydrateOrSeedDatabase(dbName);

    const modifiedIngredients = initial.ingredients.map((item) =>
      item.id === "corn-ground" ? { ...item, priceOverride: 6250 } : item,
    );
    await saveIngredientsToDb(modifiedIngredients, dbName);

    await savePreferencesToDb(
      { ...initial.preferences, language: "en", theme: "dark", defaultBatchKg: 250 },
      dbName,
    );

    const customReqOverride = {
      ...initial.requirements[0]!,
      name: "Target Sesi Kustom Broiler",
    };
    await saveActiveSessionToDb(
      {
        id: "current",
        activeRequirementId: initial.activeSession.activeRequirementId,
        activeRequirementOverride: customReqOverride,
        config: { ...initial.activeSession.config, batchSizeKg: 250 },
        updatedAt: "2026-11-15T10:00:00.000Z",
      },
      dbName,
    );

    const customRecipe = {
      ...MOCK_SAVED_RECIPES[0]!,
      id: "recipe-user-custom-1",
      name: "Formula Pengguna Khusus",
    };
    await saveRecipesToDb([...initial.savedRecipes, customRecipe], dbName);

    const reloaded = await hydrateOrSeedDatabase(dbName);
    expect(reloaded.ingredients.find((i) => i.id === "corn-ground")?.priceOverride).toBe(6250);
    expect(reloaded.preferences.language).toBe("en");
    expect(reloaded.preferences.theme).toBe("dark");
    expect(reloaded.activeSession.config.batchSizeKg).toBe(250);
    expect(reloaded.activeSession.activeRequirementOverride?.name).toBe(
      "Target Sesi Kustom Broiler",
    );
    expect(reloaded.savedRecipes.some((r) => r.id === "recipe-user-custom-1")).toBe(true);

    const stats = await getStorageStatsFromDb(dbName);
    expect(stats.storageMode).toBe("indexeddb");
    expect(stats.ingredientCount).toBe(MOCK_INGREDIENTS.length);
    expect(stats.recipeCount).toBe(MOCK_SAVED_RECIPES.length + 1);
    expect(stats.estimatedBytes).toBeGreaterThan(1000);
  });

  it("tahan terhadap record korup di IndexedDB & tetap fallback aman saat indexedDB tidak tersedia", async () => {
    const dbName = makeUniqueDbName("openformu-corrupt");
    await hydrateOrSeedDatabase(dbName);

    // Sisipkan record rusak langsung ke store IndexedDB
    const rawDb = await openDB(dbName, 1);
    await rawDb.put("ingredients", { id: "corrupt-row", name: "", dryMatter: -10, pricePerKg: -5 });
    await rawDb.put("recipes", { id: "corrupt-recipe", schemaVersion: 99, name: "Rusak" });
    rawDb.close();

    const recovered = await hydrateOrSeedDatabase(dbName);
    expect(recovered.ingredients.some((i) => i.id === "corrupt-row")).toBe(false);
    expect(recovered.savedRecipes.some((r) => r.id === "corrupt-recipe")).toBe(false);
    expect(recovered.warnings.length).toBeGreaterThan(0);

    // Fallback aman bila indexedDB tidak tersedia (mode privat / test tanpa shim)
    vi.stubGlobal("indexedDB", undefined);
    const fallback = await hydrateOrSeedDatabase(dbName);
    expect(fallback.storageMode).toBe("memory");
    expect(fallback.ingredients.length).toBe(MOCK_INGREDIENTS.length);
  });

  it("resetAllSampleData menjaga resep tersimpan pengguna, sedangkan clearAllUserData menghapus bersih lalu seed ulang", async () => {
    const dbName = makeUniqueDbName("openformu-reset");
    const seeded = await hydrateOrSeedDatabase(dbName);

    await saveIngredientsToDb(
      seeded.ingredients.map((i) => (i.id === "corn-ground" ? { ...i, priceOverride: 9999 } : i)),
      dbName,
    );
    await saveRecipesToDb(
      [
        ...seeded.savedRecipes,
        {
          ...MOCK_SAVED_RECIPES[0]!,
          id: "user-kept-recipe",
          name: "Resep Tersimpan Milik Peternak",
        },
      ],
      dbName,
    );

    const afterResetSample = await resetAllSampleData(dbName);
    expect(
      afterResetSample.ingredients.find((i) => i.id === "corn-ground")?.priceOverride,
    ).toBeUndefined();
    expect(afterResetSample.savedRecipes.some((r) => r.id === "user-kept-recipe")).toBe(true);

    const afterClearAll = await clearAllUserData(dbName);
    expect(afterClearAll.savedRecipes.some((r) => r.id === "user-kept-recipe")).toBe(false);
    expect(afterClearAll.savedRecipes.length).toBe(MOCK_SAVED_RECIPES.length);
  });

  it("usePrototypeStore: memuat resep secara non-destruktif (backup snapshot 1A), impor .feed.json tanpa kolisi ID, partial CSV merge, & reset priceOverride bersih", async () => {
    await clearAllUserData(OPEN_FORMU_DB_NAME);

    const { result } = renderHook(() => usePrototypeStore());

    await waitFor(
      () => {
        expect(result.current.isHydrated).toBe(true);
      },
      { timeout: 5000 },
    );
    expect(result.current.storageMode).toBe("indexeddb");

    // 1. Modifikasi sesi aktif pengguna dulu agar trigger snapshot backup 1A saat loadRecipe dipanggil
    act(() => {
      result.current.updateIngredient("corn-ground", { priceOverride: 6150 });
    });
    const customFeedJson = serializeRecipeToFeedJson({
      ...MOCK_SAVED_RECIPES[0]!,
      id: "recipe-broiler-hemat", // sengaja tabrakan ID dengan resep bawaan
      name: "Formula Broiler Kiriman Konsultan",
      ingredients: [
        {
          ...MOCK_INGREDIENTS[0]!,
          id: "corn-ground",
          pricePerKg: 5800,
          isActive: true,
        },
        {
          ...MOCK_INGREDIENTS[1]!,
          id: "sbm-44",
          pricePerKg: 11200,
          isActive: true,
        },
      ],
      requirement: {
        ...MOCK_REQUIREMENTS[0]!,
        constraints: MOCK_REQUIREMENTS[0]!.constraints.map((c) =>
          c.nutrientId === "cp" ? { ...c, min: 22.5 } : c,
        ),
      },
    });

    // 2. Impor .feed.json -> harus menghasilkan ID unik baru dan masuk daftar resep
    let importOutcome: ReturnType<typeof result.current.importFeedJson> | undefined;
    act(() => {
      importOutcome = result.current.importFeedJson(customFeedJson);
    });
    expect(importOutcome?.ok).toBe(true);
    if (importOutcome?.ok) {
      expect(importOutcome.data.wasIdRenamed).toBe(true);
      expect(importOutcome.data.recipe.id).not.toBe("recipe-broiler-hemat");
    }
    const importedId = importOutcome?.ok ? importOutcome.data.recipe.id : "";

    // 3. loadRecipe (1A):
    // - buat auto-backup sesi aktif sebelum diganti
    // - jangan hapus bahan katalog lain (jadikan isActive: false)
    // - jangan timpa preset induk MOCK_REQUIREMENTS[0] ("broiler-starter")
    const countBeforeLoad = result.current.recipes.length;
    act(() => {
      result.current.loadRecipe(importedId);
    });

    expect(result.current.recipes.length).toBeGreaterThanOrEqual(countBeforeLoad + 1);
    expect(result.current.recipes.some((r) => r.name.includes("Backup Sesi"))).toBe(true);
    expect(result.current.ingredients.length).toBe(MOCK_INGREDIENTS.length);
    expect(result.current.ingredients.find((i) => i.id === "fish-meal-local")?.isActive).toBe(
      false,
    );
    expect(
      result.current.activeRequirement.constraints.find((c) => c.nutrientId === "cp")?.min,
    ).toBe(22.5);

    // Pastikan preset master tetap utuh saat kembali memilih preset broiler-starter
    act(() => {
      result.current.selectPreset("broiler-starter");
    });
    expect(
      result.current.activeRequirement.constraints.find((c) => c.nutrientId === "cp")?.min,
    ).toBe(21);

    // 4. resetPriceOverride tidak meninggalkan key `priceOverride: undefined`
    act(() => {
      result.current.updateIngredient("corn-ground", { priceOverride: 6300 });
    });
    expect("priceOverride" in result.current.ingredients.find((i) => i.id === "corn-ground")!).toBe(
      true,
    );
    act(() => {
      result.current.resetPriceOverride("corn-ground");
    });
    const cornReset = result.current.ingredients.find((i) => i.id === "corn-ground")!;
    expect("priceOverride" in cornReset).toBe(false);

    // 5. Partial CSV merge import via store
    const csvResult = parseAndMergeIngredientsCsv(
      "Nama Bahan;Harga/kg;BK %;PK (%)\nJagung Giling Kuning;5.750;88,5;9,1",
      result.current.ingredients,
    );
    expect(csvResult.errors).toEqual([]);
    act(() => {
      result.current.importIngredients(csvResult.ingredients);
    });
    const cornAfterCsv = result.current.ingredients.find((i) => i.id === "corn-ground")!;
    expect(cornAfterCsv.pricePerKg).toBe(5750);
    expect(cornAfterCsv.nutrients.lys).toBe(0.26);
  });

  it("melakukan backfill non-destruktif nutrien BETN pada bahan tersimpan lama tanpa menimpa harga pengguna", async () => {
    const dbName = makeUniqueDbName("openformu-betn-backfill");
    const seeded = await hydrateOrSeedDatabase(dbName);

    // Simulasikan record lama sebelum kolom betn ada + punya priceOverride pengguna
    const legacyIngredients = seeded.ingredients.map((ing) => {
      if (ing.id !== "hartadi-rumput-gajah") return ing;
      const { betn: _removed, ...restNutrients } = ing.nutrients;
      return {
        ...ing,
        priceOverride: 650,
        nutrients: restNutrients,
      };
    });
    await saveIngredientsToDb(legacyIngredients, dbName);

    const hydrated = await hydrateOrSeedDatabase(dbName);
    const napier = hydrated.ingredients.find((i) => i.id === "hartadi-rumput-gajah");
    expect(napier).toBeDefined();
    expect(napier?.priceOverride).toBe(650);
    expect(typeof napier?.nutrients.betn).toBe("number");
  });

  it("R6 Store Separation: edit sesi formulasi (updateIngredient, TSV batch) tidak mengubah databaseIngredients/IndexedDB dan reset bersih saat selectPreset/reset", async () => {
    await clearAllUserData(OPEN_FORMU_DB_NAME);

    const { result } = renderHook(() => usePrototypeStore());
    await waitFor(() => {
      expect(result.current.isHydrated).toBe(true);
    });

    const originalCorn = result.current.databaseIngredients.find((i) => i.id === "corn-ground")!;
    const originalPrice = originalCorn.pricePerKg;
    const originalCp = originalCorn.nutrients.cp;

    // 1. Edit sesi via updateIngredient (harga, BK, nutrien, inklusi) -> databaseIngredients & IndexedDB tidak berubah
    act(() => {
      result.current.updateIngredient("corn-ground", {
        priceOverride: 6999,
        dryMatter: 91.5,
        nutrients: { ...originalCorn.nutrients, cp: 11.2 },
        inclusion: { min: 15, max: 65 },
      });
    });

    expect(result.current.sessionModifiedIngredientIds.has("corn-ground")).toBe(true);
    const sessionCorn = result.current.ingredients.find((i) => i.id === "corn-ground")!;
    expect(sessionCorn.priceOverride).toBe(6999);
    expect(sessionCorn.dryMatter).toBe(91.5);
    expect(sessionCorn.nutrients.cp).toBe(11.2);
    expect(sessionCorn.inclusion).toEqual({ min: 15, max: 65 });

    const dbCornAfterEdit = result.current.databaseIngredients.find((i) => i.id === "corn-ground")!;
    expect(dbCornAfterEdit.priceOverride).toBeUndefined();
    expect(dbCornAfterEdit.dryMatter).toBe(originalCorn.dryMatter);
    expect(dbCornAfterEdit.nutrients.cp).toBe(originalCp);

    const persistedAfterSessionEdit = await hydrateOrSeedDatabase(OPEN_FORMU_DB_NAME);
    const idbCorn = persistedAfterSessionEdit.ingredients.find((i) => i.id === "corn-ground")!;
    expect(idbCorn.priceOverride).toBeUndefined();
    expect(idbCorn.pricePerKg).toBe(originalPrice);
    expect(idbCorn.nutrients.cp).toBe(originalCp);

    // 2. toggleIngredientActive tidak menandai bahan sebagai session-value-modified
    act(() => {
      result.current.toggleIngredientActive("sbm-44", false);
    });
    expect(result.current.sessionModifiedIngredientIds.has("sbm-44")).toBe(false);
    act(() => {
      result.current.toggleIngredientActive("sbm-44", true);
    });

    // 3. batchUpdateSessionIngredients (TSV paste formulasi) masuk ke override sesi, bukan databaseIngredients
    const batchTarget = result.current.ingredients.map((ing) =>
      ing.id === "sbm-44" ? { ...ing, pricePerKg: 12345 } : ing,
    );
    act(() => {
      result.current.batchUpdateSessionIngredients(batchTarget);
    });
    expect(result.current.sessionModifiedIngredientIds.has("sbm-44")).toBe(true);
    expect(result.current.ingredients.find((i) => i.id === "sbm-44")?.pricePerKg).toBe(12345);
    expect(result.current.databaseIngredients.find((i) => i.id === "sbm-44")?.pricePerKg).not.toBe(
      12345,
    );

    // 4. resetIngredientSessionEdit mengembalikan 1 bahan ke databaseIngredients
    act(() => {
      result.current.resetIngredientSessionEdit("corn-ground");
    });
    expect(result.current.sessionModifiedIngredientIds.has("corn-ground")).toBe(false);
    expect(result.current.ingredients.find((i) => i.id === "corn-ground")?.nutrients.cp).toBe(
      originalCp,
    );
    expect(result.current.sessionModifiedIngredientIds.has("sbm-44")).toBe(true);

    // 5. selectPreset (sesi baru) membersihkan seluruh temporary overrides tanpa bocor
    const nextPresetId = result.current.requirements[1]!.id;
    act(() => {
      result.current.selectPreset(nextPresetId);
    });
    expect(result.current.sessionModifiedIngredientIds.size).toBe(0);
    expect(result.current.ingredients.find((i) => i.id === "sbm-44")?.pricePerKg).toBe(
      result.current.databaseIngredients.find((i) => i.id === "sbm-44")?.pricePerKg,
    );

    // 5b. resetAllSessionIngredientEdits membersihkan semua edit sesi aktif sekaligus
    act(() => {
      result.current.updateIngredient("corn-ground", { dryMatter: 92 });
      result.current.updateIngredient("sbm-44", { priceOverride: 11900 });
    });
    expect(result.current.sessionModifiedIngredientIds.size).toBe(2);
    act(() => {
      result.current.resetAllSessionIngredientEdits();
    });
    expect(result.current.sessionModifiedIngredientIds.size).toBe(0);

    // 6. saveDatabaseIngredientEdit: duplikasi root -> (Custom User 1) persisten di DB & edit custom di tempat
    const customCopy = {
      ...originalCorn,
      id: "custom-corn-r6",
      name: `${originalCorn.name} (Custom User 1)`,
      pricePerKg: 6200,
      isCustom: true,
      source: "custom",
    };
    act(() => {
      result.current.saveDatabaseIngredientEdit(customCopy, originalCorn);
    });
    expect(result.current.databaseIngredients.some((i) => i.id === "custom-corn-r6")).toBe(true);
    expect(result.current.databaseIngredients.find((i) => i.id === "corn-ground")?.pricePerKg).toBe(
      originalPrice,
    );

    await waitFor(async () => {
      const persistedAfterDbEdit = await hydrateOrSeedDatabase(OPEN_FORMU_DB_NAME);
      expect(persistedAfterDbEdit.ingredients.some((i) => i.id === "custom-corn-r6")).toBe(true);
    });

    act(() => {
      result.current.saveDatabaseIngredientEdit({ ...customCopy, pricePerKg: 6450 });
    });
    expect(
      result.current.databaseIngredients.find((i) => i.id === "custom-corn-r6")?.pricePerKg,
    ).toBe(6450);
  });

  it("migrasi non-destruktif pengguna lama: memperbaiki bahan korup Hartadi/hewan/cpo-oil & ca.idealTarget Kearl tanpa menimpa harga/edit pengguna", async () => {
    const dbName = makeUniqueDbName("openformu-legacy-migration");
    const seeded = await hydrateOrSeedDatabase(dbName);

    // Simulasikan IndexedDB pengguna lama dengan data korup pra-audit + edit harga/aktif/custom_* milik pengguna
    const legacyIngredients = seeded.ingredients.map((ing) => {
      if (ing.id === "hartadi-t12-0459") {
        return {
          ...ing,
          pricePerKg: 4321,
          priceOverride: 4500,
          isActive: true,
          nutrients: { ...ing.nutrients, ee: 52.3, betn: 16.4, custom_my_tag: 7.5 },
        };
      }
      if (ing.id === "hartadi-t12-0043") {
        return {
          ...ing,
          dryMatter: 86,
          priceOverride: 550,
          nutrients: { ...ing.nutrients, cp: 2.0, cf: 5.9, betn: 88.5 },
        };
      }
      if (ing.id === "hartadi-t12-0455") {
        return {
          ...ing,
          priceOverride: 18500,
          nutrients: { ...ing.nutrients, p: 4.65, avp: 1.535, ndf: 4.7, adf: 1.6 },
        };
      }
      if (ing.id === "cpo-oil") {
        return {
          ...ing,
          priceOverride: 15900,
          nutrients: { ...ing.nutrients, liquid_fat: 100 },
        };
      }
      return ing;
    });
    await saveIngredientsToDb(legacyIngredients, dbName);

    // Simulasikan preset Kearl lama dengan kontradiksi ca.idealTarget / p.idealTarget < 1.2
    const rawDb = await openDB(dbName, 1);
    const kearlPreset = seeded.requirements.find((r) => r.id === "kearl82-t14-lact-12wk-400")!;
    const legacyKearl = {
      ...kearlPreset,
      constraints: kearlPreset.constraints.map((c) =>
        c.nutrientId === "ca"
          ? { ...c, idealTarget: 0.3 }
          : c.nutrientId === "p"
            ? { ...c, idealTarget: 0.32 }
            : c,
      ),
    };
    await rawDb.put("requirements", legacyKearl);
    rawDb.close();

    const migrated = await hydrateOrSeedDatabase(dbName);

    const pollard = migrated.ingredients.find((i) => i.id === "hartadi-t12-0459")!;
    expect(pollard.nutrients.ee).toBeLessThan(10);
    expect(pollard.pricePerKg).toBe(4321);
    expect(pollard.priceOverride).toBe(4500);
    expect(pollard.isActive).toBe(true);
    expect(pollard.nutrients["custom_my_tag"]).toBe(7.5);

    const signalgrass = migrated.ingredients.find((i) => i.id === "hartadi-t12-0043")!;
    expect(signalgrass.dryMatter).toBeLessThan(40);
    expect(signalgrass.priceOverride).toBe(550);

    const tuna = migrated.ingredients.find((i) => i.id === "hartadi-t12-0455")!;
    expect(tuna.nutrients.avp!).toBeGreaterThan(3.5);
    expect(tuna.nutrients.ndf ?? 0).toBe(0);
    expect(tuna.nutrients.adf ?? 0).toBe(0);
    expect(tuna.priceOverride).toBe(18500);

    const cpo = migrated.ingredients.find((i) => i.id === "cpo-oil")!;
    expect(cpo.nutrients.liquid_fat).toBe(99.5);
    expect(cpo.priceOverride).toBe(15900);

    const migratedKearl = migrated.requirements.find((r) => r.id === "kearl82-t14-lact-12wk-400")!;
    const caIdeal = migratedKearl.constraints.find((c) => c.nutrientId === "ca")!.idealTarget!;
    const pIdeal = migratedKearl.constraints.find((c) => c.nutrientId === "p")!.idealTarget!;
    expect(caIdeal / pIdeal).toBeGreaterThanOrEqual(1.2 - 1e-6);

    // Pastikan hasil migrasi juga tersimpan kembali ke IndexedDB (tidak hanya in-memory)
    const rawCheckDb = await openDB(dbName, 1);
    const persistedPollard = (await rawCheckDb.get("ingredients", "hartadi-t12-0459")) as
      Ingredient | undefined;
    const persistedKearl = (await rawCheckDb.get("requirements", "kearl82-t14-lact-12wk-400")) as
      Requirement | undefined;
    rawCheckDb.close();
    expect(persistedPollard?.nutrients.ee).toBeLessThan(10);
    expect(persistedKearl?.constraints.find((c) => c.nutrientId === "ca")?.idealTarget).toBe(
      caIdeal,
    );
  });

  it("menyimpan & memulihkan sessionIngredientOverrides (termasuk sentinel null penghapusan), sessionExtraIngredients, & basisConversionSnapshot serta tahan data korup", async () => {
    const dbName = makeUniqueDbName("openformu-session-overrides");
    const seeded = await hydrateOrSeedDatabase(dbName);

    const extraFeed: Ingredient = {
      ...MOCK_INGREDIENTS[0]!,
      id: "session-extra-silase-1",
      name: "Silase Jagung Sesi",
      category: "forage",
      pricePerKg: 1400,
      dryMatter: 32,
      basis: "dry_matter",
      isActive: true,
      nutrients: { cp: 8.4, tdn: 66, ee: 3.1, cf: 23.5, ca: 0.25, p: 0.22 },
      source: "Resep Impor",
    };

    await saveActiveSessionToDb(
      {
        id: "current",
        activeRequirementId: "beef-fattening",
        activeRequirementOverride: seeded.requirements.find((r) => r.id === "beef-fattening")!,
        config: { ...seeded.activeSession.config, activeBasis: "dry_matter" },
        sessionIngredientOverrides: {
          "corn-ground": {
            isActive: false,
            pricePerKg: 5900,
            priceOverride: null,
            dryMatter: 90.5,
            inclusion: { min: 5, max: 55 },
            nutrients: { cp: 9.4, trp: null, dcad: -45 },
            phytateP: null,
            stdDev: null,
            zeroInclusionRule: { enforceNonZero: true, minIfSelected: 2 },
          },
          "sbm-44": {
            isActive: true,
            priceOverride: 8750,
            phytateP: 0.35,
            stdDev: { cp: 1.2 },
            zeroInclusionRule: null,
          },
          "hartadi-rumput-gajah": {
            isActive: true,
            stdDev: {},
          },
        },
        sessionExtraIngredients: [extraFeed],
        basisConversionSnapshot: {
          baseReq: seeded.requirements[0]!,
          refDmPct: 88.5,
          prevInclusionById: {
            "napier-grass": { min: 30, max: 70 },
            "corn-ground": null,
          },
        },
        updatedAt: "2026-12-06T12:00:00.000Z",
      },
      dbName,
    );

    const hydrated = await hydrateOrSeedDatabase(dbName);
    expect(hydrated.warnings).toEqual([]);
    const ov = hydrated.activeSession.sessionIngredientOverrides;
    expect(ov).toBeDefined();
    expect(ov?.["corn-ground"]).toEqual({
      isActive: false,
      pricePerKg: 5900,
      priceOverride: null,
      dryMatter: 90.5,
      inclusion: { min: 5, max: 55 },
      nutrients: { cp: 9.4, trp: null, dcad: -45 },
      phytateP: null,
      stdDev: null,
      zeroInclusionRule: { enforceNonZero: true, minIfSelected: 2 },
    });
    expect(ov?.["sbm-44"]).toEqual({
      isActive: true,
      priceOverride: 8750,
      phytateP: 0.35,
      stdDev: { cp: 1.2 },
      zeroInclusionRule: null,
    });
    expect(ov?.["hartadi-rumput-gajah"]).toEqual({
      isActive: true,
      stdDev: {},
    });
    expect(hydrated.activeSession.sessionExtraIngredients).toHaveLength(1);
    expect(hydrated.activeSession.sessionExtraIngredients?.[0]?.id).toBe("session-extra-silase-1");
    expect(hydrated.activeSession.basisConversionSnapshot?.refDmPct).toBe(88.5);
    expect(
      hydrated.activeSession.basisConversionSnapshot?.prevInclusionById?.["corn-ground"],
    ).toBeNull();

    // Uji ketahanan terhadap field override korup (NaN, Infinity, DM negatif, min > max, tipe salah)
    const rawDb = await openDB(dbName, 1);
    await rawDb.put(
      "active_session",
      {
        id: "current",
        activeRequirementId: "broiler-starter",
        config: seeded.activeSession.config,
        sessionIngredientOverrides: {
          "corn-ground": {
            isActive: false,
            dryMatter: -12,
            pricePerKg: Number.POSITIVE_INFINITY,
            priceOverride: Number.NaN,
            inclusion: { min: 70, max: 20 },
            nutrients: { cp: -4, lys: Number.NaN, ee: 4.2, dcad: -30 },
            phytateP: 150,
            stdDev: { cp: -1, met: 0.2 },
          },
          "bad-entry": "bukan-objek",
          constructor: { isActive: true },
        },
        sessionExtraIngredients: [
          extraFeed,
          { id: "corrupt-extra", name: "", dryMatter: 0, pricePerKg: -100 },
        ],
        basisConversionSnapshot: { baseReq: null, refDmPct: -5 },
        updatedAt: "2026-12-06T12:05:00.000Z",
      },
      "current",
    );
    rawDb.close();

    const sanitized = await hydrateOrSeedDatabase(dbName);
    expect(sanitized.warnings.length).toBeGreaterThan(0);
    const cornSanitized = sanitized.activeSession.sessionIngredientOverrides?.["corn-ground"];
    expect(cornSanitized).toEqual({
      isActive: false,
      nutrients: { ee: 4.2, dcad: -30 },
      stdDev: { met: 0.2 },
    });
    expect(sanitized.activeSession.sessionIngredientOverrides?.["bad-entry"]).toBeUndefined();
    expect(
      Object.prototype.hasOwnProperty.call(
        sanitized.activeSession.sessionIngredientOverrides ?? {},
        "constructor",
      ),
    ).toBe(false);
    expect(sanitized.activeSession.sessionExtraIngredients).toHaveLength(1);
    expect(sanitized.activeSession.basisConversionSnapshot).toBeUndefined();

    // Uji pembedaan record legacy (tanpa properti sessionIngredientOverrides) vs record modern kosong ({})
    const rawDbLegacy = await openDB(dbName, 1);
    await rawDbLegacy.put(
      "active_session",
      {
        id: "current",
        activeRequirementId: "broiler-starter",
        config: seeded.activeSession.config,
        updatedAt: "2026-12-06T12:10:00.000Z",
      },
      "current",
    );
    rawDbLegacy.close();

    const legacyHydrated = await hydrateOrSeedDatabase(dbName);
    expect(legacyHydrated.activeSession.sessionIngredientOverrides).toBeUndefined();

    await saveActiveSessionToDb(
      {
        id: "current",
        activeRequirementId: "broiler-starter",
        config: seeded.activeSession.config,
        sessionIngredientOverrides: {},
        sessionExtraIngredients: [],
        updatedAt: "2026-12-06T12:11:00.000Z",
      },
      dbName,
    );
    const emptyModernHydrated = await hydrateOrSeedDatabase(dbName);
    expect(emptyModernHydrated.activeSession.sessionIngredientOverrides).toEqual({});
  });
});
