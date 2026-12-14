import "fake-indexeddb/auto";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConflictDiagnosticsBanner } from "../src/components/analytics/ConflictDiagnosticsBanner";
import { ResultsPanel } from "../src/components/analytics/ResultsPanel";
import { WhatIfManualLock } from "../src/components/analytics/WhatIfManualLock";
import { RequirementLibraryPage } from "../src/components/database/RequirementLibraryPage";
import { NutrientStatusBadge } from "../src/components/formulation/NutrientStatusBadge";
import { NutrientTargetsPanel } from "../src/components/formulation/NutrientTargetsPanel";
import {
  computeNutrientProximityColors,
  computeNutrientProximityMeter,
} from "../src/components/formulation/nutrient-proximity";
import { ExportDialog } from "../src/components/recipes/ExportDialog";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  evaluateMockFormulation,
} from "../src/data/mock-state";
import { usePrototypeStore } from "../src/hooks/use-prototype-store";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import type { IngredientSuggestion } from "../src/solver/ingredientAdvisor";
import { solveFormulationWithRunner } from "../src/solver/solveFormulation";
import { hydrateOrSeedDatabase, saveRecipesToDb } from "../src/storage/db";
import { neutralizeSpreadsheetFormula } from "../src/storage/exportCsvXlsx";
import { generateFormulationPdf, generateRecipePdf } from "../src/storage/exportPdf";
import type { FormulationResult, Ingredient, Nutrient, Recipe, Requirement } from "../src/types";
import { computeDynamicBeefRequirement } from "../src/utils/cattle-requirements";
import { validateFeedJson, validateIngredient, validateRequirement } from "../src/utils/validators";

