import { render, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ResultsPanel } from "../src/components/analytics/ResultsPanel";
import { ShadowPriceTab } from "../src/components/analytics/ShadowPriceTab";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
} from "../src/data/mock-state";
import { computeCriticalRegionStepping } from "../src/solver/criticalStepping";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import { evaluateRumenBiology, isRumenEvaluationRelevant } from "../src/solver/rumenEvaluator";
import { solveFormulationWithRunner } from "../src/solver/solveFormulation";
import type { FormulationConfig, FormulationResult, Ingredient, Requirement } from "../src/types";
import { normalizeIngredientToBasis } from "../src/utils/basis";

const baseLeastCost: FormulationConfig = {
  ...DEFAULT_CONFIG,
  activeBasis: "as_fed",
  optimizationMode: 1,
  targetInputMode: "range",
  rubberBandStrength: "off",
  enableAdvanceNutrients: false,
  enableDigestibleBasis: false,
  enableElasticFallback: false,
  globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
  manualLocks: {},
};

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

function makeFeed(partial: Partial<Ingredient> & { id: string; name: string }): Ingredient {
  return {
    category: "energy",
    pricePerKg: 5000,
    dryMatter: 88,
    basis: "as_fed",
    isActive: true,
    inclusion: { min: 0, max: 100 },
    nutrients: { cp: 10 },
    source: "fixture",
    ...partial,
  };
}

