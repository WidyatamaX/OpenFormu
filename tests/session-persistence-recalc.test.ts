import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, MOCK_INGREDIENTS, MOCK_REQUIREMENTS } from "../src/data/mock-state";
import { usePrototypeStore } from "../src/hooks/use-prototype-store";
import * as solverModule from "../src/solver";
import {
  clearAllUserData,
  hydrateOrSeedDatabase,
  OPEN_FORMU_DB_NAME,
  saveActiveSessionToDb,
  saveIngredientsToDb,
} from "../src/storage";
import type { FormulationResult } from "../src/types";
import { computeDynamicDairyRequirement } from "../src/utils/cattle-requirements";

describe("Bug 1 & Bug 2 Store Regression — Session Persistence, Legacy Self-Heal, Basis Reload & Recalculate", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearAllUserData(OPEN_FORMU_DB_NAME);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Bug 1: Sapi Perah 444 kg / 32 L / 3.6% + edit bahan sesi bertahan identik saat tutup & buka ulang, sementara databaseIngredients tetap bersih", async () => {
    // Siapkan katalog DB dengan salah satu bahan memiliki base priceOverride, phytateP, & stdDev
    // untuk menguji penghapusan (sentinel null) melintasi IndexedDB round-trip.
    const seeded = await hydrateOrSeedDatabase(OPEN_FORMU_DB_NAME);
    const customizedDb = seeded.ingredients.map((ing) =>
      ing.id === "hartadi-pollard"
        ? {
            ...ing,
            priceOverride: 3999,
            phytateP: 0.45,
            stdDev: { cp: 0.9 },
          }
        : ing,
    );
    await saveIngredientsToDb(customizedDb, OPEN_FORMU_DB_NAME);

    const dairy444 = computeDynamicDairyRequirement({
      bodyWeightKg: 444,
      milkKgPerDay: 32,
      fatPct: 3.6,
      standard: "kearl_1982",
      isDryPregnant: false,
    }).requirement;

    const first = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(first.result.current.isHydrated).toBe(true));

    // 1. Pilih Sapi Perah dinamis 444 kg / 32 kg / 3.6%
    act(() => {
      first.result.current.applyDynamicRequirement(dairy444);
    });

    // Pastikan pool ruminansia aktif dan bahan unggas nonaktif
    const activeAfterSelect = first.result.current.ingredients
      .filter((i) => i.isActive !== false)
      .map((i) => i.id)
      .sort();
    expect(activeAfterSelect).toContain("hartadi-rumput-gajah");
    expect(activeAfterSelect).not.toContain("fish-meal-local");

    // 2. Edit sesi: aktifkan bahan tambahan, nonaktifkan 1 bahan starter, edit harga/DM/inklusi/nutrien,
    //    dan hapus base priceOverride + phytateP + stdDev pada hartadi-pollard.
    act(() => {
      first.result.current.updateIngredient("hartadi-jagung-kuning-bk", { isActive: true });
      first.result.current.updateIngredient("hartadi-jerami-padi", { isActive: false });
      first.result.current.updateIngredient("hartadi-rumput-gajah", {
        priceOverride: 925,
        dryMatter: 24.5,
        inclusion: { min: 25, max: 65 },
        nutrients: { cp: 10.4 },
      });
      first.result.current.resetPriceOverride("hartadi-pollard");
    });
    act(() => {
      const currentPollard = first.result.current.ingredients.find(
        (i) => i.id === "hartadi-pollard",
      )!;
      const {
        phytateP: _removedPhytate,
        stdDev: _removedStd,
        ...pollardWithoutOptional
      } = currentPollard;
      void _removedPhytate;
      void _removedStd;
      first.result.current.updateIngredient("hartadi-pollard", pollardWithoutOptional);
    });

    // Tunggu live solver selesai pada basis dry_matter untuk Sapi Perah
    await waitFor(
      () => {
        expect(first.result.current.result.basis).toBe("dry_matter");
        expect(first.result.current.result.composition.length).toBeGreaterThan(0);
        expect(first.result.current.isSolving).toBe(false);
      },
      { timeout: 8000 },
    );

    const beforeActiveIds = first.result.current.ingredients
      .filter((i) => i.isActive !== false)
      .map((i) => i.id)
      .sort();
    const beforeNutrients = new Map(
      first.result.current.result.nutrients.map((n) => [n.nutrientId, n.value]),
    );
    const beforeStatus = first.result.current.result.status;
    const beforeCost = first.result.current.result.costPerKg;

    // Pastikan backup JSON membawa override sesi lengkap dengan sentinel null yang aman di JSON
    const backupParsed = JSON.parse(first.result.current.exportAllBackupJson()) as {
      activeSession: {
        sessionIngredientOverrides?: Record<string, Record<string, unknown>>;
      };
    };
    expect(
      backupParsed.activeSession.sessionIngredientOverrides?.["hartadi-pollard"]?.priceOverride,
    ).toBeNull();
    expect(
      backupParsed.activeSession.sessionIngredientOverrides?.["hartadi-pollard"]?.phytateP,
    ).toBeNull();
    expect(
      backupParsed.activeSession.sessionIngredientOverrides?.["hartadi-pollard"]?.stdDev,
    ).toBeNull();

    // Tunggu debounce 200ms saveActiveSessionToDb selesai menulis ke IndexedDB
    await waitFor(
      async () => {
        const persisted = await hydrateOrSeedDatabase(OPEN_FORMU_DB_NAME);
        expect(persisted.activeSession.activeRequirementOverride?.name).toBe(dairy444.name);
        expect(
          persisted.activeSession.sessionIngredientOverrides?.["hartadi-rumput-gajah"]
            ?.priceOverride,
        ).toBe(925);
        expect(
          persisted.activeSession.sessionIngredientOverrides?.["hartadi-pollard"]?.priceOverride,
        ).toBeNull();
      },
      { timeout: 5000 },
    );

    // databaseIngredients tetap tidak termutasi oleh edit sesi
    const dbGrassBefore = first.result.current.databaseIngredients.find(
      (i) => i.id === "hartadi-rumput-gajah",
    )!;
    expect(dbGrassBefore.priceOverride).toBeUndefined();
    expect(dbGrassBefore.isActive).toBe(false);
    const dbPollardBefore = first.result.current.databaseIngredients.find(
      (i) => i.id === "hartadi-pollard",
    )!;
    expect(dbPollardBefore.priceOverride).toBe(3999);
    expect(dbPollardBefore.phytateP).toBe(0.45);
    expect(dbPollardBefore.stdDev).toEqual({ cp: 0.9 });

    first.unmount();

    // 3. Remount store (simulasi tutup & buka ulang aplikasi)
    const reopened = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(reopened.result.current.isHydrated).toBe(true));

    await waitFor(
      () => {
        expect(reopened.result.current.result.basis).toBe("dry_matter");
        expect(reopened.result.current.result.composition.length).toBeGreaterThan(0);
        expect(reopened.result.current.isSolving).toBe(false);
      },
      { timeout: 8000 },
    );

    // 4. Bandingkan bahan aktif, edit sesi, sentinel terhapus, hasil solver, dan isolasi DB
    const afterActiveIds = reopened.result.current.ingredients
      .filter((i) => i.isActive !== false)
      .map((i) => i.id)
      .sort();
    expect(afterActiveIds).toEqual(beforeActiveIds);

    const reopenedGrass = reopened.result.current.ingredients.find(
      (i) => i.id === "hartadi-rumput-gajah",
    )!;
    expect(reopenedGrass.priceOverride).toBe(925);
    expect(reopenedGrass.dryMatter).toBe(24.5);
    expect(reopenedGrass.inclusion).toEqual({ min: 25, max: 65 });
    expect(reopenedGrass.nutrients.cp).toBe(10.4);

    const reopenedPollard = reopened.result.current.ingredients.find(
      (i) => i.id === "hartadi-pollard",
    )!;
    expect("priceOverride" in reopenedPollard).toBe(false);
    expect("phytateP" in reopenedPollard).toBe(false);
    expect("stdDev" in reopenedPollard).toBe(false);

    // Hasil solver identik (tidak kembali ke 9 bahan unggas dengan PK 26.6% / SK 6.5%)
    expect(reopened.result.current.result.status).toBe(beforeStatus);
    expect(reopened.result.current.result.costPerKg).toBe(beforeCost);
    for (const nutrientId of ["cp", "tdn", "cf", "ee", "ca", "p"]) {
      const afterVal = reopened.result.current.result.nutrients.find(
        (n) => n.nutrientId === nutrientId,
      )?.value;
      expect(afterVal).toBeCloseTo(beforeNutrients.get(nutrientId)!, 4);
    }

    // databaseIngredients tetap bersih setelah reopen
    const dbGrassAfter = reopened.result.current.databaseIngredients.find(
      (i) => i.id === "hartadi-rumput-gajah",
    )!;
    expect(dbGrassAfter.priceOverride).toBeUndefined();
    expect(dbGrassAfter.isActive).toBe(false);
    const dbPollardAfter = reopened.result.current.databaseIngredients.find(
      (i) => i.id === "hartadi-pollard",
    )!;
    expect(dbPollardAfter.priceOverride).toBe(3999);
    expect(dbPollardAfter.phytateP).toBe(0.45);
    expect(dbPollardAfter.stdDev).toEqual({ cp: 0.9 });

    reopened.unmount();
  }, 20000);

  it("Bug 1 Legacy Self-Heal: sesi v1.2.1/v1.3.0 tanpa sessionIngredientOverrides otomatis memulihkan pool Sapi Perah 444/32/3.6, tetapi menghormati {} eksplisit", async () => {
    const dairy444 = computeDynamicDairyRequirement({
      bodyWeightKg: 444,
      milkKgPerDay: 32,
      fatPct: 3.6,
      standard: "kearl_1982",
      isDryPregnant: false,
    }).requirement;

    // Tulis record active_session format legacy (TANPA field sessionIngredientOverrides)
    const rawDb = await openDB(OPEN_FORMU_DB_NAME, 1);
    await rawDb.put(
      "active_session",
      {
        id: "current",
        activeRequirementId: "dynamic-dairy",
        activeRequirementOverride: dairy444,
        config: { ...DEFAULT_CONFIG, activeBasis: "dry_matter" },
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
      "current",
    );
    rawDb.close();

    const healed = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(healed.result.current.isHydrated).toBe(true));

    const activeIds = healed.result.current.ingredients
      .filter((i) => i.isActive !== false)
      .map((i) => i.id);
    expect(activeIds).toContain("hartadi-rumput-gajah");
    expect(activeIds).toContain("hartadi-pollard");
    expect(activeIds).not.toContain("fish-meal-local");
    expect(activeIds).not.toContain("corn-ground");
    healed.unmount();

    // Sekarang simpan record modern dengan sessionIngredientOverrides: {} eksplisit -> JANGAN ditimpa!
    await saveActiveSessionToDb(
      {
        id: "current",
        activeRequirementId: "dynamic-dairy",
        activeRequirementOverride: dairy444,
        config: { ...DEFAULT_CONFIG, activeBasis: "dry_matter" },
        sessionIngredientOverrides: {},
        sessionExtraIngredients: [],
        updatedAt: "2026-12-06T00:00:00.000Z",
      },
      OPEN_FORMU_DB_NAME,
    );

    const respected = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(respected.result.current.isHydrated).toBe(true));
    const respectedActiveIds = respected.result.current.ingredients
      .filter((i) => i.isActive !== false)
      .map((i) => i.id);
    // Karena {} dipertahankan apa adanya, bahan aktif mengikuti MOCK_INGREDIENTS bawaan (corn-ground aktif)
    expect(respectedActiveIds).toContain("corn-ground");
    expect(respectedActiveIds).not.toContain("hartadi-rumput-gajah");
    respected.unmount();
  });

  it("Bug 1 Defensive applyDynamicRequirement: menjaga edit pengguna saat pool cocok, tetapi pulih otomatis bila pool ruminansia BK kosong", async () => {
    const dairyA = computeDynamicDairyRequirement({
      bodyWeightKg: 444,
      milkKgPerDay: 32,
      fatPct: 3.6,
      standard: "kearl_1982",
      isDryPregnant: false,
    }).requirement;
    const dairyB = computeDynamicDairyRequirement({
      bodyWeightKg: 450,
      milkKgPerDay: 34,
      fatPct: 3.7,
      standard: "kearl_1982",
      isDryPregnant: false,
    }).requirement;

    const { result, unmount } = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(result.current.isHydrated).toBe(true));

    act(() => {
      result.current.applyDynamicRequirement(dairyA);
    });
    act(() => {
      result.current.updateIngredient("hartadi-pollard", { priceOverride: 4444 });
    });

    // Update parameter pada preset dinamis sama dengan pool cocok -> override pengguna tetap terjaga
    act(() => {
      result.current.applyDynamicRequirement(dairyB);
    });
    expect(result.current.ingredients.find((i) => i.id === "hartadi-pollard")?.priceOverride).toBe(
      4444,
    );

    // Nonaktifkan semua bahan aktif DM ruminansia lalu panggil applyDynamicRequirement lagi -> pulih otomatis
    const activeDmIds = result.current.ingredients
      .filter((i) => i.isActive !== false && i.basis === "dry_matter")
      .map((i) => i.id);
    act(() => {
      for (const id of activeDmIds) {
        result.current.updateIngredient(id, { isActive: false });
      }
    });
    expect(
      result.current.ingredients.some((i) => i.isActive !== false && i.basis === "dry_matter"),
    ).toBe(false);

    act(() => {
      result.current.applyDynamicRequirement(dairyA);
    });
    expect(
      result.current.ingredients.some(
        (i) => i.isActive !== false && i.id === "hartadi-rumput-gajah",
      ),
    ).toBe(true);
    unmount();
  });

  it("Bug 1 Basis Reload Consistency: konversi BK -> As-Fed bertahan saat reload & balik ke BK memulihkan batas inklusi & target persis", async () => {
    const first = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(first.result.current.isHydrated).toBe(true));

    act(() => {
      first.result.current.selectPreset("beef-fattening");
    });

    const originalCpMin = first.result.current.activeRequirement.constraints.find(
      (c) => c.nutrientId === "cp",
    )?.min;

    await waitFor(
      () => {
        expect(first.result.current.result.basis).toBe("dry_matter");
        expect(first.result.current.result.composition.length).toBeGreaterThan(0);
      },
      { timeout: 6000 },
    );

    act(() => {
      first.result.current.setManualLock("napier-grass", 40);
    });
    expect(first.result.current.config.manualLocks?.["napier-grass"]).toBe(40);

    act(() => {
      first.result.current.setActiveBasis("as_fed");
    });
    expect(first.result.current.config.activeBasis).toBe("as_fed");
    expect(first.result.current.config.manualLocks).toEqual({});
    expect(first.result.current.activeRequirement.basis).toBe("as_fed");
    const scaledNapier = first.result.current.ingredients.find((i) => i.id === "napier-grass")!;
    expect(scaledNapier.inclusion?.max ?? 0).toBeGreaterThan(70);

    // Tunggu persistensi sesi aktif ke IndexedDB
    await waitFor(
      async () => {
        const persisted = await hydrateOrSeedDatabase(OPEN_FORMU_DB_NAME);
        expect(persisted.activeSession.config.activeBasis).toBe("as_fed");
        expect(persisted.activeSession.activeRequirementOverride?.basis).toBe("as_fed");
        expect(persisted.activeSession.basisConversionSnapshot?.baseReq.basis).toBe("dry_matter");
      },
      { timeout: 5000 },
    );
    first.unmount();

    // Reload store lalu toggle kembali ke BK
    const reopened = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(reopened.result.current.isHydrated).toBe(true));
    expect(reopened.result.current.config.activeBasis).toBe("as_fed");
    expect(reopened.result.current.activeRequirement.basis).toBe("as_fed");
    expect(
      reopened.result.current.ingredients.find((i) => i.id === "napier-grass")?.inclusion,
    ).toEqual(scaledNapier.inclusion);

    act(() => {
      reopened.result.current.setActiveBasis("dry_matter");
    });
    expect(reopened.result.current.config.activeBasis).toBe("dry_matter");
    expect(reopened.result.current.activeRequirement.basis).toBe("dry_matter");
    expect(
      reopened.result.current.activeRequirement.constraints.find((c) => c.nutrientId === "cp")?.min,
    ).toBe(originalCpMin);
    expect(
      reopened.result.current.ingredients.find((i) => i.id === "napier-grass")?.inclusion,
    ).toEqual({ min: 30, max: 70 });
    reopened.unmount();
  }, 20000);

  it("Bug 2 Store recalculate(): memicu solveFormulation & recommendVerifiedIngredients ulang segera dan mengabaikan tiket solve basi", async () => {
    const makeMockResult = (cost: number): FormulationResult => ({
      status: "optimal",
      basis: "as_fed",
      costPerKg: cost,
      costPerKgAsFed: cost,
      batchTotalCost: cost * 100,
      batchSizeKg: 100,
      composition: [{ ingredientId: MOCK_INGREDIENTS[0]!.id, fraction: 1 }],
      nutrients: [],
      conflicts: [],
      messages: [],
      solvedAt: new Date().toISOString(),
    });

    let resolveFirst!: (res: FormulationResult) => void;
    const solveSpy = vi
      .spyOn(solverModule, "solveFormulation")
      .mockImplementationOnce(() => Promise.resolve(makeMockResult(7100)))
      .mockImplementationOnce(
        () =>
          new Promise<FormulationResult>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(() => Promise.resolve(makeMockResult(7350)));

    const advisorSpy = vi.spyOn(solverModule, "recommendVerifiedIngredients").mockResolvedValue([]);

    const { result, unmount } = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(result.current.isHydrated).toBe(true));
    await waitFor(() => expect(solveSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.result.costPerKg).toBe(7100));
    await waitFor(() => expect(advisorSpy).toHaveBeenCalledTimes(1));

    // Panggil recalculate() pertama -> mulai in-flight solve #2 yang lambat
    act(() => {
      result.current.recalculate();
    });
    await waitFor(() => expect(solveSpy).toHaveBeenCalledTimes(2));
    expect(result.current.isSolving).toBe(true);

    // Panggil recalculate() kedua sebelum solve #2 selesai -> harus segera menjalankan solve #3
    act(() => {
      result.current.recalculate();
    });
    await waitFor(() => expect(solveSpy).toHaveBeenCalledTimes(3));
    await waitFor(() => {
      expect(result.current.result.costPerKg).toBe(7350);
      expect(result.current.isSolving).toBe(false);
    });
    await waitFor(() => expect(advisorSpy).toHaveBeenCalledTimes(2));

    // Jika solve #2 yang basi baru selesai belakangan, hasilnya wajib diabaikan
    await act(async () => {
      resolveFirst(makeMockResult(9999));
      await Promise.resolve();
    });
    expect(result.current.result.costPerKg).toBe(7350);

    // Pastikan preset standar tetap utuh
    expect(result.current.activeRequirement.id).toBe(MOCK_REQUIREMENTS[0]!.id);
    unmount();
  });

  it("Audit #5/#7/#8: solver tidak jalan sebelum isHydrated, addRequirement membersihkan manualLocks & fractionalObjective tak cocok, dan loadRecipe menyelaraskan basis fallback", async () => {
    const dairy444 = computeDynamicDairyRequirement({
      bodyWeightKg: 444,
      milkKgPerDay: 32,
      fatPct: 3.6,
      standard: "kearl_1982",
      isDryPregnant: false,
    }).requirement;

    // Simpan sesi Sapi Perah dulu ke IndexedDB
    await saveActiveSessionToDb(
      {
        id: "current",
        activeRequirementId: "dynamic-dairy",
        activeRequirementOverride: dairy444,
        config: { ...DEFAULT_CONFIG, activeBasis: "dry_matter" },
        updatedAt: "2026-12-06T12:00:00.000Z",
      },
      OPEN_FORMU_DB_NAME,
    );

    const solveSpy = vi.spyOn(solverModule, "solveFormulation");
    const { result, unmount } = renderHook(() => usePrototypeStore());

    await waitFor(() => expect(result.current.isHydrated).toBe(true));
    await waitFor(() => expect(solveSpy).toHaveBeenCalledTimes(1));
    // Panggilan solver pertama wajib langsung menggunakan sesi Sapi Perah terhidrasi (bukan broiler pra-hidrasi)
    expect(solveSpy.mock.calls[0]?.[1]?.id).toBe("dynamic-dairy");

    // addRequirement membersihkan manualLocks & fractionalObjective yang tidak relevan dengan pool aktif
    act(() => {
      result.current.setManualLock("corn-ground", 40);
      result.current.updatePrecisionConfig({
        fractionalObjective: { mode: "cost_per_nutrient", nutrientId: "custom_nonexistent_nut" },
      });
    });
    expect(result.current.config.manualLocks?.["corn-ground"]).toBe(40);
    expect(result.current.config.fractionalObjective?.nutrientId).toBe("custom_nonexistent_nut");

    act(() => {
      result.current.addRequirement({
        id: "custom-goat-dm",
        name: "Kambing Kustom BK",
        species: "goat",
        basis: "dry_matter",
        constraints: [
          { nutrientId: "cp", min: 14, enabled: true },
          { nutrientId: "tdn", min: 65, enabled: true },
        ],
      });
    });
    expect(result.current.config.activeBasis).toBe("dry_matter");
    expect(result.current.config.manualLocks).toEqual({});
    expect(result.current.config.fractionalObjective).toBeUndefined();

    // loadRecipe pada resep tanpa config tersimpan memakai basis dari found.requirement.basis
    const seeded = await hydrateOrSeedDatabase(OPEN_FORMU_DB_NAME);
    const dmRecipeId = "recipe-dm-no-config";
    const dmRecipeJson = JSON.stringify({
      schemaVersion: 1,
      id: dmRecipeId,
      name: "Resep BK Tanpa Config",
      ingredients: seeded.ingredients.filter((i) => i.id === "hartadi-rumput-gajah"),
      requirement: dairy444,
      result: null,
      createdAt: "2026-12-06T12:00:00.000Z",
      updatedAt: "2026-12-06T12:00:00.000Z",
    });

    // Pastikan loadRecipe juga aman saat resep di DB memang tidak memiliki field `config`
    const rawDb = await openDB(OPEN_FORMU_DB_NAME, 1);
    await rawDb.put("recipes", JSON.parse(dmRecipeJson));
    rawDb.close();
    unmount();

    const reloaded = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(reloaded.result.current.isHydrated).toBe(true));
    act(() => {
      reloaded.result.current.selectPreset("broiler-starter");
    });
    expect(reloaded.result.current.config.activeBasis).toBe("as_fed");

    act(() => {
      reloaded.result.current.loadRecipe(dmRecipeId);
    });
    expect(reloaded.result.current.activeRequirement.basis).toBe("dry_matter");
    expect(reloaded.result.current.config.activeBasis).toBe("dry_matter");
    reloaded.unmount();
  });
});
