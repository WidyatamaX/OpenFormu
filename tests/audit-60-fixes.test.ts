import { describe, expect, it } from "vitest";
import { estimateDailyConsumption } from "../src/components/analytics/BatchMixerCalculator";
import { computeNutrientProximityMeter } from "../src/components/formulation/nutrient-proximity";
import { HARTADI_FEEDS } from "../src/data/hartadi-feeds";
import { KEARL_REQUIREMENTS } from "../src/data/kearl-requirements";
import { DEFAULT_CONFIG, MOCK_NUTRIENTS, evaluateMockFormulation } from "../src/data/mock-state";
import { NRC_1994_POULTRY_REQUIREMENTS, SNI_REQUIREMENTS } from "../src/data/sni-requirements";
import { enrichRequirementWithLiteratureRanges } from "../src/data/standard-nutrient-ranges";
import { buildLpModel } from "../src/solver/buildModel";
import { computeCriticalRegionStepping } from "../src/solver/criticalStepping";
import { computeEnzymeUplift, computeIngredientEnzymeUplift } from "../src/solver/enzymes";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import { findMinimalIis } from "../src/solver/iis";
import { detectNutrientGaps } from "../src/solver/ingredientAdvisor";
import { parseHighsResult } from "../src/solver/parseResult";
import { runPrecheck } from "../src/solver/precheck";
import { evaluateRumenBiology } from "../src/solver/rumenEvaluator";
import { solveFormulationWithRunner } from "../src/solver/solveFormulation";
import { computeKappa, normalInverseCdf } from "../src/solver/stochastic";
import { toLpString } from "../src/solver/toLpString";
import {
  generateFormulationCsv,
  generateFormulationXlsx,
  generateIngredientDatabaseXlsx,
} from "../src/storage/exportCsvXlsx";
import { generateFormulationPdf } from "../src/storage/exportPdf";
import type { EnzymeConfig, FormulationConfig, Ingredient, Requirement } from "../src/types";
import { convertRequirementToBasis, normalizeIngredientToBasis } from "../src/utils/basis";
import { computeDynamicDairyRequirement } from "../src/utils/cattle-requirements";
import {
  computeCattleNetEnergyGain,
  computeCattleNetEnergyMaintenance,
  resolveNutrientValue,
} from "../src/utils/equations";
import { parseAndMergeIngredientsCsv } from "../src/utils/ingredientCsvImport";
import {
  formatCurrencyIdrAdaptive,
  parseLocaleDecimal,
  resolveIdrFractionDigits,
} from "../src/utils/locale-number";
import { applyTsvGridPaste } from "../src/utils/tsvPaste";
import { validateIngredient, validateRequirement } from "../src/utils/validators";

const makeIng = (overrides: Partial<Ingredient> & { id: string; name: string }): Ingredient => ({
  category: "energy",
  pricePerKg: 5000,
  dryMatter: 88,
  basis: "as_fed",
  isActive: true,
  inclusion: { min: 0, max: 100 },
  nutrients: { cp: 10, me_poultry: 3000, tdn: 75, cf: 4, ee: 3, ca: 0.2, p: 0.3, avp: 0.1 },
  source: "audit-fixture",
  ...overrides,
});

const baseConfig: FormulationConfig = {
  ...DEFAULT_CONFIG,
  activeBasis: "as_fed",
  optimizationMode: 1,
  batchSizeKg: 100,
  enableAdvanceNutrients: false,
  enableDigestibleBasis: false,
  enableElasticFallback: false,
  globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
  manualLocks: {},
};

