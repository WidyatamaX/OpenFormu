import { createElement } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  BatchMixerCalculator,
  computeRationDryMatterPct,
  estimateDailyConsumption,
  isConcentrateOnlyRequirement,
} from "../src/components/analytics/BatchMixerCalculator";
import { ResultsPanel } from "../src/components/analytics/ResultsPanel";
import { AddEditIngredientModal } from "../src/components/database/AddEditIngredientModal";
import { PrecisionEngineDialog } from "../src/components/formulation/PrecisionEngineDialog";
import { HARTADI_FEEDS } from "../src/data/hartadi-feeds";
import { KEARL_REQUIREMENTS } from "../src/data/kearl-requirements";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
} from "../src/data/mock-state";
import { SNI_REQUIREMENTS } from "../src/data/sni-requirements";
import { buildLpModel } from "../src/solver/buildModel";
import { computeIngredientEnzymeUplift } from "../src/solver/enzymes";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import { parseHighsResult } from "../src/solver/parseResult";
import { solveFormulationWithRunner } from "../src/solver/solveFormulation";
import { toLpString } from "../src/solver/toLpString";
import { generateFormulationCsv, generateFormulationXlsx } from "../src/storage/exportCsvXlsx";
import { generateFormulationPdf } from "../src/storage/exportPdf";
import type {
  EnzymeConfig,
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Requirement,
} from "../src/types";
import { normalizeIngredientToBasis } from "../src/utils/basis";