describe("Phase 2 Audit Fixes — Rumen Evaluator, Critical Stepping & Sensitivity", () => {
  describe("Rumen Evaluator (#33 M6, M7, M8 & #31 m1, m2)", () => {
    const beefReq: Requirement = {
      id: "req-beef-audit",
      name: "Beef Audit",
      species: "cattle_beef",
      basis: "dry_matter",
      constraints: [],
    };

    const napier: Ingredient = makeFeed({
      id: "napier",
      name: "Rumput Gajah",
      category: "forage",
      pricePerKg: 900,
      dryMatter: 22.2,
      basis: "dry_matter",
      nutrients: { cp: 9.1, tdn: 52.4, cf: 32.3, ndf: 71.5, adf: 42.1, ee: 2.3, starch: 1.5 },
    });

    const concDm: Ingredient = makeFeed({
      id: "conc-dm",
      name: "Konsentrat",
      category: "energy",
      pricePerKg: 4500,
      dryMatter: 88,
      basis: "dry_matter",
      nutrients: { cp: 18, tdn: 78, cf: 8, ndf: 24, adf: 11, ee: 4.5, starch: 40 },
    });

    it("[M6] preserves realistic MCP on partial-null TDN (hartadi-gamal) and partial-null CP mixes while honoring explicit 0", () => {
      const gamal = MOCK_INGREDIENTS.find((i) => i.id === "hartadi-gamal")!;
      expect(gamal.nutrients.tdn).toBeNull();

      const mix99 = evaluateRumenBiology(
        [gamal, concDm],
        new Map([
          [gamal.id, 0.99],
          [concDm.id, 0.01],
        ]),
        [],
        beefReq,
        "dry_matter",
      )!;
      // Gamal ADF=36.4 => est TDN ~60.5% -> MCP ~78.9 g/kg DM (never 75x collapse to 1.0)
      expect(mix99.microbialProteinGPerKgDm).toBeGreaterThan(65);
      expect(mix99.microbialProteinGPerKgDm).toBeLessThan(95);

      const mix50 = evaluateRumenBiology(
        [gamal, concDm],
        new Map([
          [gamal.id, 0.5],
          [concDm.id, 0.5],
        ]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(mix50.microbialProteinGPerKgDm).toBeGreaterThan(80);

      // Partial-null CP (95% null CP + 5% napier cp=9.1) does not collapse cpCeilingMcp to 3.1
      const nullCpForage = makeFeed({
        id: "null-cp-f",
        name: "Null CP Forage",
        category: "forage",
        dryMatter: 25,
        basis: "dry_matter",
        nutrients: { cp: null, tdn: 65, ndf: 55, ee: 2 },
      });
      const mixNullCp = evaluateRumenBiology(
        [nullCpForage, napier],
        new Map([
          ["null-cp-f", 0.95],
          ["napier", 0.05],
        ]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(mixNullCp.microbialProteinGPerKgDm).toBeGreaterThan(50);

      // Explicit tdn:0 & cp:0 still yields MCP = 0
      const explicitZero = makeFeed({
        id: "explicit-zero",
        name: "Explicit Zero",
        category: "forage",
        dryMatter: 90,
        basis: "dry_matter",
        nutrients: { cp: 0, tdn: 0, cf: 30, ndf: 60 },
      });
      const evalZero = evaluateRumenBiology(
        [explicitZero],
        new Map([["explicit-zero", 1]]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(evalZero.microbialProteinGPerKgDm).toBe(0);
    });

    it("[M7] excludes all poultry and monogastric species even when a forage feed is active", () => {
      const nonRuminants = [
        "broiler",
        "layer",
        "buras",
        "duck",
        "quail",
        "turkey",
        "goose",
        "poultry",
        "swine",
        "pig",
        "fish",
        "rabbit",
        "horse",
      ];
      const fracs = new Map([
        [concDm.id, 0.97],
        [napier.id, 0.03],
      ]);
      for (const species of nonRuminants) {
        const req: Requirement = {
          id: `req-${species}`,
          name: species,
          species,
          basis: "as_fed",
          constraints: [],
        };
        expect(isRumenEvaluationRelevant(req, [concDm, napier], fracs)).toBe(false);
        expect(evaluateRumenBiology([concDm, napier], fracs, [], req, "as_fed")).toBeUndefined();
      }
      // Ruminant species remain relevant
      expect(isRumenEvaluationRelevant(beefReq, [concDm], new Map([[concDm.id, 1]]))).toBe(true);
    });

    it("[M8] detects SARA acidosis risk on high-starch rations (explicit starch & null-starch Hartadi corn) while keeping balanced TMR low", () => {
      const mockCorn = normalizeIngredientToBasis(
        MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!,
        "dry_matter",
      );
      const hartadiCorn = MOCK_INGREDIENTS.find((i) => i.id === "hartadi-jagung-kuning-bk")!;

      // 35% Napier + 65% Ground Corn (~47% DM starch) => high SARA risk
      const highStarchMock = evaluateRumenBiology(
        [napier, mockCorn],
        new Map([
          ["napier", 0.35],
          [mockCorn.id, 0.65],
        ]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(highStarchMock.acidosisRisk).toBe("high");

      // 35% Napier + 65% Hartadi Corn (starch: null, betn: 79.8%) => high SARA risk via BETN proxy
      const highStarchHartadi = evaluateRumenBiology(
        [napier, hartadiCorn],
        new Map([
          ["napier", 0.35],
          [hartadiCorn.id, 0.65],
        ]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(highStarchHartadi.acidosisRisk).toBe("high");

      // Balanced 50/50 Napier + Concentrate TMR => low acidosis risk
      const balancedTmr = evaluateRumenBiology(
        [napier, concDm],
        new Map([
          ["napier", 0.5],
          ["conc-dm", 0.5],
        ]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(balancedTmr.acidosisRisk).toBe("low");
    });

    it("[m1 & m2] eliminates phantom 4.5% NDF on null cf/ndf, clamps non-forage cf*1.85 <= 95, and smooths kpForage across 55% avg DM", () => {
      // Null NDF & CF custom forage => ndfPct = 0 (no phantom 4.5%), no false high acidosis
      const nullFiberForage = makeFeed({
        id: "null-fiber",
        name: "Null Fiber Forage",
        category: "forage",
        dryMatter: 25,
        basis: "dry_matter",
        nutrients: { cp: 12, tdn: 60, cf: null, ndf: null, ee: 2.5 },
      });
      const evalNullFiber = evaluateRumenBiology(
        [nullFiberForage],
        new Map([["null-fiber", 1]]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(evalNullFiber.ndfPct).toBe(0);
      expect(evalNullFiber.acidosisRisk).toBe("low");

      // Explicit ndf:0, cf:0 forage => high acidosis risk
      const explicitZeroFiber = makeFeed({
        ...nullFiberForage,
        id: "zero-fiber",
        nutrients: { cp: 12, tdn: 60, cf: 0, ndf: 0, ee: 2.5 },
      });
      const evalZeroFiber = evaluateRumenBiology(
        [explicitZeroFiber],
        new Map([["zero-fiber", 1]]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(evalZeroFiber.ndfPct).toBe(0);
      expect(evalZeroFiber.acidosisRisk).toBe("high");

      // High-CF non-forage with ndf:null clamped <= 95%
      const riceHulls = makeFeed({
        id: "hulls",
        name: "Sekam",
        category: "energy",
        dryMatter: 90,
        basis: "dry_matter",
        nutrients: { cp: 3, tdn: 15, cf: 56, ndf: null, ee: 0.8 },
      });
      const evalHulls = evaluateRumenBiology(
        [riceHulls],
        new Map([["hulls", 1]]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(evalHulls.ndfPct).toBeLessThanOrEqual(95);

      // Smooth per-forage kpForage across 55% avg DM boundary (no 1.48 %/h cliff)
      const straw = makeFeed({
        id: "straw",
        name: "Jerami",
        category: "forage",
        dryMatter: 90,
        basis: "dry_matter",
        nutrients: { cp: 4.3, tdn: 40, ndf: 69.1, ee: 1.5 },
      });
      const eval52 = evaluateRumenBiology(
        [napier, straw, concDm],
        new Map([
          ["napier", 0.6 * 0.52],
          ["straw", 0.6 * 0.48],
          ["conc-dm", 0.4],
        ]),
        [],
        beefReq,
        "dry_matter",
      )!;
      const eval51 = evaluateRumenBiology(
        [napier, straw, concDm],
        new Map([
          ["napier", 0.6 * 0.51],
          ["straw", 0.6 * 0.49],
          ["conc-dm", 0.4],
        ]),
        [],
        beefReq,
        "dry_matter",
      )!;
      expect(Math.abs(eval52.kpForagePctPerH - eval51.kpForagePctPerH)).toBeLessThan(0.05);
    });
  });

  describe("Critical Stepping & Sensitivity (#33 M9, M10, M11 & #31 m4, m5, m6, m7)", () => {
    it("[M9] aligns Mode 1 + Rubber Band priceRange.minPrice and opportunityCosts.opportunityPrice on 0% feeds", async () => {
      const rbFeeds = [
        makeFeed({
          id: "cheap-hi-cp",
          name: "Bungkil Murah",
          category: "protein",
          pricePerKg: 3400,
          dryMatter: 89,
          nutrients: { cp: 32, tdn: 72, cf: 10 },
        }),
        makeFeed({
          id: "mid-energy",
          name: "Jagung",
          category: "energy",
          pricePerKg: 4200,
          dryMatter: 88,
          nutrients: { cp: 9, tdn: 80, cf: 3 },
        }),
        makeFeed({
          id: "expensive-unused",
          name: "Dedak Mahal",
          category: "energy",
          pricePerKg: 7000,
          dryMatter: 90,
          nutrients: { cp: 14, tdn: 74, cf: 11 },
        }),
        makeFeed({
          id: "forage-hi",
          name: "Rumput",
          category: "forage",
          pricePerKg: 1000,
          dryMatter: 25,
          basis: "dry_matter",
          nutrients: { cp: 9, tdn: 54, cf: 32 },
        }),
      ];
      const rbReq: Requirement = {
        id: "rb-coherence",
        name: "RB Coherence",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 14, enabled: true },
          { nutrientId: "tdn", min: 65, enabled: true },
          { nutrientId: "cf", max: 18, enabled: true },
        ],
      };
      const res = await solveFormulationWithRunner(
        rbFeeds,
        rbReq,
        { ...baseLeastCost, optimizationMode: 1, rubberBandStrength: "balanced" },
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      const compUnused = res.composition.find((c) => c.ingredientId === "expensive-unused")!;
      const oppUnused = res.opportunityCosts?.find((o) => o.ingredientId === "expensive-unused");
      expect(compUnused.fraction).toBe(0);
      expect(oppUnused).toBeDefined();
      expect(compUnused.priceRange?.minPrice).toBeCloseTo(oppUnused!.opportunityPrice, 2);
    });

    it("[M10] keeps Single Mode rhsRange aligned with active Single bounds and respects idealTarget-only constraints in stepping", async () => {
      const broilerReq = MOCK_REQUIREMENTS.find((r) => r.id === "broiler-starter")!;
      const broilerFeeds = MOCK_INGREDIENTS.filter((i) => POULTRY_STARTER_IDS.has(i.id)).map(
        (i) => ({ ...i, isActive: true }),
      );
      const resSingle = await solveFormulationWithRunner(
        broilerFeeds,
        broilerReq,
        {
          ...baseLeastCost,
          optimizationMode: 3,
          targetInputMode: "single",
          rubberBandStrength: "balanced",
          enableAdvanceNutrients: true,
        },
        solveLpInNode,
      );
      expect(resSingle.status).toBe("optimal");
      for (const n of resSingle.nutrients) {
        if (!n.rhsRange) continue;
        const anchor = n.min ?? n.max ?? n.value;
        if (n.rhsRange.min !== null) {
          expect(anchor).toBeGreaterThanOrEqual(n.rhsRange.min - 1e-3);
        }
        if (n.rhsRange.max !== null) {
          expect(anchor).toBeLessThanOrEqual(n.rhsRange.max + 1e-3);
        }
      }

      // Infeasible idealTarget-only constraint must NOT be dropped by criticalStepping
      const corn = makeFeed({
        id: "corn",
        name: "Jagung",
        pricePerKg: 5500,
        nutrients: { cp: 8.5, me_poultry: 3300 },
      });
      const sbm = makeFeed({
        id: "sbm",
        name: "SBM",
        category: "protein",
        pricePerKg: 8200,
        nutrients: { cp: 44, me_poultry: 2240 },
      });
      const infeasibleSingleReq: Requirement = {
        id: "single-ideal-inf",
        name: "Single Ideal Inf",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 18, max: 24, idealTarget: 22, enabled: true },
          { nutrientId: "me_poultry", idealTarget: 3500, enabled: true },
        ],
      };
      const infLadder = await computeCriticalRegionStepping(
        [corn, sbm],
        infeasibleSingleReq,
        { ...baseLeastCost, targetInputMode: "single" },
        solveLpInNode,
        "sbm",
      );
      expect(infLadder).toHaveLength(0);
    });

    it("[M11] produces a valid price ladder on elastic-optimal (Toleransi ON <= 2.5%) formulations including sni-8290-4-2016", async () => {
      const sniReq = MOCK_REQUIREMENTS.find((r) => r.id === "sni-8290-4-2016")!;
      const pool = MOCK_INGREDIENTS.filter((i) => POULTRY_STARTER_IDS.has(i.id)).map((i) => ({
        ...i,
        isActive: true,
      }));
      const cfg: FormulationConfig = {
        ...DEFAULT_CONFIG,
        activeBasis: sniReq.basis,
        optimizationMode: 3,
        targetInputMode: "range",
        rubberBandStrength: "balanced",
        enableElasticFallback: true,
        enableAdvanceNutrients: false,
        globalZeroInclusion: { enforceNonZero: true, minIfSelected: 1 },
      };
      const res = await solveFormulationWithRunner(pool, sniReq, cfg, solveLpInNode);
      expect(res.status).toBe("optimal");

      const steps = await computeCriticalRegionStepping(
        pool,
        sniReq,
        cfg,
        solveLpInNode,
        "corn-ground",
      );
      expect(steps.length).toBeGreaterThanOrEqual(1);
      expect(steps.every((s) => s.status === "optimal" && s.costPerKg !== null)).toBe(true);
    });

    it("[m4, m5, m6, m7] supports expensive additives (>500k & >1M), exposes costPerKgAsFed, keeps negative break-even minPrice null, and omits Taylor-shifted SLP rhsRange", async () => {
      const corn = makeFeed({
        id: "corn",
        name: "Jagung",
        pricePerKg: 5000,
        nutrients: { cp: 8.5, lys: 0.25, me_poultry: 3300 },
        stdDev: { cp: 0.5 },
      });
      const addA = makeFeed({
        id: "add-a",
        name: "Enzim A",
        category: "additive",
        pricePerKg: 600_000,
        inclusion: { min: 0, max: 5 },
        nutrients: { cp: 8.5, lys: 50 },
      });
      const addB = makeFeed({
        id: "add-b",
        name: "Enzim B",
        category: "additive",
        pricePerKg: 550_000,
        inclusion: { min: 0, max: 5 },
        nutrients: { cp: 8.5, lys: 50 },
      });
      const reqAdd: Requirement = {
        id: "req-add-hi",
        name: "Add Hi",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 8.5, enabled: true },
          { nutrientId: "lys", min: 1.0, enabled: true },
        ],
      };
      const cfgAdv: FormulationConfig = { ...baseLeastCost, enableAdvanceNutrients: true };
      const ladder600k = await computeCriticalRegionStepping(
        [corn, addA, addB],
        reqAdd,
        cfgAdv,
        solveLpInNode,
        "add-a",
      );
      expect(ladder600k.length).toBeGreaterThanOrEqual(2);
      expect(ladder600k.some((s) => s.price < 550_000)).toBe(true);
      expect(ladder600k[0]!.costPerKgAsFed).not.toBeUndefined();

      // > 1M additive preserves priceRange
      const addC = { ...addA, id: "add-c", pricePerKg: 1_200_000 };
      const addD = { ...addB, id: "add-d", pricePerKg: 1_100_000 };
      const res12m = await solveFormulationWithRunner(
        [corn, addC, addD],
        reqAdd,
        cfgAdv,
        solveLpInNode,
      );
      expect(
        res12m.composition.find((c) => c.ingredientId === "add-c")?.priceRange?.minPrice,
      ).toBeCloseTo(1_100_000, 0);

      // Negative colCostDown filler => priceRange.minPrice is null (not fabricated 0 breakpoint)
      const sbm = makeFeed({
        id: "sbm",
        name: "SBM",
        category: "protein",
        pricePerKg: 8200,
        nutrients: { cp: 44, me_poultry: 2240 },
        stdDev: { cp: 1.5 },
      });
      const oil = makeFeed({
        id: "oil",
        name: "Oil",
        pricePerKg: 15000,
        inclusion: { min: 0, max: 10 },
        nutrients: { cp: 0, me_poultry: 8800 },
      });
      const filler = makeFeed({
        id: "filler",
        name: "Filler",
        pricePerKg: 500,
        nutrients: { cp: 0, me_poultry: 0 },
      });
      const resNeg = await solveFormulationWithRunner(
        [corn, sbm, oil, filler],
        {
          id: "req-neg",
          name: "Neg",
          species: "broiler",
          basis: "as_fed",
          constraints: [
            { nutrientId: "cp", min: 20, enabled: true },
            { nutrientId: "me_poultry", min: 3100, enabled: true },
          ],
        },
        baseLeastCost,
        solveLpInNode,
      );
      expect(
        resNeg.composition.find((c) => c.ingredientId === "filler")?.priceRange,
      ).toBeUndefined();

      // SLP Mode 1 omits Taylor-shifted rhsRange
      const resSlp = await solveFormulationWithRunner(
        [corn, sbm],
        {
          id: "req-slp-rhs",
          name: "SLP RHS",
          species: "broiler",
          basis: "as_fed",
          constraints: [
            {
              nutrientId: "cp",
              min: 20,
              requirementStdDev: 1.5,
              targetProbability: 0.95,
              enabled: true,
            },
          ],
        },
        { ...baseLeastCost, enableStochasticSlp: true },
        solveLpInNode,
      );
      expect(resSlp.status).toBe("optimal");
      expect(resSlp.nutrients.find((n) => n.nutrientId === "cp")?.rhsRange).toBeUndefined();
    });
  });

  describe("UI Honesty & Basis Labels (#33 C1, M9 & #31 m3, m4, m6)", () => {
    it("[C1, M9, m6] ShadowPriceTab filters 0% feeds, renders '-' when priceRange is undefined, shows RB Mode Note, and flags uneconomical negative break-even", () => {
      const ingA = makeFeed({ id: "ing-a", name: "Jagung Terpilih", pricePerKg: 5500 });
      const ingUnused = makeFeed({ id: "ing-zero", name: "Dedak Nol Persen", pricePerKg: 9000 });
      const ingFiller = makeFeed({ id: "ing-filler", name: "Sekam Kosong", pricePerKg: 500 });

      render(
        createElement(ShadowPriceTab, {
          status: "optimal",
          nutrients: [{ nutrientId: "cp", value: 20, min: 20, status: "met", shadowPrice: 120 }],
          allNutrients: MOCK_NUTRIENTS,
          composition: [
            { ingredientId: "ing-a", fraction: 1 }, // priceRange intentionally undefined
            {
              ingredientId: "ing-zero",
              fraction: 0,
              priceRange: { minPrice: 3000, maxPrice: null },
            },
          ],
          opportunityCosts: [
            {
              ingredientId: "ing-filler",
              currentPrice: 500,
              opportunityPrice: 0,
              reducedCost: 2520,
            },
          ],
          boundDuals: [],
          ingredients: [ingA, ingUnused, ingFiller],
          requirement: MOCK_REQUIREMENTS[0]!,
          config: { ...baseLeastCost, optimizationMode: 1, rubberBandStrength: "balanced" },
          language: "id",
        }),
      );

      // C1: 0% feed must NOT appear under "Rentang Harga Aman Bahan Terpilih"
      expect(screen.queryByText("Dedak Nol Persen")).not.toBeInTheDocument();
      // C1: undefined priceRange must NOT fabricate "Rp 0 - Tanpa batas atas"
      expect(screen.queryByText(/Tanpa batas atas/i)).not.toBeInTheDocument();
      // M9: Mode 1 + Rubber Band displays mode note disclaimer
      expect(screen.getByText(/Rubber Band/i)).toBeInTheDocument();
      // m6: Negative break-even displays "Tidak ekonomis (bahkan Rp 0)" instead of "Layak <= Rp 0"
      expect(screen.getByText(/Tidak ekonomis \(bahkan Rp 0\)/i)).toBeInTheDocument();
      expect(screen.queryByText(/Layak ≤ Rp 0/i)).not.toBeInTheDocument();
    });

    it("[m3] ResultsPanel displays DM basis labels (BK) and concentrate-only note when forage < 5%", () => {
      const dummyResult: FormulationResult = {
        status: "optimal",
        basis: "dry_matter",
        costPerKg: 4200,
        costPerKgAsFed: 3700,
        batchTotalCost: 370_000,
        batchSizeKg: 100,
        composition: [
          { ingredientId: "corn-ground", fraction: 1, asFedFraction: 1, weightKg: 100 },
        ],
        nutrients: [{ nutrientId: "cp", value: 16, min: 14, status: "met" }],
        rumenEvaluation: {
          forageFractionPct: 0,
          ndfPct: 22,
          peuNdf240Pct: 1.0,
          estimatedDmiPctBw: 4.2,
          kpForagePctPerH: 4.3,
          kpConcPctPerH: 6.68,
          microbialProteinGPerKgDm: 95,
          predictedMethaneGPerKgDm: 18.8,
          acidosisRisk: "high",
        },
        messages: ["Optimal"],
        solvedAt: new Date().toISOString(),
      };

      render(
        createElement(ResultsPanel, {
          result: dummyResult,
          ingredients: MOCK_INGREDIENTS.slice(0, 2),
          allNutrients: MOCK_NUTRIENTS,
          requirement: MOCK_REQUIREMENTS.find((r) => r.id === "beef-fattening")!,
          config: { ...DEFAULT_CONFIG, activeBasis: "dry_matter" },
          language: "id",
          onSetBatchSize: () => undefined,
          onToggleElastic: () => undefined,
          onSetManualLock: () => undefined,
          onClearManualLocks: () => undefined,
        }),
      );

      expect(screen.getByText(/Hijauan \/ NDF \(BK\)/i)).toBeInTheDocument();
      expect(screen.getByText(/g\/kg BK/i)).toBeInTheDocument();
      expect(screen.getByText(/Catatan konsentrat/i)).toBeInTheDocument();
    });
  });
});