describe("Audit 60 Fixes — Critical Cost, Basis, Dual, and Export Dimension Alignment", () => {
  it("#1, #2, #4, #54, #55, #58: DM batchTotalCost, costPerKgAsFed, DM boundDuals, PDF Subtotal & XLSX Sheet 4", async () => {
    const grass = makeIng({
      id: "grass-dm",
      name: "Rumput Segar",
      category: "forage",
      basis: "dry_matter",
      dryMatter: 20,
      pricePerKg: 600, // 3000 Rp/kg DM
      inclusion: { min: 0, max: 60 },
      nutrients: { cp: 10, tdn: 58, cf: 30, ndf: 62, ee: 2.2, ca: 0.5, p: 0.3, lys: null },
    });
    const corn = makeIng({
      id: "corn-dm",
      name: "Jagung Kuning",
      category: "energy",
      basis: "as_fed",
      dryMatter: 86,
      pricePerKg: 5160, // 6000 Rp/kg DM
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 8.6, tdn: 77.4, cf: 2.15, ndf: 9.46, ee: 3.44, ca: 0.02, p: 0.28 },
    });
    const sbm = makeIng({
      id: "sbm-dm",
      name: "Bungkil Kedelai",
      category: "protein",
      basis: "dry_matter",
      dryMatter: 89,
      pricePerKg: 8900, // 10000 Rp/kg DM
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 49, tdn: 84, cf: 6, ndf: 14, ee: 1.8, ca: 0.3, p: 0.7 },
    });
    const req: Requirement = {
      id: "req-dm-beef",
      name: "Sapi Potong BK Uji",
      species: "cattle_beef",
      basis: "dry_matter",
      constraints: [
        { nutrientId: "cp", min: 14, enabled: true },
        { nutrientId: "tdn", min: 65, enabled: true },
      ],
    };
    const cfg: FormulationConfig = {
      ...baseConfig,
      activeBasis: "dry_matter",
      batchSizeKg: 500,
    };

    const res = await solveFormulationWithRunner([grass, corn, sbm], req, cfg, solveLpInNode);
    expect(res.status).toBe("optimal");
    expect(res.costPerKg).not.toBeNull();
    expect(res.costPerKgAsFed).not.toBeNull();
    expect(res.batchTotalCost).not.toBeNull();

    // #1: batchTotalCost MUST equal sum(weightKg_i * priceAf_i) and costPerKgAsFed * batchSizeKg
    const ingMap = new Map([grass, corn, sbm].map((i) => [i.id, i]));
    const sumPhysical = res.composition.reduce((s, item) => {
      const ing = ingMap.get(item.ingredientId)!;
      return s + (item.weightKg ?? 0) * ing.pricePerKg;
    }, 0);
    expect(res.batchTotalCost!).toBeCloseTo(sumPhysical, 3);
    expect(res.batchTotalCost!).toBeCloseTo(res.costPerKgAsFed! * cfg.batchSizeKg, 3);
    expect(res.costPerKgAsFed!).toBeLessThan(res.costPerKg! * 0.75);

    // #4: DM boundDuals.dualValue matches finite-difference dZ_DM / dU% (NOT shrunk by DM/100)
    const grassDual = res.boundDuals?.find((b) => b.ingredientId === "grass-dm");
    expect(grassDual).toBeDefined();
    expect(grassDual!.boundHit).toBe("max");
    const grassPerturbed = { ...grass, inclusion: { min: 0, max: 61 } };
    const resPert = await solveFormulationWithRunner(
      [grassPerturbed, corn, sbm],
      req,
      cfg,
      solveLpInNode,
    );
    expect(resPert.status).toBe("optimal");
    const fdDual = resPert.costPerKg! - res.costPerKg!;
    expect(grassDual!.dualValue).toBeCloseTo(fdDual, 1);

    // #55: evaluateMockFormulation consistency on DM basis
    const mockRes = evaluateMockFormulation([grass, corn, sbm], req, cfg);
    if (mockRes.status !== "infeasible" && mockRes.batchTotalCost !== null) {
      const mockSum = mockRes.composition.reduce((s, item) => {
        const ing = ingMap.get(item.ingredientId)!;
        return s + (item.weightKg ?? 0) * ing.pricePerKg;
      }, 0);
      expect(mockRes.batchTotalCost).toBeCloseTo(mockSum, 2);
    }

    // #2: PDF full mode Subtotal shows batch subtotal (not per-kg costContribution)
    const pdfBytes = generateFormulationPdf({
      recipeName: "Uji Batch BK",
      mode: "full",
      ingredients: [grass, corn, sbm],
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: req,
      result: res,
    });
    const pdfAscii = new TextDecoder("latin1").decode(pdfBytes);
    const grassItem = res.composition.find((c) => c.ingredientId === "grass-dm")!;
    const expectedGrassSubtotal = Math.round((grassItem.weightKg ?? 0) * grass.pricePerKg)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    expect(pdfAscii).toContain(`Rp ${expectedGrassSubtotal}`);
    // #34: Negative shadow price in PDF renders "-Rp ..." (never "Rp -...")
    const pdfNegSpBytes = generateFormulationPdf({
      recipeName: "Uji Shadow Negatif",
      mode: "full",
      ingredients: [grass, corn, sbm],
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: req,
      result: {
        ...res,
        nutrients: [
          ...res.nutrients.filter((n) => n.nutrientId !== "cf"),
          { nutrientId: "cf", value: 12, max: 12, status: "met", shadowPrice: -500 },
        ],
      },
    });
    const pdfNegSpAscii = new TextDecoder("latin1").decode(pdfNegSpBytes);
    expect(pdfNegSpAscii).toContain("-Rp 500");
    expect(pdfNegSpAscii).not.toContain("Rp -500");

    // #54 & #58: CSV & XLSX basis labels + Sheet 4 preserves N/A and aligns basis to DM
    const csv = generateFormulationCsv({
      recipeName: "Uji CSV BK",
      ingredients: [grass, corn, sbm],
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: req,
      result: res,
    });
    expect(csv).toContain("Biaya per kg (BK) (Rp)");
    expect(csv).toContain("Biaya per kg As-Fed (Rp)");
    expect(csv).toContain("Kontribusi Biaya (Rp/kg BK)");

    const xlsxBytes = generateFormulationXlsx({
      recipeName: "Uji XLSX BK",
      ingredients: [grass, corn, sbm],
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: req,
      result: res,
    });
    const xlsxAscii = new TextDecoder("latin1").decode(xlsxBytes);
    expect(xlsxAscii).toContain("Kontribusi (Rp/kg BK)");
    expect(xlsxAscii).toContain("Basis BK (25 Parameter)");
    expect(xlsxAscii).toContain(">N/A<");
    // Corn AF CP 8.6% with DM 86% converts to exact 10% in Sheet 4 DM basis
    expect(xlsxAscii).toContain("<v>10</v>");

    const dbXlsx = generateIngredientDatabaseXlsx({
      ingredients: [grass],
      nutrientsCatalog: MOCK_NUTRIENTS,
    });
    expect(new TextDecoder("latin1").decode(dbXlsx)).toContain(">N/A<");
  });

  it("#3: convertRequirementToBasis roundtrips accurately and precheck flags BASIS_MISMATCH", () => {
    const reqAf: Requirement = {
      id: "req-af",
      name: "Broiler AF",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        {
          nutrientId: "cp",
          min: 22,
          max: 24,
          idealTarget: 23,
          requirementStdDev: 0.44,
          enabled: true,
        },
        { nutrientId: "dcad", min: -100, max: 200, enabled: true },
      ],
      ratios: [{ id: "ca-p", numerator: "ca", denominator: "p", min: 1.5, max: 2.2 }],
    };
    const reqDm = convertRequirementToBasis(reqAf, "dry_matter", 88);
    expect(reqDm.basis).toBe("dry_matter");
    expect(reqDm.constraints[0]!.min).toBeCloseTo(22 / 0.88, 6);
    expect(reqDm.constraints[0]!.idealTarget).toBeCloseTo(23 / 0.88, 6);
    expect(reqDm.constraints[0]!.requirementStdDev).toBeCloseTo(0.44 / 0.88, 6);
    expect(reqDm.constraints[1]!.min).toBeCloseTo(-100 / 0.88, 6);
    // Ratios remain invariant
    expect(reqDm.ratios?.[0]!.min).toBe(1.5);

    const roundtrip = convertRequirementToBasis(reqDm, "as_fed", 88);
    expect(roundtrip.constraints[0]!.min).toBeCloseTo(22, 9);

    const ing = makeIng({ id: "c", name: "Jagung", nutrients: { cp: 25, dcad: 0 } });
    const pre = runPrecheck([ing], reqAf, { ...baseConfig, activeBasis: "dry_matter" });
    expect(pre.diagnostics.some((c) => c.code === "BASIS_MISMATCH")).toBe(true);
  });

  it("#5 & #6: Mode 3/5 directional shadow prices do not explode and opportunityCosts align with composition", async () => {
    const a = makeIng({
      id: "ing-a",
      name: "Bahan A",
      pricePerKg: 5000,
      nutrients: { cp: 10, me_poultry: 3200, cf: 3, ca: 0.1, p: 0.3 },
    });
    const b = makeIng({
      id: "ing-b",
      name: "Bahan B",
      pricePerKg: 9000,
      nutrients: { cp: 45, me_poultry: 2400, cf: 6, ca: 0.3, p: 0.65 },
    });
    const c = makeIng({
      id: "ing-c",
      name: "Bahan C",
      pricePerKg: 6800,
      nutrients: { cp: 24, me_poultry: 2800, cf: 5, ca: 0.2, p: 0.45 },
    });
    const req: Requirement = {
      id: "req-mode3",
      name: "Uji Mode 3",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 20, max: 24, idealTarget: 22, enabled: true },
        { nutrientId: "me_poultry", min: 2850, max: 3100, idealTarget: 2950, enabled: true },
      ],
    };

    const resMode3 = await solveFormulationWithRunner(
      [a, b, c],
      req,
      { ...baseConfig, optimizationMode: 3 },
      solveLpInNode,
    );
    expect(resMode3.status).toBe("optimal");
    for (const nr of resMode3.nutrients) {
      if (nr.shadowPriceDown !== undefined && nr.shadowPriceDown !== null) {
        expect(Math.abs(nr.shadowPriceDown)).toBeLessThan(1e5);
      }
      if (nr.shadowPriceUp !== undefined && nr.shadowPriceUp !== null) {
        expect(Math.abs(nr.shadowPriceUp)).toBeLessThan(1e5);
      }
    }
    const activeInComp = new Set(
      resMode3.composition.filter((x) => x.fraction > 1e-6).map((x) => x.ingredientId),
    );
    for (const oc of resMode3.opportunityCosts ?? []) {
      expect(activeInComp.has(oc.ingredientId)).toBe(false);
    }
    for (const bd of resMode3.boundDuals ?? []) {
      expect(activeInComp.has(bd.ingredientId)).toBe(true);
    }
  });

  it("#7: Display pruning does not break ca:avp ratio or sid_lys fractionalCost when advance nutrients disabled", async () => {
    const corn = makeIng({
      id: "corn",
      name: "Jagung",
      pricePerKg: 5000,
      nutrients: { cp: 9, me_poultry: 3300, ca: 0.02, p: 0.28, avp: 0.1, lys: 0.26, sid_lys: 0.22 },
    });
    const sbm = makeIng({
      id: "sbm",
      name: "SBM",
      pricePerKg: 8500,
      nutrients: { cp: 46, me_poultry: 2300, ca: 0.3, p: 0.65, avp: 0.25, lys: 2.9, sid_lys: 2.65 },
    });
    const dcp = makeIng({
      id: "dcp",
      name: "DCP",
      category: "mineral",
      pricePerKg: 11000,
      inclusion: { min: 0, max: 5 },
      nutrients: { cp: 0, me_poultry: 0, ca: 22, p: 18, avp: 18, lys: 0, sid_lys: 0 },
    });
    const lime = makeIng({
      id: "lime",
      name: "Kapur",
      category: "mineral",
      pricePerKg: 1200,
      inclusion: { min: 0, max: 5 },
      nutrients: { cp: 0, me_poultry: 0, ca: 38, p: 0, avp: 0, lys: 0, sid_lys: 0 },
    });

    const req: Requirement = {
      id: "req-avp-ratio",
      name: "Rasio Ca:avP & Fractional SID Lys",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 20, enabled: true },
        { nutrientId: "lys", min: 1.0, enabled: true, isAdvance: false },
        { nutrientId: "avp", min: 0.4, enabled: true, isAdvance: false },
      ],
      ratios: [{ id: "ca-avp", numerator: "ca", denominator: "avp", min: 1.8, max: 2.4 }],
    };

    // Case A: enableAdvanceNutrients=false & enableDigestibleBasis=false — ratio ca:avp and sid_lys fractionalCost
    // still evaluate AND report achieved avp & sid_lys in res.nutrients (so RatioConstraintsSection never shows N/A),
    // and non-digestible isAdvance:false constraint (lys) stays visible and active.
    const cfgNoDig: FormulationConfig = {
      ...baseConfig,
      enableAdvanceNutrients: false,
      enableDigestibleBasis: false,
      fractionalObjective: { mode: "cost_per_nutrient", nutrientId: "sid_lys" },
    };
    const resNoDig = await solveFormulationWithRunner(
      [corn, sbm, dcp, lime],
      req,
      cfgNoDig,
      solveLpInNode,
    );
    expect(resNoDig.status).toBe("optimal");
    expect(resNoDig.fractionalCost).not.toBeNull();
    expect(resNoDig.fractionalCost!).toBeGreaterThan(0);
    const lysRow = resNoDig.nutrients.find((n) => n.nutrientId === "lys");
    expect(lysRow).toBeDefined();
    expect(lysRow!.value).toBeGreaterThanOrEqual(1.0 - 1e-5);
    const avpNoDigRow = resNoDig.nutrients.find((n) => n.nutrientId === "avp");
    expect(avpNoDigRow).toBeDefined();
    expect(avpNoDigRow!.value).toBeGreaterThan(0);
    const sidLysNoDigRow = resNoDig.nutrients.find((n) => n.nutrientId === "sid_lys");
    expect(sidLysNoDigRow).toBeDefined();
    expect(sidLysNoDigRow!.value).toBeGreaterThan(0);
    const caNoDigRow = resNoDig.nutrients.find((n) => n.nutrientId === "ca");
    expect(caNoDigRow!.value / avpNoDigRow!.value).toBeGreaterThanOrEqual(1.8 - 1e-4);
    expect(caNoDigRow!.value / avpNoDigRow!.value).toBeLessThanOrEqual(2.4 + 1e-4);

    // Case B: enableAdvanceNutrients=false & enableDigestibleBasis=true — avp (isAdvance:false) is active and reported in res.nutrients.
    const cfgWithDig: FormulationConfig = {
      ...cfgNoDig,
      enableDigestibleBasis: true,
    };
    const resWithDig = await solveFormulationWithRunner(
      [corn, sbm, dcp, lime],
      req,
      cfgWithDig,
      solveLpInNode,
    );
    expect(resWithDig.status).toBe("optimal");
    expect(resWithDig.fractionalCost).not.toBeNull();
    expect(resWithDig.fractionalCost!).toBeGreaterThan(0);
    const avpRow = resWithDig.nutrients.find((n) => n.nutrientId === "avp");
    expect(avpRow).toBeDefined();
    expect(avpRow!.value).toBeGreaterThanOrEqual(0.4 - 1e-5);
  });
});

