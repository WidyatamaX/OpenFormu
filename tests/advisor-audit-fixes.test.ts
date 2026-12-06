import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
} from "../src/data/mock-state";
import {
  detectNutrientGaps,
  recommendIngredientsForGaps,
  recommendIngredientsForGapsVerified,
  recommendVerifiedIngredients,
  solveFormulationWithRunner,
  type LpRunner,
} from "../src/solver";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import type { FormulationConfig, FormulationResult, Ingredient, Requirement } from "../src/types";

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

const KEARL_STARTER_IDS = new Set([
  "hartadi-rumput-gajah",
  "hartadi-jerami-padi",
  "hartadi-lamtoro",
  "hartadi-bungkil-kelapa",
  "hartadi-pollard",
  "hartadi-onggok-kering",
  "hartadi-molases",
  "hartadi-bis-ekspeller",
]);

function makePool(activeIds: ReadonlySet<string>): readonly Ingredient[] {
  return MOCK_INGREDIENTS.map((ing) => ({ ...ing, isActive: activeIds.has(ing.id) }));
}

function activate(pool: readonly Ingredient[], id: string): readonly Ingredient[] {
  return pool.map((ing) => (ing.id === id ? { ...ing, isActive: true } : ing));
}

function countUnmet(res: FormulationResult): number {
  return res.nutrients.filter((n) => n.status === "below_min" || n.status === "above_max").length;
}

