import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ResultsPanel } from "../src/components/analytics/ResultsPanel";
import { AddEditIngredientModal } from "../src/components/database/AddEditIngredientModal";
import { IngredientDetailSheet } from "../src/components/formulation/IngredientDetailSheet";
import { NutrientTargetsPanel } from "../src/components/formulation/NutrientTargetsPanel";
import { PrecisionEngineDialog } from "../src/components/formulation/PrecisionEngineDialog";
import { ExportDialog } from "../src/components/recipes/ExportDialog";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  evaluateMockFormulation,
} from "../src/data/mock-state";
import { solveFormulationWithRunner } from "../src/solver";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import * as exportCsvXlsxModule from "../src/storage/exportCsvXlsx";
import * as exportPdfModule from "../src/storage/exportPdf";
import type {
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Nutrient,
  Requirement,
} from "../src/types";
import { normalizeIngredientToBasis } from "../src/utils/basis";

describe("Tahap 2 — Livestock Nutrition Calculation, Basis & UI-Engine Sync Regression Suite", () => {
  it("#145 #1 / #147 #3: NutrientTargetsPanel & IngredientDetailSheet parse Indonesian thousand-dot (3.100 -> 3100) and allow negative custom nutrients", async () => {
    const user = userEvent.setup();
    const onUpdateConstraint = vi.fn();
    const onAddCustomNutrient = vi.fn(() => ({ ok: true }));

    const req: Requirement = {
      ...MOCK_REQUIREMENTS[0]!,
      constraints: [
        { nutrientId: "cp", min: 21, enabled: true },
        { nutrientId: "me_poultry", min: 2950, enabled: true },
      ],
    };

    const { unmount } = render(
      <NutrientTargetsPanel
        requirement={req}
        allNutrients={MOCK_NUTRIENTS}
        activeBasis="as_fed"
        enableAdvance={false}
        enableDigestible={false}
        nutrientResults={[
          { nutrientId: "cp", value: 21, min: 21, status: "met" },
          { nutrientId: "me_poultry", value: 2950, min: 2950, status: "met" },
        ]}
        conflicts={[]}
        language="id"
        onToggleDigestible={vi.fn()}
        onUpdateConstraint={onUpdateConstraint}
        onAddCustomNutrient={onAddCustomNutrient}
      />,
    );

    // Expand ME row and enter "3.100"
    await user.click(
      screen.getByRole("button", { name: /Atur batas Min dan Max Energi Metabolis Unggas/i }),
    );
    const meMinInput = screen.getByLabelText(/Target Min .*Energi Metabolis/i);
    await user.clear(meMinInput);
    await user.type(meMinInput, "3.100");
    await user.tab();
    expect(onUpdateConstraint).toHaveBeenCalledWith("me_poultry", { min: 3100 });

    // Custom nutrient modal with kcal/kg unit parses "2.500" as 2500
    await user.click(screen.getByRole("button", { name: /Tambah Nutrien Kustom/i }));
    await user.type(screen.getByLabelText(/Nama Nutrien Kustom/i), "Energi Khusus");
    await user.click(screen.getByRole("combobox", { name: /Satuan Nutrien Kustom/i }));
    await user.click(screen.getByRole("option", { name: "kcal/kg" }));
    await user.type(screen.getByLabelText(/Target Min Nutrien Kustom/i), "2.500");
    await user.click(screen.getByRole("button", { name: /Simpan Nutrien/i }));
    expect(onAddCustomNutrient).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Energi Khusus",
        unit: "kcal/kg",
        min: 2500,
      }),
    );
    unmount();

    // IngredientDetailSheet: "3.300" on ME commits 3300 and custom nutrient accepts negative "-50"
    const customNut: Nutrient = {
      id: "custom_balance",
      name: "Keseimbangan Kustom",
      unit: "mEq/kg",
      tier: "basic",
      isCustom: true,
    };
    const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;
    const onUpdate = vi.fn();
    render(
      <IngredientDetailSheet
        ingredient={corn}
        allNutrients={[...MOCK_NUTRIENTS, customNut]}
        open
        language="id"
        onClose={vi.fn()}
        onUpdate={onUpdate}
        onResetPrice={vi.fn()}
      />,
    );

    const meInput = screen.getByLabelText(/Energi Metabolis Unggas/i);
    await user.clear(meInput);
    await user.type(meInput, "3.300");
    await user.tab();
    expect(onUpdate).toHaveBeenCalled();
    const firstUpdatePatch = onUpdate.mock.calls[0]![1] as Partial<Ingredient>;
    expect(onUpdate.mock.calls[0]![0]).toBe(corn.id);
    expect(firstUpdatePatch.nutrients?.me_poultry).toBe(3300);

    const customInput = screen.getByLabelText(/Keseimbangan Kustom/i);
    await user.clear(customInput);
    await user.type(customInput, "-50");
    await user.tab();
    const lastUpdateCall = onUpdate.mock.calls[onUpdate.mock.calls.length - 1]!;
    expect(lastUpdateCall[0]).toBe(corn.id);
    expect((lastUpdateCall[1] as Partial<Ingredient>).nutrients?.custom_balance).toBe(-50);
  });

  it("#145 #2: AddEditIngredientModal converts basic nutrients consistently on basis toggle (zero mixed-basis corruption)", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const sampleFeed: Ingredient = {
      id: "forage-asfed",
      name: "Rumput Segar Uji",
      category: "forage",
      feedClass: 2,
      pricePerKg: 600,
      dryMatter: 25,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: {
        cp: 2.5, // 10% DM at 25% DM
        me_poultry: null,
        tdn: 15, // 60% DM at 25% DM
        ee: 0.5,
        cf: 8, // 32% DM at 25% DM
        ca: 0.1,
        p: 0.05,
        lys: 0.125, // 0.5% DM at 25% DM (non-basic nutrient)
      },
      source: "Lab Uji",
    };

    render(
      <AddEditIngredientModal
        open
        language="id"
        editingIngredient={sampleFeed}
        existingIngredients={[sampleFeed]}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    // Switch basis from As-Fed -> Dry Matter
    await user.click(screen.getByRole("combobox", { name: /Basis Data Lab/i }));
    await user.click(screen.getByRole("option", { name: /Bahan Kering \(BK\)/i }));

    // Basic fields should immediately reflect converted DM values (cp: 2.5 / 0.25 = 10)
    expect(screen.getByLabelText("PK (%)")).toHaveValue("10");
    expect(screen.getByLabelText("TDN (%)")).toHaveValue("60");
    expect(screen.getByLabelText("SK (%)")).toHaveValue("32");

    await user.click(screen.getByRole("button", { name: /Simpan Salinan Custom/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0]![0] as Ingredient;
    expect(saved.basis).toBe("dry_matter");
    expect(saved.nutrients.cp).toBeCloseTo(10, 4);
    expect(saved.nutrients.tdn).toBeCloseTo(60, 4);
    expect(saved.nutrients.cf).toBeCloseTo(32, 4);
    expect(saved.nutrients.lys).toBeCloseTo(0.5, 4);
  });

  it("#145 #3: ResultsPanel enforces P1 hard-zero tolerance in status badge and strict 0% tooltip for P1 & ANF", () => {
    const req: Requirement = {
      id: "req-p1-test",
      name: "Uji P1 Ca & Tanin",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "ca", min: 0.8, tier: "P1", enabled: true },
        { nutrientId: "tannin", max: 0.5, tier: "P3", enabled: true },
      ],
      ratios: [],
    };
    const res: FormulationResult = {
      status: "near_feasible",
      basis: "as_fed",
      costPerKg: 6500,
      costPerKgAsFed: 6500,
      batchTotalCost: 650000,
      batchSizeKg: 100,
      composition: [{ ingredientId: "corn-ground", fraction: 1, asFedFraction: 1, weightKg: 100 }],
      nutrients: [
        { nutrientId: "ca", value: 0.785, min: 0.8, status: "below_min", deviation: -0.015 },
        { nutrientId: "tannin", value: 0.51, max: 0.5, status: "above_max", deviation: 0.01 },
      ],
      conflicts: [],
      messages: [],
      solvedAt: "2026-12-13T00:00:00.000Z",
    };

    render(
      <ResultsPanel
        result={res}
        ingredients={MOCK_INGREDIENTS}
        allNutrients={MOCK_NUTRIENTS}
        requirement={req}
        config={{ ...DEFAULT_CONFIG, enableElasticFallback: true, enableAdvanceNutrients: true }}
        language="id"
        onSetBatchSize={vi.fn()}
        onToggleElastic={vi.fn()}
        onSetManualLock={vi.fn()}
        onClearManualLocks={vi.fn()}
      />,
    );

    const summary = screen.getByLabelText("Ringkasan Capaian Nutrien Hasil Formulasi");
    // Ca = 0.785 vs P1 min 0.80 (-1.875%) MUST be "Kurang" (not "Terpenuhi")
    expect(within(summary).getByText(/0\/2\s+Terpenuhi/)).toBeInTheDocument();
    const caRow = within(summary)
      .getByText(/^(Ca|Kalsium)$/i)
      .closest("tr")!;
    expect(within(caRow).getByText(/Kurang/i)).toBeInTheDocument();
    // Tooltip MUST say "batas ketat 0%" (never "toleransi terpenuhi ±2,5%")
    const caDeltaCell = caRow.querySelectorAll("td")[3] as HTMLElement;
    expect(caDeltaCell.title).toContain("batas ketat 0%");
    expect(caDeltaCell.title).not.toContain("±2,5%");

    const tanninRow = within(summary).getByText(/Tanin/i).closest("tr")!;
    const tanninDeltaCell = tanninRow.querySelectorAll("td")[3] as HTMLElement;
    expect(tanninDeltaCell.title).toContain("batas ketat 0%");
  });

  it("#145 #4: Custom nutrient defaultBasis is honored end-to-end in basis.ts and HiGHS LP solver", async () => {
    const customVitE: Nutrient = {
      id: "custom_vit_e",
      name: "Vitamin E",
      unit: "mg/kg",
      tier: "basic",
      isCustom: true,
      defaultBasis: "dry_matter",
    };
    const ing: Ingredient = {
      id: "silage-50dm",
      name: "Silase 50% BK",
      category: "forage",
      feedClass: 3,
      pricePerKg: 2000,
      dryMatter: 50,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 100, max: 100 },
      nutrients: {
        cp: 8,
        tdn: 35,
        ca: 0.4,
        p: 0.2,
        custom_vit_e: 40, // 40 mg/kg DM -> 20 mg/kg As-Fed at 50% DM
      },
      source: "Test",
    };

    // Fast path unchanged when customNutrients omitted
    expect(normalizeIngredientToBasis(ing, "as_fed")).toBe(ing);
    // With customNutrients: custom_vit_e converts DM -> As-Fed (40 * 0.5 = 20)
    const normAf = normalizeIngredientToBasis(ing, "as_fed", [customVitE]);
    expect(normAf.nutrients.custom_vit_e).toBeCloseTo(20, 6);
    expect(normAf.nutrients.cp).toBeCloseTo(8, 6);

    const normDm = normalizeIngredientToBasis(ing, "dry_matter", [customVitE]);
    expect(normDm.nutrients.custom_vit_e).toBeCloseTo(40, 6);
    expect(normDm.nutrients.cp).toBeCloseTo(16, 6);

    const reqAf: Requirement = {
      id: "req-vite-af",
      name: "Uji Vit E As-Fed",
      species: "cattle_beef",
      basis: "as_fed",
      constraints: [{ nutrientId: "custom_vit_e", min: 15, enabled: true, isAdvance: false }],
      ratios: [],
    };
    const cfgAf: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "as_fed",
      customNutrients: [customVitE],
      globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
    };
    const resAf = await solveFormulationWithRunner([ing], reqAf, cfgAf, solveLpInNode);
    expect(resAf.status).toBe("optimal");
    const vitERes = resAf.nutrients.find((n) => n.nutrientId === "custom_vit_e");
    expect(vitERes?.value).toBeCloseTo(20, 4);
  });

  it("#145 #5: PrecisionEngineDialog accurately reports Rubber Band as auto-paused in Single-Target mode, Mode 5, and Fractional", () => {
    const { rerender } = render(
      <PrecisionEngineDialog
        open
        onClose={vi.fn()}
        config={{
          ...DEFAULT_CONFIG,
          optimizationMode: 1,
          targetInputMode: "single",
          rubberBandStrength: "balanced",
        }}
        allNutrients={MOCK_NUTRIENTS}
        language="id"
        onUpdatePrecision={vi.fn()}
      />,
    );

    expect(screen.getByText("Dijeda Otomatis")).toBeInTheDocument();
    expect(screen.getByText(/Dijeda otomatis pada Mode Target 1 Angka/i)).toBeInTheDocument();

    rerender(
      <PrecisionEngineDialog
        open
        onClose={vi.fn()}
        config={{
          ...DEFAULT_CONFIG,
          optimizationMode: 1,
          targetInputMode: "range",
          rubberBandStrength: "balanced",
        }}
        allNutrients={MOCK_NUTRIENTS}
        language="id"
        onUpdatePrecision={vi.fn()}
      />,
    );
    expect(screen.queryByText("Dijeda Otomatis")).not.toBeInTheDocument();

    rerender(
      <PrecisionEngineDialog
        open
        onClose={vi.fn()}
        config={{
          ...DEFAULT_CONFIG,
          optimizationMode: 5,
          targetInputMode: "single",
          rubberBandStrength: "balanced",
        }}
        allNutrients={MOCK_NUTRIENTS}
        language="id"
        onUpdatePrecision={vi.fn()}
      />,
    );
    expect(screen.getByText("Dijeda Otomatis")).toBeInTheDocument();
  });

  it("#145 #6: Ruminant Single-Target CF deviation is never masked as optimal and exports show the evaluated target cleanly", async () => {
    const highFiberFeed: Ingredient = {
      id: "straw-high-cf",
      name: "Jerami Uji 21.5%",
      category: "forage",
      feedClass: 1,
      pricePerKg: 1500,
      dryMatter: 90,
      basis: "dry_matter",
      isActive: true,
      inclusion: { min: 100, max: 100 },
      nutrients: {
        cp: 12,
        tdn: 65,
        ee: 3,
        cf: 21.5, // > target 18.9 * 1.025 (19.37), but < raw max 25.04
        ca: 0.6,
        p: 0.35,
      },
      source: "Test",
    };

    const reqP3: Requirement = {
      id: "req-beef-single-cf",
      name: "Sapi Potong Single CF",
      species: "cattle_beef",
      basis: "dry_matter",
      constraints: [
        { nutrientId: "cp", min: 12, enabled: true },
        { nutrientId: "tdn", min: 65, enabled: true },
        { nutrientId: "cf", min: 13.6, max: 25.04, idealTarget: 18.9, tier: "P3", enabled: true },
      ],
      ratios: [],
    };
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "dry_matter",
      targetInputMode: "single",
      optimizationMode: 3,
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
    };

    const resP3 = await solveFormulationWithRunner([highFiberFeed], reqP3, cfg, solveLpInNode);
    const cfRow = resP3.nutrients.find((n) => n.nutrientId === "cf")!;
    expect(cfRow.status).toBe("above_max");
    expect(cfRow.target).toBeCloseTo(18.9, 4);
    expect(resP3.status).toBe("near_feasible"); // NEVER "optimal" while cf is above_max!

    // Export PDF shows T:18.9 (not raw 25.04 contradicting LEBIH)
    const pdfBytes = exportPdfModule.generateFormulationPdf({
      recipeName: "Uji Single CF",
      mode: "full",
      ingredients: [highFiberFeed],
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: reqP3,
      result: resP3,
      decimalPlaces: 1,
      language: "id",
    });
    const pdfText = new TextDecoder("latin1").decode(pdfBytes);
    expect(pdfText).toContain("T:18.9");

    // When cf is P1: with Elastic Fallback ON returns near_feasible (never 1-click bomb!),
    // while with strict No-Tolerance mode (enableElasticFallback: false) is strictly rejected as infeasible.
    const reqP1: Requirement = {
      ...reqP3,
      constraints: reqP3.constraints.map((c) =>
        c.nutrientId === "cf" ? { ...c, tier: "P1" as const } : c,
      ),
    };
    const resP1Elastic = await solveFormulationWithRunner(
      [highFiberFeed],
      reqP1,
      cfg,
      solveLpInNode,
    );
    expect(resP1Elastic.status).toBe("near_feasible");
    expect(resP1Elastic.nutrients.find((n) => n.nutrientId === "cf")?.status).toBe("above_max");

    const resP1Strict = await solveFormulationWithRunner(
      [highFiberFeed],
      reqP1,
      { ...cfg, enableElasticFallback: false },
      solveLpInNode,
    );
    expect(resP1Strict.status).toBe("infeasible");

    // evaluateMockFormulation parity
    const mockRes = evaluateMockFormulation([highFiberFeed], reqP3, cfg);
    const mockCf = mockRes.nutrients.find((n) => n.nutrientId === "cf")!;
    expect(mockCf.target).toBeCloseTo(18.9, 4);
    expect(mockRes.status).toBe("near_feasible");
  });

  it("#145 #7: ResultsPanel & ExportDialog surface unmet ratio counts, pass language, and align stale batchSizeKg", async () => {
    const user = userEvent.setup();
    const req: Requirement = {
      id: "req-ratio-fail",
      name: "Broiler Ratio Test",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "ca", min: 0.5, enabled: true },
        { nutrientId: "p", min: 0.5, enabled: true },
      ],
      ratios: [{ numerator: "ca", denominator: "p", min: 1.5, max: 2.2 }],
    };
    const res: FormulationResult = {
      status: "near_feasible",
      basis: "as_fed",
      costPerKg: 7000,
      costPerKgAsFed: 7000,
      batchTotalCost: 700000,
      batchSizeKg: 100, // Stale vs config.batchSizeKg = 250
      composition: [
        { ingredientId: "corn-ground", fraction: 0.6, asFedFraction: 0.6, weightKg: 60 },
        { ingredientId: "sbm-44", fraction: 0.4, asFedFraction: 0.4, weightKg: 40 },
      ],
      nutrients: [
        { nutrientId: "ca", value: 0.5, min: 0.5, status: "met" },
        { nutrientId: "p", value: 0.6, min: 0.5, status: "met" }, // Ca:P = 0.83 < 1.5!
      ],
      conflicts: [],
      messages: [],
      solvedAt: "2026-12-13T00:00:00.000Z",
    };

    const { unmount } = render(
      <ResultsPanel
        result={res}
        ingredients={MOCK_INGREDIENTS}
        allNutrients={MOCK_NUTRIENTS}
        requirement={req}
        config={{ ...DEFAULT_CONFIG, batchSizeKg: 250 }}
        language="en"
        onSetBatchSize={vi.fn()}
        onToggleElastic={vi.fn()}
        onSetManualLock={vi.fn()}
        onClearManualLocks={vi.fn()}
      />,
    );
    expect(screen.getByText(/1 Ratio Unmet/i)).toBeInTheDocument();
    unmount();

    const pdfSpy = vi
      .spyOn(exportPdfModule, "generateFormulationPdf")
      .mockReturnValue(new Uint8Array([37, 80, 68, 70]));
    const xlsxSpy = vi
      .spyOn(exportCsvXlsxModule, "generateFormulationXlsx")
      .mockReturnValue(new Uint8Array([80, 75, 3, 4]));

    render(
      <ExportDialog
        open
        onClose={vi.fn()}
        ingredients={MOCK_INGREDIENTS}
        nutrientsCatalog={MOCK_NUTRIENTS}
        requirement={req}
        config={{ ...DEFAULT_CONFIG, batchSizeKg: 250 }}
        result={res}
        language="en"
      />,
    );
    expect(screen.getByText(/1 Ratio Unmet/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Full Formula Report/i }));
    expect(pdfSpy).toHaveBeenCalledTimes(1);
    const pdfCallArg = pdfSpy.mock.calls[0]![0];
    expect(pdfCallArg.language).toBe("en");
    expect(pdfCallArg.result.batchSizeKg).toBe(250);
    expect(pdfCallArg.result.batchTotalCost).toBe(7000 * 250);
    expect(
      pdfCallArg.result.composition.find((c) => c.ingredientId === "corn-ground")?.weightKg,
    ).toBeCloseTo(150, 4);

    await user.click(screen.getByRole("button", { name: /Excel/i }));
    expect(xlsxSpy).toHaveBeenCalledTimes(1);
    const xlsxCallArg = xlsxSpy.mock.calls[0]![0];
    expect(xlsxCallArg.language).toBe("en");
    expect(xlsxCallArg.result.batchSizeKg).toBe(250);
    pdfSpy.mockRestore();
    xlsxSpy.mockRestore();
  });
});
