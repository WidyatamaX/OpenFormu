import { createElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ConflictDiagnosticsBanner } from "../src/components/analytics/ConflictDiagnosticsBanner";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  evaluateMockFormulation,
} from "../src/data/mock-state";
import { buildLpModel } from "../src/solver/buildModel";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import { findMinimalIis } from "../src/solver/iis";
import { recommendIngredientsForGaps } from "../src/solver/ingredientAdvisor";
import {
  computeConstraintRubberBand,
  resolveNutrientRubberBandProfile,
} from "../src/solver/rubberBand";
import { solveFormulationWithRunner } from "../src/solver/solveFormulation";
import type { FormulationConfig, Ingredient, Requirement } from "../src/types";

const baseCfg: FormulationConfig = {
  ...DEFAULT_CONFIG,
  activeBasis: "as_fed",
  enableAdvanceNutrients: false,
  enableDigestibleBasis: false,
  enableElasticFallback: false,
  rubberBandStrength: "off",
  globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
  manualLocks: {},
};

const lowCaCorn: Ingredient = {
  id: "ing-corn",
  name: "Jagung Kuning",
  category: "energy",
  pricePerKg: 5000,
  dryMatter: 86,
  basis: "as_fed",
  isActive: true,
  inclusion: { min: 0, max: 100 },
  nutrients: { cp: 8.5, me_poultry: 3300, ca: 0.02, p: 0.25 },
  source: "test-fixture",
};

const highCpSbm: Ingredient = {
  id: "ing-sbm",
  name: "Bungkil Kedelai",
  category: "protein",
  pricePerKg: 8200,
  dryMatter: 89,
  basis: "as_fed",
  isActive: true,
  inclusion: { min: 0, max: 100 },
  nutrients: { cp: 46, me_poultry: 2400, ca: 0.25, p: 0.65 },
  source: "test-fixture",
};

const highCaLime: Ingredient = {
  id: "ing-lime",
  name: "Tepung Kapur",
  category: "mineral",
  pricePerKg: 1500,
  dryMatter: 99,
  basis: "as_fed",
  isActive: true,
  inclusion: { min: 0, max: 100 },
  nutrients: { cp: 0, me_poultry: 0, ca: 38, p: 0 },
  source: "test-fixture",
};