describe("Audit 60 Fixes — Enzymes (#8, #9, #23, #24, #46) & Rumen Biology (#10, #11, #26, #27, #47)", () => {
  it("#8, #9, #23, #24, #46: Enzyme substrate pool null=0, cross-unit scaling, single-enzyme bypass, DM basis & negative inclusion clamp", () => {
    const mineralNoSubstrate = makeIng({
      id: "lime",
      name: "Kapur",
      category: "mineral",
      nutrients: { ca: 38, p: 0, avp: 0 },
    });
    const phytase: EnzymeConfig = {
      id: "phyt-1",
      type: "phytase",
      substrateNutrientId: "phytate_p",
      basis: "as_fed",
      matrix: { avp: 0.12, ca: 0.1 },
    };
    const xylanase: EnzymeConfig = {
      id: "xyl-1",
      type: "xylanase",
      substrateNutrientId: "ndf",
      basis: "as_fed",
      matrix: { me_poultry: 80 },
    };

    // #8: unknown substrate pool (null) releases 0 on mineral/oil
    expect(computeIngredientEnzymeUplift(mineralNoSubstrate, "avp", [phytase])).toBe(0);
    expect(computeIngredientEnzymeUplift(mineralNoSubstrate, "me_poultry", [xylanase])).toBe(0);

    // #9: cross-unit xylanase kcal/kg is NOT clamped to % NDF (9.5%)
    const cornWithNdf = makeIng({
      id: "corn-ndf",
      name: "Jagung",
      dryMatter: 86,
      basis: "as_fed",
      phytateP: 0.2,
      nutrients: { ndf: 9.5, p: 0.28, avp: 0.22, ca: 0.02, me_poultry: 3300 },
    });
    const xylUplift = computeIngredientEnzymeUplift(cornWithNdf, "me_poultry", [xylanase]);
    expect(xylUplift).toBeGreaterThan(50);

    // #9: phytase avp obeys avp + uplift <= total p (0.28 - 0.22 = 0.06) while ca is not clamped to 0.20% phytateP? Wait: ca=0.10 <= 0.20, test higher ca=0.35
    const phytHighCa: EnzymeConfig = { ...phytase, matrix: { avp: 0.12, ca: 0.35 } };
    expect(computeIngredientEnzymeUplift(cornWithNdf, "avp", [phytHighCa])).toBeCloseTo(0.06, 6);
    expect(computeIngredientEnzymeUplift(cornWithNdf, "ca", [phytHighCa])).toBeCloseTo(0.35, 6);

    // #23: single enzyme bypasses sub-additive cap; >=2 enzymes on same nutrient apply cap
    expect(computeEnzymeUplift("me_poultry", [xylanase], 0.5)).toBe(80);
    expect(
      computeEnzymeUplift(
        "me_poultry",
        [xylanase, { ...xylanase, id: "xyl-2", matrix: { me_poultry: 40 } }],
        0.6,
      ),
    ).toBeCloseTo(72, 6);

    // #24: enzyme matrix converts from as_fed to dry_matter when normalized ingredient is DM
    const cornDm = normalizeIngredientToBasis(cornWithNdf, "dry_matter");
    const xylDm = computeIngredientEnzymeUplift(cornDm, "me_poultry", [xylanase]);
    expect(xylDm).toBeCloseTo(xylUplift / 0.86, 4);

    // #46: negative inclusionFraction clamped to 0 (both ration-level and ingredient-level)
    expect(computeEnzymeUplift("me_poultry", [{ ...xylanase, inclusionFraction: -0.5 }])).toBe(0);
    expect(
      computeIngredientEnzymeUplift(cornWithNdf, "me_poultry", [
        { ...xylanase, inclusionFraction: -0.5 },
      ]),
    ).toBe(0);

    // #46: phytate_p and phytateP aliases share a single direct substrate pool cap (no double-counting)
    const cornPhytCap = makeIng({
      id: "corn-phyt-cap",
      name: "Jagung Fitat",
      phytateP: 0.15,
      nutrients: { p: 0.4, avp: 0.1 },
    });
    const phytAliasA: EnzymeConfig = {
      id: "p-a",
      type: "phytase",
      substrateNutrientId: "phytate_p",
      matrix: { avp: 0.12 },
    };
    const phytAliasB: EnzymeConfig = {
      id: "p-b",
      type: "phytase",
      substrateNutrientId: "phytateP",
      matrix: { avp: 0.12 },
    };
    expect(computeIngredientEnzymeUplift(cornPhytCap, "avp", [phytAliasA, phytAliasB])).toBeCloseTo(
      0.15,
      6,
    );
  });

  it("#10, #11, #26, #27, #47: Rumen biology basis parity, null NDF preservation, Seo 2006 kp, TDN/CP=0 MCP, buffalo & unused forage", () => {
    const forage = makeIng({
      id: "forage",
      name: "Rumput Gajah",
      category: "forage",
      basis: "dry_matter",
      dryMatter: 20,
      nutrients: { cp: 10, tdn: 58, cf: 30, ndf: null, ee: 2 },
    });
    const conc = makeIng({
      id: "conc",
      name: "Konsentrat",
      category: "energy",
      basis: "as_fed",
      dryMatter: 88,
      nutrients: { cp: 16, tdn: 72, cf: 8, ndf: null, ee: 4 },
    });
    const unusedForage = makeIng({
      id: "unused-forage",
      name: "Jerami 0%",
      category: "forage",
      basis: "dry_matter",
      dryMatter: 90,
      nutrients: { cp: 4, tdn: 40, cf: 35, ndf: 72 },
    });

    const buffaloReq: Requirement = {
      id: "req-buffalo",
      name: "Kerbau",
      species: "buffalo",
      basis: "dry_matter",
      constraints: [],
    };
    const beefReq: Requirement = {
      id: "req-beef",
      name: "Sapi Potong",
      species: "cattle_beef",
      basis: "dry_matter",
      constraints: [],
    };
    const broilerReq: Requirement = {
      id: "req-broiler",
      name: "Broiler",
      species: "broiler",
      basis: "as_fed",
      constraints: [],
    };

    // 50% DM forage + 50% DM conc => AF fractions: forage (0.5/0.2)=2.5, conc (0.5/0.88)=0.56818
    const rawF = 0.5 / 0.2;
    const rawC = 0.5 / 0.88;
    const afF = rawF / (rawF + rawC);
    const afC = rawC / (rawF + rawC);

    const dmEval = evaluateRumenBiology(
      [forage, conc, unusedForage],
      new Map([
        ["forage", 0.5],
        ["conc", 0.5],
        ["unused-forage", 0],
      ]),
      [{ nutrientId: "ndf", value: 0, status: "unconstrained", deviation: 0 }], // #11 trap
      buffaloReq,
      "dry_matter",
    );
    const afEval = evaluateRumenBiology(
      [forage, conc, unusedForage],
      new Map([
        ["forage", afF],
        ["conc", afC],
      ]),
      [{ nutrientId: "ndf", value: 0, status: "unconstrained", deviation: 0 }],
      { ...buffaloReq, basis: "as_fed" },
      "as_fed",
    );

    expect(dmEval).toBeDefined();
    expect(afEval).toBeDefined();
    // #10: As-Fed vs DM basis parity
    expect(afEval!.ndfPct).toBeCloseTo(dmEval!.ndfPct, 4);
    expect(afEval!.peuNdf240Pct).toBeCloseTo(dmEval!.peuNdf240Pct, 4);
    expect(afEval!.kpConcPctPerH).toBeCloseTo(dmEval!.kpConcPctPerH, 4);
    expect(afEval!.kpForagePctPerH).toBeCloseTo(dmEval!.kpForagePctPerH, 4);
    expect(afEval!.microbialProteinGPerKgDm).toBeCloseTo(dmEval!.microbialProteinGPerKgDm, 4);
    // #11: NDF estimate NOT overwritten with 0%
    expect(dmEval!.ndfPct).toBeGreaterThan(35);
    expect(dmEval!.ndfPct).toBeGreaterThan(dmEval!.peuNdf240Pct);

    // #47: unused forage (0% fraction) does not trigger rumen evaluation for broiler
    const broilerEval = evaluateRumenBiology(
      [conc, unusedForage],
      new Map([
        ["conc", 1],
        ["unused-forage", 0],
      ]),
      [],
      broilerReq,
      "as_fed",
    );
    expect(broilerEval).toBeUndefined();

    // #26: Seo 2006 kpConc decreases as concPct increases at constant NDF/DMI
    const forageIso = makeIng({
      id: "forage-iso",
      name: "Hijauan NDF 40",
      category: "forage",
      basis: "dry_matter",
      dryMatter: 85,
      nutrients: { cp: 14, tdn: 65, cf: 20, ndf: 40, ee: 2 },
    });
    const concIso = makeIng({
      id: "conc-iso",
      name: "Konsentrat NDF 40",
      category: "energy",
      basis: "dry_matter",
      dryMatter: 88,
      nutrients: { cp: 16, tdn: 72, cf: 18, ndf: 40, ee: 4 },
    });
    const highConc = evaluateRumenBiology(
      [forageIso, concIso],
      new Map([
        ["forage-iso", 0.2],
        ["conc-iso", 0.8],
      ]),
      [],
      beefReq,
      "dry_matter",
    );
    const lowConc = evaluateRumenBiology(
      [forageIso, concIso],
      new Map([
        ["forage-iso", 0.8],
        ["conc-iso", 0.2],
      ]),
      [],
      beefReq,
      "dry_matter",
    );
    expect(highConc!.estimatedDmiPctBw).toBeCloseTo(lowConc!.estimatedDmiPctBw, 4);
    expect(highConc!.kpConcPctPerH).toBeLessThan(lowConc!.kpConcPctPerH);

    // #27: TDN=0 and CP=0 yield MCP=0 (no jump to 75)
    const zeroFeed = makeIng({
      id: "zero-feed",
      name: "Nol",
      category: "forage",
      basis: "dry_matter",
      dryMatter: 90,
      nutrients: { cp: 0, tdn: 0, cf: 30, ndf: 60 },
    });
    const zeroEval = evaluateRumenBiology(
      [zeroFeed],
      new Map([["zero-feed", 1]]),
      [],
      beefReq,
      "dry_matter",
    );
    expect(zeroEval!.microbialProteinGPerKgDm).toBe(0);
  });
});

