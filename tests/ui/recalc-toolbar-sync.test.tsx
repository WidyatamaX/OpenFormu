import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FormulationWorkbench } from "../../src/components/formulation/FormulationWorkbench";
import { MobileStickyActionBar } from "../../src/components/formulation/MobileStickyActionBar";
import { WorkbenchToolbar } from "../../src/components/formulation/WorkbenchToolbar";
import {
  DEFAULT_CONFIG,
  DEFAULT_PREFERENCES,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  evaluateMockFormulation,
} from "../../src/data/mock-state";
import type { PrototypeStore } from "../../src/hooks/use-prototype-store";
import { ThemeProvider } from "../../src/theme";
import { convertRequirementToBasis } from "../../src/utils/basis";
import {
  computeDynamicBeefRequirement,
  computeDynamicDairyRequirement,
  type BeefPhysiologicalState,
} from "../../src/utils/cattle-requirements";

function buildMockStore(overrides?: Partial<PrototypeStore>): PrototypeStore {
  const req = MOCK_REQUIREMENTS[0]!;
  const evalRes = evaluateMockFormulation(MOCK_INGREDIENTS, req, DEFAULT_CONFIG);
  return {
    route: "formulation",
    setRoute: vi.fn(),
    ingredients: MOCK_INGREDIENTS,
    databaseIngredients: MOCK_INGREDIENTS,
    sessionModifiedIngredientIds: new Set(),
    requirements: MOCK_REQUIREMENTS,
    allNutrients: MOCK_NUTRIENTS,
    activeRequirement: req,
    hasActiveRequirementOverride: false,
    config: DEFAULT_CONFIG,
    result: evalRes,
    isSolving: false,
    recalculate: vi.fn(),
    isHydrated: true,
    storageMode: "memory",
    storageStats: {
      storageMode: "memory",
      ingredientCount: MOCK_INGREDIENTS.length,
      requirementCount: MOCK_REQUIREMENTS.length,
      recipeCount: 0,
      estimatedBytes: 1024,
    },
    storageWarnings: [],
    recipes: [],
    preferences: DEFAULT_PREFERENCES,
    demoScenario: "auto",
    setDemoScenario: vi.fn(),
    selectPreset: vi.fn(),
    applyDynamicRequirement: vi.fn(),
    updateIngredient: vi.fn(),
    batchUpdateSessionIngredients: vi.fn(),
    resetIngredientSessionEdit: vi.fn(),
    resetAllSessionIngredientEdits: vi.fn(),
    toggleIngredientActive: vi.fn(),
    saveDatabaseIngredientEdit: vi.fn(),
    importIngredients: vi.fn(),
    addIngredient: vi.fn(),
    resetPriceOverride: vi.fn(),
    updateConstraint: vi.fn(),
    addCustomNutrient: vi.fn(() => ({ ok: true })),
    removeCustomNutrient: vi.fn(),
    updateCustomNutrientBasis: vi.fn(),
    addRequirement: vi.fn(),
    setActiveBasis: vi.fn(),
    setOptimizationMode: vi.fn(),
    setTargetInputMode: vi.fn(),
    setBatchSizeKg: vi.fn(),
    toggleAdvanceNutrients: vi.fn(),
    toggleShowNdf: vi.fn(),
    toggleShowBetn: vi.fn(),
    setDecimalPlaces: vi.fn(),
    setTableViewTier: vi.fn(),
    toggleDigestibleBasis: vi.fn(),
    toggleElasticFallback: vi.fn(),
    updatePrecisionConfig: vi.fn(),
    setGlobalZeroInclusion: vi.fn(),
    setManualLock: vi.fn(),
    clearManualLocks: vi.fn(),
    saveCurrentRecipe: vi.fn(),
    loadRecipe: vi.fn(),
    importFeedJson: vi.fn(),
    deleteRecipe: vi.fn(),
    exportAllBackupJson: vi.fn(() => "{}"),
    setLanguage: vi.fn(),
    setTheme: vi.fn(),
    updatePreferences: vi.fn(),
    resetAllMock: vi.fn(),
    resetAllSampleData: vi.fn(() => Promise.resolve()),
    clearAllUserData: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

describe("Bug 2 & Bug 3 UI Regression — Mobile Sticky Bar & WorkbenchToolbar Dynamic Sync", () => {
  it("Bug 2: MobileStickyActionBar menampilkan Lihat Hasil di step bahan/target dan meniadakan tombol Hitung Ulang/Recalculate di step hasil", async () => {
    const user = userEvent.setup();
    const onShowResults = vi.fn();

    const { rerender } = render(
      <ThemeProvider>
        <MobileStickyActionBar
          status="optimal"
          costPerKg={6500}
          activeStep="ingredients"
          language="id"
          isSolving={false}
          onShowResults={onShowResults}
        />
      </ThemeProvider>,
    );

    const viewBtn = screen.getByRole("button", { name: /Lihat Hasil/i });
    expect(viewBtn).not.toBeDisabled();
    await user.click(viewBtn);
    expect(onShowResults).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("button", { name: /Hitung Ulang|Recalculate/i }),
    ).not.toBeInTheDocument();

    // Pada step targets -> tombol Lihat Hasil tetap tersedia
    rerender(
      <ThemeProvider>
        <MobileStickyActionBar
          status="optimal"
          costPerKg={6500}
          activeStep="targets"
          language="id"
          isSolving={false}
          onShowResults={onShowResults}
        />
      </ThemeProvider>,
    );

    const targetsViewBtn = screen.getByRole("button", { name: /Lihat Hasil/i });
    expect(targetsViewBtn).not.toBeDisabled();
    await user.click(targetsViewBtn);
    expect(onShowResults).toHaveBeenCalledTimes(2);

    // Pindah ke step results -> tidak ada tombol Hitung Ulang / Recalculate maupun Lihat Hasil
    rerender(
      <ThemeProvider>
        <MobileStickyActionBar
          status="optimal"
          costPerKg={6500}
          activeStep="results"
          language="id"
          isSolving={false}
          onShowResults={onShowResults}
        />
      </ThemeProvider>,
    );

    expect(
      screen.queryByRole("button", { name: /Hitung Ulang|Recalculate/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Lihat Hasil|View Results/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Optimal/i)).toBeInTheDocument();

    // Saat isSolving=true pada step results -> tampil indikator status pasif tanpa tombol Hitung Ulang
    rerender(
      <ThemeProvider>
        <MobileStickyActionBar
          status="optimal"
          costPerKg={6500}
          activeStep="results"
          language="en"
          isSolving
          onShowResults={onShowResults}
        />
      </ThemeProvider>,
    );

    expect(
      screen.queryByRole("button", { name: /Hitung Ulang|Recalculate/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Calculating…/i);
  });

  it("Bug 2 Wiring: FormulationWorkbench tidak merender tombol Hitung Ulang di step results dan tetap mempertahankan Lihat Hasil di step bahan/target", async () => {
    const user = userEvent.setup();
    const onMobileStepChange = vi.fn();
    const store = buildMockStore();

    const { rerender } = render(
      <ThemeProvider>
        <FormulationWorkbench
          store={store}
          mobileStep="results"
          onMobileStepChange={onMobileStepChange}
          onOpenSaveDialog={vi.fn()}
          onOpenExportDialog={vi.fn()}
          onOpenAddIngredient={vi.fn()}
        />
      </ThemeProvider>,
    );

    expect(
      screen.queryByRole("button", { name: /Hitung Ulang|Recalculate/i }),
    ).not.toBeInTheDocument();

    for (const step of ["ingredients", "targets"] as const) {
      rerender(
        <ThemeProvider>
          <FormulationWorkbench
            store={store}
            mobileStep={step}
            onMobileStepChange={onMobileStepChange}
            onOpenSaveDialog={vi.fn()}
            onOpenExportDialog={vi.fn()}
            onOpenAddIngredient={vi.fn()}
          />
        </ThemeProvider>,
      );

      await user.click(screen.getByRole("button", { name: /Lihat Hasil/i }));
    }

    expect(onMobileStepChange).toHaveBeenCalledTimes(2);
    expect(onMobileStepChange).toHaveBeenNthCalledWith(1, "results");
    expect(onMobileStepChange).toHaveBeenNthCalledWith(2, "results");
  });

  it("Bug 3 Dairy Sync: WorkbenchToolbar menyinkronkan input Sapi Perah Kearl 1982, NRC 1988, As-Fed converted, & Kering Bunting tanpa memanggil onApplyDynamicRequirement", () => {
    const onApplyDynamicRequirement = vi.fn();
    const broilerReq = MOCK_REQUIREMENTS[0]!;
    const evalRes = evaluateMockFormulation(MOCK_INGREDIENTS, broilerReq, DEFAULT_CONFIG);

    const dairyKearl444 = computeDynamicDairyRequirement({
      bodyWeightKg: 444,
      milkKgPerDay: 32,
      fatPct: 3.6,
      standard: "kearl_1982",
      isDryPregnant: false,
    }).requirement;

    const dairyNrc560 = computeDynamicDairyRequirement({
      bodyWeightKg: 560,
      milkKgPerDay: 28.5,
      fatPct: 4.1,
      standard: "nrc_1988",
      isDryPregnant: false,
    }).requirement;

    const dairyDry525 = computeDynamicDairyRequirement({
      bodyWeightKg: 525,
      milkKgPerDay: 0,
      fatPct: 3.8,
      standard: "kearl_1982",
      isDryPregnant: true,
    }).requirement;

    const { rerender } = render(
      <ThemeProvider>
        <WorkbenchToolbar
          requirements={MOCK_REQUIREMENTS}
          activeRequirement={broilerReq}
          config={DEFAULT_CONFIG}
          result={evalRes}
          language="id"
          inspectorOpen={false}
          onToggleInspector={vi.fn()}
          onSelectPreset={vi.fn()}
          onApplyDynamicRequirement={onApplyDynamicRequirement}
          onSetBasis={vi.fn()}
          onSetMode={vi.fn()}
          onToggleElastic={vi.fn()}
          onOpenSaveDialog={vi.fn()}
          onOpenExportDialog={vi.fn()}
          onResetMock={vi.fn()}
        />
      </ThemeProvider>,
    );

    // 1. Hidrasi async -> Sapi Perah 444 kg / 32 kg / 3.6% Kearl 1982
    rerender(
      <ThemeProvider>
        <WorkbenchToolbar
          requirements={MOCK_REQUIREMENTS}
          activeRequirement={dairyKearl444}
          config={{ ...DEFAULT_CONFIG, activeBasis: "dry_matter" }}
          result={evalRes}
          language="id"
          inspectorOpen={false}
          onToggleInspector={vi.fn()}
          onSelectPreset={vi.fn()}
          onApplyDynamicRequirement={onApplyDynamicRequirement}
          onSetBasis={vi.fn()}
          onSetMode={vi.fn()}
          onToggleElastic={vi.fn()}
          onOpenSaveDialog={vi.fn()}
          onOpenExportDialog={vi.fn()}
          onResetMock={vi.fn()}
        />
      </ThemeProvider>,
    );

    expect(screen.getByLabelText("Bobot badan sapi perah kg")).toHaveValue("444");
    expect(screen.getByLabelText("Target produksi susu liter per hari")).toHaveValue("32,0");
    expect(screen.getByLabelText("Kadar lemak susu persen")).toHaveValue("3,6");
    expect(screen.getByRole("button", { name: "Kearl 82" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "NRC 88" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("checkbox")).not.toBeChecked();

    // 2. Muat resep Sapi Perah NRC 1988 dengan susu desimal (28.5 L) & konversi As-Fed
    const dairyNrcAsFed = convertRequirementToBasis(dairyNrc560, "as_fed", 55);
    rerender(
      <ThemeProvider>
        <WorkbenchToolbar
          requirements={MOCK_REQUIREMENTS}
          activeRequirement={dairyNrcAsFed}
          config={{ ...DEFAULT_CONFIG, activeBasis: "as_fed" }}
          result={evalRes}
          language="id"
          inspectorOpen={false}
          onToggleInspector={vi.fn()}
          onSelectPreset={vi.fn()}
          onApplyDynamicRequirement={onApplyDynamicRequirement}
          onSetBasis={vi.fn()}
          onSetMode={vi.fn()}
          onToggleElastic={vi.fn()}
          onOpenSaveDialog={vi.fn()}
          onOpenExportDialog={vi.fn()}
          onResetMock={vi.fn()}
        />
      </ThemeProvider>,
    );

    expect(screen.getByLabelText("Bobot badan sapi perah kg")).toHaveValue("560");
    expect(screen.getByLabelText("Target produksi susu liter per hari")).toHaveValue("28,5");
    expect(screen.getByLabelText("Kadar lemak susu persen")).toHaveValue("4,1");
    expect(screen.getByRole("button", { name: "NRC 88" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Kearl 82" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByRole("checkbox")).not.toBeChecked();

    // 3. Sapi Perah Kering Bunting (525 kg)
    rerender(
      <ThemeProvider>
        <WorkbenchToolbar
          requirements={MOCK_REQUIREMENTS}
          activeRequirement={dairyDry525}
          config={{ ...DEFAULT_CONFIG, activeBasis: "dry_matter" }}
          result={evalRes}
          language="id"
          inspectorOpen={false}
          onToggleInspector={vi.fn()}
          onSelectPreset={vi.fn()}
          onApplyDynamicRequirement={onApplyDynamicRequirement}
          onSetBasis={vi.fn()}
          onSetMode={vi.fn()}
          onToggleElastic={vi.fn()}
          onOpenSaveDialog={vi.fn()}
          onOpenExportDialog={vi.fn()}
          onResetMock={vi.fn()}
        />
      </ThemeProvider>,
    );

    expect(screen.getByLabelText("Bobot badan sapi perah kg")).toHaveValue("525");
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.queryByLabelText("Target produksi susu liter per hari")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "NRC 88" })).toHaveAttribute("aria-pressed", "true");

    // Sinkronisasi pasif TIDAK boleh pernah memicu onApplyDynamicRequirement
    expect(onApplyDynamicRequirement).not.toHaveBeenCalled();
  });

  it("Bug 3 Beef Sync: WorkbenchToolbar menyinkronkan semua 5 status fisiologis Sapi Potong beserta BB & PBBH tanpa memanggil onApplyDynamicRequirement", () => {
    const onApplyDynamicRequirement = vi.fn();
    const evalRes = evaluateMockFormulation(
      MOCK_INGREDIENTS,
      MOCK_REQUIREMENTS[0]!,
      DEFAULT_CONFIG,
    );

    const cases: ReadonlyArray<{
      readonly state: BeefPhysiologicalState;
      readonly bw: number;
      readonly adg: number;
      readonly expectedLabel: string;
    }> = [
      { state: "growth", bw: 420, adg: 1.15, expectedLabel: "Tumbuh / Gemuk" },
      { state: "gestation_heifer", bw: 340, adg: 0.8, expectedLabel: "Dara Bunting 3 Bln" },
      { state: "gestation_cow", bw: 480, adg: 0.8, expectedLabel: "Induk Bunting 3 Bln" },
      { state: "work_moderate", bw: 390, adg: 0.8, expectedLabel: "Kerja Sedang (4j)" },
      { state: "work_heavy", bw: 510, adg: 0.8, expectedLabel: "Kerja Berat (8j)" },
    ];

    const firstReq = computeDynamicBeefRequirement({
      bodyWeightKg: cases[0]!.bw,
      adgKgPerDay: cases[0]!.adg,
      physiologicalState: cases[0]!.state,
    }).requirement;

    const { rerender } = render(
      <ThemeProvider>
        <WorkbenchToolbar
          requirements={MOCK_REQUIREMENTS}
          activeRequirement={firstReq}
          config={{ ...DEFAULT_CONFIG, activeBasis: "dry_matter" }}
          result={evalRes}
          language="id"
          inspectorOpen={false}
          onToggleInspector={vi.fn()}
          onSelectPreset={vi.fn()}
          onApplyDynamicRequirement={onApplyDynamicRequirement}
          onSetBasis={vi.fn()}
          onSetMode={vi.fn()}
          onToggleElastic={vi.fn()}
          onOpenSaveDialog={vi.fn()}
          onOpenExportDialog={vi.fn()}
          onResetMock={vi.fn()}
        />
      </ThemeProvider>,
    );

    for (const c of cases) {
      const req = computeDynamicBeefRequirement({
        bodyWeightKg: c.bw,
        adgKgPerDay: c.adg,
        physiologicalState: c.state,
      }).requirement;

      rerender(
        <ThemeProvider>
          <WorkbenchToolbar
            requirements={MOCK_REQUIREMENTS}
            activeRequirement={req}
            config={{ ...DEFAULT_CONFIG, activeBasis: "dry_matter" }}
            result={evalRes}
            language="id"
            inspectorOpen={false}
            onToggleInspector={vi.fn()}
            onSelectPreset={vi.fn()}
            onApplyDynamicRequirement={onApplyDynamicRequirement}
            onSetBasis={vi.fn()}
            onSetMode={vi.fn()}
            onToggleElastic={vi.fn()}
            onOpenSaveDialog={vi.fn()}
            onOpenExportDialog={vi.fn()}
            onResetMock={vi.fn()}
          />
        </ThemeProvider>,
      );

      expect(screen.getByLabelText("Status fisiologis sapi potong")).toHaveTextContent(
        c.expectedLabel,
      );
      expect(screen.getByLabelText("Bobot badan sapi potong kg")).toHaveValue(String(c.bw));
      if (c.state === "growth") {
        expect(screen.getByLabelText("Target PBBH kg per hari")).toHaveValue("1,15");
      } else {
        expect(screen.queryByLabelText("Target PBBH kg per hari")).not.toBeInTheDocument();
      }
    }

    expect(onApplyDynamicRequirement).not.toHaveBeenCalled();
  });

  it("Audit #7 Batch Cost Sync: WorkbenchToolbar menghitung ulang tampilan biaya batch dari costPerKgAsFed * config.batchSizeKg saat result.batchSizeKg masih tertinggal", () => {
    const req = MOCK_REQUIREMENTS[0]!;
    const staleResult = {
      ...evaluateMockFormulation(MOCK_INGREDIENTS, req, { ...DEFAULT_CONFIG, batchSizeKg: 100 }),
      status: "optimal" as const,
      basis: "dry_matter" as const,
      costPerKg: 5000,
      costPerKgAsFed: 2500,
      batchSizeKg: 100,
      batchTotalCost: 250_000,
    };

    render(
      <ThemeProvider>
        <WorkbenchToolbar
          requirements={MOCK_REQUIREMENTS}
          activeRequirement={req}
          config={{ ...DEFAULT_CONFIG, activeBasis: "dry_matter", batchSizeKg: 1000 }}
          result={staleResult}
          language="id"
          inspectorOpen={false}
          onToggleInspector={vi.fn()}
          onSelectPreset={vi.fn()}
          onApplyDynamicRequirement={vi.fn()}
          onSetBasis={vi.fn()}
          onSetMode={vi.fn()}
          onToggleElastic={vi.fn()}
          onOpenSaveDialog={vi.fn()}
          onOpenExportDialog={vi.fn()}
          onResetMock={vi.fn()}
        />
      </ThemeProvider>,
    );

    // Header menampilkan / 1000 kg -> biaya harus 2.500 * 1000 = Rp 2.500.000, BUKAN Rp 250.000 basi!
    expect(screen.getByText(/Rp\s*2\.500\.000/)).toBeInTheDocument();
    expect(screen.queryByText(/Rp\s*250\.000/)).not.toBeInTheDocument();
  });
});
