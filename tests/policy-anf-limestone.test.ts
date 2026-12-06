import { describe, expect, it } from "vitest";
import ingredientsSample from "../src/data/ingredients.sample.json";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_REQUIREMENTS,
  evaluateMockFormulation,
} from "../src/data/mock-state";
import { buildLpModel, MAX_BOUND_OVER_TOLERANCE } from "../src/solver/buildModel";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import {
  evaluateNutrientTargetStatus,
  isAnfOrPhysicalMaxNutrient,
  isHardZeroMaxTolerance,
} from "../src/solver/modelHelpers";
import { solveFormulationWithRunner } from "../src/solver/solveFormulation";
import type { FormulationConfig, Ingredient, Nutrient, Requirement } from "../src/types";

const elasticNoAntiNolConfig: FormulationConfig = {
  ...DEFAULT_CONFIG,
  activeBasis: "as_fed",
  targetInputMode: "range",
  enableElasticFallback: true,
  enableAdvanceNutrients: true,
  globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
  manualLocks: {},
};

describe("Policy 1: Hard 0% Over-Allowance for ANF/Toxin/Physical Max Ceilings & P1 Max Constraints", () => {
  it("locks tannin (0.512% vs max 0.50%, +2.4%) to hard 0% — never met or optimal even with enableElasticFallback: true", async () => {
    // 1. Unit evaluation: Range max-only, Range [min, max], and Single Mode all mark 0.512 > 0.50 as above_max
    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "tannin",
        actual: 0.512,
        max: 0.5,
        species: "broiler",
        allowBoundTolerance: true,
      }).status,
    ).toBe("above_max");

    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "tannin",
        actual: 0.512,
        min: 0,
        max: 0.5,
        species: "broiler",
        allowBoundTolerance: true,
      }).status,
    ).toBe("above_max");

    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "tannin",
        actual: 0.512,
        max: 0.5,
        singleMode: true,
        singleTarget: 0.5,
        isUpperOnly: true,
        species: "broiler",
        allowBoundTolerance: true,
      }).status,
    ).toBe("above_max");

    // Values <= max remain met (including low values)
    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "tannin",
        actual: 0.5,
        max: 0.5,
        species: "broiler",
        allowBoundTolerance: true,
      }).status,
    ).toBe("met");
    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "tannin",
        actual: 0.05,
        max: 0.5,
        species: "broiler",
        allowBoundTolerance: true,
      }).status,
    ).toBe("met");

    // 2. LP model emits NO elastic upper slack on tannin even at tier P3/P5
    const tanninFeed: Ingredient = {
      id: "high-tannin-feed",
      name: "Sorgum Tanin 0.512%",
      category: "energy",
      pricePerKg: 4200,
      dryMatter: 89,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 18, me_poultry: 2950, tannin: 0.512 },
      source: "Policy 1 regression fixture",
    };
    const tanninReq: Requirement = {
      id: "req-tannin-hard",
      name: "Uji Plafon Tanin Keras 0%",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 16, tier: "P3", enabled: true },
        { nutrientId: "tannin", max: 0.5, tier: "P4", isAdvance: true, enabled: true },
      ],
    };

    const elasticModel = buildLpModel([tanninFeed], tanninReq, elasticNoAntiNolConfig, {
      elastic: true,
    });
    const tanninRow = elasticModel.rows.find(
      (r) => r.meta.kind === "nutrient_max" && r.meta.nutrientId === "tannin",
    );
    expect(tanninRow).toBeDefined();
    expect(tanninRow!.slackPosVar).toBeUndefined();

    // 3. Live HiGHS solver rejects unavoidable tannin 0.512% > max 0.50% as infeasible with clear diagnostics & IIS
    const res = await solveFormulationWithRunner(
      [tanninFeed],
      tanninReq,
      elasticNoAntiNolConfig,
      solveLpInNode,
    );
    expect(res.status).toBe("infeasible");
    expect(res.conflicts?.some((c) => c.severity === "error")).toBe(true);
    expect(res.iis?.some((i) => i.kind === "nutrient" && i.targetId === "tannin")).toBe(true);

    // 4. Mock evaluator stays consistent with solver
    const mockRes = evaluateMockFormulation([tanninFeed], tanninReq, elasticNoAntiNolConfig);
    expect(mockRes.status).toBe("infeasible");

    // 5. Clean feed (tannin 0.49% <= 0.50%) solves optimal & met
    const safeFeed: Ingredient = {
      ...tanninFeed,
      id: "safe-tannin-feed",
      nutrients: { ...tanninFeed.nutrients, tannin: 0.49 },
    };
    const safeRes = await solveFormulationWithRunner(
      [safeFeed],
      tanninReq,
      elasticNoAntiNolConfig,
      solveLpInNode,
    );
    expect(safeRes.status).toBe("optimal");
    expect(safeRes.nutrients.find((n) => n.nutrientId === "tannin")?.status).toBe("met");
  });

  it("locks liquid_fat (3.07% vs max 3.00%, +2.33%) to hard 0% — never met or optimal even with enableElasticFallback: true", async () => {
    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "liquid_fat",
        actual: 3.07,
        max: 3.0,
        species: "broiler",
        allowBoundTolerance: true,
      }).status,
    ).toBe("above_max");

    const fattyFeed: Ingredient = {
      id: "fatty-feed",
      name: "Pakan Lemak Cair 3.07%",
      category: "energy",
      pricePerKg: 5200,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 20, me_poultry: 3100, liquid_fat: 3.07 },
      source: "Policy 1 regression fixture",
    };
    const liquidFatReq: Requirement = {
      id: "req-liquid-fat-hard",
      name: "Uji Plafon Lemak Cair Keras 0%",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 18, tier: "P3", enabled: true },
        { nutrientId: "liquid_fat", max: 3.0, tier: "P3", isAdvance: true, enabled: true },
      ],
    };

    const res = await solveFormulationWithRunner(
      [fattyFeed],
      liquidFatReq,
      elasticNoAntiNolConfig,
      solveLpInNode,
    );
    expect(res.status).toBe("infeasible");
    expect(res.conflicts?.some((c) => c.severity === "error")).toBe(true);
    expect(res.iis?.some((i) => i.kind === "nutrient" && i.targetId === "liquid_fat")).toBe(true);

    // Safe feed (2.95% <= 3.00%) solves optimal & met
    const safeRes = await solveFormulationWithRunner(
      [{ ...fattyFeed, id: "safe-fat", nutrients: { ...fattyFeed.nutrients, liquid_fat: 2.95 } }],
      liquidFatReq,
      elasticNoAntiNolConfig,
      solveLpInNode,
    );
    expect(safeRes.status).toBe("optimal");
    expect(safeRes.nutrients.find((n) => n.nutrientId === "liquid_fat")?.status).toBe("met");
  });

  it("locks ash, moisture, and custom mycotoxin/aflatoxin/mimosin/hcn ceilings to hard 0%", async () => {
    const customToxins: readonly Nutrient[] = [
      {
        id: "custom_aflatoxin",
        name: "Aflatoksin B1",
        unit: "mg/kg",
        tier: "anf_physical",
        isCustom: true,
      },
      { id: "custom_mycotoxin", name: "Mikotoksin Total", unit: "mg/kg", isCustom: true },
      { id: "custom_mimosin", name: "Mimosine", unit: "%", isCustom: true },
      { id: "custom_hcn", name: "Asam Sianida (HCN)", unit: "mg/kg", isCustom: true },
    ];

    for (const id of ["ash", "moisture", "tannin", "liquid_fat"]) {
      expect(isAnfOrPhysicalMaxNutrient(id)).toBe(true);
      expect(isHardZeroMaxTolerance(id, "P5")).toBe(true);
    }
    for (const nut of customToxins) {
      expect(isAnfOrPhysicalMaxNutrient(nut.id, nut)).toBe(true);
      expect(isHardZeroMaxTolerance(nut.id, "P4", nut)).toBe(true);
      expect(
        evaluateNutrientTargetStatus({
          nutrientId: nut.id,
          actual: 10.2, // +2.0% above 10.0
          max: 10.0,
          customNutrient: nut,
          allowBoundTolerance: true,
        }).status,
      ).toBe("above_max");
    }

    // Live HiGHS: custom aflatoxin 20.4 ppb vs max 20 ppb (+2.0%, tier P4) must be infeasible
    const contaminatedFeed: Ingredient = {
      id: "contam-corn",
      name: "Jagung Aflatoksin 20.4 ppb",
      category: "energy",
      pricePerKg: 4800,
      dryMatter: 88,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 16, custom_aflatoxin: 20.4 },
      source: "Policy 1 regression fixture",
    };
    const toxinReq: Requirement = {
      id: "req-aflatoxin-hard",
      name: "Uji Aflatoksin Keras 0%",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 14, tier: "P3", enabled: true },
        { nutrientId: "custom_aflatoxin", max: 20, tier: "P4", enabled: true },
      ],
    };

    const res = await solveFormulationWithRunner(
      [contaminatedFeed],
      toxinReq,
      { ...elasticNoAntiNolConfig, customNutrients: customToxins },
      solveLpInNode,
    );
    expect(res.status).toBe("infeasible");
    expect(res.iis?.some((i) => i.kind === "nutrient" && i.targetId === "custom_aflatoxin")).toBe(
      true,
    );
  });

  it("locks P1 max constraints to hard 0% while preserving +2.5% elastic tolerance for non-ANF P2/P3 constraints", async () => {
    const feed: Ingredient = {
      id: "borderline-feed",
      name: "Pakan Borderline +2.0% / +2.4%",
      category: "energy",
      pricePerKg: 5000,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 18, ee: 6.12, ca: 1.024, p: 0.5 },
      source: "Policy 1 regression fixture",
    };

    // 1. P1 max (ca = 1.024% vs max 1.00%, +2.4%) -> strictly above_max & infeasible!
    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "ca",
        actual: 1.024,
        max: 1.0,
        tier: "P1",
        allowBoundTolerance: true,
      }).status,
    ).toBe("above_max");

    const reqP1Max: Requirement = {
      id: "req-p1-ca-hard",
      name: "P1 Max Keras 0%",
      species: "cattle_beef",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 16, tier: "P3", enabled: true },
        { nutrientId: "ca", max: 1.0, tier: "P1", enabled: true },
      ],
    };
    const p1Model = buildLpModel([feed], reqP1Max, elasticNoAntiNolConfig, { elastic: true });
    const caP1Row = p1Model.rows.find(
      (r) => r.meta.kind === "nutrient_max" && r.meta.nutrientId === "ca",
    );
    expect(caP1Row).toBeDefined();
    expect(caP1Row!.slackPosVar).toBeUndefined();

    const p1Res = await solveFormulationWithRunner(
      [feed],
      reqP1Max,
      elasticNoAntiNolConfig,
      solveLpInNode,
    );
    expect(p1Res.status).toBe("infeasible");
    expect(
      p1Res.iis?.some((i) => i.kind === "nutrient" && i.targetId === "ca" && i.tier === "P1"),
    ).toBe(true);

    const p1MockRes = evaluateMockFormulation([feed], reqP1Max, elasticNoAntiNolConfig);
    expect(p1MockRes.status).toBe("infeasible");

    // 2. Non-ANF P2 & P3 max (ca 1.024 <= 1.025, ee 6.12 <= 6.15) STILL retain v1.3.0 +2.5% elastic tolerance!
    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "ca",
        actual: 1.024,
        max: 1.0,
        tier: "P2",
        allowBoundTolerance: true,
      }).status,
    ).toBe("met");

    const reqP2P3Max: Requirement = {
      id: "req-p2-p3-tol",
      name: "P2/P3 Toleransi +2.5%",
      species: "cattle_beef",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 16, tier: "P3", enabled: true },
        { nutrientId: "ca", max: 1.0, tier: "P2", enabled: true },
        { nutrientId: "ee", max: 6.0, tier: "P3", enabled: true },
      ],
    };
    const p2Model = buildLpModel([feed], reqP2P3Max, elasticNoAntiNolConfig, { elastic: true });
    const caP2Row = p2Model.rows.find(
      (r) => r.meta.kind === "nutrient_max" && r.meta.nutrientId === "ca",
    );
    const eeP3Row = p2Model.rows.find(
      (r) => r.meta.kind === "nutrient_max" && r.meta.nutrientId === "ee",
    );
    const caP2Slack = p2Model.variables.find((v) => v.varName === caP2Row?.slackPosVar);
    const eeP3Slack = p2Model.variables.find((v) => v.varName === eeP3Row?.slackPosVar);
    expect(caP2Slack?.upper).toBeCloseTo(1.0 * MAX_BOUND_OVER_TOLERANCE, 6);
    expect(eeP3Slack?.upper).toBeCloseTo(6.0 * MAX_BOUND_OVER_TOLERANCE, 6);

    const p2P3Res = await solveFormulationWithRunner(
      [feed],
      reqP2P3Max,
      elasticNoAntiNolConfig,
      solveLpInNode,
    );
    expect(p2P3Res.status).toBe("optimal");
    expect(p2P3Res.nutrients.find((n) => n.nutrientId === "ca")?.status).toBe("met");
    expect(p2P3Res.nutrients.find((n) => n.nutrientId === "ee")?.status).toBe("met");
  });
});