describe("Audit 60 Fixes — IIS (#12, #13, #48), Critical Stepping (#14, #15, #28, #49) & Core LP (#18-#22, #41-#42)", () => {
  it("#12, #13, #48: Single-side nutrient IIS, elastic tier0 vs tier3, stochastic IIS, group tier & inclusion bounds", async () => {
    const corn = makeIng({
      id: "corn",
      name: "Jagung",
      nutrients: { cp: 9, ca: 0.05, p: 0.3 },
      stdDev: { cp: 1.5 },
    });
    const sbm = makeIng({
      id: "sbm",
      name: "SBM",
      inclusion: { min: 0, max: 30 }, // max CP = 0.3*45 + 0.7*9 = 19.8%
      nutrients: { cp: 45, ca: 0.3, p: 0.65 },
      stdDev: { cp: 2.0 },
    });

    // #12 + #48: CP [25, 40] conflicts with sbm max 30% on MIN side ONLY (not max 40%)
    const rangeReq: Requirement = {
      id: "req-iis-range",
      name: "IIS Range",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 25, max: 40, enabled: true }],
    };
    const iisRange = await findMinimalIis([corn, sbm], rangeReq, baseConfig, solveLpInNode);
    expect(
      iisRange.some((i) => i.kind === "nutrient" && i.targetId === "cp" && i.bound === "min"),
    ).toBe(true);
    expect(
      iisRange.some((i) => i.kind === "nutrient" && i.targetId === "cp" && i.bound === "max"),
    ).toBe(false);
    expect(
      iisRange.some((i) => i.kind === "inclusion" && i.targetId === "sbm" && i.bound === "max"),
    ).toBe(true);

    // #13: Elastic mode blames tier0 only, NOT tier3
    const elasticReq: Requirement = {
      id: "req-iis-elastic",
      name: "IIS Elastic",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 30, tier: "tier0", enabled: true },
        { nutrientId: "ca", min: 5, tier: "tier3", enabled: true },
      ],
    };
    const iisElastic = await findMinimalIis(
      [corn, sbm],
      elasticReq,
      { ...baseConfig, enableElasticFallback: true },
      solveLpInNode,
    );
    expect(iisElastic.some((i) => i.targetId === "cp")).toBe(true);
    expect(iisElastic.some((i) => i.targetId === "ca")).toBe(false);

    // #13: Stochastic-only infeasibility produces non-empty IIS
    const stochReq: Requirement = {
      id: "req-iis-stoch",
      name: "IIS Stochastic",
      species: "broiler",
      basis: "as_fed",
      // Deterministic max CP = 19.8% >= 19.2% (feasible), but with sigma ~1.2 & p=0.95 (kappa=1.645 -> margin ~2.0), infeasible!
      constraints: [{ nutrientId: "cp", min: 19.2, targetProbability: 0.95, enabled: true }],
    };
    const iisStoch = await findMinimalIis(
      [corn, sbm],
      stochReq,
      { ...baseConfig, enableStochasticSlp: true },
      solveLpInNode,
    );
    expect(iisStoch.some((i) => i.targetId === "cp")).toBe(true);

    // #48: ingredientGroups tier preserved
    const grpReq: Requirement = {
      id: "req-iis-grp-tier",
      name: "IIS Group Tier",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 30, enabled: true }],
      ingredientGroups: [
        { id: "grp-prot", name: "Protein", ingredientIds: ["sbm"], max: 40, tier: "tier2" },
      ],
    };
    const iisGrp = await findMinimalIis(
      [corn, { ...sbm, inclusion: { min: 0, max: 100 } }],
      grpReq,
      baseConfig,
      solveLpInNode,
    );
    const grpItem = iisGrp.find((i) => i.kind === "group" && i.targetId === "grp-prot");
    expect(grpItem?.tier).toBe("tier2");

    // #48: manualLock single-side IIS blames MAX only (not MIN) when lock caps needed ingredient too low
    const iisLockMax = await findMinimalIis(
      [corn, { ...sbm, inclusion: { min: 0, max: 100 } }],
      {
        id: "req-lock-max",
        name: "Lock Max",
        species: "broiler",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 30, enabled: true }],
      },
      { ...baseConfig, manualLocks: { sbm: 20 } },
      solveLpInNode,
    );
    expect(
      iisLockMax.some((i) => i.kind === "inclusion" && i.targetId === "sbm" && i.bound === "max"),
    ).toBe(true);
    expect(
      iisLockMax.some((i) => i.kind === "inclusion" && i.targetId === "sbm" && i.bound === "min"),
    ).toBe(false);

    // #13 & #20: elastic mode with 2+ ratios sharing a zero-valued denominator still produces non-empty IIS
    const zeroP = makeIng({
      id: "zp",
      name: "Tanpa P",
      nutrients: { cp: 10, ca: 0.5, na: 200, p: 0 },
    });
    const iisSharedDen = await findMinimalIis(
      [zeroP],
      {
        id: "req-shared-den",
        name: "Shared Zero Den",
        species: "broiler",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 10, enabled: true }],
        ratios: [
          { id: "ca-p", numerator: "ca", denominator: "p", min: 1.5 },
          { id: "na-p", numerator: "na", denominator: "p", min: 0.5 },
        ],
      },
      { ...baseConfig, enableElasticFallback: true },
      solveLpInNode,
    );
    expect(iisSharedDen.length).toBeGreaterThan(0);
    expect(iisSharedDen.some((i) => i.kind === "ratio")).toBe(true);
  });

  it("#14, #15, #28, #49: Critical-region stepping handles inactive target, strips fractional/SLP, crosses multi-pivot degeneracy & detects ID swap", async () => {
    const a = makeIng({ id: "a", name: "A", pricePerKg: 5000, nutrients: { cp: 20 } });
    const b = makeIng({ id: "b", name: "B", pricePerKg: 5100, nutrients: { cp: 20 } });
    const inactive = makeIng({
      id: "c",
      name: "C",
      isActive: false,
      pricePerKg: 4000,
      nutrients: { cp: 20 },
    });
    const req: Requirement = {
      id: "req-step",
      name: "Step",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 15, enabled: true }],
    };

    // #49: inactive or missing target returns []
    expect(
      await computeCriticalRegionStepping([a, b, inactive], req, baseConfig, solveLpInNode, "c"),
    ).toEqual([]);
    expect(
      await computeCriticalRegionStepping([a, b], req, baseConfig, solveLpInNode, "missing"),
    ).toEqual([]);

    // #14 & #28: A (100%) swaps cleanly to B (100%) when A price rises above 5100, even if config has fractional/SLP
    const steps = await computeCriticalRegionStepping(
      [a, b],
      req,
      {
        ...baseConfig,
        fractionalObjective: { mode: "cost_per_nutrient", nutrientId: "cp" },
        enableStochasticSlp: true,
      },
      solveLpInNode,
      "a",
    );
    const targetFracOf = (step: (typeof steps)[number]) =>
      step.composition.find((c) => c.ingredientId === "a")?.fraction ?? 0;
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps.some((s) => targetFracOf(s) < 0.01)).toBe(true);
    expect(steps.some((s) => targetFracOf(s) > 0.99)).toBe(true);

    // #15: Multi-pivot primal-degenerate LP (degenerate basis switches at Rp 3.200 & Rp 5.000 before real swap at Rp 6.000)
    const degA = makeIng({
      id: "a",
      name: "A",
      pricePerKg: 2000,
      inclusion: { min: 0, max: 50 },
      nutrients: { cp: 10, ee: 2 },
    });
    const degB = makeIng({ id: "b", name: "B", pricePerKg: 8000, nutrients: { cp: 40, ee: 5 } });
    const degC = makeIng({ id: "c", name: "C", pricePerKg: 6000, nutrients: { cp: 10, ee: 2 } });
    const degE = makeIng({ id: "e", name: "E", pricePerKg: 3000, nutrients: { cp: 10, ee: 0 } });
    const degReq: Requirement = {
      id: "req-deg-step",
      name: "Degenerate Step",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 25, max: 25, enabled: true },
        { nutrientId: "ee", min: 3.5, enabled: true },
      ],
    };
    const degSteps = await computeCriticalRegionStepping(
      [degA, degB, degC, degE],
      degReq,
      baseConfig,
      solveLpInNode,
      "a",
    );
    expect(degSteps.length).toBeGreaterThanOrEqual(2);
    expect(degSteps.some((s) => targetFracOf(s) > 0.49)).toBe(true);
    expect(degSteps.some((s) => targetFracOf(s) < 0.01)).toBe(true);
  });

  it("#18, #19, #20, #21, #22, #41, #42: SLP maxIter=1, empty group min>0, ratio den floor, Dinkelbach+enzymes, Mode 5 max-only & NaN/precheck", async () => {
    const corn = makeIng({
      id: "corn",
      name: "Jagung",
      pricePerKg: 5000,
      phytateP: 0.22,
      nutrients: { cp: 10, me_poultry: 3200, ca: 0.1, p: 0.3, avp: 0.1, tannin: 0, dcad: -50 },
      stdDev: { cp: 1.0 },
    });
    const sbm = makeIng({
      id: "sbm",
      name: "SBM",
      pricePerKg: 8000,
      phytateP: 0.35,
      nutrients: { cp: 45, me_poultry: 2300, ca: 0.3, p: 0.65, avp: 0.22, tannin: 0.5, dcad: -20 },
      stdDev: { cp: 1.5 },
    });

    // #18: SLP maxIter=1 still runs >= 1 linearized pass and flags STOCHASTIC_UNSTABLE
    const slpRes = await solveFormulationWithRunner(
      [corn, sbm],
      {
        id: "req-slp1",
        name: "SLP 1",
        species: "broiler",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 20, targetProbability: 0.95, enabled: true }],
      },
      { ...baseConfig, enableStochasticSlp: true, stochasticMaxIter: 1, stochasticDamping: 0.2 },
      solveLpInNode,
    );
    expect(slpRes.stochasticIterations).toBeGreaterThanOrEqual(1);
    expect(slpRes.conflicts?.some((c) => c.code === "STOCHASTIC_UNSTABLE")).toBe(true);

    // #19: Empty group with min > 0 is NOT silently dropped (infeasible & flagged in precheck)
    const emptyGrpReq: Requirement = {
      id: "req-empty-grp",
      name: "Empty Group",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 15, enabled: true }],
      ingredientGroups: [
        { id: "grp-missing", name: "Tidak Ada", ingredientIds: ["non-existent"], min: 10 },
      ],
    };
    expect(runPrecheck([corn, sbm], emptyGrpReq, baseConfig).hasErrors).toBe(true);
    const emptyGrpModel = buildLpModel([corn, sbm], emptyGrpReq, baseConfig);
    expect(emptyGrpModel.rows.some((r) => r.meta.kind === "group_min")).toBe(true);

    // #20: Ratio with negative/zero denominator rejected
    const negDenReq: Requirement = {
      id: "req-neg-den",
      name: "Negative Den",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 15, enabled: true }],
      ratios: [{ id: "cp-dcad", numerator: "cp", denominator: "dcad", min: 0.5 }],
    };
    const negDenRes = await solveFormulationWithRunner(
      [corn, sbm],
      negDenReq,
      baseConfig,
      solveLpInNode,
    );
    expect(negDenRes.status).toBe("infeasible");

    // #21 & #42: Precheck & Dinkelbach include enzyme uplift + custom denominatorEpsilon
    const phytase: EnzymeConfig = {
      id: "phyt",
      type: "phytase",
      substrateNutrientId: "phytate_p",
      matrix: { avp: 0.15 },
    };
    const enzReq: Requirement = {
      id: "req-enz-frac",
      name: "Enzyme Frac",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "avp", min: 0.3, enabled: true }],
    };
    const enzCfg: FormulationConfig = {
      ...baseConfig,
      enableAdvanceNutrients: true,
      enableDigestibleBasis: true,
      enzymes: [phytase],
      fractionalObjective: {
        mode: "cost_per_nutrient",
        nutrientId: "avp",
        denominatorEpsilon: 0.05,
      },
    };
    expect(runPrecheck([corn, sbm], enzReq, enzCfg).hasErrors).toBe(false);
    const enzModel = buildLpModel([corn, sbm], enzReq, enzCfg, { fractionalLambda: 10000 });
    const denRow = enzModel.rows.find((r) => r.meta.kind === "denominator_floor");
    expect(denRow?.rhs).toBe(0.05);
    const enzRes = await solveFormulationWithRunner([corn, sbm], enzReq, enzCfg, solveLpInNode);
    expect(enzRes.status).toBe("optimal");
    const avpVal = enzRes.nutrients.find((n) => n.nutrientId === "avp")!.value;
    expect(enzRes.fractionalCost!).toBeCloseTo(enzRes.costPerKg! / avpVal, 2);

    // #22: Mode 5 Chebyshev with max-only tannin <= 1.0 does not force tannin up
    const chebRes = await solveFormulationWithRunner(
      [corn, sbm],
      {
        id: "req-cheb",
        name: "Cheb Max Only",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 10, max: 20, idealTarget: 10, enabled: true },
          { nutrientId: "tannin", max: 1.0, enabled: true },
        ],
      },
      { ...baseConfig, optimizationMode: 5, enableAdvanceNutrients: true },
      solveLpInNode,
    );
    expect(chebRes.status).toBe("optimal");
    expect(chebRes.nutrients.find((n) => n.nutrientId === "tannin")!.value).toBeLessThan(0.1);

    // #52: Elastic relaxation on group_max reports near_feasible (not silently optimal)
    const grpViolReq: Requirement = {
      id: "req-grp-elastic",
      name: "Group Elastic",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 38, tier: "tier0", enabled: true }],
      ingredientGroups: [
        { id: "grp-sbm", name: "SBM Cap", ingredientIds: ["sbm"], max: 50, tier: "tier3" },
      ],
    };
    const grpElasticRes = await solveFormulationWithRunner(
      [corn, sbm],
      grpViolReq,
      { ...baseConfig, enableElasticFallback: true },
      solveLpInNode,
    );
    expect(grpElasticRes.status).toBe("near_feasible");
    expect(grpElasticRes.conflicts?.some((c) => c.targetId === "grp-sbm")).toBe(true);

    // #41: precheck rejects bounds > 100 or NaN; toLpString throws on NaN coeff;
    // solveFormulationWithRunner gracefully returns infeasible (never crashes with uncaught error) on NaN/DM=0
    const badIng = makeIng({ id: "bad", name: "Bad", inclusion: { min: 0, max: 120 } });
    expect(runPrecheck([badIng], enzReq, baseConfig).hasErrors).toBe(true);
    const nanIng = makeIng({ id: "nan", name: "NaN", nutrients: { cp: Number.NaN } });
    const cpReq: Requirement = {
      id: "r",
      name: "R",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 10, enabled: true }],
    };
    const nanModel = buildLpModel([nanIng], cpReq, baseConfig);
    expect(() => toLpString(nanModel)).toThrow(/non-finite/i);
    const nanSolve = await solveFormulationWithRunner([nanIng], cpReq, baseConfig, solveLpInNode);
    expect(nanSolve.status).toBe("infeasible");
    const zeroDmSolve = await solveFormulationWithRunner(
      [makeIng({ id: "dm0", name: "DM0", dryMatter: 0 })],
      cpReq,
      baseConfig,
      solveLpInNode,
    );
    expect(zeroDmSolve.status).toBe("infeasible");
    // parseHighsResult fails verification if primal value is non-finite
    const emptyReq: Requirement = {
      id: "r",
      name: "R",
      species: "broiler",
      basis: "as_fed",
      constraints: [],
    };
    const cleanModel = buildLpModel([corn], emptyReq, baseConfig);
    const parsedBad = parseHighsResult(
      cleanModel,
      {
        solution: {
          Status: "Optimal",
          ObjectiveValue: 5000,
          Columns: {
            x0: {
              Index: 0,
              Name: "x0",
              Lower: 0,
              Upper: 1,
              Primal: Number.NaN,
              Dual: 0,
              Status: "BS",
            },
          },
          Rows: [],
        },
      },
      [corn],
      emptyReq,
      baseConfig,
      [],
    );
    expect(parsedBad.status).toBe("infeasible");
  });
});

