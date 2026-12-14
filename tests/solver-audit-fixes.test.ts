import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, MOCK_INGREDIENTS, MOCK_REQUIREMENTS } from "../src/data/mock-state";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import { findMinimalIis } from "../src/solver/iis";
import {
  evaluateNutrientTargetStatus,
  isCeilingOnlyMaxNutrient,
  isUpperBoundOnlyNutrient,
  resolveEffectiveConstraintBounds,
  resolveMaxBoundOverAllowance,
  resolveSingleTargetValue,
} from "../src/solver/modelHelpers";
import { runPrecheck } from "../src/solver/precheck";
import { solveFormulationWithRunner } from "../src/solver/solveFormulation";
import { computeKappa } from "../src/solver/stochastic";
import type { FormulationConfig, Ingredient, Requirement } from "../src/types";

const baseNoAntiNol: FormulationConfig = {
  ...DEFAULT_CONFIG,
  activeBasis: "as_fed",
  optimizationMode: 3,
  targetInputMode: "range",
  enableElasticFallback: true,
  rubberBandStrength: "balanced",
  globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
};

describe("Solver Audit Regression Fixes (#8 & #9)", () => {
  describe("Critical #2: False-red traps in modelHelpers (ruminant CF, poultry/concentrate ceilings, idealTarget, target=0, stochastic delta)", () => {
    it("does not force ruminant [min, max] CF to max-only in Single Mode", async () => {
      const rumCf = { nutrientId: "cf", min: 14, max: 24, idealTarget: 18 };
      expect(isUpperBoundOnlyNutrient("cf", rumCf)).toBe(false);
      expect(resolveSingleTargetValue(rumCf)).toBe(18);
      expect(resolveEffectiveConstraintBounds(rumCf, true)).toEqual({ min: 18 });

      // Max-only CF (poultry / concentrate) remains upper-bound-only
      const poultryCf = { nutrientId: "cf", max: 5, idealTarget: 3.5 };
      expect(isUpperBoundOnlyNutrient("cf", poultryCf)).toBe(true);
      expect(resolveSingleTargetValue(poultryCf)).toBe(5);
      expect(resolveEffectiveConstraintBounds(poultryCf, true)).toEqual({ max: 5 });

      // Live HiGHS on beef-fattening in Single Mode (nonaktifkan Anti-Nol agar bahan unggas di MOCK_INGREDIENTS seperti cpo-oil/fish-meal tidak terpaksa 1%):
      // CF targets 18 (not 24), activates 88%-98% ruminant band, and all nutrients are met (honest optimal).
      const beefReq = MOCK_REQUIREMENTS.find((r) => r.id === "beef-fattening")!;
      const beefIngs = MOCK_INGREDIENTS.map((i) =>
        i.id === "napier-grass" ? { ...i, isActive: true } : i,
      );
      const res = await solveFormulationWithRunner(
        beefIngs,
        beefReq,
        {
          ...DEFAULT_CONFIG,
          activeBasis: "dry_matter",
          targetInputMode: "single",
          globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
        },
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
      expect(cf.min).toBeUndefined();
      expect(cf.max).toBe(24);
      expect(cf.value).toBeGreaterThanOrEqual(18 * 0.88 - 1e-4);
      expect(cf.value).toBeLessThanOrEqual(18 * 0.98 + 1e-4);
      expect(cf.status).toBe("met");
    });

    it("broadens isCeilingOnlyMaxNutrient for all poultry CF and concentrate EE/CF/NDF while preserving ruminant TMR CF check", () => {
      for (const sp of ["broiler", "layer", "buras", "duck", "quail", "turkey", "goose"]) {
        expect(isCeilingOnlyMaxNutrient("cf", sp, undefined, 7.0)).toBe(true);
        expect(
          evaluateNutrientTargetStatus({
            nutrientId: "cf",
            actual: 3.5,
            max: 7.0,
            species: sp,
            allowBoundTolerance: true,
          }).status,
        ).toBe("met");
      }

      // SNI ruminant concentrate CF (<= 14%) and EE/NDF max-only ceilings
      expect(isCeilingOnlyMaxNutrient("cf", "cattle_dairy", undefined, 14.0, 10.0)).toBe(true);
      expect(isCeilingOnlyMaxNutrient("ee", "cattle_dairy", undefined, 7.0, 4.5)).toBe(true);
      expect(isCeilingOnlyMaxNutrient("ndf", "cattle_dairy", undefined, 35.0)).toBe(true);
      expect(
        evaluateNutrientTargetStatus({
          nutrientId: "ee",
          actual: 4.5,
          max: 7.0,
          idealTarget: 4.5,
          species: "cattle_dairy",
          allowBoundTolerance: true,
        }).status,
      ).toBe("met");

      // Ruminant TMR max-only CF without low ceiling stays non-ceiling (preserves solver-tolerance-advisor-status test)
      expect(isCeilingOnlyMaxNutrient("cf", "cattle_beef", undefined, 26.47)).toBe(false);
      expect(
        evaluateNutrientTargetStatus({
          nutrientId: "cf",
          actual: 3.85,
          max: 26.47,
          species: "cattle_beef",
          allowBoundTolerance: true,
        }).status,
      ).toBe("below_min");
    });

    it("anchors min-only upper met band to idealTarget, treats target=0 as met for actual>=0, and keeps stochastic met relativeDelta clean", async () => {
      // min = 0 -> actual >= 0 is met
      expect(
        evaluateNutrientTargetStatus({
          nutrientId: "cp",
          actual: 18.0,
          min: 0,
          species: "broiler",
          allowBoundTolerance: true,
        }),
      ).toMatchObject({ status: "met", relativeDelta: 0 });

      // min-only with idealTarget > min: hitting idealTarget is met, huge overshoot is above_max
      expect(
        evaluateNutrientTargetStatus({
          nutrientId: "cp",
          actual: 21.5,
          min: 20.0,
          idealTarget: 21.5,
          species: "broiler",
          allowBoundTolerance: true,
        }),
      ).toMatchObject({ status: "met", relativeDelta: 0 });
      expect(
        evaluateNutrientTargetStatus({
          nutrientId: "cp",
          actual: 25.0,
          min: 20.0,
          idealTarget: 21.5,
          species: "broiler",
          allowBoundTolerance: true,
        }).status,
      ).toBe("above_max");

      // Stochastic min-only exact optimum (actual = min + margin) shows relativeDelta = 0, not +5%
      expect(
        evaluateNutrientTargetStatus({
          nutrientId: "cp",
          actual: 21.0,
          min: 20.0,
          stochasticMargin: 1.0,
          species: "broiler",
          allowBoundTolerance: false,
        }),
      ).toMatchObject({ status: "met", relativeDelta: 0 });

      // Live HiGHS on SNI Broiler Starter (sni-8173-2-2015): cp & ee at idealTarget are met!
      const sniReq = MOCK_REQUIREMENTS.find((r) => r.id === "sni-8173-2-2015")!;
      const res = await solveFormulationWithRunner(
        MOCK_INGREDIENTS,
        sniReq,
        { ...DEFAULT_CONFIG, activeBasis: "as_fed", targetInputMode: "range" },
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      expect(res.nutrients.find((n) => n.nutrientId === "cp")?.status).toBe("met");
      expect(res.nutrients.find((n) => n.nutrientId === "ee")?.status).toBe("met");
    });
  });

  describe("Critical #4 & #5: PR-04 Stochastic SLP per-nutrient tolerance, disabled constraints, and independent aboveMax guard", () => {
    it("retains +2.5% max tolerance for deterministic P2/P3 nutrients while locking P1 max to hard 0% when SLP is active on another nutrient", async () => {
      const fA: Ingredient = {
        id: "fa",
        name: "Feed A",
        category: "energy",
        pricePerKg: 5000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 20, ca: 1.015, ee: 6.1 },
        stdDev: { cp: 0.8 }, // ca & ee have zero stdDev
        source: "test",
      };
      const fB: Ingredient = {
        id: "fb",
        name: "Feed B",
        category: "protein",
        pricePerKg: 7000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 28, ca: 1.02, ee: 6.12 },
        stdDev: { cp: 0.4 },
        source: "test",
      };
      const req: Requirement = {
        id: "slp-det-max",
        name: "SLP Det Max",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 18, tier: "P3", enabled: true },
          { nutrientId: "ca", max: 1.0, tier: "P2", enabled: true },
          { nutrientId: "ee", max: 6.0, tier: "P3", enabled: true },
        ],
      };

      const res = await solveFormulationWithRunner(
        [fA, fB],
        req,
        { ...baseNoAntiNol, enableStochasticSlp: true },
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      expect(res.nutrients.find((n) => n.nutrientId === "ca")?.status).toBe("met");
      expect(res.nutrients.find((n) => n.nutrientId === "ee")?.status).toBe("met");

      // Upgrading deterministic Ca max to P1 locks it to hard 0% over-allowance (infeasible at ca=1.015 > 1.0)
      const reqP1: Requirement = {
        ...req,
        id: "slp-det-max-p1",
        constraints: [
          { nutrientId: "cp", min: 18, tier: "P3", enabled: true },
          { nutrientId: "ca", max: 1.0, tier: "P1", enabled: true },
          { nutrientId: "ee", max: 6.0, tier: "P3", enabled: true },
        ],
      };
      const resP1 = await solveFormulationWithRunner(
        [fA, fB],
        reqP1,
        { ...baseNoAntiNol, enableStochasticSlp: true },
        solveLpInNode,
      );
      expect(resP1.status).toBe("infeasible");
    });

    it("does not trigger SLP from disabled constraints or unrelated ingredient stdDev", async () => {
      const fClean: Ingredient = {
        id: "fcl",
        name: "Clean",
        category: "energy",
        pricePerKg: 5000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 18, ca: 1.015 },
        stdDev: { me_poultry: 85 }, // unrelated to active constraints
        source: "test",
      };
      const req: Requirement = {
        id: "slp-disabled",
        name: "Disabled Std",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [
          { nutrientId: "ca", max: 1.0, tier: "P2", enabled: true },
          { nutrientId: "lys", min: 1.0, requirementStdDev: 0.2, isAdvance: true, enabled: false },
        ],
      };

      const res = await solveFormulationWithRunner(
        [fClean],
        req,
        { ...baseNoAntiNol, enableStochasticSlp: true },
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      expect(res.stochasticIterations).toBeUndefined();
    });

    it("rejects simultaneous belowMin && aboveMax (> +2.5% ceiling) in SLP as infeasible", async () => {
      const f1: Ingredient = {
        id: "f1",
        name: "F1",
        category: "energy",
        pricePerKg: 5000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 19.5 },
        stdDev: { cp: 4.0 },
        source: "test",
      };
      const f2: Ingredient = {
        ...f1,
        id: "f2",
        name: "F2",
        category: "protein",
        pricePerKg: 9000,
      };
      const req: Requirement = {
        id: "slp-narrow-both",
        name: "Narrow SLP",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 19.0, max: 20.0, tier: "P3", enabled: true }],
      };

      const res = await solveFormulationWithRunner(
        [f1, f2],
        req,
        {
          ...baseNoAntiNol,
          enableStochasticSlp: true,
          stochasticMaxIter: 1,
          stochasticDamping: 0.5,
        },
        solveLpInNode,
      );
      expect(res.status).toBe("infeasible");
    });
  });

  describe("Major #5, #6, #7: econPass/relaxationPenalty, signed DCAD |max|<50, and P1 equality symmetry", () => {
    it("skips mismatched econPass, omits Big-M relaxationPenalty, and reports accurate ±2.5% message on elastic optimal", async () => {
      const ingA: Ingredient = {
        id: "a",
        name: "Feed A",
        category: "energy",
        pricePerKg: 4500,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 21.6, cf: 6.12 },
        source: "test",
      };
      const ingB: Ingredient = {
        id: "b",
        name: "Feed B",
        category: "protein",
        pricePerKg: 8000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 21.0, cf: 6.15 },
        source: "test",
      };

      const reqRange: Requirement = {
        id: "el-opt-range",
        name: "El Opt Range",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 20, max: 23, enabled: true },
          { nutrientId: "cf", max: 6.0, enabled: true }, // min achievable 6.12 (+2.0% <= +2.5%)
        ],
      };
      const rRange = await solveFormulationWithRunner(
        [ingA, ingB],
        reqRange,
        { ...baseNoAntiNol, optimizationMode: 3, targetInputMode: "range" },
        solveLpInNode,
      );
      expect(rRange.status).toBe("optimal");
      expect(rRange.relaxationPenalty).toBeUndefined();
      expect(rRange.pureCostPerKg).toBeUndefined();
      expect(rRange.messages[0]).toContain("±2,5%");

      const reqSingle: Requirement = {
        id: "el-opt-single",
        name: "El Opt Single",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 20, max: 24, idealTarget: 22, enabled: true },
          { nutrientId: "cf", max: 6.2, enabled: true },
        ],
      };
      const rSingle = await solveFormulationWithRunner(
        [ingA, ingB],
        reqSingle,
        { ...baseNoAntiNol, optimizationMode: 3, targetInputMode: "single" },
        solveLpInNode,
      );
      expect(rSingle.status).toBe("optimal");
      expect(rSingle.relaxationPenalty).toBeUndefined();
      expect(rSingle.pureCostPerKg).toBeUndefined();
      expect(rSingle.messages[0]).toContain("±2,5%");
    });

    it("aligns signed DCAD/dEB tolerance floor (50 mEq/kg) across modelHelpers, buildModel, and parseResult", async () => {
      expect(resolveMaxBoundOverAllowance("dcad", -20)).toBeCloseTo(1.25, 6);
      expect(resolveMaxBoundOverAllowance("dcad", 0)).toBeCloseTo(1.25, 6);
      expect(resolveMaxBoundOverAllowance("dcad", -100)).toBeCloseTo(2.5, 6);
      expect(resolveMaxBoundOverAllowance("ee", 6.0)).toBeCloseTo(0.15, 6);

      const makeDcad = (dcad: number): Ingredient => ({
        id: `d-${dcad}`,
        name: `DCAD ${dcad}`,
        category: "energy",
        pricePerKg: 5000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 14, dcad },
        source: "test",
      });

      const rNeg20 = await solveFormulationWithRunner(
        [makeDcad(-19.0)],
        {
          id: "dcad-20",
          name: "DCAD -20",
          species: "cattle_dairy",
          basis: "as_fed",
          constraints: [{ nutrientId: "dcad", max: -20, tier: "P3", enabled: true }],
        },
        baseNoAntiNol,
        solveLpInNode,
      );
      expect(rNeg20.status).toBe("optimal");
      expect(rNeg20.nutrients.find((n) => n.nutrientId === "dcad")?.status).toBe("met");

      const rZeroIn = await solveFormulationWithRunner(
        [makeDcad(0.5)],
        {
          id: "dcad-0-in",
          name: "DCAD 0",
          species: "cattle_dairy",
          basis: "as_fed",
          constraints: [{ nutrientId: "dcad", max: 0, tier: "P3", enabled: true }],
        },
        baseNoAntiNol,
        solveLpInNode,
      );
      expect(rZeroIn.status).toBe("optimal");
      expect(rZeroIn.nutrients.find((n) => n.nutrientId === "dcad")?.status).toBe("met");

      const rZeroOut = await solveFormulationWithRunner(
        [makeDcad(1.5)],
        {
          id: "dcad-0-out",
          name: "DCAD 0 out",
          species: "cattle_dairy",
          basis: "as_fed",
          constraints: [{ nutrientId: "dcad", max: 0, tier: "P3", enabled: true }],
        },
        baseNoAntiNol,
        solveLpInNode,
      );
      expect(rZeroOut.status).toBe("infeasible");
    });

    it("enforces P1 equality constraints (min === max) symmetrically on both sides", async () => {
      const makeFeed = (cp: number): Ingredient => ({
        id: `eq-${cp}`,
        name: `Eq ${cp}`,
        category: "energy",
        pricePerKg: 5000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp },
        source: "test",
      });
      const reqP1Eq: Requirement = {
        id: "p1-eq",
        name: "P1 Eq",
        species: "broiler",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 20, max: 20, tier: "P1", enabled: true }],
      };

      const rExact = await solveFormulationWithRunner(
        [makeFeed(20.0)],
        reqP1Eq,
        baseNoAntiNol,
        solveLpInNode,
      );
      const rPlus = await solveFormulationWithRunner(
        [makeFeed(20.3)],
        reqP1Eq,
        baseNoAntiNol,
        solveLpInNode,
      );
      const rMinus = await solveFormulationWithRunner(
        [makeFeed(19.7)],
        reqP1Eq,
        baseNoAntiNol,
        solveLpInNode,
      );

      expect(rExact.status).toBe("optimal");
      expect(rPlus.status).toBe("infeasible");
      expect(rMinus.status).toBe("infeasible");
    });
  });

  describe("Minor #3, #4, #5, #7: Currency invariance, Precheck Anti-Nol/inverted bounds, IIS minimal under Anti-Nol, kappa >= 0", () => {
    it("maintains USD/IDR currency invariance in Modes 2–4 (costScale floor 1e-3)", async () => {
      const u1: Ingredient = {
        id: "u1",
        name: "Cheap",
        category: "energy",
        pricePerKg: 0.1,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 10 },
        source: "test",
      };
      const u2: Ingredient = {
        id: "u2",
        name: "Exp",
        category: "protein",
        pricePerKg: 0.5,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 40 },
        source: "test",
      };
      const req: Requirement = {
        id: "curr-inv",
        name: "Currency Inv",
        species: "broiler",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 14, max: 26, idealTarget: 22, enabled: true }],
      };
      const cfg: FormulationConfig = {
        ...baseNoAntiNol,
        optimizationMode: 2,
        rubberBandStrength: "off",
      };

      const rUsd = await solveFormulationWithRunner([u1, u2], req, cfg, solveLpInNode);
      const rIdr = await solveFormulationWithRunner(
        [
          { ...u1, pricePerKg: 1600 },
          { ...u2, pricePerKg: 8000 },
        ],
        req,
        cfg,
        solveLpInNode,
      );

      expect(rUsd.status).toBe("optimal");
      expect(rIdr.status).toBe("optimal");
      expect(rUsd.nutrients.find((n) => n.nutrientId === "cp")?.value).toBeCloseTo(
        rIdr.nutrients.find((n) => n.nutrientId === "cp")?.value ?? -1,
        4,
      );
    });

    it("precheck ignores micro ingredients for ANTI_NOL_CONFLICT and catches inverted min>max in Single Mode", () => {
      const feeds: Ingredient[] = [
        {
          id: "e1",
          name: "E1",
          category: "energy",
          pricePerKg: 5000,
          dryMatter: 90,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 100 },
          nutrients: { cp: 10 },
          source: "t",
        },
        ...Array.from({ length: 55 }, (_, i) => ({
          id: `min-${i}`,
          name: `Mineral ${i}`,
          category: "mineral" as const,
          pricePerKg: 2000,
          dryMatter: 98,
          basis: "as_fed" as const,
          isActive: true,
          inclusion: { min: 0, max: 5 },
          nutrients: { ca: 20 },
          source: "t",
        })),
      ];
      const pcMicro = runPrecheck(
        feeds,
        {
          id: "r1",
          name: "R1",
          species: "broiler",
          basis: "as_fed",
          constraints: [{ nutrientId: "cp", min: 8, enabled: true }],
        },
        { ...DEFAULT_CONFIG, globalZeroInclusion: { enforceNonZero: true, minIfSelected: 1 } },
      );
      expect(pcMicro.diagnostics.some((d) => d.code === "ANTI_NOL_CONFLICT")).toBe(false);

      const pcInv = runPrecheck(
        [feeds[0]!],
        {
          id: "r2",
          name: "R2",
          species: "broiler",
          basis: "as_fed",
          constraints: [{ nutrientId: "cp", min: 25, max: 15, enabled: true }],
        },
        { ...baseNoAntiNol, targetInputMode: "single" },
      );
      expect(pcInv.diagnostics.some((d) => d.code === "MIN_GT_MAX")).toBe(true);
    });

    it("IIS returns minimal set without re-triggering global Anti-Nol on dropped inc:max", async () => {
      // i1=[0,99.6] (CP 10%) and i2=[0,0.3] (CP 0%) with P1 CP >= 9.96% and global Anti-Nol 1%.
      // Dropping i2:max (0.3 -> 100) must NOT re-trigger 1% Anti-Nol on i2 (which would force i1 <= 99% -> CP <= 9.90% < 9.96%).
      const ing1: Ingredient = {
        id: "i1",
        name: "I1",
        category: "energy",
        pricePerKg: 5000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 99.6 },
        nutrients: { cp: 10 },
        source: "t",
      };
      const ing2: Ingredient = {
        id: "i2",
        name: "I2",
        category: "energy",
        pricePerKg: 5000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 0.3 },
        nutrients: { cp: 0 },
        source: "t",
      };
      const req: Requirement = {
        id: "iis-min",
        name: "IIS Min",
        species: "broiler",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 9.96, tier: "P1", enabled: true }],
      };
      const cfg: FormulationConfig = {
        ...DEFAULT_CONFIG,
        enableElasticFallback: false,
        globalZeroInclusion: { enforceNonZero: true, minIfSelected: 1 },
      };

      const iis = await findMinimalIis([ing1, ing2], req, cfg, solveLpInNode, [], {
        elastic: false,
      });
      const ids = iis.map((x) => `${x.kind}:${x.targetId}:${x.bound}`);
      expect(ids).toContain("inclusion:i2:max");
      expect(ids).not.toContain("nutrient:cp:min");
    });

    it("clamps computeKappa to >= 0 for targetProbability < 0.5 so negative margin never relaxes constraints", async () => {
      expect(computeKappa(0.2, false)).toBeCloseTo(0, 8);
      expect(computeKappa(0.5, false)).toBeCloseTo(0, 8);
      expect(computeKappa(0.95, false)).toBeGreaterThan(1.64);

      const fLow: Ingredient = {
        id: "low",
        name: "Low CP",
        category: "energy",
        pricePerKg: 4000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 18 },
        stdDev: { cp: 5 },
        source: "t",
      };
      const fHigh: Ingredient = {
        id: "high",
        name: "High CP",
        category: "protein",
        pricePerKg: 8000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 24 },
        stdDev: { cp: 0.5 },
        source: "t",
      };
      const req: Requirement = {
        id: "prob-low",
        name: "Prob Low",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 20, targetProbability: 0.2, useCantelli: false, enabled: true },
        ],
      };

      const res = await solveFormulationWithRunner(
        [fLow, fHigh],
        req,
        { ...baseNoAntiNol, enableElasticFallback: false, enableStochasticSlp: true },
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      const cp = res.nutrients.find((n) => n.nutrientId === "cp")!;
      expect(cp.value).toBeGreaterThanOrEqual(20 - 1e-6);
      expect(cp.status).toBe("met");
      expect(cp.stochasticMargin ?? 0).toBeGreaterThanOrEqual(0);
    });
  });
});