describe("UI, Store, Storage, Mock & Export Audit Fixes", () => {
  it("Critical #1: 9/9 preset Konsentrat Ruminansia SNI (3148 & 8819) memakai starter konsentrat tanpa hijauan dan langsung optimal di Range & Single", async () => {
    const { result, unmount } = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(result.current.isHydrated).toBe(true));

    const concPresets = MOCK_REQUIREMENTS.filter(
      (r) => r.id.startsWith("sni-3148") || r.id.startsWith("sni-8819"),
    );
    expect(concPresets.length).toBe(9);

    for (const preset of concPresets) {
      act(() => {
        result.current.selectPreset(preset.id);
      });
      const activeIngs = result.current.ingredients.filter((i) => i.isActive !== false);
      expect(activeIngs.some((i) => i.category === "forage")).toBe(false);

      for (const mode of ["range", "single"] as const) {
        const solved = await solveFormulationWithRunner(
          result.current.ingredients,
          result.current.activeRequirement,
          { ...result.current.config, targetInputMode: mode },
          solveLpInNode,
        );
        if (mode === "range") {
          expect(solved.status).toBe("optimal");
        } else {
          // Mode 1 Angka jujur: tidak pernah infeasible, optimal bila 0 nutrien merah,
          // atau near_feasible bila TDN konsentrat starter (>72% BK) melampaui target titik tunggal +2,5%.
          expect(solved.status).not.toBe("infeasible");
          const redCount = solved.nutrients.filter(
            (n) => n.status === "below_min" || n.status === "above_max",
          ).length;
          expect(solved.status).toBe(redCount === 0 ? "optimal" : "near_feasible");
        }
      }
    }
    unmount();
  }, 30000);

  it("Critical #3: WhatIfManualLock mengunci slider/input ke [min, max] bahan & ResultsPanel menyediakan tombol pemulihan Reset Kunci What-If saat infeasible/error", async () => {
    const user = userEvent.setup();
    const onSetManualLock = vi.fn();
    const onClearManualLocks = vi.fn();
    const premix = MOCK_INGREDIENTS.find((i) => i.id === "premix-vitmin")!;
    const napier = MOCK_INGREDIENTS.find((i) => i.id === "napier-grass")!;
    const activePair: readonly Ingredient[] = [
      { ...premix, isActive: true },
      { ...napier, isActive: true },
    ];

    render(
      <WhatIfManualLock
        ingredients={activePair}
        composition={[
          { ingredientId: premix.id, fraction: 0.005 },
          { ingredientId: napier.id, fraction: 0.5 },
        ]}
        manualLocks={{}}
        language="id"
        onSetManualLock={onSetManualLock}
        onClearLocks={onClearManualLocks}
      />,
    );

    const napierSlider = screen.getByLabelText(/Slider What-If Rumput Gajah/i);
    expect(napierSlider).toHaveAttribute("min", "30");
    expect(napierSlider).toHaveAttribute("max", "70");

    const premixSlider = screen.getByLabelText(/Slider What-If Premix/i);
    expect(premixSlider).toHaveAttribute("min", "0.5");
    expect(premixSlider).toHaveAttribute("max", "0.5");

    // Saat infeasible + ada manualLocks aktif, ResultsPanel tetap menampilkan tombol pemulihan
    const infeasibleResult: FormulationResult = {
      status: "infeasible",
      basis: "as_fed",
      costPerKg: null,
      batchTotalCost: null,
      batchSizeKg: 100,
      composition: [],
      nutrients: [],
      conflicts: [
        {
          code: "INCLUSION_SUM_EXCEEDS_100",
          severity: "error",
          message: "Total kunci What-If melebihi 100%.",
        },
      ],
      messages: [],
      solvedAt: new Date().toISOString(),
    };

    render(
      <ResultsPanel
        result={infeasibleResult}
        ingredients={MOCK_INGREDIENTS}
        allNutrients={MOCK_NUTRIENTS}
        requirement={MOCK_REQUIREMENTS[0]!}
        config={{ ...DEFAULT_CONFIG, manualLocks: { "corn-ground": 70, "sbm-44": 40 } }}
        language="id"
        onSetBatchSize={vi.fn()}
        onToggleElastic={vi.fn()}
        onSetManualLock={vi.fn()}
        onClearManualLocks={onClearManualLocks}
      />,
    );

    const resetBtn = screen.getByRole("button", { name: /Reset Semua Kunci What-If/i });
    await user.click(resetBtn);
    expect(onClearManualLocks).toHaveBeenCalledTimes(1);
  });

  it("Major #1: Warna progress bar menghormati status pelanggaran (merah), mendukung SK broiler/DCAD negatif/ANF kustom, dan netral pada baris nonaktif", () => {
    // Pelanggaran 3% (pct=97) WAJIB berada di spektrum merah (hue <= 14), tidak pernah hijau!
    const redOver = computeNutrientProximityColors(97, { status: "above_max", isOver: true });
    const redUnder = computeNutrientProximityColors(95, { status: "below_min", isOver: false });
    expect(redOver.hue).toBeLessThanOrEqual(14);
    expect(redUnder.hue).toBeLessThanOrEqual(14);

    // SK Broiler rendah (3.1% vs max 5.0%) -> 100% exact
    expect(
      computeNutrientProximityMeter({
        actual: 3.1,
        min: undefined,
        max: 5.0,
        singleMode: false,
        singleTarget: null,
        isUpperOnly: true,
        status: "met",
        nutrientId: "cf",
        species: "broiler",
      }),
    ).toEqual({ pct: 100, tone: "exact", isOver: false });

    // DCAD negatif (<= -50) pada aktual -120 -> 100% exact
    expect(
      computeNutrientProximityMeter({
        actual: -120,
        min: undefined,
        max: -50,
        singleMode: false,
        singleTarget: null,
        isUpperOnly: true,
        status: "met",
        nutrientId: "dcad",
        species: "cattle_dairy",
      }),
    ).toEqual({ pct: 100, tone: "exact", isOver: false });

    // Custom ANF (aflatoksin) rendah -> 100% exact
    expect(
      computeNutrientProximityMeter({
        actual: 2,
        min: undefined,
        max: 20,
        singleMode: true,
        singleTarget: 20,
        isUpperOnly: true,
        status: "met",
        nutrientId: "custom_aflatoksin",
        customNutrient: { name: "Aflatoksin B1", tier: "basic" },
      }),
    ).toEqual({ pct: 100, tone: "exact", isOver: false });

    // Baris nonaktif / unconstrained -> neutral (0%)
    expect(
      computeNutrientProximityMeter({
        actual: 1.5,
        min: 1.0,
        max: 2.0,
        singleMode: false,
        singleTarget: null,
        isUpperOnly: false,
        status: "unconstrained",
        enabled: false,
        nutrientId: "thr",
      }),
    ).toEqual({ pct: 0, tone: "neutral", isOver: false });

    // Mode 1 Angka berstatus "met" dalam +2.5% -> tone "exact", bukan "over"
    const singleMetPlus2 = computeNutrientProximityMeter({
      actual: 21.4,
      min: 21,
      max: undefined,
      singleMode: true,
      singleTarget: 21,
      isUpperOnly: false,
      status: "met",
      nutrientId: "cp",
    });
    expect(singleMetPlus2.tone).toBe("exact");
    expect(singleMetPlus2.isOver).toBe(false);
  });

  it("Major #2 & #3: ResultsPanel menerapkan toleransi SLP per-nutrien & menampilkan DCAD/dEB aktif di Mode Dasar", () => {
    const reqWithDcad: Requirement = {
      id: "req-slp-dcad",
      name: "Sapi Perah Close-Up",
      species: "cattle_dairy",
      basis: "dry_matter",
      constraints: [
        { nutrientId: "cp", min: 14.0, enabled: true },
        { nutrientId: "ca", max: 1.0, enabled: true },
        { nutrientId: "dcad", max: -50, enabled: true },
      ],
    };
    const slpResult: FormulationResult = {
      status: "near_feasible",
      basis: "dry_matter",
      costPerKg: 4500,
      costPerKgAsFed: 4000,
      batchTotalCost: 400000,
      batchSizeKg: 100,
      stochasticIterations: 4,
      composition: [{ ingredientId: "corn-ground", fraction: 1, asFedFraction: 1, weightKg: 100 }],
      nutrients: [
        // cp punya stochasticMargin > 0 dan aktual - margin = 13.85 < 14.0 -> WAJIB Kurang (0% tol SLP)
        {
          nutrientId: "cp",
          value: 14.25,
          min: 14.0,
          stochasticMargin: 0.4,
          status: "below_min",
          deviation: -0.15,
        },
        // ca deterministik (tanpa stochasticMargin) di 1.015 (+1.5% <= +2.5%) -> WAJIB Terpenuhi
        { nutrientId: "ca", value: 1.015, max: 1.0, status: "met" },
        // dcad aktif di mode dasar -> harus tampil & Terpenuhi
        { nutrientId: "dcad", value: -85, max: -50, status: "met" },
      ],
      messages: [],
      solvedAt: new Date().toISOString(),
    };

    render(
      <>
        <ResultsPanel
          result={slpResult}
          ingredients={MOCK_INGREDIENTS}
          allNutrients={MOCK_NUTRIENTS}
          requirement={reqWithDcad}
          config={{
            ...DEFAULT_CONFIG,
            activeBasis: "dry_matter",
            enableAdvanceNutrients: false,
            enableStochasticSlp: true,
            enableElasticFallback: true,
          }}
          simpleMode
          language="id"
          onSetBatchSize={vi.fn()}
          onToggleElastic={vi.fn()}
          onSetManualLock={vi.fn()}
          onClearManualLocks={vi.fn()}
        />
        <NutrientTargetsPanel
          requirement={reqWithDcad}
          allNutrients={MOCK_NUTRIENTS}
          activeBasis="dry_matter"
          enableAdvance={false}
          enableDigestible={false}
          onToggleDigestible={vi.fn()}
          nutrientResults={slpResult.nutrients}
          conflicts={[]}
          language="id"
          onUpdateConstraint={vi.fn()}
        />
      </>,
    );

    const summary = screen.getByLabelText("Ringkasan Capaian Nutrien Hasil Formulasi");
    // 2/3 Terpenuhi (Ca & DCAD terpenuhi, CP stokastik kurang -> tidak boleh dianggap terpenuhi!)
    expect(within(summary).getByText(/2\/3\s+Terpenuhi/)).toBeInTheDocument();
    expect(within(summary).getByText("DCAD")).toBeInTheDocument();
    // NutrientTargetsPanel juga menampilkan DCAD di mode dasar saat memiliki kendala aktif
    expect(screen.getAllByText(/DCAD/i).length).toBeGreaterThanOrEqual(2);
  });

  it("Major #4: beef-fattening tetap layak (optimal) saat flip basis BK -> As-Fed -> BK dan memulihkan batas awal", async () => {
    const { result, unmount } = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(result.current.isHydrated).toBe(true));

    act(() => {
      result.current.selectPreset("beef-fattening");
    });

    const dmSolved = await solveFormulationWithRunner(
      result.current.ingredients,
      result.current.activeRequirement,
      result.current.config,
      solveLpInNode,
    );
    expect(dmSolved.status).toBe("optimal");

    // Tunggu live solve beef-fattening (basis dry_matter) mengisi komposisi lalu flip ke As-Fed
    await waitFor(
      () => {
        expect(result.current.result.basis).toBe("dry_matter");
        expect(result.current.result.composition.length).toBeGreaterThan(0);
      },
      { timeout: 5000 },
    );

    act(() => {
      result.current.setActiveBasis("as_fed");
    });

    expect(result.current.config.activeBasis).toBe("as_fed");
    const napierAf = result.current.ingredients.find((i) => i.id === "napier-grass")!;
    expect(napierAf.inclusion?.max ?? 0).toBeGreaterThan(70);

    const afSolved = await solveFormulationWithRunner(
      result.current.ingredients,
      result.current.activeRequirement,
      result.current.config,
      solveLpInNode,
    );
    expect(afSolved.status).toBe("optimal");

    // Flip kembali ke BK memulihkan batas asli Rumput Gajah [30, 70]
    act(() => {
      result.current.setActiveBasis("dry_matter");
    });
    const napierRestored = result.current.ingredients.find((i) => i.id === "napier-grass")!;
    expect(napierRestored.inclusion?.min).toBe(30);
    expect(napierRestored.inclusion?.max).toBe(70);
    unmount();
  }, 20000);

  it("Major #14: NutrientTargetsPanel menyaring bahan sudah aktif, menyembunyikan ~XX% untuk saran elastik-saja, dan mereset dismissal saat parameter dinamis berubah", async () => {
    const user = userEvent.setup();
    const sbm = MOCK_INGREDIENTS.find((i) => i.id === "sbm-44")!;
    const fish = MOCK_INGREDIENTS.find((i) => i.id === "fish-meal-local")!;
    const req1 = computeDynamicBeefRequirement({
      bodyWeightKg: 250,
      adgKgPerDay: 0.75,
    }).requirement;
    const req2 = computeDynamicBeefRequirement({ bodyWeightKg: 350, adgKgPerDay: 1.0 }).requirement;
    expect(req1.id).toBe(req2.id); // ID dinamis sama ("dynamic-beef")

    const verifiedSugs: readonly IngredientSuggestion[] = [
      {
        ingredient: sbm, // sudah aktif di pool -> harus tersaring
        availabilityTier: "high",
        score: 95,
        targetNutrientIds: ["cp"],
        reasonId: "Sudah aktif",
        reasonEn: "Already active",
        estimatedInclusionPct: 12.5,
      },
      {
        ingredient: fish, // nonaktif tapi estimatedOnlyInElastic = true -> tidak boleh tampil ~10%
        availabilityTier: "medium",
        score: 80,
        targetNutrientIds: ["cp"],
        reasonId: "Membantu PK bila toleransi aktif",
        reasonEn: "Helps CP under flexible bounds",
        estimatedInclusionPct: 8.4,
        estimatedOnlyInElastic: true,
      },
    ];

    const pool = MOCK_INGREDIENTS.map((i) => ({ ...i, isActive: i.id === sbm.id }));
    const { rerender } = render(
      <NutrientTargetsPanel
        requirement={req1}
        allNutrients={MOCK_NUTRIENTS}
        allIngredients={pool}
        config={DEFAULT_CONFIG}
        result={evaluateMockFormulation(pool, req1, DEFAULT_CONFIG)}
        verifiedSuggestions={verifiedSugs}
        activeBasis="dry_matter"
        onActivateSuggestedIngredient={vi.fn()}
        enableAdvance={false}
        enableDigestible={false}
        onToggleDigestible={vi.fn()}
        nutrientResults={[]}
        conflicts={[]}
        language="id"
        onUpdateConstraint={vi.fn()}
      />,
    );

    const advisorSection = screen.getByLabelText(/Saran bahan pakan mudah didapat di Indonesia/i);
    // sbm sudah aktif -> tidak muncul
    expect(within(advisorSection).queryByText(sbm.name)).not.toBeInTheDocument();
    // fish muncul dengan badge "Butuh Toleransi", BUKAN "~8,4%"
    expect(within(advisorSection).getByText(fish.name)).toBeInTheDocument();
    expect(within(advisorSection).getByText("Butuh Toleransi")).toBeInTheDocument();
    expect(within(advisorSection).queryByText(/~8,4%/)).not.toBeInTheDocument();

    // Tolak saran fish -> hilang
    await user.click(within(advisorSection).getByRole("button", { name: /Tolak saran/i }));
    expect(screen.queryByText(fish.name)).not.toBeInTheDocument();

    // Ubah parameter dinamis (ID tetap "dynamic-beef") -> dismissal direset & saran muncul lagi
    rerender(
      <NutrientTargetsPanel
        requirement={req2}
        allNutrients={MOCK_NUTRIENTS}
        allIngredients={pool}
        config={DEFAULT_CONFIG}
        result={evaluateMockFormulation(pool, req2, DEFAULT_CONFIG)}
        verifiedSuggestions={verifiedSugs}
        activeBasis="dry_matter"
        onActivateSuggestedIngredient={vi.fn()}
        enableAdvance={false}
        enableDigestible={false}
        onToggleDigestible={vi.fn()}
        nutrientResults={[]}
        conflicts={[]}
        language="id"
        onUpdateConstraint={vi.fn()}
      />,
    );
    expect(screen.getByText(fish.name)).toBeInTheDocument();
  });

  it("Major #15 & #16: IndexedDB mempertahankan recipe.result, validator mengizinkan batas negatif nutrien kustom, dan generateRecipePdf menggabungkan customNutrients", async () => {
    // 1. Batas negatif pada custom_* lolos validasi bahan & standar kebutuhan
    const negCustomIng = validateIngredient({
      ...MOCK_INGREDIENTS[0]!,
      nutrients: { ...MOCK_INGREDIENTS[0]!.nutrients, custom_ion_balance: -45 },
    });
    expect(negCustomIng.ok).toBe(true);

    const negCustomReq = validateRequirement({
      ...MOCK_REQUIREMENTS[0]!,
      constraints: [
        ...MOCK_REQUIREMENTS[0]!.constraints,
        { nutrientId: "custom_ion_balance", min: -120, max: -20, enabled: true },
      ],
    });
    expect(negCustomReq.ok).toBe(true);

    // 2. IndexedDB + validateFeedJson mempertahankan recipe.result saat reload
    const customNut: Nutrient = {
      id: "custom_ion_balance",
      name: "Keseimbangan Ion Kustom",
      unit: "mEq/kg",
      tier: "basic",
      isCustom: true,
    };
    const solvedResult: FormulationResult = {
      status: "optimal",
      basis: "as_fed",
      costPerKg: 7250,
      costPerKgAsFed: 7250,
      batchTotalCost: 725000,
      batchSizeKg: 100,
      composition: [
        {
          ingredientId: "corn-ground",
          fraction: 0.6,
          asFedFraction: 0.6,
          weightKg: 60,
          costContribution: 3300,
        },
        {
          ingredientId: "sbm-44",
          fraction: 0.4,
          asFedFraction: 0.4,
          weightKg: 40,
          costContribution: 3950,
        },
      ],
      nutrients: [
        { nutrientId: "cp", value: 21.5, min: 21, max: 23, status: "met" },
        {
          nutrientId: "custom_ion_balance",
          value: -60,
          min: -120,
          max: -20,
          status: "met",
        },
      ],
      messages: [],
      solvedAt: "2026-12-06T00:00:00.000Z",
    };

    const savedRecipe: Recipe = {
      schemaVersion: 1,
      id: "recipe-hydrated-result",
      name: "Formula Tersimpan Dengan Hasil",
      ingredients: MOCK_INGREDIENTS.slice(0, 2),
      requirement: negCustomReq.ok ? negCustomReq.data : MOCK_REQUIREMENTS[0]!,
      config: { ...DEFAULT_CONFIG, customNutrients: [customNut] },
      result: solvedResult,
      createdAt: "2026-12-06T00:00:00.000Z",
      updatedAt: "2026-12-06T00:00:00.000Z",
    };

    const parsedCheck = validateFeedJson(savedRecipe);
    expect(parsedCheck.ok).toBe(true);
    if (parsedCheck.ok) {
      expect(parsedCheck.data.result).not.toBeNull();
      expect(parsedCheck.data.result?.costPerKg).toBe(7250);
    }

    const dbName = `openformu-audit-hydration-${Date.now()}`;
    await hydrateOrSeedDatabase(dbName);
    await saveRecipesToDb([savedRecipe], dbName);
    const reloaded = await hydrateOrSeedDatabase(dbName);
    const hydratedRecipe = reloaded.savedRecipes.find((r) => r.id === "recipe-hydrated-result");
    expect(hydratedRecipe?.result).not.toBeNull();
    expect(hydratedRecipe?.result?.status).toBe("optimal");

    // 3. generateRecipePdf merender laporan lengkap + nama nutrien kustom dari recipe.config.customNutrients
    const pdfBytes = generateRecipePdf({
      recipe: hydratedRecipe!,
      nutrientsCatalog: MOCK_NUTRIENTS,
    });
    const pdfText = new TextDecoder("latin1").decode(pdfBytes);
    expect(pdfText).toContain("LAPORAN FORMULASI PAKAN LENGKAP");
    expect(pdfText).toContain("Keseimbangan Ion Kustom");
    expect(pdfText).toContain("OpenFormu v1.4.1");
  });

  it("Critical #2 & Minor #10: ExportDialog & PDF menampilkan catatan akurat saat optimal punya nutrien deviasi >2,5%, PDF skip baris 0%, dan CSV tidak meng-escape '-'", () => {
    expect(neutralizeSpreadsheetFormula("-")).toBe("-");
    expect(neutralizeSpreadsheetFormula("-SUM(A1)")).toBe("'-SUM(A1)");

    const optimalWithUnmet: FormulationResult = {
      status: "optimal",
      basis: "as_fed",
      costPerKg: 7000,
      costPerKgAsFed: 7000,
      batchTotalCost: 700000,
      batchSizeKg: 100,
      composition: [
        { ingredientId: "corn-ground", fraction: 0.65, asFedFraction: 0.65, weightKg: 65 },
        { ingredientId: "sbm-44", fraction: 0.35, asFedFraction: 0.35, weightKg: 35 },
        { ingredientId: "rice-bran", fraction: 0, asFedFraction: 0, weightKg: 0 },
      ],
      nutrients: [
        { nutrientId: "cp", value: 24.5, min: 21, status: "above_max", deviation: 3.5 },
        { nutrientId: "me_poultry", value: 3000, min: 2950, status: "met" },
      ],
      messages: [],
      solvedAt: "2026-12-06T00:00:00.000Z",
    };

    render(
      <ExportDialog
        open
        onClose={vi.fn()}
        ingredients={MOCK_INGREDIENTS}
        nutrientsCatalog={MOCK_NUTRIENTS}
        requirement={MOCK_REQUIREMENTS[0]!}
        config={DEFAULT_CONFIG}
        result={optimalWithUnmet}
        language="id"
      />,
    );
    expect(screen.getByText(/1\/2 Terpenuhi/i)).toBeInTheDocument();

    const pdfBytes = generateFormulationPdf({
      recipeName: "Uji Optimal Unmet",
      mode: "full",
      ingredients: MOCK_INGREDIENTS,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: MOCK_REQUIREMENTS[0]!,
      result: optimalWithUnmet,
    });
    const pdfText = new TextDecoder("latin1").decode(pdfBytes);
    expect(pdfText).toContain("1/2 TERPENUHI");
    expect(pdfText).toContain("OpenFormu v1.4.1");
    expect(pdfText).not.toContain("Dedak Padi Halus");
  });

  it("Major #16 & Minor #2/#10: selectPreset membersihkan fractionalObjective tak cocok, applyDynamicRequirement menjaga override, RequirementLibraryPage mengklasifikasi kalkun/puyuh/angsa sebagai Unggas, Badge tidak tampil (-0), & Banner merender error", async () => {
    const { result, unmount } = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(result.current.isHydrated).toBe(true));

    // Set fractionalObjective me_poultry lalu pindah ke Kearl sapi (me_poultry=0) -> otomatis dibersihkan
    act(() => {
      result.current.updatePrecisionConfig({
        fractionalObjective: { mode: "cost_per_nutrient", nutrientId: "me_poultry" },
      });
    });
    expect(result.current.config.fractionalObjective?.nutrientId).toBe("me_poultry");

    act(() => {
      result.current.selectPreset("kearl-beef-200-075");
    });
    expect(result.current.config.fractionalObjective).toBeUndefined();

    // applyDynamicRequirement pada preset dinamis yang sama menjaga override harga pengguna
    const dyn1 = computeDynamicBeefRequirement({
      bodyWeightKg: 250,
      adgKgPerDay: 0.75,
    }).requirement;
    const dyn2 = computeDynamicBeefRequirement({ bodyWeightKg: 300, adgKgPerDay: 1.0 }).requirement;
    act(() => {
      result.current.applyDynamicRequirement(dyn1);
    });
    act(() => {
      result.current.updateIngredient("hartadi-pollard", { priceOverride: 4321 });
    });
    act(() => {
      result.current.applyDynamicRequirement(dyn2);
    });
    expect(result.current.ingredients.find((i) => i.id === "hartadi-pollard")?.priceOverride).toBe(
      4321,
    );
    unmount();

    // RequirementLibraryPage: kalkun/puyuh/angsa masuk filter Unggas, BUKAN Ruminansia
    const user = userEvent.setup();
    const mixedReqs = MOCK_REQUIREMENTS.filter(
      (r) =>
        r.species === "turkey" ||
        r.species === "quail" ||
        r.species === "goose" ||
        r.species === "cattle_beef",
    ).slice(0, 12);
    render(
      <RequirementLibraryPage
        requirements={mixedReqs}
        activeRequirementId={mixedReqs[0]!.id}
        language="id"
        onSelectAndUse={vi.fn()}
        onCreateProfile={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("tab", { name: /Ruminansia/i }));
    expect(screen.queryByText(/Kalkun|Turkey|Puyuh|Quail|Angsa|Goose/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /^Unggas$/i }));
    expect(screen.getAllByText(/Kalkun|Turkey|Puyuh|Quail|Angsa|Goose/i).length).toBeGreaterThan(0);

    // NutrientStatusBadge tidak menampilkan (-0) atau (+0) saat deviasi kecil pada digits=0
    render(
      <div>
        <NutrientStatusBadge status="below_min" deviation={-0.24} digits={0} language="id" />
        <NutrientStatusBadge status="above_max" deviation={0.24} digits={0} language="id" />
      </div>,
    );
    expect(screen.getByText(/Kurang \(-0,2\)/)).toBeInTheDocument();
    expect(screen.getByText(/Lebih \(\+0,2\)/)).toBeInTheDocument();

    // ConflictDiagnosticsBanner merender status "error"
    render(
      <ConflictDiagnosticsBanner
        status="error"
        conflicts={[]}
        messages={["Worker crash simulasi"]}
        language="id"
      />,
    );
    expect(screen.getByText(/Kesalahan Solver/i)).toBeInTheDocument();
    expect(screen.getByText("Worker crash simulasi")).toBeInTheDocument();

    // evaluateMockFormulation: menghitung dEB/DCAD != 0 dan menolak plafon maks > +2,5% yang tak tercapai
    const feedHiEe: Ingredient = {
      id: "hi-ee-1",
      name: "Bahan EE Tinggi",
      category: "energy",
      pricePerKg: 5000,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 16, ee: 7.0, na: 2000, k: 8000, cl: 1500, s: 1000 },
      source: "Fixture",
    };
    const mockDebRes = evaluateMockFormulation(
      [feedHiEe],
      {
        id: "req-mock-deb",
        name: "Uji Mock dEB",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 15, enabled: true },
          { nutrientId: "dcad", min: 0, enabled: true },
        ],
      },
      { ...DEFAULT_CONFIG, globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 } },
    );
    const dcadMock = mockDebRes.nutrients.find((n) => n.nutrientId === "dcad");
    expect(dcadMock).toBeDefined();
    expect(dcadMock!.value).not.toBe(0);

    const mockMaxInfeasible = evaluateMockFormulation(
      [feedHiEe],
      {
        id: "req-mock-max-inf",
        name: "Uji Mock Plafon Maks",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [{ nutrientId: "ee", max: 5.0, enabled: true }],
      },
      { ...DEFAULT_CONFIG, enableElasticFallback: true },
    );
    expect(mockMaxInfeasible.status).toBe("infeasible");
  });
});