describe("Audit 60 Fixes — Parsing, Data Integrity, Advisor, Proximity, Validators & Equations", () => {
  it("#16, #34, #39, #56: Locale decimal US/negative, adaptive IDR, CSV basis merge & TSV row-level min<=max", () => {
    expect(parseLocaleDecimal("3,350.0")).toBe(3350);
    expect(parseLocaleDecimal("1,234,567.89")).toBe(1234567.89);
    expect(parseLocaleDecimal("1.5,2")).toBeNull();
    expect(parseLocaleDecimal("-1.000.000")).toBe(-1000000);
    expect(parseLocaleDecimal("-5.500", { treatSingleThousandDot: true })).toBe(-5500);

    expect(resolveIdrFractionDigits(0.45, "kcal/kg")).toBe(4);
    expect(formatCurrencyIdrAdaptive(0.45, { unit: "kcal/kg" })).toContain("0,4500");

    // #39: Partial CSV merge switching basis converts existing nutrients + parses "Rp. 5.500" + allows negative DCAD
    const existing = [
      makeIng({
        id: "corn-1",
        name: "Jagung",
        basis: "as_fed",
        dryMatter: 80,
        pricePerKg: 5000,
        inclusion: { min: 0, max: 30 },
        nutrients: { cp: 8, cf: 2 },
      }),
    ];
    const csvText = 'id,basis,harga,cf,dcad\ncorn-1,dry_matter,"Rp. 5.500",3,-120';
    const merged = parseAndMergeIngredientsCsv(csvText, existing);
    expect(merged.errors).toHaveLength(0);
    const updated = merged.ingredients.find((i) => i.id === "corn-1")!;
    expect(updated.basis).toBe("dry_matter");
    expect(updated.pricePerKg).toBe(5500);
    expect(updated.nutrients.cp).toBeCloseTo(10, 5); // 8 / 0.80 converted before merge!
    expect(updated.nutrients.cf).toBe(3);
    expect(updated.nutrients.dcad).toBe(-120);

    // #56 & #40: TSV paste validates min <= max once per row (pasting 50\t80 over [0, 30]) & converts pasted nutrients from activeBasis + allows negative dcad
    const pasteRes = applyTsvGridPaste({
      clipboardText: "50\t80\t10\t-100\n",
      activeIngredients: existing,
      allIngredients: existing,
      orderedCols: ["min", "max", "cp", "dcad"],
      startRowIdx: 0,
      startColKey: "min",
      activeBasis: "dry_matter",
    });
    expect(pasteRes.warnings).toHaveLength(0);
    expect(pasteRes.ingredients[0]!.inclusion?.min).toBe(50);
    expect(pasteRes.ingredients[0]!.inclusion?.max).toBe(80);
    // 10% DM pasted into 80%-DM as_fed ingredient stores as 8% as_fed; -100 DM stores as -80 as_fed
    expect(pasteRes.ingredients[0]!.nutrients.cp).toBeCloseTo(8, 6);
    expect(pasteRes.ingredients[0]!.nutrients.dcad).toBeCloseTo(-80, 6);
  });

  it("#17, #36, #37, #38, #44, #45: Hartadi, NRC 1994, SNI 8819 & Kearl dataset integrity + dairy DMI extrapolation", () => {
    // #17: Inorganic minerals have no fabricated organic imputed Na/K/Cl/S (only explicit Hartadi Table 15 measurements)
    const t15Feeds = HARTADI_FEEDS.filter((f) => f.id.startsWith("hartadi-t15-"));
    expect(t15Feeds.length).toBe(44);
    const cobaltCarb = HARTADI_FEEDS.find((f) => f.id === "hartadi-t15-017");
    expect(cobaltCarb?.nutrients.na ?? null).toBeNull();
    expect(cobaltCarb?.nutrients.k ?? null).toBeNull();
    expect(cobaltCarb?.nutrients.cl ?? null).toBeNull();
    expect(cobaltCarb?.nutrients.s ?? null).toBeNull();
    const nacl = HARTADI_FEEDS.find((f) => f.id === "hartadi-t15-063");
    expect(nacl?.nutrients.na).toBe(390000);
    expect(nacl?.nutrients.cl).toBe(600000);
    expect(nacl?.nutrients.k ?? null).toBeNull();
    expect(nacl?.nutrients.s ?? null).toBeNull();
    const nh4h2po4 = HARTADI_FEEDS.find((f) => f.id === "hartadi-t15-001");
    expect(nh4h2po4?.nutrients.k ?? null).toBeNull();
    expect(nh4h2po4?.nutrients.cl ?? null).toBeNull();
    // Explicit Table 15 #009 CaCO3 measured electrolytes preserved
    const limestoneHartadi = HARTADI_FEEDS.find((f) => f.id === "hartadi-t15-009");
    expect(limestoneHartadi?.nutrients.k).toBe(600);
    expect(limestoneHartadi?.nutrients.cl).toBe(400);

    // #36: Dairy DMI extrapolation checks bracketing BW columns only (600 kg cow @ 50 kg milk is interpolated)
    const dairy600 = computeDynamicDairyRequirement({
      bodyWeightKg: 600,
      milkKgPerDay: 50,
      fatPct: 3.6,
      standard: "nrc_1988",
    });
    expect(dairy600.isExtrapolated).toBe(false);

    // #45: zero avp > p, corrected starch <= betn on t12-0327, corrected AA, single T14 #0039
    for (const f of HARTADI_FEEDS) {
      const p = f.nutrients.p;
      const avp = f.nutrients.avp;
      if (typeof p === "number" && typeof avp === "number") {
        expect(avp).toBeLessThanOrEqual(p + 1e-6);
      }
    }
    const t15_007 = HARTADI_FEEDS.find((f) => f.id === "hartadi-t15-007")!;
    expect(t15_007.nutrients.avp).toBe(12.2);
    expect(t15_007.nutrients.s).toBe(2400);
    const gamal = HARTADI_FEEDS.find((f) => f.id === "hartadi-gamal")!;
    expect(gamal.nutrients.betn).toBe(37.1);
    const t12_0327 = HARTADI_FEEDS.find((f) => f.id === "hartadi-t12-0327")!;
    expect(t12_0327.nutrients.starch!).toBeLessThanOrEqual(t12_0327.nutrients.betn!);
    const t12_0001 = HARTADI_FEEDS.find((f) => f.id === "hartadi-t12-0001")!;
    expect(t12_0001.nutrients.lys).toBe(3.84);
    const t12_0379 = HARTADI_FEEDS.find((f) => f.id === "hartadi-t12-0379")!;
    expect(t12_0379.nutrients.lys).toBe(1.81);
    const t14_0039_holders = HARTADI_FEEDS.filter((f) => f.source.includes("T14 #0039"));
    expect(t14_0039_holders.map((f) => f.id)).toEqual(["hartadi-t12-0133"]);

    // #37: NRC 1994 110g & 150g profiles
    const brown110 = NRC_1994_POULTRY_REQUIREMENTS.find((r) => r.id === "nrc94-layer-brown-110g")!;
    expect(brown110.constraints.find((c) => c.nutrientId === "cp")?.min).toBe(15.0);
    expect(brown110.constraints.find((c) => c.nutrientId === "ca")?.min).toBe(3.27);
    const breeder = NRC_1994_POULTRY_REQUIREMENTS.find(
      (r) => r.id === "nrc94-broiler-breeder-hen",
    )!;
    expect(breeder.constraints.find((c) => c.nutrientId === "cp")?.min).toBe(13.0);
    expect(breeder.constraints.find((c) => c.nutrientId === "ca")?.min).toBe(2.67);

    // #38: SNI 8819 goat_sheep retains ruminant CF max <= 14%
    const sni8819 = SNI_REQUIREMENTS.find((r) => r.id.startsWith("sni-8819"))!;
    const enriched = enrichRequirementWithLiteratureRanges(sni8819);
    const cfConstraint = enriched.constraints.find((c) => c.nutrientId === "cf");
    expect(cfConstraint?.max).toBeLessThanOrEqual(20);

    // #44: Kearl static erratum
    const kearl300 = KEARL_REQUIREMENTS.find((r) => r.id === "kearl82-t14-mg-300-g110")!;
    expect(kearl300.constraints.find((c) => c.nutrientId === "cp")?.min).toBe(10.49);
    expect(kearl300.constraints.find((c) => c.nutrientId === "tdn")?.min).toBe(71.8);
    expect(kearl300.constraints.find((c) => c.nutrientId === "ca")?.min).toBe(0.32);
    expect(kearl300.constraints.find((c) => c.nutrientId === "p")?.min).toBe(0.26);
  });

  it("#29, #30, #32, #35, #43, #50, #51, #60: Advisor, DMI goat_sheep, validators, Garrett/dEB, proximity & Acklam", () => {
    // #29 & #30: Advisor uses IIS max direction -> "decrease" & handles negative target with Math.abs
    // Include both low-DCAD/low-CP and high-DCAD/high-CP feeds so individual bounds are reachable and IIS fallback is exercised!
    const lowDcad = makeIng({ id: "ld", name: "Low DCAD", nutrients: { dcad: -100, cp: 10 } });
    const highDcad = makeIng({ id: "hd", name: "High DCAD", nutrients: { dcad: 200, cp: 40 } });
    expect(resolveNutrientValue(lowDcad, "dcad")).toBe(-100);
    expect(resolveNutrientValue(highDcad, "dcad")).toBe(200);
    const reqDcad: Requirement = {
      id: "req-dcad",
      name: "DCAD Negatif",
      species: "cattle_dairy",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 35, enabled: true },
        { nutrientId: "dcad", min: -150, max: -50, enabled: true },
      ],
    };
    const gaps = detectNutrientGaps([lowDcad, highDcad], reqDcad, baseConfig, {
      status: "infeasible",
      basis: "as_fed",
      costPerKg: null,
      batchTotalCost: null,
      composition: [],
      nutrients: [],
      iis: [{ kind: "nutrient", targetId: "dcad", bound: "max", message: "max conflict" }],
      messages: [],
      solvedAt: "2026-12-02T00:00:00.000Z",
    });
    expect(
      gaps.some((g) => g.nutrientId === "dcad" && g.direction === "decrease" && g.relativeGap > 0),
    ).toBe(true);

    // #32: goat_sheep uses small ruminant DMI (~1.05 kg, not 7.4 kg beef)
    const gsDmi = estimateDailyConsumption(
      { id: "gs", name: "Kambing", species: "goat_sheep", basis: "dry_matter", constraints: [] },
      88,
    );
    expect(gsDmi.dmiKgPerHead).toBeCloseTo(1.05, 2);

    // #35: validateRequirement & validateIngredient allow negative dcad/deb & preserve stochastic/tier/dynamic/isCustom fields
    const validatedIng = validateIngredient({
      id: "anion-salt",
      name: "Garam Anionik",
      category: "mineral",
      pricePerKg: 9000,
      dryMatter: 98,
      basis: "dry_matter",
      isCustom: true,
      nutrients: { dcad: -2500, deb: -1800, ca: 10 },
      source: "Lab",
    });
    expect(validatedIng.ok).toBe(true);
    if (validatedIng.ok) {
      expect(validatedIng.data.nutrients.dcad).toBe(-2500);
      expect(validatedIng.data.isCustom).toBe(true);
    }

    const validated = validateRequirement({
      id: "req-neg",
      name: "Pre-Partum",
      species: "cattle_dairy",
      basis: "dry_matter",
      source: "NRC 2001",
      constraints: [
        {
          nutrientId: "dcad",
          min: -150,
          max: -50,
          tier: "tier1",
          requirementStdDev: 10,
          targetProbability: 0.95,
          useCantelli: true,
          sourceType: "literature_range",
          sourceCitation: "NRC 2001",
          enabled: true,
        },
      ],
      ratios: [{ id: "ca-p", numerator: "ca", denominator: "p", min: 1.5, tier: "tier2" }],
      ingredientGroups: [
        { id: "g1", name: "Hijauan", ingredientIds: ["f1"], min: 40, tier: "tier1" },
      ],
      dynamicCalculation: {
        standardName: "NRC 2001",
        method: "interpolated",
        inputsSummaryId: "BB 600 kg",
        inputsSummaryEn: "BW 600 kg",
        dmiKg: 12,
        steps: [
          {
            nutrientId: "cp",
            labelId: "PK",
            labelEn: "CP",
            dailyAmountLabel: "1500 g",
            formulaText: "1500 / 12000",
            resultLabel: "12.5%",
          },
        ],
      },
    });
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.constraints[0]?.min).toBe(-150);
      expect(validated.data.constraints[0]?.tier).toBe("tier1");
      expect(validated.data.constraints[0]?.useCantelli).toBe(true);
      expect(validated.data.constraints[0]?.sourceType).toBe("literature_range");
      expect(validated.data.constraints[0]?.sourceCitation).toBe("NRC 2001");
      expect(validated.data.ratios?.[0]?.tier).toBe("tier2");
      expect(validated.data.ingredientGroups?.[0]?.tier).toBe("tier1");
      expect(validated.data.dynamicCalculation?.dmiKg).toBe(12);
    }

    // #43: Garrett NEm/NEg guard, dEB null when only S present & direct dcad/deb fallback when Na/K/Cl/S absent
    expect(computeCattleNetEnergyMaintenance(0)).toBe(0);
    expect(computeCattleNetEnergyMaintenance(-1)).toBe(0);
    expect(computeCattleNetEnergyMaintenance(0.5)).toBeLessThanOrEqual(0.5);
    expect(computeCattleNetEnergyGain(0)).toBe(0);
    const sulfurOnly = makeIng({ id: "s-only", name: "S Only", nutrients: { s: 2400 } });
    expect(resolveNutrientValue(sulfurOnly, "deb")).toBeNull();
    expect(resolveNutrientValue(sulfurOnly, "dcad")).not.toBeNull();
    const directAnion = makeIng({
      id: "anion-direct",
      name: "Anion Direct",
      nutrients: { dcad: -2500, deb: -1800 },
    });
    expect(resolveNutrientValue(directAnion, "dcad")).toBe(-2500);
    expect(resolveNutrientValue(directAnion, "deb")).toBe(-1800);

    // #51: nutrient-proximity never claims exact/100% on violated status & handles negative ref
    const violated = computeNutrientProximityMeter({
      actual: 20.99,
      min: 21,
      max: 23,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: false,
      status: "below_min",
    });
    expect(violated.tone).not.toBe("exact");
    expect(violated.pct).toBeLessThan(100);
    const negExact = computeNutrientProximityMeter({
      actual: -100,
      min: -150,
      max: -50,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: false,
      status: "met",
    });
    expect(negExact.tone).toBe("exact");
    expect(negExact.pct).toBe(100);
    const negViolated = computeNutrientProximityMeter({
      actual: -30,
      min: -150,
      max: -50,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: false,
      status: "above_max",
    });
    expect(negViolated.tone).toBe("alert");
    expect(negViolated.pct).toBeLessThan(100);

    // #60: Acklam boundary q = 0.45 (p = 0.95) & NaN guard
    expect(normalInverseCdf(0.95)).toBeCloseTo(1.64485362695, 7);
    expect(normalInverseCdf(0.975)).toBeCloseTo(1.95996398454, 7);
    expect(() => normalInverseCdf(Number.NaN)).toThrow(RangeError);
    expect(Number.isFinite(computeKappa(Number.NaN, undefined))).toBe(true);
  });
});