describe("R3 Solver — 5-Scale Priority (P1-P5) Full Coupling", () => {
  it("1. Goal Programming (Mode 3 & Target 1 Angka): P1 lebih mendekati target dibanding P5 saat target bersaing", async () => {
    // Mode 3 (Rentang + Goal Programming): target ideal CP 30% dan ME 3150 saling bertarik.
    const makeCompetingReq = (cpTier: "P1" | "P5", meTier: "P1" | "P5"): Requirement => ({
      id: `req-gp-${cpTier}-${meTier}`,
      name: "Competing GP",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 15, max: 40, idealTarget: 30, tier: cpTier, enabled: true },
        {
          nutrientId: "me_poultry",
          min: 2500,
          max: 3250,
          idealTarget: 3150,
          tier: meTier,
          enabled: true,
        },
      ],
    });

    const cpPriorityRes = await solveFormulationWithRunner(
      [lowCaCorn, highCpSbm],
      makeCompetingReq("P1", "P5"),
      { ...baseCfg, optimizationMode: 3, targetInputMode: "range" },
      solveLpInNode,
    );
    const mePriorityRes = await solveFormulationWithRunner(
      [lowCaCorn, highCpSbm],
      makeCompetingReq("P5", "P1"),
      { ...baseCfg, optimizationMode: 3, targetInputMode: "range" },
      solveLpInNode,
    );

    expect(cpPriorityRes.status).toBe("optimal");
    expect(mePriorityRes.status).toBe("optimal");

    const cpWhenP1 = cpPriorityRes.nutrients.find((n) => n.nutrientId === "cp")!.value;
    const cpWhenP5 = mePriorityRes.nutrients.find((n) => n.nutrientId === "cp")!.value;
    const meWhenP1 = mePriorityRes.nutrients.find((n) => n.nutrientId === "me_poultry")!.value;
    const meWhenP5 = cpPriorityRes.nutrients.find((n) => n.nutrientId === "me_poultry")!.value;

    expect(Math.abs(cpWhenP1 - 30)).toBeLessThan(Math.abs(cpWhenP5 - 30));
    expect(Math.abs(meWhenP1 - 3150)).toBeLessThan(Math.abs(meWhenP5 - 3150));

    // Mode 1 Angka (targetInputMode: "single"): verifikasi skala bobot deviasi pada buildLpModel
    const singleReqP1 = makeCompetingReq("P1", "P5");
    const singleModel = buildLpModel([lowCaCorn, highCpSbm], singleReqP1, {
      ...baseCfg,
      optimizationMode: 1,
      targetInputMode: "single",
    });
    const cpGoalRowIdx = singleModel.rows.findIndex(
      (r) => r.meta.kind === "goal_deviation" && r.meta.nutrientId === "cp",
    );
    const meGoalRowIdx = singleModel.rows.findIndex(
      (r) => r.meta.kind === "goal_deviation" && r.meta.nutrientId === "me_poultry",
    );
    expect(cpGoalRowIdx).toBeGreaterThanOrEqual(0);
    expect(meGoalRowIdx).toBeGreaterThanOrEqual(0);
    const cpGoalVar = singleModel.variables.find(
      (v) =>
        v.role === "goal_pos" &&
        singleModel.rows[cpGoalRowIdx]!.terms.some((t) => t.varName === v.varName),
    );
    const meGoalVar = singleModel.variables.find(
      (v) =>
        v.role === "goal_pos" &&
        singleModel.rows[meGoalRowIdx]!.terms.some((t) => t.varName === v.varName),
    );
    expect(cpGoalVar).toBeDefined();
    expect(meGoalVar).toBeDefined();
    // P1 (2.25) vs P5 (0.30) -> rasio penalti ternormalisasi > 5x
    expect(cpGoalVar!.objectiveCoeff * 30).toBeGreaterThan(meGoalVar!.objectiveCoeff * 3150 * 5);
  });

  it("2. Rubber Band: priorityMultiplier menaikkan bobot P1/P2 di atas P4/P5 dan menggeser solusi Mode 1 ke batas P1", async () => {
    const profile = resolveNutrientRubberBandProfile("cp", "broiler");
    const baseInput = {
      constraint: { nutrientId: "cp", min: 20, max: 26, enabled: true },
      effMin: 20,
      effMax: 26,
      profile,
      priceAnchor: 6500,
      costObjFactor: 1,
      strength: "balanced" as const,
    };

    const rbP1 = computeConstraintRubberBand({ ...baseInput, priorityMultiplier: 2.25 });
    const rbP5 = computeConstraintRubberBand({ ...baseInput, priorityMultiplier: 0.3 });
    expect(rbP1.over!.stage1ObjCoeff).toBeGreaterThan(rbP5.over!.stage1ObjCoeff * 5);

    const cheapHighCp: Ingredient = {
      ...highCpSbm,
      id: "cheap-prot",
      pricePerKg: 3200, // Lebih murah dari jagung -> tanpa rubber band CP akan melonjak ke max 32%
      nutrients: { cp: 40, me_poultry: 2900, ca: 0.1, p: 0.4 },
    };
    const balancedEnergy: Ingredient = {
      ...lowCaCorn,
      id: "mid-energy",
      pricePerKg: 5500,
      nutrients: { cp: 14, me_poultry: 3000, ca: 0.1, p: 0.3 },
    };

    const reqP1: Requirement = {
      id: "req-rb-p1",
      name: "RB P1",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 18, max: 32, tier: "P1", enabled: true },
        { nutrientId: "me_poultry", min: 2800, max: 3200, tier: "P5", enabled: true },
      ],
    };
    const reqP5: Requirement = {
      ...reqP1,
      id: "req-rb-p5",
      constraints: [
        { nutrientId: "cp", min: 18, max: 32, tier: "P5", enabled: true },
        { nutrientId: "me_poultry", min: 2800, max: 3200, tier: "P1", enabled: true },
      ],
    };

    const modelP1 = buildLpModel([cheapHighCp, balancedEnergy], reqP1, {
      ...baseCfg,
      rubberBandStrength: "balanced",
    });
    const modelP5 = buildLpModel([cheapHighCp, balancedEnergy], reqP5, {
      ...baseCfg,
      rubberBandStrength: "balanced",
    });
    const findCpRbStage1Var = (m: typeof modelP1) => {
      const row = m.rows.find(
        (r) => r.meta.kind === "rubber_band_over" && r.meta.nutrientId === "cp",
      );
      const varName = row?.terms.find((t) => t.varName.startsWith("rbo1_"))?.varName;
      return m.variables.find((v) => v.varName === varName);
    };
    const cpRbVarP1 = findCpRbStage1Var(modelP1);
    const cpRbVarP5 = findCpRbStage1Var(modelP5);
    expect(cpRbVarP1).toBeDefined();
    expect(cpRbVarP5).toBeDefined();
    expect(cpRbVarP1!.objectiveCoeff).toBeGreaterThan(cpRbVarP5!.objectiveCoeff * 4);

    // Verifikasi hasil solve langsung Mode 1: saat CP diberi prioritas P1 (tarikan over kuat), CP lebih dekat ke softMax dibanding saat P5
    const resRbP1 = await solveFormulationWithRunner(
      [cheapHighCp, balancedEnergy],
      reqP1,
      { ...baseCfg, optimizationMode: 1, rubberBandStrength: "balanced" },
      solveLpInNode,
    );
    const resRbP5 = await solveFormulationWithRunner(
      [cheapHighCp, balancedEnergy],
      reqP5,
      { ...baseCfg, optimizationMode: 1, rubberBandStrength: "balanced" },
      solveLpInNode,
    );
    expect(resRbP1.status).toBe("optimal");
    expect(resRbP5.status).toBe("optimal");
    const cpAchievedP1 = resRbP1.nutrients.find((n) => n.nutrientId === "cp")!.value;
    const cpAchievedP5 = resRbP5.nutrients.find((n) => n.nutrientId === "cp")!.value;
    expect(cpAchievedP1).toBeLessThanOrEqual(cpAchievedP5 + 1e-6);
  });

  it("3. Mode 5 Chebyshev Minimax: P1 menghasilkan deviasi relatif lebih kecil daripada P5", async () => {
    const reqChebP1Cp: Requirement = {
      id: "req-cheb-p1",
      name: "Cheb P1 CP",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 15, max: 40, idealTarget: 30, tier: "P1", enabled: true },
        {
          nutrientId: "me_poultry",
          min: 2500,
          max: 3250,
          idealTarget: 3150,
          tier: "P5",
          enabled: true,
        },
      ],
    };
    const reqChebP1Me: Requirement = {
      ...reqChebP1Cp,
      id: "req-cheb-p1-me",
      constraints: [
        { nutrientId: "cp", min: 15, max: 40, idealTarget: 30, tier: "P5", enabled: true },
        {
          nutrientId: "me_poultry",
          min: 2500,
          max: 3250,
          idealTarget: 3150,
          tier: "P1",
          enabled: true,
        },
      ],
    };

    const resCpP1 = await solveFormulationWithRunner(
      [lowCaCorn, highCpSbm],
      reqChebP1Cp,
      { ...baseCfg, optimizationMode: 5 },
      solveLpInNode,
    );
    const resMeP1 = await solveFormulationWithRunner(
      [lowCaCorn, highCpSbm],
      reqChebP1Me,
      { ...baseCfg, optimizationMode: 5 },
      solveLpInNode,
    );

    expect(resCpP1.status).toBe("optimal");
    expect(resMeP1.status).toBe("optimal");

    const cpDevWhenP1 =
      Math.abs(resCpP1.nutrients.find((n) => n.nutrientId === "cp")!.value - 30) / 30;
    const meDevWhenP5 =
      Math.abs(resCpP1.nutrients.find((n) => n.nutrientId === "me_poultry")!.value - 3150) / 3150;
    const cpDevWhenP5 =
      Math.abs(resMeP1.nutrients.find((n) => n.nutrientId === "cp")!.value - 30) / 30;
    const meDevWhenP1 =
      Math.abs(resMeP1.nutrients.find((n) => n.nutrientId === "me_poultry")!.value - 3150) / 3150;

    expect(cpDevWhenP1).toBeLessThan(meDevWhenP5);
    expect(meDevWhenP1).toBeLessThan(cpDevWhenP5);
  });

  it("4. Elastic Mode & IIS: P1 aman near_feasible saat Elastic ON (menang mutlak atas P5), keras infeasible di Mode Ketat, & IIS menampilkan P1 · Mutlak", async () => {
    const hardConflictReq: Requirement = {
      id: "req-p1-hard",
      name: "P1 Hard",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 55, tier: "P1", enabled: true },
        { nutrientId: "ca", min: 5, tier: "P5", enabled: true },
      ],
    };
    // Saat Mode 1 Angka + Elastic Fallback ON: tidak meledak menjadi "Formula Tidak Ditemukan", melainkan near_feasible dengan CP P1 dimaksimalkan ke plafon fisik (46% = 100% SBM)
    const resElastic = await solveFormulationWithRunner(
      [lowCaCorn, highCpSbm],
      hardConflictReq,
      { ...baseCfg, targetInputMode: "single", enableElasticFallback: true },
      solveLpInNode,
    );
    expect(resElastic.status).toBe("near_feasible");
    expect(resElastic.nutrients.find((n) => n.nutrientId === "cp")!.value).toBeCloseTo(46, 2);

    // Saat Mode Rentang (atau Mode Ketat): P1 wajib keras infeasible & IIS mengidentifikasi P1 · Mutlak
    const resHard = await solveFormulationWithRunner(
      [lowCaCorn, highCpSbm],
      hardConflictReq,
      { ...baseCfg, targetInputMode: "range", enableElasticFallback: true },
      solveLpInNode,
    );
    expect(resHard.status).toBe("infeasible");

    const iis = await findMinimalIis(
      [lowCaCorn, highCpSbm],
      hardConflictReq,
      { ...baseCfg, targetInputMode: "range", enableElasticFallback: true },
      solveLpInNode,
    );
    const cpIis = iis.find((i) => i.targetId === "cp");
    expect(cpIis?.tier).toBe("P1");
    expect(iis.some((i) => i.targetId === "ca")).toBe(false);

    render(
      createElement(ConflictDiagnosticsBanner, {
        status: "infeasible",
        conflicts: resHard.conflicts ?? [],
        messages: resHard.messages ?? [],
        iis,
        language: "id",
      }),
    );
    expect(screen.getByText(/P1 · Mutlak/i)).toBeInTheDocument();
    expect(screen.queryByText(/tier0/i)).not.toBeInTheDocument();
  });

  it("5. Ingredient Advisor: mengurutkan kandidat perbaikan celah P1 di atas celah P5 dengan persentase defisit identik", () => {
    const reqAdvisor: Requirement = {
      id: "req-adv-5scale",
      name: "Advisor 5 Scale",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 20, tier: "P5", enabled: true },
        { nutrientId: "ca", min: 2.0, tier: "P1", enabled: true },
      ],
    };

    const baseEval = evaluateMockFormulation([lowCaCorn], reqAdvisor, baseCfg);
    const syntheticResult = {
      ...baseEval,
      status: "infeasible" as const,
      costPerKg: null,
      costPerKgAsFed: null,
      batchTotalCost: null,
      composition: [
        { ingredientId: "ing-corn", fraction: 1, weightKg: 100, costContribution: 5000 },
      ],
      nutrients: [
        { nutrientId: "cp", value: 10, min: 20, status: "below_min" as const },
        { nutrientId: "ca", value: 1.0, min: 2.0, status: "below_min" as const },
      ],
    };

    const suggestions = recommendIngredientsForGaps(
      [lowCaCorn, { ...highCpSbm, isActive: false }, { ...highCaLime, isActive: false }],
      reqAdvisor,
      baseCfg,
      syntheticResult,
      MOCK_NUTRIENTS,
      { maxSuggestions: 5 },
    );

    expect(suggestions.length).toBeGreaterThanOrEqual(2);
    expect(suggestions[0]!.ingredient.id).toBe("ing-lime");
    const limeScore = suggestions.find((s) => s.ingredient.id === "ing-lime")!.score;
    const sbmScore = suggestions.find((s) => s.ingredient.id === "ing-sbm")!.score;
    expect(limeScore).toBeGreaterThan(sbmScore);
  });

  it("6. Mode 5 Chebyshev + targetInputMode 'single' memperlakukan SK P3 sebagai satu sisi, dan saat P1/P2 menyertakan dnVar agar mendekati target maks", () => {
    const cornWithCf: Ingredient = {
      ...lowCaCorn,
      nutrients: { ...lowCaCorn.nutrients, cf: 2.5 },
    };
    const sbmWithCf: Ingredient = {
      ...highCpSbm,
      nutrients: { ...highCpSbm.nutrients, cf: 6.0 },
    };

    const reqP3: Requirement = {
      id: "req-cheb-single-cf-p3",
      name: "Chebyshev Single Cf Upper-Only P3",
      species: "cattle_dairy",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 15, max: 19, idealTarget: 17, tier: "P3", enabled: true },
        { nutrientId: "cf", max: 28, idealTarget: 19, tier: "P3", enabled: true },
      ],
    };
    const modelP3 = buildLpModel([cornWithCf, sbmWithCf], reqP3, {
      ...baseCfg,
      optimizationMode: 5,
      targetInputMode: "single",
    });
    const cfGoalRowP3 = modelP3.rows.find(
      (r) => r.meta.kind === "goal_deviation" && r.meta.nutrientId === "cf",
    );
    const cfChebRowP3 = modelP3.rows.find(
      (r) => r.meta.kind === "chebyshev" && r.meta.nutrientId === "cf",
    );
    expect(cfGoalRowP3?.rhs).toBe(28);
    const dpP3 = cfGoalRowP3!.terms.find((t) => t.varName.startsWith("dp"))?.varName;
    const dnP3 = cfGoalRowP3!.terms.find((t) => t.varName.startsWith("dn"))?.varName;
    expect(cfChebRowP3!.terms.some((t) => t.varName === dpP3)).toBe(true);
    expect(cfChebRowP3!.terms.some((t) => t.varName === dnP3)).toBe(false);
    expect(modelP3.variables.find((v) => v.varName === dnP3)?.objectiveCoeff).toBe(0);

    const reqP1: Requirement = {
      ...reqP3,
      id: "req-cheb-single-cf-p1",
      constraints: [
        { nutrientId: "cp", min: 15, max: 19, idealTarget: 17, tier: "P3", enabled: true },
        { nutrientId: "cf", max: 28, idealTarget: 19, tier: "P1", enabled: true },
      ],
    };
    const modelP1 = buildLpModel([cornWithCf, sbmWithCf], reqP1, {
      ...baseCfg,
      optimizationMode: 5,
      targetInputMode: "single",
    });
    const cfGoalRowP1 = modelP1.rows.find(
      (r) => r.meta.kind === "goal_deviation" && r.meta.nutrientId === "cf",
    );
    const cfChebRowP1 = modelP1.rows.find(
      (r) => r.meta.kind === "chebyshev" && r.meta.nutrientId === "cf",
    );
    const dnP1 = cfGoalRowP1!.terms.find((t) => t.varName.startsWith("dn"))?.varName;
    expect(cfChebRowP1!.terms.some((t) => t.varName === dnP1)).toBe(true);
    expect(modelP1.variables.find((v) => v.varName === dnP1)?.objectiveCoeff).toBeGreaterThan(0);
  });

  it("7. HiGHS Live Broiler SK <= 5,00: menaikkan SK ke P1 menarik SK lebih mendekati 5,00 (tetap <= 5,00) di Mode 1 Angka, Mode Rentang 1 (Rubber Band), Mode 3 (GP), dan Mode 5 (Chebyshev)", async () => {
    // Pool realistis: bahan berserat (rice-bran) cukup kapasitas untuk mencapai SK 5,00%,
    // namun sedikit lebih mahal sehingga least-cost alami berhenti di SK rendah (~3,3%).
    const poolWithFiberHeadroom: readonly Ingredient[] = MOCK_INGREDIENTS.map((ing) =>
      ing.id === "rice-bran"
        ? { ...ing, isActive: true, pricePerKg: 7600, inclusion: { min: 0, max: 35 } }
        : ing,
    );

    const makeBroilerReq = (cfTier: "P1" | "P3"): Requirement => ({
      ...MOCK_REQUIREMENTS[0]!,
      id: `req-broiler-cf-${cfTier}`,
      constraints: [
        { nutrientId: "cp", min: 20, max: 23, idealTarget: 21.5, tier: "P3", enabled: true },
        {
          nutrientId: "me_poultry",
          min: 2950,
          max: 3150,
          idealTarget: 3000,
          tier: "P3",
          enabled: true,
        },
        { nutrientId: "cf", max: 5, tier: cfTier, enabled: true },
        { nutrientId: "ca", min: 0.9, max: 1.05, idealTarget: 0.95, tier: "P3", enabled: true },
        { nutrientId: "p", min: 0.65, max: 0.8, idealTarget: 0.7, tier: "P3", enabled: true },
      ],
    });

    const [singleP3, singleP1] = await Promise.all([
      solveFormulationWithRunner(
        poolWithFiberHeadroom,
        makeBroilerReq("P3"),
        {
          ...DEFAULT_CONFIG,
          optimizationMode: 1,
          targetInputMode: "single",
          enableElasticFallback: false,
        },
        solveLpInNode,
      ),
      solveFormulationWithRunner(
        poolWithFiberHeadroom,
        makeBroilerReq("P1"),
        {
          ...DEFAULT_CONFIG,
          optimizationMode: 1,
          targetInputMode: "single",
          enableElasticFallback: false,
        },
        solveLpInNode,
      ),
    ]);
    expect(singleP3.status).toBe("optimal");
    expect(singleP1.status).toBe("optimal");
    const cfSingleP3 = singleP3.nutrients.find((n) => n.nutrientId === "cf")!.value;
    const cfSingleP1 = singleP1.nutrients.find((n) => n.nutrientId === "cf")!.value;
    expect(cfSingleP1).toBeLessThanOrEqual(5 + 1e-6);
    expect(cfSingleP1).toBeGreaterThan(cfSingleP3 + 0.1);

    const [rbP3, rbP1] = await Promise.all([
      solveFormulationWithRunner(
        poolWithFiberHeadroom,
        makeBroilerReq("P3"),
        {
          ...DEFAULT_CONFIG,
          optimizationMode: 1,
          targetInputMode: "range",
          rubberBandStrength: "balanced",
          enableElasticFallback: false,
        },
        solveLpInNode,
      ),
      solveFormulationWithRunner(
        poolWithFiberHeadroom,
        makeBroilerReq("P1"),
        {
          ...DEFAULT_CONFIG,
          optimizationMode: 1,
          targetInputMode: "range",
          rubberBandStrength: "balanced",
          enableElasticFallback: false,
        },
        solveLpInNode,
      ),
    ]);
    expect(rbP3.status).toBe("optimal");
    expect(rbP1.status).toBe("optimal");
    const cfRbP3 = rbP3.nutrients.find((n) => n.nutrientId === "cf")!.value;
    const cfRbP1 = rbP1.nutrients.find((n) => n.nutrientId === "cf")!.value;
    expect(cfRbP1).toBeLessThanOrEqual(5 + 1e-6);
    expect(cfRbP1).toBeGreaterThan(cfRbP3 + 0.1);

    const [gpP3, gpP1] = await Promise.all([
      solveFormulationWithRunner(
        poolWithFiberHeadroom,
        makeBroilerReq("P3"),
        {
          ...DEFAULT_CONFIG,
          optimizationMode: 3,
          targetInputMode: "range",
          enableElasticFallback: false,
        },
        solveLpInNode,
      ),
      solveFormulationWithRunner(
        poolWithFiberHeadroom,
        makeBroilerReq("P1"),
        {
          ...DEFAULT_CONFIG,
          optimizationMode: 3,
          targetInputMode: "range",
          enableElasticFallback: false,
        },
        solveLpInNode,
      ),
    ]);
    expect(gpP3.status).toBe("optimal");
    expect(gpP1.status).toBe("optimal");
    const cfGpP3 = gpP3.nutrients.find((n) => n.nutrientId === "cf")!.value;
    const cfGpP1 = gpP1.nutrients.find((n) => n.nutrientId === "cf")!.value;
    expect(cfGpP1).toBeLessThanOrEqual(5 + 1e-6);
    expect(cfGpP1).toBeGreaterThan(cfGpP3 + 0.1);

    const [chebP3, chebP1] = await Promise.all([
      solveFormulationWithRunner(
        poolWithFiberHeadroom,
        makeBroilerReq("P3"),
        {
          ...DEFAULT_CONFIG,
          optimizationMode: 5,
          targetInputMode: "single",
          enableElasticFallback: false,
        },
        solveLpInNode,
      ),
      solveFormulationWithRunner(
        poolWithFiberHeadroom,
        makeBroilerReq("P1"),
        {
          ...DEFAULT_CONFIG,
          optimizationMode: 5,
          targetInputMode: "single",
          enableElasticFallback: false,
        },
        solveLpInNode,
      ),
    ]);
    expect(chebP3.status).toBe("optimal");
    expect(chebP1.status).toBe("optimal");
    const cfChebP3 = chebP3.nutrients.find((n) => n.nutrientId === "cf")!.value;
    const cfChebP1 = chebP1.nutrients.find((n) => n.nutrientId === "cf")!.value;
    expect(cfChebP1).toBeLessThanOrEqual(5 + 1e-6);
    expect(cfChebP1).toBeGreaterThan(cfChebP3 + 0.1);
  });
});