describe("Ingredient Advisor Audit Fixes (#11)", () => {
  it("Anti-Nol real-click safety: rejects macro candidate whose forced 1% Anti-Nol breaks tight EE/liquid_fat max bound", async () => {
    const pool = makePool(
      new Set(["corn-ground", "sbm-44", "limestone", "dcp-mineral", "premix-vitmin"]),
    );

    // Basic-only tight EE max: CPO oil enters at ~0.67% without Anti-Nol, but forced 1% Anti-Nol breaks EE max 3.25% (+2.5% = 3.33%) -> INFEASIBLE
    const basicTightEeReq: Requirement = {
      id: "req-tight-ee-antinol",
      name: "Broiler Tight EE",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 21, max: 23, enabled: true },
        { nutrientId: "me_poultry", min: 2950, max: 3150, enabled: true },
        { nutrientId: "ee", min: 2.0, max: 3.25, enabled: true },
        { nutrientId: "cf", max: 5, enabled: true },
        { nutrientId: "ca", min: 0.9, max: 1.1, enabled: true },
        { nutrientId: "p", min: 0.65, max: 0.85, enabled: true },
      ],
    };
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      enableAdvanceNutrients: false,
      targetInputMode: "range",
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: true, minIfSelected: 1 },
    };

    const baseRes = await solveFormulationWithRunner(pool, basicTightEeReq, cfg, solveLpInNode);
    expect(baseRes.status).not.toBe("infeasible");

    const verified = await recommendIngredientsForGapsVerified(
      pool,
      basicTightEeReq,
      cfg,
      baseRes,
      MOCK_NUTRIENTS,
      solveLpInNode,
      { maxSuggestions: 5 },
    );

    expect(verified.some((s) => s.ingredient.id === "cpo-oil")).toBe(false);
    for (const sug of verified) {
      const after = await solveFormulationWithRunner(
        activate(pool, sug.ingredient.id),
        basicTightEeReq,
        cfg,
        solveLpInNode,
      );
      expect(after.status).not.toBe("infeasible");
      const used = after.composition.find((c) => c.ingredientId === sug.ingredient.id);
      expect(used?.fraction ?? 0).toBeGreaterThan(1e-4);
    }
  });

  it("Anti-Nol real-click safety: rejects macro candidate pushing totalMin > 100% and respects local zeroInclusionRule", async () => {
    // 1) Active mins sum to 99.4% -> adding any macro feed with 1% Anti-Nol gives 100.4% > 100% (INCLUSION_SUM_EXCEEDS_100)
    const tightMinPool: readonly Ingredient[] = MOCK_INGREDIENTS.map((ing) => {
      if (ing.id === "corn-ground")
        return { ...ing, isActive: true, inclusion: { min: 62.0, max: 70 } };
      if (ing.id === "sbm-44") return { ...ing, isActive: true, inclusion: { min: 34.4, max: 40 } };
      if (ing.id === "limestone")
        return { ...ing, isActive: true, inclusion: { min: 1.5, max: 3 } };
      if (ing.id === "dcp-mineral")
        return { ...ing, isActive: true, inclusion: { min: 1.0, max: 3 } };
      if (ing.id === "premix-vitmin")
        return { ...ing, isActive: true, inclusion: { min: 0.5, max: 0.5 } };
      return { ...ing, isActive: false };
    });
    const broilerReq = MOCK_REQUIREMENTS.find((r) => r.id === "broiler-starter")!;
    const antiNolCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      targetInputMode: "range",
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: true, minIfSelected: 1 },
    };

    const baseRes = await solveFormulationWithRunner(
      tightMinPool,
      broilerReq,
      antiNolCfg,
      solveLpInNode,
    );
    expect(baseRes.status).not.toBe("infeasible");

    const fastSugs = recommendIngredientsForGaps(
      tightMinPool,
      broilerReq,
      antiNolCfg,
      baseRes,
      MOCK_NUTRIENTS,
      { maxSuggestions: 5 },
    );
    const verifiedSugs = await recommendIngredientsForGapsVerified(
      tightMinPool,
      broilerReq,
      antiNolCfg,
      baseRes,
      MOCK_NUTRIENTS,
      solveLpInNode,
      { maxSuggestions: 5 },
    );

    expect(fastSugs.some((s) => s.ingredient.id === "cpo-oil")).toBe(false);
    expect(verifiedSugs.some((s) => s.ingredient.id === "cpo-oil")).toBe(false);
    for (const sug of verifiedSugs) {
      const after = await solveFormulationWithRunner(
        activate(tightMinPool, sug.ingredient.id),
        broilerReq,
        antiNolCfg,
        solveLpInNode,
      );
      expect(after.status).not.toBe("infeasible");
      expect(
        after.composition.find((c) => c.ingredientId === sug.ingredient.id)?.fraction ?? 0,
      ).toBeGreaterThan(1e-4);
    }

    // 2) Local zeroInclusionRule (minIfSelected: 5%) on inactive cpo-oil violates liquid_fat <= 3%
    const localRulePool: readonly Ingredient[] = MOCK_INGREDIENTS.map((ing) => {
      if (ing.id === "cpo-oil") {
        return {
          ...ing,
          isActive: false,
          zeroInclusionRule: { enforceNonZero: true, minIfSelected: 5 },
        };
      }
      return {
        ...ing,
        isActive: [
          "corn-ground",
          "sbm-44",
          "rice-bran",
          "limestone",
          "dcp-mineral",
          "premix-vitmin",
        ].includes(ing.id),
      };
    });
    const advCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      enableAdvanceNutrients: true,
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
    };
    const baseLocal = await solveFormulationWithRunner(
      localRulePool,
      broilerReq,
      advCfg,
      solveLpInNode,
    );
    const verLocal = await recommendIngredientsForGapsVerified(
      localRulePool,
      broilerReq,
      advCfg,
      baseLocal,
      MOCK_NUTRIENTS,
      solveLpInNode,
      { maxSuggestions: 5 },
    );
    expect(verLocal.some((s) => s.ingredient.id === "cpo-oil")).toBe(false);
  });

  it("Regression guards: blocks 83.8% Blood Meal blowup on layer-peak and prevents 0-unmet -> 2-unmet on beef-kearl-starter", async () => {
    // 1) Default layer-peak in Single Mode (Tol ON) must NOT recommend blood meal (hartadi-t12-0007)
    const layerReq = MOCK_REQUIREMENTS.find((r) => r.id === "layer-peak")!;
    const layerPool = makePool(POULTRY_STARTER_IDS);
    const layerCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      targetInputMode: "single",
      enableElasticFallback: true,
    };
    const layerBase = await solveFormulationWithRunner(
      layerPool,
      layerReq,
      layerCfg,
      solveLpInNode,
    );
    const layerVer = await recommendIngredientsForGapsVerified(
      layerPool,
      layerReq,
      layerCfg,
      layerBase,
      MOCK_NUTRIENTS,
      solveLpInNode,
      { maxSuggestions: 5 },
    );
    expect(layerVer.some((s) => s.ingredient.id === "hartadi-t12-0007")).toBe(false);
    for (const sug of layerVer) {
      const after = await solveFormulationWithRunner(
        activate(layerPool, sug.ingredient.id),
        layerReq,
        layerCfg,
        solveLpInNode,
      );
      expect(after.status).not.toBe("infeasible");
      expect(countUnmet(after)).toBeLessThanOrEqual(countUnmet(layerBase));
    }

    // 2) Default beef-kearl-starter DM Range (Tol ON): verified suggestions must NEVER increase unmet count or blow up cost
    const beefReq = MOCK_REQUIREMENTS.find((r) => r.id === "kearl-beef-300-100")!;
    const beefPool = makePool(KEARL_STARTER_IDS);
    const beefCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "dry_matter",
      targetInputMode: "range",
      enableElasticFallback: true,
    };
    const beefBase = await solveFormulationWithRunner(beefPool, beefReq, beefCfg, solveLpInNode);
    const beefBaseUnmet = countUnmet(beefBase);
    const beefVer = await recommendIngredientsForGapsVerified(
      beefPool,
      beefReq,
      beefCfg,
      beefBase,
      MOCK_NUTRIENTS,
      solveLpInNode,
      { maxSuggestions: 5 },
    );
    for (const sug of beefVer) {
      const after = await solveFormulationWithRunner(
        activate(beefPool, sug.ingredient.id),
        beefReq,
        beefCfg,
        solveLpInNode,
      );
      expect(after.status).toBe("optimal");
      expect(countUnmet(after)).toBeLessThanOrEqual(beefBaseUnmet);
      if (beefBaseUnmet === 0 && beefBase.costPerKg !== null && after.costPerKg !== null) {
        expect((after.costPerKg - beefBase.costPerKg) / beefBase.costPerKg).toBeLessThanOrEqual(
          0.25 + 1e-6,
        );
      }
    }
  });

  it("Fast sync verifier preserves active feeds' Anti-Nol bounds (eliminates layer-peak 0% mineral false positive)", async () => {
    const layerReq = MOCK_REQUIREMENTS.find((r) => r.id === "layer-peak")!;
    const layerPool = makePool(POULTRY_STARTER_IDS);
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      targetInputMode: "range",
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: true, minIfSelected: 1 },
    };
    const baseRes = await solveFormulationWithRunner(layerPool, layerReq, cfg, solveLpInNode);
    const fastSugs = recommendIngredientsForGaps(
      layerPool,
      layerReq,
      cfg,
      baseRes,
      MOCK_NUTRIENTS,
      {
        maxSuggestions: 3,
      },
    );
    for (const sug of fastSugs) {
      const after = await solveFormulationWithRunner(
        activate(layerPool, sug.ingredient.id),
        layerReq,
        cfg,
        solveLpInNode,
      );
      const frac =
        after.composition.find((c) => c.ingredientId === sug.ingredient.id)?.fraction ?? 0;
      expect(frac).toBeGreaterThan(1e-4);
    }
  });

  it("No Toleransi + Infeasible elastic fallback sets estimatedOnlyInElastic=true and omits estimatedInclusionPct", async () => {
    const lowProteinPool = makePool(new Set(["corn-ground", "rice-bran"]));
    const broilerReq = MOCK_REQUIREMENTS.find((r) => r.id === "broiler-starter")!;
    const noTolCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      targetInputMode: "range",
      enableElasticFallback: false,
      globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
    };
    const baseRes = await solveFormulationWithRunner(
      lowProteinPool,
      broilerReq,
      noTolCfg,
      solveLpInNode,
    );
    expect(baseRes.status).toBe("infeasible");

    const ver = await recommendIngredientsForGapsVerified(
      lowProteinPool,
      broilerReq,
      noTolCfg,
      baseRes,
      MOCK_NUTRIENTS,
      solveLpInNode,
      { maxSuggestions: 3 },
    );
    expect(ver.length).toBeGreaterThan(0);
    for (const sug of ver) {
      expect(sug.estimatedOnlyInElastic).toBe(true);
      expect(sug.estimatedInclusionPct).toBeUndefined();
    }
  });

  it("AbortSignal stops recommendIngredientsForGapsVerified immediately without queuing extra solver calls", async () => {
    const lowProteinPool = makePool(new Set(["corn-ground", "rice-bran"]));
    const broilerReq = MOCK_REQUIREMENTS.find((r) => r.id === "broiler-starter")!;
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
    };
    const baseRes = await solveFormulationWithRunner(
      lowProteinPool,
      broilerReq,
      cfg,
      solveLpInNode,
    );

    // 1) Pre-aborted signal performs 0 LP solves
    const preAborted = new AbortController();
    preAborted.abort();
    let preCalls = 0;
    const preRunner: LpRunner = async (lp) => {
      preCalls++;
      return solveLpInNode(lp);
    };
    const preOut = await recommendIngredientsForGapsVerified(
      lowProteinPool,
      broilerReq,
      cfg,
      baseRes,
      MOCK_NUTRIENTS,
      preRunner,
      { maxSuggestions: 5, signal: preAborted.signal },
    );
    expect(preOut).toEqual([]);
    expect(preCalls).toBe(0);

    // 2) Mid-loop abort stops after the first candidate
    const midController = new AbortController();
    let midCalls = 0;
    const midRunner: LpRunner = async (lp) => {
      midCalls++;
      if (midCalls === 1) {
        midController.abort();
      }
      return solveLpInNode(lp);
    };
    const midOut = await recommendIngredientsForGapsVerified(
      lowProteinPool,
      broilerReq,
      cfg,
      baseRes,
      MOCK_NUTRIENTS,
      midRunner,
      { maxSuggestions: 5, signal: midController.signal },
    );
    expect(midOut).toEqual([]);
    expect(midCalls).toBeLessThanOrEqual(2);

    // 3) SolverClient wrapper forwards AbortSignal cleanly
    const clientAbort = new AbortController();
    clientAbort.abort();
    const clientOut = await recommendVerifiedIngredients(
      lowProteinPool,
      broilerReq,
      cfg,
      baseRes,
      MOCK_NUTRIENTS,
      { maxSuggestions: 3, signal: clientAbort.signal },
    );
    expect(clientOut).toEqual([]);
  });

  it("Deduplicates Lamtoro, Gamal, Kacang Tanah, Jerami Padi, and Molases families without breaking Molassesgrass", async () => {
    const beefReq = MOCK_REQUIREMENTS.find((r) => r.id === "kearl-beef-300-100")!;
    const starterPool = makePool(KEARL_STARTER_IDS);
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "dry_matter",
      targetInputMode: "range",
      enableElasticFallback: false,
    };
    // Force an infeasible high-CP demand while hartadi-lamtoro, hartadi-jerami-padi, hartadi-molases are active
    const highCpReq: Requirement = {
      ...beefReq,
      constraints: [
        { nutrientId: "cp", min: 22, enabled: true },
        { nutrientId: "tdn", min: 68, enabled: true },
      ],
    };
    const baseRes = await solveFormulationWithRunner(starterPool, highCpReq, cfg, solveLpInNode);
    const fast = recommendIngredientsForGaps(starterPool, highCpReq, cfg, baseRes, MOCK_NUTRIENTS, {
      maxSuggestions: 6,
    });
    expect(
      fast.some((s) =>
        /lamtoro|leucaena/i.test(`${s.ingredient.name} ${s.ingredient.nameEn ?? ""}`),
      ),
    ).toBe(false);
    expect(
      fast.some((s) =>
        /jerami padi|rice straw/i.test(`${s.ingredient.name} ${s.ingredient.nameEn ?? ""}`),
      ),
    ).toBe(false);
    expect(
      fast.some((s) =>
        /\b(molases|melase|molasses)\b/i.test(`${s.ingredient.name} ${s.ingredient.nameEn ?? ""}`),
      ),
    ).toBe(false);

    // When Lamtoro & Gamal are inactive, never return > 1 variant of either family simultaneously
    const forageOnly = makePool(new Set(["hartadi-rumput-gajah", "hartadi-jerami-padi"]));
    const baseForage = await solveFormulationWithRunner(
      forageOnly,
      beefReq,
      { ...cfg, enableElasticFallback: true },
      solveLpInNode,
    );
    const sugs = recommendIngredientsForGaps(
      forageOnly,
      beefReq,
      { ...cfg, enableElasticFallback: true },
      baseForage,
      MOCK_NUTRIENTS,
      { maxSuggestions: 6 },
    );
    const lamtoroCount = sugs.filter((s) =>
      /lamtoro|leucaena/i.test(`${s.ingredient.name} ${s.ingredient.nameEn ?? ""}`),
    ).length;
    const gamalCount = sugs.filter((s) =>
      /gamal|gliricidia/i.test(`${s.ingredient.name} ${s.ingredient.nameEn ?? ""}`),
    ).length;
    expect(lamtoroCount).toBeLessThanOrEqual(1);
    expect(gamalCount).toBeLessThanOrEqual(1);
  });

  it("Blocks all animal-origin meals (poultry/feather/hatchery/viscera/fat/shrimp/silkworm/bone) for ruminants while allowing coconut copra", async () => {
    const forageOnly = makePool(new Set(["hartadi-rumput-gajah", "hartadi-jerami-padi"]));
    const dairyReq: Requirement = {
      id: "req-dairy-animal-check",
      name: "Dairy Animal Filter Check",
      species: "cattle_dairy",
      basis: "dry_matter",
      constraints: [
        { nutrientId: "cp", min: 20, enabled: true },
        { nutrientId: "tdn", min: 72, enabled: true },
        { nutrientId: "ca", min: 0.7, max: 1.2, enabled: true },
        { nutrientId: "p", min: 0.4, max: 0.8, enabled: true },
      ],
    };
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "dry_matter",
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
    };
    const baseRes = await solveFormulationWithRunner(forageOnly, dairyReq, cfg, solveLpInNode);

    const blockedIds = new Set([
      "hartadi-t12-0383", // feather meal
      "hartadi-t12-0385", // hatchery by-product
      "hartadi-t12-0387", // poultry viscera/heads/feathers
      "nrc94-poultry-byproduct-meal",
      "nrc94-poultry-fat",
      "hartadi-t12-0343", // shrimp carapaces
      "hartadi-t12-0345", // whole shrimp meal
      "kearl-t26-silkworm-pupae",
      "hartadi-t15-005", // bone meal
      "hartadi-t15-007", // steamed bone meal
    ]);
    // Dismiss every ingredient EXCEPT the blocked animal meals + coconut meal
    const dismissed = new Set(
      MOCK_INGREDIENTS.filter((i) => !blockedIds.has(i.id) && i.id !== "hartadi-t12-0129").map(
        (i) => i.id,
      ),
    );

    const sugs = recommendIngredientsForGaps(forageOnly, dairyReq, cfg, baseRes, MOCK_NUTRIENTS, {
      maxSuggestions: 10,
      dismissedIds: dismissed,
    });
    expect(sugs.some((s) => blockedIds.has(s.ingredient.id))).toBe(false);
    // Coconut copra meal ("Tepung daging buah kelapa") must still be allowed for ruminants
    expect(sugs.some((s) => s.ingredient.id === "hartadi-t12-0129")).toBe(true);
  });

  it("Passes tier to computeConstraintRubberBand and recovers ratio-only infeasibility (ca:p)", async () => {
    // 1) Tier-aware soft band gap detection
    const reqP1: Requirement = {
      id: "req-tier-p1",
      name: "P1 Soft Band",
      species: "cattle_beef",
      basis: "dry_matter",
      constraints: [{ nutrientId: "cf", max: 20, tier: "P1", enabled: true }],
    };
    const reqP5: Requirement = {
      ...reqP1,
      id: "req-tier-p5",
      constraints: [{ nutrientId: "cf", max: 20, tier: "P5", enabled: true }],
    };
    const synthRes: FormulationResult = {
      status: "optimal",
      basis: "dry_matter",
      costPerKg: 4000,
      costPerKgAsFed: 4000,
      batchTotalCost: 400000,
      batchSizeKg: 100,
      composition: [
        {
          ingredientId: "corn-ground",
          fraction: 1,
          asFedFraction: 1,
          weightKg: 100,
          costContribution: 4000,
        },
      ],
      nutrients: [{ nutrientId: "cf", value: 17.0, max: 20, status: "met" }],
      messages: [],
      solvedAt: new Date().toISOString(),
    };
    const dmCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "dry_matter",
      rubberBandStrength: "balanced",
    };
    const gapsP1 = detectNutrientGaps(MOCK_INGREDIENTS, reqP1, dmCfg, synthRes);
    const gapsP5 = detectNutrientGaps(MOCK_INGREDIENTS, reqP5, dmCfg, synthRes);
    expect(gapsP1.some((g) => g.nutrientId === "cf" && g.direction === "increase")).toBe(true);
    expect(gapsP5.length).toBe(0);

    // 2) Ratio-only infeasibility (Ca:P >= 5.0 without limestone, even with conflict targetId="ca:p")
    const noLimePool = makePool(new Set(["corn-ground", "sbm-44", "dcp-mineral"]));
    const ratioReq: Requirement = {
      id: "req-ratio-only-infeas",
      name: "Ratio Only",
      species: "layer",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 16, max: 20, enabled: true },
        { nutrientId: "me_poultry", min: 2700, max: 3100, enabled: true },
        { nutrientId: "ca", min: 0.4, max: 4.5, enabled: true },
        { nutrientId: "p", min: 0.4, max: 1.0, enabled: true },
      ],
      ratios: [
        { id: "ca-p", label: "Ca:P", numerator: "ca", denominator: "p", min: 5.0, max: 7.5 },
      ],
    };
    const ratioCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      enableElasticFallback: false,
      globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
    };
    const ratioRes = await solveFormulationWithRunner(
      noLimePool,
      ratioReq,
      ratioCfg,
      solveLpInNode,
    );
    expect(ratioRes.status).toBe("infeasible");

    const resWithRatioConflict: FormulationResult = {
      ...ratioRes,
      conflicts: [
        ...(ratioRes.conflicts ?? []),
        {
          code: "NUTRIENT_UNREACHABLE",
          severity: "warning",
          targetId: "ca:p",
          message: "Rasio ca:p gagal",
        },
      ],
    };
    const ratioGaps = detectNutrientGaps(noLimePool, ratioReq, ratioCfg, resWithRatioConflict);
    expect(ratioGaps.some((g) => g.nutrientId === "ca" && g.direction === "increase")).toBe(true);
    const ratioSugs = recommendIngredientsForGaps(
      noLimePool,
      ratioReq,
      ratioCfg,
      resWithRatioConflict,
      MOCK_NUTRIENTS,
      { maxSuggestions: 3 },
    );
    expect(ratioSugs.some((s) => s.ingredient.id === "limestone")).toBe(true);
  });

  it("Sync recommendIngredientsForGaps stays fast on full 355-feed catalog", async () => {
    const beefPool = makePool(KEARL_STARTER_IDS);
    const beefReq = MOCK_REQUIREMENTS.find((r) => r.id === "kearl-beef-300-100")!;
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "dry_matter",
      targetInputMode: "range",
      enableElasticFallback: true,
    };
    const baseRes = await solveFormulationWithRunner(beefPool, beefReq, cfg, solveLpInNode);

    // Warm up caches
    for (let i = 0; i < 3; i++) {
      recommendIngredientsForGaps(beefPool, beefReq, cfg, baseRes, MOCK_NUTRIENTS, {
        maxSuggestions: 3,
      });
    }

    const samples: number[] = [];
    for (let i = 0; i < 11; i++) {
      const t0 = performance.now();
      recommendIngredientsForGaps(beefPool, beefReq, cfg, baseRes, MOCK_NUTRIENTS, {
        maxSuggestions: 3,
      });
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    const medianMs = samples[5]!;
    // CI-safe assertion while keeping target well below 5 ms locally
    expect(medianMs).toBeLessThan(15);
  });
});