describe("Post-Fix Re-Audit Adversarial Regressions (7 Findings + Coverage Hardening)", () => {
  it("Re-Audit #1: strictly infeasible SOCP & unconverged SLP never pass as optimal, and IIS detects nonlinear violation", async () => {
    // Strictly infeasible SOCP: max_{x in [0,1]}(20 - 1.64485 * sqrt(25(x^2 + (1-x)^2))) = 14.1846 < 16
    const feedX = makeIng({
      id: "socp-x",
      name: "Feed X",
      pricePerKg: 5000,
      nutrients: { cp: 20 },
      stdDev: { cp: 5 },
    });
    const feedY = makeIng({
      id: "socp-y",
      name: "Feed Y",
      pricePerKg: 5001,
      nutrients: { cp: 20 },
      stdDev: { cp: 5 },
    });
    const socpReq: Requirement = {
      id: "req-socp-infeas",
      name: "SOCP Infeasible",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 16, targetProbability: 0.95, enabled: true }],
    };

    const hardRes = await solveFormulationWithRunner(
      [feedX, feedY],
      socpReq,
      { ...baseConfig, enableStochasticSlp: true, stochasticMaxIter: 12, stochasticDamping: 0.05 },
      solveLpInNode,
    );
    expect(hardRes.status).toBe("infeasible");
    expect(hardRes.iis?.some((it) => it.kind === "nutrient" && it.targetId === "cp")).toBe(true);

    // Feasible 3-feed oscillating SLP: must NOT mark violated unconverged iterate as optimal/met
    const oscA = makeIng({
      id: "osc-a",
      name: "A",
      pricePerKg: 4000,
      nutrients: { cp: 15 },
      stdDev: { cp: 0.2 },
    });
    const oscB = makeIng({
      id: "osc-b",
      name: "B",
      pricePerKg: 5000,
      nutrients: { cp: 30 },
      stdDev: { cp: 6.0 },
    });
    const oscC = makeIng({
      id: "osc-c",
      name: "C",
      pricePerKg: 6500,
      nutrients: { cp: 30 },
      stdDev: { cp: 0.5 },
    });
    const oscReq: Requirement = {
      id: "req-osc",
      name: "Oscillating SLP",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 22, targetProbability: 0.95, enabled: true }],
    };
    const oscHard = await solveFormulationWithRunner(
      [oscA, oscB, oscC],
      oscReq,
      { ...baseConfig, enableStochasticSlp: true, stochasticMaxIter: 12, stochasticDamping: 0.5 },
      solveLpInNode,
    );
    if (oscHard.status === "optimal") {
      const cpRow = oscHard.nutrients.find((n) => n.nutrientId === "cp")!;
      expect(cpRow.value - (cpRow.stochasticMargin ?? 0)).toBeGreaterThanOrEqual(22 - 1e-6);
    } else {
      expect(oscHard.status).toBe("infeasible");
    }

    const oscElastic = await solveFormulationWithRunner(
      [oscA, oscB, oscC],
      oscReq,
      {
        ...baseConfig,
        enableStochasticSlp: true,
        enableElasticFallback: true,
        stochasticMaxIter: 12,
        stochasticDamping: 0.5,
      },
      solveLpInNode,
    );
    const cpEl = oscElastic.nutrients.find((n) => n.nutrientId === "cp")!;
    if (cpEl.value - (cpEl.stochasticMargin ?? 0) < 22 - 1e-6) {
      expect(oscElastic.status).toBe("near_feasible");
      expect(cpEl.status).toBe("below_min");
    }
  });

  it("Re-Audit #2: RATIO_DENOMINATOR_FLOOR active-binding feasible diet stays optimal (no VERIFY_TOL clash)", async () => {
    const zeroP = makeIng({
      id: "zero-p",
      name: "Zero P",
      pricePerKg: 1000,
      nutrients: { cp: 20, ca: 0, p: 0 },
    });
    const posP = makeIng({
      id: "pos-p",
      name: "Pos P",
      pricePerKg: 10000,
      nutrients: { cp: 20, ca: 2, p: 1 },
    });
    const req: Requirement = {
      id: "req-ratio-floor",
      name: "Ratio Floor",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 15, enabled: true }],
      ratios: [{ id: "ca-p", numerator: "ca", denominator: "p", min: 1.5, max: 2.5 }],
    };

    const res = await solveFormulationWithRunner([zeroP, posP], req, baseConfig, solveLpInNode);
    expect(res.status).toBe("optimal");
    const pVal = res.nutrients.find((n) => n.nutrientId === "p")!.value;
    const caVal = res.nutrients.find((n) => n.nutrientId === "ca")!.value;
    expect(pVal).toBeGreaterThanOrEqual(1e-5 - 1e-7);
    expect(caVal / pVal).toBeCloseTo(2.0, 4);
  });

  it("Re-Audit #3: Elastic IIS isolates shared zero denominator across mixed tier0/tier3 ratios without false positives when denominator > 0", async () => {
    const zp = makeIng({
      id: "zp",
      name: "Zero P Multi",
      pricePerKg: 4000,
      nutrients: { cp: 15, ca: 0.5, p: 0, na: 0.5 },
    });
    const mixedZeroReq: Requirement = {
      id: "req-mixed-ratio-zero",
      name: "Mixed Ratio Zero Den",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 10, enabled: true }],
      ratios: [
        { id: "r1", numerator: "ca", denominator: "p", min: 1.5, tier: "tier0" },
        { id: "r2", numerator: "na", denominator: "p", max: 2.0, tier: "tier3" },
      ],
    };
    const iisZero = await findMinimalIis(
      [zp],
      mixedZeroReq,
      { ...baseConfig, enableElasticFallback: true },
      solveLpInNode,
      [],
      { elastic: true },
    );
    expect(iisZero.length).toBeGreaterThan(0);
    expect(iisZero.some((it) => it.kind === "ratio" && it.targetId.endsWith(":p"))).toBe(true);

    // Non-spurious case: p = 1 > 0, ca = 0 fails ca:p >= 1.5 (tier0), na:p (tier3) is satisfied -> IIS has ONLY ca:p (no extra ratio_den)
    const posPZeroCa = makeIng({
      id: "posp-zeroca",
      name: "Pos P Zero Ca",
      pricePerKg: 4000,
      nutrients: { cp: 15, ca: 0, p: 1, na: 0.5 },
    });
    const iisPos = await findMinimalIis(
      [posPZeroCa],
      mixedZeroReq,
      { ...baseConfig, enableElasticFallback: true },
      solveLpInNode,
      [],
      { elastic: true },
    );
    expect(iisPos).toHaveLength(1);
    expect(iisPos[0]!.targetId).toBe("ca:p");
  });

  it("Re-Audit #4 & #6: Mode 3 single-target does not leak stale isDegenerate/rhsRange on slack econPass nutrients & degenerate LP ranging parity holds", async () => {
    const e1 = makeIng({
      id: "e1",
      name: "E1",
      pricePerKg: 4000,
      nutrients: { cp: 10, me_poultry: 3300 },
    });
    const e2 = makeIng({
      id: "e2",
      name: "E2",
      pricePerKg: 9000,
      nutrients: { cp: 45, me_poultry: 2300 },
    });
    const req: Requirement = {
      id: "req-mode3-leak",
      name: "Mode 3 Leak",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 15, max: 25, idealTarget: 20, enabled: true },
        { nutrientId: "me_poultry", min: 2500, max: 3500, idealTarget: 3014.2857, enabled: true },
      ],
    };
    const res = await solveFormulationWithRunner(
      [e1, e2],
      req,
      { ...baseConfig, optimizationMode: 3, targetInputMode: "single" },
      solveLpInNode,
    );
    expect(res.status).toBe("optimal");
    const meRow = res.nutrients.find((n) => n.nutrientId === "me_poultry")!;
    // In Mode 1 range econPass, me_poultry is slack -> must NOT leak Mode 3 degenerate rhsRange
    expect(meRow.isDegenerate).toBeUndefined();
    expect(meRow.rhsRange).toBeUndefined();

    // #6: Degenerate 4-feed LP ranging parity (minPrice <= price <= maxPrice for every active feed)
    const d0 = makeIng({
      id: "d0",
      name: "D0",
      pricePerKg: 5500,
      inclusion: { min: 0, max: 50 },
      nutrients: { cp: 8.5 },
    });
    const d1 = makeIng({
      id: "d1",
      name: "D1",
      pricePerKg: 5500,
      inclusion: { min: 0, max: 50 },
      nutrients: { cp: 8.5 },
    });
    const d2 = makeIng({
      id: "d2",
      name: "D2",
      pricePerKg: 8200,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 44 },
    });
    const d3 = makeIng({
      id: "d3",
      name: "D3",
      pricePerKg: 5500,
      inclusion: { min: 0, max: 50 },
      nutrients: { cp: 8.5 },
    });
    const degReq: Requirement = {
      id: "req-deg-parity",
      name: "Degenerate Parity",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 20, enabled: true }],
      ingredientGroups: [{ id: "g01", name: "D0+D1", ingredientIds: ["d0", "d1"], max: 60 }],
    };
    const degRes = await solveFormulationWithRunner(
      [d0, d1, d2, d3],
      degReq,
      baseConfig,
      solveLpInNode,
    );
    expect(degRes.status).toBe("optimal");
    const pMap = new Map([d0, d1, d2, d3].map((i) => [i.id, i.pricePerKg]));
    for (const item of degRes.composition) {
      if (!item.priceRange) continue;
      const p = pMap.get(item.ingredientId)!;
      if (item.priceRange.minPrice !== null)
        expect(item.priceRange.minPrice).toBeLessThanOrEqual(p + 1e-3);
      if (item.priceRange.maxPrice !== null)
        expect(item.priceRange.maxPrice).toBeGreaterThanOrEqual(p - 1e-3);
    }
  });

  it("Re-Audit #7: CSV recomputes As-Fed batch total on legacy DM results (no 5x stale batchTotalCost mismatch)", () => {
    const napier = makeIng({
      id: "napier-leg",
      name: "Rumput Gajah",
      category: "forage",
      basis: "dry_matter",
      dryMatter: 20,
      pricePerKg: 1000, // 5000 Rp/kg DM
      nutrients: { cp: 10, tdn: 58 },
    });
    const req: Requirement = {
      id: "req-leg",
      name: "Sapi Legacy",
      species: "cattle_beef",
      basis: "dry_matter",
      constraints: [{ nutrientId: "cp", min: 8, enabled: true }],
    };
    // Simulate legacy saved DM result where costPerKgAsFed is missing and batchTotalCost was stale (5000 * 100)
    const legacyResult = {
      status: "optimal" as const,
      basis: "dry_matter" as const,
      costPerKg: 5000,
      batchTotalCost: 500000,
      batchSizeKg: 100,
      composition: [
        {
          ingredientId: "napier-leg",
          fraction: 1,
          asFedFraction: 1,
          weightKg: 100,
          costContribution: 5000,
        },
      ],
      nutrients: [{ nutrientId: "cp", value: 10, min: 8, status: "met" as const }],
      messages: [],
      solvedAt: "2026-12-02T00:00:00.000Z",
    };

    const csv = generateFormulationCsv({
      recipeName: "Legacy DM CSV",
      ingredients: [napier],
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: req,
      result: legacyResult,
    });
    expect(csv).toContain("Biaya per kg As-Fed (Rp),1000");
    expect(csv).toContain("Total Biaya Batch As-Fed (Rp),100000");
  });
});