describe("Livestock Safety Audit Fixes — Regression Suite", () => {
  it("Finding #1: concentrate-only SNI profiles cap daily advice to ~40% DMI with forage & acidosis warnings (UI + CSV/XLSX/PDF)", async () => {
    const ksp4 = SNI_REQUIREMENTS.find((r) => r.id === "sni-3148-1-ksp4-2017")!;
    const beefConc = SNI_REQUIREMENTS.find((r) => r.id === "sni-3148-2-penggemukan-2017")!;
    const goatConc = SNI_REQUIREMENTS.find((r) => r.id === "sni-8819-2019")!;
    const kearlTmr = KEARL_REQUIREMENTS[0]!;
    const broilerReq = MOCK_REQUIREMENTS[0]!;

    expect(isConcentrateOnlyRequirement(ksp4)).toBe(true);
    expect(isConcentrateOnlyRequirement(beefConc)).toBe(true);
    expect(isConcentrateOnlyRequirement(goatConc)).toBe(true);
    expect(isConcentrateOnlyRequirement(kearlTmr)).toBe(false);
    expect(isConcentrateOnlyRequirement(broilerReq)).toBe(false);

    // Dairy KSP4: 40% of 12.5 kg total DMI = 5.0 kg DM (~5.68 kg As-Fed at 88% DM), never 14.20 kg/day!
    const estKsp4 = estimateDailyConsumption(ksp4, 88);
    expect(estKsp4.isConcentrateOnly).toBe(true);
    expect(estKsp4.totalDmiKgPerHead).toBeCloseTo(12.5, 4);
    expect(estKsp4.concentrateSharePct).toBe(40);
    expect(estKsp4.dmiKgPerHead).toBeCloseTo(5.0, 4);
    expect(estKsp4.asFedKgPerHead).toBeCloseTo(5.0 / 0.88, 4);
    expect(estKsp4.asFedKgPerHead).toBeLessThan(7.0);
    expect(estKsp4.feedingAdviceId).toMatch(/hijauan/i);
    expect(estKsp4.feedingAdviceId).toMatch(/asidosis|bloat/i);
    expect(estKsp4.feedingAdviceEn).toMatch(/forage/i);
    expect(estKsp4.feedingAdviceEn).toMatch(/acidosis|bloat/i);
    expect(estKsp4.warningNoteId).toMatch(/55-65% BK/i);
    expect(estKsp4.warningNoteEn).toMatch(/55-65% DM/i);

    // Beef fattening concentrate: 40% of 7.4 kg = 2.96 kg DM (~3.36 kg As-Fed at 88% DM)
    const estBeef = estimateDailyConsumption(beefConc, 88);
    expect(estBeef.isConcentrateOnly).toBe(true);
    expect(estBeef.dmiKgPerHead).toBeCloseTo(7.4 * 0.4, 4);
    expect(estBeef.asFedKgPerHead).toBeCloseTo((7.4 * 0.4) / 0.88, 4);
    expect(estBeef.asFedKgPerHead).toBeLessThan(4.5);

    // Goat/Sheep concentrate: 40% of 1.05 kg = 0.42 kg DM (~0.48 kg As-Fed at 88% DM)
    const estGoat = estimateDailyConsumption(goatConc, 88);
    expect(estGoat.isConcentrateOnly).toBe(true);
    expect(estGoat.dmiKgPerHead).toBeCloseTo(1.05 * 0.4, 4);
    expect(estGoat.asFedKgPerHead).toBeCloseTo((1.05 * 0.4) / 0.88, 4);
    expect(estGoat.asFedKgPerHead).toBeLessThan(0.7);

    // Complete TMR profile stays unchanged (100% DMI)
    const estTmr = estimateDailyConsumption(kearlTmr, 55);
    expect(estTmr.isConcentrateOnly).toBeUndefined();
    expect(estTmr.dmiKgPerHead).toBeCloseTo(5.4, 2);

    // Solve KSP4 and verify UI + CSV/XLSX/PDF export propagation
    const concPool = MOCK_INGREDIENTS.filter(
      (i) => i.category !== "forage" && i.isActive !== false,
    );
    const ksp4Result = await solveFormulationWithRunner(
      concPool,
      ksp4,
      { ...DEFAULT_CONFIG, activeBasis: "dry_matter", batchSizeKg: 1000 },
      solveLpInNode,
    );
    expect(ksp4Result.status === "optimal" || ksp4Result.status === "near_feasible").toBe(true);

    const ksp4DmPct = computeRationDryMatterPct(ksp4Result.composition, concPool);
    const ksp4Est = estimateDailyConsumption(ksp4, ksp4DmPct);

    const view = render(
      createElement(BatchMixerCalculator, {
        batchSizeKg: 1000,
        onSetBatchSize: vi.fn(),
        composition: ksp4Result.composition,
        ingredients: concPool,
        activeBasis: "dry_matter",
        requirement: ksp4,
        language: "id",
      }),
    );
    const warningBanner = screen.getByRole("note");
    expect(warningBanner).toHaveTextContent(/PERINGATAN KONSENTRAT/i);
    expect(warningBanner).toHaveTextContent(/hijauan/i);
    expect(warningBanner).toHaveTextContent(/asidosis/i);
    expect(view.container.textContent).not.toContain("\u2014");
    view.unmount();

    const csv = generateFormulationCsv({
      recipeName: "Uji KSP4 Konsentrat",
      ingredients: concPool,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: ksp4,
      result: ksp4Result,
    });
    expect(csv).toContain(
      `Konsumsi BK / Ekor / Hari (kg),${Number(ksp4Est.dmiKgPerHead.toFixed(3))}`,
    );
    expect(csv).toContain(
      `Konsumsi Segar As-Fed / Ekor / Hari (kg),${Number(ksp4Est.asFedKgPerHead.toFixed(3))}`,
    );
    expect(csv).not.toContain("12.500");
    expect(csv).not.toContain(",12.5\r");

    const xlsxBytes = generateFormulationXlsx({
      recipeName: "Uji KSP4 Konsentrat",
      ingredients: concPool,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: ksp4,
      result: ksp4Result,
    });
    const xlsxText = new TextDecoder("latin1").decode(xlsxBytes);
    expect(xlsxText).toMatch(/asidosis|hijauan/i);
    expect(xlsxText).not.toContain("14,20 kg pakan segar");

    const pdfBytes = generateFormulationPdf({
      recipeName: "Uji KSP4 Konsentrat",
      mode: "full",
      ingredients: concPool,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: ksp4,
      result: ksp4Result,
    });
    const pdfText = new TextDecoder("latin1").decode(pdfBytes);
    expect(pdfText).toContain(`BK: ${ksp4Est.dmiKgPerHead.toFixed(3)} kg/ekor/hr`);
    expect(pdfText).toMatch(/Wajib \+55-65% hijauan/i);
  });

  it("Finding #8 UI polish: BatchMixerCalculator labels Porsi BK % vs Takaran Segar and mobile BK/Segar qualifiers in DM mode", () => {
    const grass = MOCK_INGREDIENTS.find((i) => i.id === "napier-grass")!;
    const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;
    const comp = [
      { ingredientId: grass.id, fraction: 0.4, asFedFraction: 0.7273, weightKg: 72.73 },
      { ingredientId: corn.id, fraction: 0.6, asFedFraction: 0.2727, weightKg: 27.27 },
    ];

    const dmIdView = render(
      createElement(BatchMixerCalculator, {
        batchSizeKg: 100,
        onSetBatchSize: vi.fn(),
        composition: comp,
        ingredients: [grass, corn],
        activeBasis: "dry_matter",
        language: "id",
      }),
    );
    expect(screen.getByText("Porsi BK %")).toBeInTheDocument();
    expect(screen.getByText("Takaran Segar (100 kg)")).toBeInTheDocument();
    expect(screen.getByText(/40,00% BK · 72,73 kg Segar/)).toBeInTheDocument();
    dmIdView.unmount();

    const dmEnView = render(
      createElement(BatchMixerCalculator, {
        batchSizeKg: 100,
        onSetBatchSize: vi.fn(),
        composition: comp,
        ingredients: [grass, corn],
        activeBasis: "dry_matter",
        language: "en",
      }),
    );
    expect(screen.getByText("DM Share %")).toBeInTheDocument();
    expect(screen.getByText("Fresh Weight (100 kg)")).toBeInTheDocument();
    expect(
      screen.getByText(/40,00% DM · 72,73 kg Fresh|40\.00% DM · 72\.73 kg Fresh/),
    ).toBeInTheDocument();
    dmEnView.unmount();

    const afView = render(
      createElement(BatchMixerCalculator, {
        batchSizeKg: 100,
        onSetBatchSize: vi.fn(),
        composition: comp,
        ingredients: [grass, corn],
        activeBasis: "as_fed",
        language: "id",
      }),
    );
    expect(screen.getByText("Porsi %")).toBeInTheDocument();
    expect(screen.getByText("Takaran (100 kg)")).toBeInTheDocument();
    afView.unmount();
  });

  it("Finding #3: AddEditIngredientModal converts hidden advance nutrients, stdDev, and phytateP on DM <-> As-Fed switch without 4.5x corruption", async () => {
    const user = userEvent.setup();
    const baseGrass = HARTADI_FEEDS.find((f) => f.id === "hartadi-rumput-gajah")!;
    const grassWithMeta: Ingredient = {
      ...baseGrass,
      dryMatter: 22.2,
      basis: "dry_matter",
      nutrients: {
        ...baseGrass.nutrients,
        ndf: 69.5,
        adf: 41.2,
        na: 650,
        k: 16500,
      },
      stdDev: { cp: 1.5, ndf: 4.0 },
      phytateP: 0.1,
    };

    // 1. Duplicate built-in DM forage -> switch Basis Data Lab to As-Fed
    const onSaveDup = vi.fn();
    const dupView = render(
      createElement(AddEditIngredientModal, {
        open: true,
        language: "id",
        editingIngredient: grassWithMeta,
        existingIngredients: [grassWithMeta],
        onClose: vi.fn(),
        onSave: onSaveDup,
      }),
    );

    const basisCombo = screen.getByRole("combobox", { name: "Basis Data Lab" });
    await user.click(basisCombo);
    await user.click(screen.getByRole("option", { name: "As-Fed" }));

    const cpInput = screen.getByLabelText("PK (%)");
    await user.clear(cpInput);
    await user.type(cpInput, "2.26");

    await user.click(screen.getByRole("button", { name: "Simpan Salinan Custom" }));
    expect(onSaveDup).toHaveBeenCalledTimes(1);

    const savedAf = onSaveDup.mock.calls[0]![0] as Ingredient;
    expect(savedAf.basis).toBe("as_fed");
    expect(savedAf.dryMatter).toBeCloseTo(22.2, 4);
    expect(savedAf.nutrients.cp).toBeCloseTo(2.26, 4);
    expect(savedAf.nutrients.ndf).toBeCloseTo(69.5 * 0.222, 6);
    expect(savedAf.nutrients.adf).toBeCloseTo(41.2 * 0.222, 6);
    expect(savedAf.nutrients.k).toBeCloseTo(16500 * 0.222, 4);
    expect(savedAf.stdDev?.ndf).toBeCloseTo(4.0 * 0.222, 6);
    expect(savedAf.phytateP).toBeCloseTo(0.1 * 0.222, 6);

    // Round-tripping back to DM in solver recovers exact original NDF/ADF/phytateP (never 313%!)
    const restoredDm = normalizeIngredientToBasis(savedAf, "dry_matter");
    expect(restoredDm.nutrients.ndf).toBeCloseTo(69.5, 6);
    expect(restoredDm.nutrients.adf).toBeCloseTo(41.2, 6);
    expect(restoredDm.stdDev?.ndf).toBeCloseTo(4.0, 6);
    expect(restoredDm.phytateP).toBeCloseTo(0.1, 6);
    dupView.unmount();

    // 2. Edit custom As-Fed copy in-place -> switch back to DM
    const onSaveCustom = vi.fn();
    const editCustomView = render(
      createElement(AddEditIngredientModal, {
        open: true,
        language: "id",
        editingIngredient: savedAf,
        existingIngredients: [grassWithMeta, savedAf],
        onClose: vi.fn(),
        onSave: onSaveCustom,
      }),
    );

    await user.click(screen.getByRole("combobox", { name: "Basis Data Lab" }));
    await user.click(screen.getByRole("option", { name: "Bahan Kering (BK)" }));
    await user.click(screen.getByRole("button", { name: "Simpan Perubahan" }));
    expect(onSaveCustom).toHaveBeenCalledTimes(1);

    const savedDmAgain = onSaveCustom.mock.calls[0]![0] as Ingredient;
    expect(savedDmAgain.id).toBe(savedAf.id);
    expect(savedDmAgain.basis).toBe("dry_matter");
    expect(savedDmAgain.nutrients.ndf).toBeCloseTo(69.5, 6);
    expect(savedDmAgain.nutrients.adf).toBeCloseTo(41.2, 6);
    expect(savedDmAgain.stdDev?.ndf).toBeCloseTo(4.0, 6);
    expect(savedDmAgain.phytateP).toBeCloseTo(0.1, 6);
    editCustomView.unmount();

    // 3. Same basis edit (basis === editingIngredient.basis) leaves hidden fields untouched
    const onSaveSame = vi.fn();
    const sameBasisView = render(
      createElement(AddEditIngredientModal, {
        open: true,
        language: "id",
        editingIngredient: savedAf,
        existingIngredients: [savedAf],
        onClose: vi.fn(),
        onSave: onSaveSame,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Simpan Perubahan" }));
    const unchangedBasis = onSaveSame.mock.calls[0]![0] as Ingredient;
    expect(unchangedBasis.basis).toBe("as_fed");
    expect(unchangedBasis.nutrients.ndf).toBe(savedAf.nutrients.ndf);
    expect(unchangedBasis.stdDev?.ndf).toBe(savedAf.stdDev?.ndf);
    expect(unchangedBasis.phytateP).toBe(savedAf.phytateP);
    sameBasisView.unmount();
  });

  it("Finding #5: elastic Ca:P ratio min and max violations surface NUTRIENT_UNREACHABLE warnings in result.conflicts", async () => {
    const lowCaIng: Ingredient = {
      id: "low-ca-feed",
      name: "Pakan Tinggi Fosfor",
      category: "energy",
      pricePerKg: 4500,
      dryMatter: 88,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 18, ca: 0.5, p: 1.0 },
      source: "test",
    };
    const highCaIng: Ingredient = {
      ...lowCaIng,
      id: "high-ca-feed",
      name: "Pakan Tinggi Kalsium",
      nutrients: { cp: 18, ca: 3.0, p: 0.5 },
    };
    const ratioReq: Requirement = {
      id: "req-cap-elastic",
      name: "Uji Rasio Ca:P",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 15, enabled: true }],
      ratios: [{ id: "ca-p", numerator: "ca", denominator: "p", min: 1.3, max: 2.0 }],
    };
    const elasticCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "as_fed",
      enableElasticFallback: true,
      manualLocks: {},
    };

    // Ratio below min (Ca:P = 0.50 < 1.30)
    const belowRes = await solveFormulationWithRunner(
      [lowCaIng],
      ratioReq,
      elasticCfg,
      solveLpInNode,
    );
    expect(belowRes.status).toBe("near_feasible");
    expect(
      belowRes.conflicts?.some(
        (c) =>
          c.code === "NUTRIENT_UNREACHABLE" &&
          c.severity === "warning" &&
          c.targetId === "ca:p" &&
          /0\.50:1/.test(c.message) &&
          /1\.3:1/.test(c.message),
      ),
    ).toBe(true);

    // Ratio above max (Ca:P = 6.00 > 2.00)
    const aboveRes = await solveFormulationWithRunner(
      [highCaIng],
      ratioReq,
      elasticCfg,
      solveLpInNode,
    );
    expect(aboveRes.status).toBe("near_feasible");
    expect(
      aboveRes.conflicts?.some(
        (c) =>
          c.code === "NUTRIENT_UNREACHABLE" &&
          c.severity === "warning" &&
          c.targetId === "ca:p" &&
          /6\.00:1/.test(c.message) &&
          /2:1/.test(c.message),
      ),
    ).toBe(true);
  });

  it("Finding #8 (parseResult): as_fed options.priceOverrides stays consistent across costPerKg, costPerKgAsFed, and batchTotalCost", async () => {
    const corn: Ingredient = {
      id: "corn-override",
      name: "Jagung",
      category: "energy",
      pricePerKg: 5000,
      dryMatter: 88,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 10, me_poultry: 3200 },
      source: "test",
    };
    const sbm: Ingredient = {
      id: "sbm-override",
      name: "SBM",
      category: "protein",
      pricePerKg: 9000,
      dryMatter: 89,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 44, me_poultry: 2400 },
      source: "test",
    };
    const req: Requirement = {
      id: "req-price-override",
      name: "Uji Override Harga",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 20, enabled: true }],
    };
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "as_fed",
      optimizationMode: 1,
      batchSizeKg: 250,
      enableElasticFallback: false,
      rubberBandStrength: "off",
      manualLocks: {},
    };

    const model = buildLpModel([corn, sbm], req, cfg, {
      priceOverrides: { "corn-override": 8500, "sbm-override": 12000 },
    });
    const solverOutput = await solveLpInNode(toLpString(model));
    const parsed = parseHighsResult(model, solverOutput, [corn, sbm], req, cfg, []);

    expect(parsed.status).toBe("optimal");
    expect(parsed.costPerKg).not.toBeNull();
    expect(parsed.costPerKgAsFed).not.toBeNull();
    expect(parsed.costPerKgAsFed!).toBeCloseTo(parsed.costPerKg!, 6);
    expect(parsed.batchTotalCost!).toBeCloseTo(parsed.costPerKg! * 250, 4);
    // Must reflect overridden prices (> 8500), never base 5000/9000 (~6176)
    expect(parsed.costPerKgAsFed!).toBeGreaterThan(9000);
  });

  it("Finding #6: PrecisionEngineDialog enzyme presets attach substrateNutrientId and activeBasis, preventing wet-forage 4x inflation & mineral CP ghost uplift", async () => {
    const user = userEvent.setup();
    const limestone = MOCK_INGREDIENTS.find((i) => i.id === "limestone")!;
    const grass = HARTADI_FEEDS.find((f) => f.id === "hartadi-rumput-gajah")!;
    const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;

    // 1. DM mode: toggle Xylanase and Protease via PrecisionEngineDialog
    let currentEnzymes: readonly EnzymeConfig[] = [];
    const onUpdateDm = vi.fn(
      (patch: { readonly enzymes?: readonly EnzymeConfig[] | null | undefined }) => {
        currentEnzymes = patch.enzymes ?? [];
      },
    );

    const dmDialog = render(
      createElement(PrecisionEngineDialog, {
        open: true,
        onClose: vi.fn(),
        config: { ...DEFAULT_CONFIG, activeBasis: "dry_matter", enzymes: currentEnzymes },
        allNutrients: MOCK_NUTRIENTS,
        language: "id",
        onUpdatePrecision: onUpdateDm,
      }),
    );

    await user.click(screen.getByLabelText(/Xilanase/i));
    dmDialog.rerender(
      createElement(PrecisionEngineDialog, {
        open: true,
        onClose: vi.fn(),
        config: { ...DEFAULT_CONFIG, activeBasis: "dry_matter", enzymes: currentEnzymes },
        allNutrients: MOCK_NUTRIENTS,
        language: "id",
        onUpdatePrecision: onUpdateDm,
      }),
    );
    await user.click(screen.getByLabelText(/Protease/i));

    const xylDm = currentEnzymes.find((e) => e.id === "preset-xylanase")!;
    const protDm = currentEnzymes.find((e) => e.id === "preset-protease")!;
    expect(xylDm.substrateNutrientId).toBe("ndf");
    expect(xylDm.basis).toBe("dry_matter");
    expect(protDm.substrateNutrientId).toBe("cp");
    expect(protDm.basis).toBe("dry_matter");

    // Limestone (CP=0, NDF=0) receives 0 uplift from both enzymes
    const limeDm = normalizeIngredientToBasis(limestone, "dry_matter");
    expect(computeIngredientEnzymeUplift(limeDm, "cp", currentEnzymes)).toBe(0);
    expect(computeIngredientEnzymeUplift(limeDm, "tdn", currentEnzymes)).toBe(0);

    // Wet Napier grass (22.2% DM) does NOT get inflated 4.5x (+5.74% TDN / +3.06% CP)
    const grassDm = normalizeIngredientToBasis(grass, "dry_matter");
    expect(computeIngredientEnzymeUplift(grassDm, "tdn", currentEnzymes)).toBeCloseTo(
      1.5 * 0.85,
      4,
    );
    expect(computeIngredientEnzymeUplift(grassDm, "cp", currentEnzymes)).toBeCloseTo(0.8 * 0.85, 4);
    dmDialog.unmount();

    // 2. As-Fed mode: presets use basis "as_fed"; corn gets valid uplift, limestone gets 0
    let afEnzymes: readonly EnzymeConfig[] = [];
    const onUpdateAf = vi.fn(
      (patch: { readonly enzymes?: readonly EnzymeConfig[] | null | undefined }) => {
        afEnzymes = patch.enzymes ?? [];
      },
    );
    const afDialog = render(
      createElement(PrecisionEngineDialog, {
        open: true,
        onClose: vi.fn(),
        config: { ...DEFAULT_CONFIG, activeBasis: "as_fed", enzymes: afEnzymes },
        allNutrients: MOCK_NUTRIENTS,
        language: "en",
        onUpdatePrecision: onUpdateAf,
      }),
    );
    await user.click(screen.getByLabelText(/Xylanase/i));
    afDialog.rerender(
      createElement(PrecisionEngineDialog, {
        open: true,
        onClose: vi.fn(),
        config: { ...DEFAULT_CONFIG, activeBasis: "as_fed", enzymes: afEnzymes },
        allNutrients: MOCK_NUTRIENTS,
        language: "en",
        onUpdatePrecision: onUpdateAf,
      }),
    );
    await user.click(screen.getByLabelText(/Protease/i));

    expect(afEnzymes.every((e) => e.basis === "as_fed")).toBe(true);
    expect(computeIngredientEnzymeUplift(corn, "me_poultry", afEnzymes)).toBeGreaterThan(50);
    expect(computeIngredientEnzymeUplift(corn, "cp", afEnzymes)).toBeCloseTo(0.8 * 0.85, 4);
    expect(computeIngredientEnzymeUplift(limestone, "cp", afEnzymes)).toBe(0);
    expect(computeIngredientEnzymeUplift(limestone, "me_poultry", afEnzymes)).toBe(0);
    afDialog.unmount();
  });

  it("Finding #7: ResultsPanel syncs displayed batch cost immediately when config.batchSizeKg changes ahead of debounced result", () => {
    const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;
    const staleAfResult: FormulationResult = {
      status: "optimal",
      basis: "as_fed",
      costPerKg: 6500,
      costPerKgAsFed: 6500,
      batchTotalCost: 650000,
      batchSizeKg: 100,
      composition: [
        {
          ingredientId: corn.id,
          fraction: 1,
          asFedFraction: 1,
          weightKg: 100,
          costContribution: 6500,
        },
      ],
      nutrients: [],
      messages: [],
      solvedAt: "2026-12-06T00:00:00.000Z",
    };

    const afPanel = render(
      createElement(ResultsPanel, {
        result: staleAfResult,
        ingredients: [corn],
        requirement: MOCK_REQUIREMENTS[0]!,
        config: { ...DEFAULT_CONFIG, activeBasis: "as_fed", batchSizeKg: 1000 },
        language: "id",
        onSetBatchSize: vi.fn(),
        onToggleElastic: vi.fn(),
        onSetManualLock: vi.fn(),
        onClearManualLocks: vi.fn(),
      }),
    );
    expect(screen.getByText("Biaya / 1000 kg")).toBeInTheDocument();
    const kpiCostBox = screen.getByText("Biaya / 1000 kg").parentElement!;
    expect(within(kpiCostBox).getByText(/6\.500\.000/)).toBeInTheDocument();
    expect(within(kpiCostBox).queryByText(/^Rp\s*650\.000$/)).not.toBeInTheDocument();
    afPanel.unmount();

    // DM mode must scale using costPerKgAsFed (not DM costPerKg)
    const staleDmResult: FormulationResult = {
      ...staleAfResult,
      basis: "dry_matter",
      costPerKg: 4363.5,
      costPerKgAsFed: 2187.6,
      batchTotalCost: 1093800,
      batchSizeKg: 500,
    };
    const dmPanel = render(
      createElement(ResultsPanel, {
        result: staleDmResult,
        ingredients: [corn],
        requirement: MOCK_REQUIREMENTS[0]!,
        config: { ...DEFAULT_CONFIG, activeBasis: "dry_matter", batchSizeKg: 1000 },
        language: "id",
        onSetBatchSize: vi.fn(),
        onToggleElastic: vi.fn(),
        onSetManualLock: vi.fn(),
        onClearManualLocks: vi.fn(),
      }),
    );
    const dmCostBox = screen.getByText("Biaya / 1000 kg").parentElement!;
    expect(within(dmCostBox).getByText(/2\.187\.600/)).toBeInTheDocument();
    dmPanel.unmount();
  });
});