describe("Policy 2: Default Limestone Inclusion Max = 12% for Layer Production Feasibility", () => {
  it("sets default limestone inclusion.max to 12 in MOCK_INGREDIENTS and ingredients.sample.json", () => {
    const mockLime = MOCK_INGREDIENTS.find((i) => i.id === "limestone");
    expect(mockLime).toBeDefined();
    expect(mockLime!.inclusion?.max).toBe(12);

    const sampleLime = ingredientsSample.find((i) => i.id === "limestone");
    expect(sampleLime).toBeDefined();
    expect(sampleLime!.inclusion?.max).toBe(12);
  });

  it("solves layer-peak optimal out-of-the-box with default MOCK_INGREDIENTS (Ca, Ca:P in target, limestone <= 12%)", async () => {
    const layerPeak = MOCK_REQUIREMENTS.find((r) => r.id === "layer-peak");
    expect(layerPeak).toBeDefined();

    const res = await solveFormulationWithRunner(
      MOCK_INGREDIENTS,
      layerPeak!,
      { ...DEFAULT_CONFIG, activeBasis: layerPeak!.basis },
      solveLpInNode,
    );
    expect(res.status).toBe("optimal");

    const ca = res.nutrients.find((n) => n.nutrientId === "ca")!;
    const p = res.nutrients.find((n) => n.nutrientId === "p")!;
    const caPRatio = ca.value / p.value;
    const limePct =
      (res.composition.find((c) => c.ingredientId === "limestone")?.fraction ?? 0) * 100;

    expect(ca.status).toBe("met");
    expect(ca.value).toBeGreaterThanOrEqual(3.5 - 1e-4);
    expect(ca.value).toBeLessThanOrEqual(4.2 + 1e-4);
    expect(caPRatio).toBeGreaterThanOrEqual(5.0 - 1e-4);
    expect(caPRatio).toBeLessThanOrEqual(7.5 + 1e-4);
    expect(limePct).toBeGreaterThan(3);
    expect(limePct).toBeLessThanOrEqual(12 + 1e-4);
  });

  it("solves sni-8290-5-2016 optimal out-of-the-box with default MOCK_INGREDIENTS (Ca, Ca:P in target, limestone <= 12%)", async () => {
    const sniLayer = MOCK_REQUIREMENTS.find((r) => r.id === "sni-8290-5-2016");
    expect(sniLayer).toBeDefined();

    const res = await solveFormulationWithRunner(
      MOCK_INGREDIENTS,
      sniLayer!,
      { ...DEFAULT_CONFIG, activeBasis: sniLayer!.basis },
      solveLpInNode,
    );
    expect(res.status).toBe("optimal");

    const ca = res.nutrients.find((n) => n.nutrientId === "ca")!;
    const p = res.nutrients.find((n) => n.nutrientId === "p")!;
    const caPRatio = ca.value / p.value;
    const limePct =
      (res.composition.find((c) => c.ingredientId === "limestone")?.fraction ?? 0) * 100;

    expect(ca.status).toBe("met");
    expect(ca.value).toBeGreaterThanOrEqual(3.25 - 1e-4);
    expect(ca.value).toBeLessThanOrEqual(4.25 + 1e-4);
    expect(caPRatio).toBeGreaterThanOrEqual(4.5 - 1e-4);
    expect(caPRatio).toBeLessThanOrEqual(7.5 + 1e-4);
    expect(limePct).toBeGreaterThan(3);
    expect(limePct).toBeLessThanOrEqual(12 + 1e-4);
  });

  it("keeps broiler-starter optimal with healthy Ca (~0.9-1.1%) and Ca:P (~1.3-2.0) without limestone bloat", async () => {
    const broilerStarter = MOCK_REQUIREMENTS.find((r) => r.id === "broiler-starter");
    expect(broilerStarter).toBeDefined();

    const res = await solveFormulationWithRunner(
      MOCK_INGREDIENTS,
      broilerStarter!,
      { ...DEFAULT_CONFIG, activeBasis: broilerStarter!.basis },
      solveLpInNode,
    );
    expect(res.status).toBe("optimal");

    const ca = res.nutrients.find((n) => n.nutrientId === "ca")!;
    const p = res.nutrients.find((n) => n.nutrientId === "p")!;
    const caPRatio = ca.value / p.value;
    const limePct =
      (res.composition.find((c) => c.ingredientId === "limestone")?.fraction ?? 0) * 100;

    expect(ca.status).toBe("met");
    expect(ca.value).toBeGreaterThanOrEqual(0.9 - 1e-4);
    expect(ca.value).toBeLessThanOrEqual(1.1 + 1e-4);
    expect(caPRatio).toBeGreaterThanOrEqual(1.3 - 1e-4);
    expect(caPRatio).toBeLessThanOrEqual(2.0 + 1e-4);
    expect(limePct).toBeLessThanOrEqual(3.0);
  });
});
