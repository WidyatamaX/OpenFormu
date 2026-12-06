import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, MOCK_NUTRIENTS } from "../src/data/mock-state";
import {
  buildLpModel,
  computeConstraintRubberBand,
  detectNutrientGaps,
  findMinimalIis,
  recommendIngredientsForGaps,
  resolveNutrientRubberBandProfile,
  RUBBER_BAND_GOAL_MODE_DAMPING,
  solveFormulationWithRunner,
  toLpString,
} from "../src/solver";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import type {
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Nutrient,
  Requirement,
} from "../src/types";
import { validateFormulationConfig } from "../src/utils/validators";

const baseLeastCostConfig: FormulationConfig = {
  ...DEFAULT_CONFIG,
  activeBasis: "as_fed",
  optimizationMode: 1,
  targetInputMode: "range",
  enableAdvanceNutrients: false,
  enableDigestibleBasis: false,
  enableElasticFallback: false,
  globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
  manualLocks: {},
};

describe("Rubber Band LP (Soft-Target / Deviation Penalty)", () => {
  it("Kasus PK min 17% (tanpa max): menahan over-formulation agar tidak lari ke ~24% sementara biaya riil tetap murni", async () => {
    // Bahan protein murah (PK 25%, Rp3.400) vs bahan energi standar (PK 10%, Rp3.900)
    // Tanpa rubber band, solver least-cost murni mengambil 100% bahan murah -> PK melonjak ke 25%!
    const cheapHighCp: Ingredient = {
      id: "cheap-high-cp",
      name: "Bungkil Protein Lokal Murah",
      category: "protein",
      pricePerKg: 3400,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 25, cf: 10, me_poultry: 2600, ca: 0.4, p: 0.5 },
      source: "Rubber band test fixture",
    };
    const balancedEnergy: Ingredient = {
      id: "balanced-energy",
      name: "Jagung & Dedak Standar",
      category: "energy",
      pricePerKg: 3900,
      dryMatter: 89,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 10, cf: 8, me_poultry: 2950, ca: 0.3, p: 0.4 },
      source: "Rubber band test fixture",
    };

    const req: Requirement = {
      id: "req-cp-min-17",
      name: "Uji PK Min 17%",
      species: "cattle_beef",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 17, enabled: true }],
    };

    const offRes = await solveFormulationWithRunner(
      [cheapHighCp, balancedEnergy],
      req,
      { ...baseLeastCostConfig, rubberBandStrength: "off" },
      solveLpInNode,
    );
    const balancedRes = await solveFormulationWithRunner(
      [cheapHighCp, balancedEnergy],
      req,
      { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
      solveLpInNode,
    );

    expect(offRes.status).toBe("optimal");
    expect(balancedRes.status).toBe("optimal");

    const cpOff = offRes.nutrients.find((n) => n.nutrientId === "cp")!.value;
    const cpBalanced = balancedRes.nutrients.find((n) => n.nutrientId === "cp")!.value;

    // Tanpa rubber band: PK melonjak ekstrem ke 25% (> 24%)
    expect(cpOff).toBeGreaterThanOrEqual(24);
    // Dengan rubber band: PK memenuhi hard min >= 17% namun tertahan di sekitar soft_max (17 * 1.10 = 18.7%)
    expect(cpBalanced).toBeGreaterThanOrEqual(17 - 1e-6);
    expect(cpBalanced).toBeLessThanOrEqual(19.0);
    expect(cpBalanced).toBeLessThan(cpOff - 5);

    // Biaya riil HARUS persis Σ(harga_i * x_i), bukan objective value + penalti virtual
    const manualCost = balancedRes.composition.reduce((sum, item) => {
      const price = item.ingredientId === "cheap-high-cp" ? 3400 : 3900;
      return sum + item.fraction * price;
    }, 0);
    expect(balancedRes.costPerKg).toBeCloseTo(manualCost, 5);
    expect(balancedRes.costPerKgAsFed).toBeCloseTo(manualCost, 5);
    expect(balancedRes.batchTotalCost).toBeCloseTo(manualCost * baseLeastCostConfig.batchSizeKg, 4);
    // Kenaikan harga wajar (< 10% dari biaya termurah)
    expect(balancedRes.costPerKg!).toBeLessThan(offRes.costPerKg! * 1.1);
  });

  it("Kasus SK max 13% (tanpa min): mencegah SK anjlok ke ~6% dan membedakan sensitivitas ruminansia vs unggas", async () => {
    // Bahan rendah serat murah (SK 5%, Rp3.300) vs bahan berserat sedang (SK 16%, Rp3.850)
    const lowFiberCheap: Ingredient = {
      id: "low-fiber-cheap",
      name: "Energi Rendah Serat Murah",
      category: "energy",
      pricePerKg: 3300,
      dryMatter: 88,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 15, cf: 5, tdn: 75, me_poultry: 2900 },
      source: "Rubber band test fixture",
    };
    const highFiberFeed: Ingredient = {
      id: "high-fiber-feed",
      name: "Sumber Serat Dedak / Hijauan",
      category: "forage",
      pricePerKg: 3850,
      dryMatter: 88,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 15, cf: 16, tdn: 66, me_poultry: 2200 },
      source: "Rubber band test fixture",
    };

    const ruminantReq: Requirement = {
      id: "req-cf-max-13-rum",
      name: "Uji SK Max 13% Ruminansia",
      species: "cattle_beef",
      basis: "as_fed",
      constraints: [{ nutrientId: "cf", max: 13, enabled: true }],
    };
    const poultryReq: Requirement = {
      id: "req-cf-max-13-poultry",
      name: "Uji SK Max 13% Unggas",
      species: "layer",
      basis: "as_fed",
      constraints: [{ nutrientId: "cf", max: 13, enabled: true }],
    };

    const offRes = await solveFormulationWithRunner(
      [lowFiberCheap, highFiberFeed],
      ruminantReq,
      { ...baseLeastCostConfig, rubberBandStrength: "off" },
      solveLpInNode,
    );
    const rumRes = await solveFormulationWithRunner(
      [lowFiberCheap, highFiberFeed],
      ruminantReq,
      { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
      solveLpInNode,
    );
    const poultryRes = await solveFormulationWithRunner(
      [lowFiberCheap, highFiberFeed],
      poultryReq,
      { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
      solveLpInNode,
    );

    expect(offRes.status).toBe("optimal");
    expect(rumRes.status).toBe("optimal");
    expect(poultryRes.status).toBe("optimal");

    const cfOff = offRes.nutrients.find((n) => n.nutrientId === "cf")!.value;
    const cfRum = rumRes.nutrients.find((n) => n.nutrientId === "cf")!.value;
    const cfPoultry = poultryRes.nutrients.find((n) => n.nutrientId === "cf")!.value;

    // Tanpa rubber band: SK anjlok ke 5% (di bawah 6%)
    expect(cfOff).toBeLessThanOrEqual(6);
    // Dengan rubber band: keduanya <= hard max 13% dan tidak anjlok ekstrem ke 6%
    expect(cfRum).toBeLessThanOrEqual(13 + 1e-6);
    expect(cfPoultry).toBeLessThanOrEqual(13 + 1e-6);
    // Ruminansia (soft_min 75% = 9.75%) menarik serat lebih tinggi dibanding layer (soft_min 55% = 7.15%)
    expect(cfRum).toBeGreaterThanOrEqual(9.5);
    expect(cfPoultry).toBeGreaterThanOrEqual(6.8);
    expect(cfRum).toBeGreaterThan(cfPoultry + 1.5);

    // Biaya riil murni terpisah dari objective value
    const rumManualCost = rumRes.composition.reduce((sum, item) => {
      const price = item.ingredientId === "low-fiber-cheap" ? 3300 : 3850;
      return sum + item.fraction * price;
    }, 0);
    expect(rumRes.costPerKg).toBeCloseTo(rumManualCost, 5);
  });

  it("Kasus gabungan PK min 17% + SK max 13%: mencegah kedua ekstrem secara simultan dengan biaya optimal", async () => {
    const feeds: readonly Ingredient[] = [
      {
        id: "high-cp-low-cf",
        name: "Tepung Protein Rendah Serat Murah",
        category: "protein",
        pricePerKg: 3200,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 26, cf: 5.5, ca: 0.5, p: 0.5 },
        source: "Fixture",
      },
      {
        id: "energy-mid-cf",
        name: "Dedak Pollard Energi Sedang",
        category: "energy",
        pricePerKg: 3650,
        dryMatter: 89,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 14, cf: 10.5, ca: 0.3, p: 0.6 },
        source: "Fixture",
      },
      {
        id: "fiber-balancer",
        name: "Serat Hijauan Kering",
        category: "forage",
        pricePerKg: 3900,
        dryMatter: 89,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 11, cf: 16, ca: 0.4, p: 0.3 },
        source: "Fixture",
      },
    ];

    const req: Requirement = {
      id: "req-combined-17-13",
      name: "Gabungan PK >= 17% & SK <= 13%",
      species: "cattle_beef",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 17, enabled: true },
        { nutrientId: "cf", max: 13, enabled: true },
      ],
    };

    const offRes = await solveFormulationWithRunner(
      feeds,
      req,
      { ...baseLeastCostConfig, rubberBandStrength: "off" },
      solveLpInNode,
    );
    const rbRes = await solveFormulationWithRunner(
      feeds,
      req,
      { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
      solveLpInNode,
    );

    expect(offRes.status).toBe("optimal");
    expect(rbRes.status).toBe("optimal");

    const cpOff = offRes.nutrients.find((n) => n.nutrientId === "cp")!.value;
    const cfOff = offRes.nutrients.find((n) => n.nutrientId === "cf")!.value;
    const cpRb = rbRes.nutrients.find((n) => n.nutrientId === "cp")!.value;
    const cfRb = rbRes.nutrients.find((n) => n.nutrientId === "cf")!.value;

    // Tanpa rubber band: ekstrem ganda (PK ~26%, SK ~5.5%)
    expect(cpOff).toBeGreaterThan(24);
    expect(cfOff).toBeLessThan(6.5);

    // Dengan rubber band: keduanya terkendali dalam zona natural (PK ~17-19%, SK ~9.5-13%)
    expect(cpRb).toBeGreaterThanOrEqual(17 - 1e-6);
    expect(cpRb).toBeLessThanOrEqual(19.5);
    expect(cfRb).toBeGreaterThanOrEqual(9.5);
    expect(cfRb).toBeLessThanOrEqual(13 + 1e-6);
  });

  it("Efek karet elastis: bila alternatif terlalu mahal ekstrem, karet melar agar biaya tidak melonjak drastis & tidak infeasible", async () => {
    const cheapHighCp: Ingredient = {
      id: "cheap",
      name: "Bahan Protein Sangat Murah",
      category: "protein",
      pricePerKg: 2500,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 26 },
      source: "Fixture",
    };
    const superExpensiveLowCp: Ingredient = {
      id: "expensive",
      name: "Bahan Energi Sangat Mahal",
      category: "energy",
      pricePerKg: 40000,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 8 },
      source: "Fixture",
    };

    const req: Requirement = {
      id: "req-elastic-stretch",
      name: "Uji Melar Karet",
      species: "broiler",
      basis: "as_fed",
      constraints: [{ nutrientId: "cp", min: 17, enabled: true }],
    };

    const res = await solveFormulationWithRunner(
      [cheapHighCp, superExpensiveLowCp],
      req,
      { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
      solveLpInNode,
    );

    expect(res.status).toBe("optimal");
    // Tidak memaksa membeli bahan Rp40.000/kg hanya demi mengejar angka PK pas
    expect(res.costPerKg).toBeCloseTo(2500, 2);
    // Penalti virtual tercatat terpisah pada rubberBandPenalty tanpa mengotori costPerKg
    expect(res.rubberBandPenalty ?? 0).toBeGreaterThan(0);
  });

  it("Normalisasi skala satuan adil antara EM (~2800 kcal/kg), PK (~17%), dan Fosfor (~0.45%)", () => {
    const priceAnchor = 6000;
    const cpProfile = resolveNutrientRubberBandProfile("cp", "broiler");
    const meProfile = resolveNutrientRubberBandProfile("me_poultry", "broiler");
    const pProfile = resolveNutrientRubberBandProfile("p", "broiler");

    const cpRb = computeConstraintRubberBand({
      constraint: { nutrientId: "cp", min: 17 },
      effMin: 17,
      profile: cpProfile,
      priceAnchor,
      costObjFactor: 1,
      strength: "balanced",
    });
    const meRb = computeConstraintRubberBand({
      constraint: { nutrientId: "me_poultry", min: 2800 },
      effMin: 2800,
      profile: meProfile,
      priceAnchor,
      costObjFactor: 1,
      strength: "balanced",
    });
    const pRb = computeConstraintRubberBand({
      constraint: { nutrientId: "p", min: 0.45 },
      effMin: 0.45,
      profile: pProfile,
      priceAnchor,
      costObjFactor: 1,
      strength: "balanced",
    });

    expect(cpRb.over).toBeDefined();
    expect(meRb.over).toBeDefined();
    expect(pRb.over).toBeDefined();

    // Buffer energi (4%) jauh lebih ketat dibanding PK (10%)
    expect(meRb.over!.threshold / 2800).toBeCloseTo(1.04, 6);
    expect(cpRb.over!.threshold / 17).toBeCloseTo(1.1, 6);
    expect(pRb.over!.threshold / 0.45).toBeCloseTo(1.1, 6);

    // Hitung penalti Tahap 1 untuk deviasi +10% relatif dari referenceValue masing-masing:
    const penCp10 = cpRb.over!.stage1ObjCoeff * (0.1 * 17);
    const penMe10 = meRb.over!.stage1ObjCoeff * (0.1 * 2800);
    const penP10 = pRb.over!.stage1ObjCoeff * (0.1 * 0.45);

    // Semuanya dalam orde yang sama (adil lintas satuan) dan mengikuti urutan bobot domain: P > EM > PK
    expect(penP10 / penCp10).toBeCloseTo(
      pProfile.overWeightMultiplier / cpProfile.overWeightMultiplier,
      6,
    );
    expect(penMe10 / penCp10).toBeCloseTo(
      meProfile.overWeightMultiplier / cpProfile.overWeightMultiplier,
      6,
    );
    expect(penP10).toBeGreaterThan(penCp10);
    expect(penMe10).toBeGreaterThan(penCp10);
    // Konveksitas: kemiringan Tahap 2 wajib lebih kuat dari Tahap 1
    expect(cpRb.over!.stage2ObjCoeff).toBeGreaterThan(cpRb.over!.stage1ObjCoeff);
  });

  it("Kadar Air, Abu, Tanin, & Lemak Cair Mixer tidak pernah dikenai penalti rubber band (makin rendah makin baik)", () => {
    const feeds: readonly Ingredient[] = [
      {
        id: "clean-feed",
        name: "Bahan Bersih",
        category: "energy",
        pricePerKg: 4000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 16, tannin: 0, liquid_fat: 0, ash: 2, moisture: 8 },
        source: "Fixture",
      },
      {
        id: "dirty-feed",
        name: "Bahan Tinggi Abu/Tanin",
        category: "energy",
        pricePerKg: 4500,
        dryMatter: 85,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 16, tannin: 1.5, liquid_fat: 4, ash: 10, moisture: 14 },
        source: "Fixture",
      },
    ];

    const customAnfNutrients: readonly Nutrient[] = [
      { id: "ash", name: "Abu", unit: "%", tier: "anf_physical", isCustom: true },
      { id: "moisture", name: "Kadar Air", unit: "%", tier: "anf_physical", isCustom: true },
    ];

    const req: Requirement = {
      id: "req-anf",
      name: "Uji ANF & Abu/Air",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "tannin", max: 1.0, isAdvance: true, enabled: true },
        { nutrientId: "liquid_fat", max: 3.0, isAdvance: true, enabled: true },
        { nutrientId: "ash", max: 8.0, enabled: true },
        { nutrientId: "moisture", max: 12.0, enabled: true },
      ],
    };

    const model = buildLpModel(feeds, req, {
      ...baseLeastCostConfig,
      enableAdvanceNutrients: true,
      customNutrients: customAnfNutrients,
      rubberBandStrength: "balanced",
    });

    const rbRows = model.rows.filter(
      (r) => r.meta.kind === "rubber_band_over" || r.meta.kind === "rubber_band_under",
    );
    expect(rbRows).toHaveLength(0);
    expect(model.rubberBandActive).toBe(false);
    expect(model.isPureCostObjective).toBe(true);
  });

  it("Fallback nutrien kustom memakai default aman (+15% over, under nonaktif) & mendukung override/validasi", () => {
    const customNut: Nutrient = {
      id: "custom_omega3",
      name: "Asam Lemak Omega-3",
      unit: "%",
      isCustom: true,
    };
    const profile = resolveNutrientRubberBandProfile(customNut.id, "layer", customNut);
    expect(profile.penalizeOver).toBe(true);
    expect(profile.overBufferRatio).toBeCloseTo(0.15, 6);
    expect(profile.penalizeUnder).toBe(false);

    const validated = validateFormulationConfig({
      ...baseLeastCostConfig,
      rubberBandStrength: "gentle",
      rubberBandOverrides: {
        cp: { overBufferRatio: 0.08, overWeightMultiplier: 1.2 },
        cf: { penalizeUnder: true, underFloorRatio: 0.72 },
      },
    });
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.rubberBandStrength).toBe("gentle");
      expect(validated.data.rubberBandOverrides?.cp?.overBufferRatio).toBeCloseTo(0.08, 6);
      expect(validated.data.rubberBandOverrides?.cf?.underFloorRatio).toBeCloseTo(0.72, 6);
    }
  });

  it("Tidak merusak IIS saat infeasible dan tetap menghasilkan CPLEX LP valid untuk HiGHS", async () => {
    const feed: Ingredient = {
      id: "only-corn",
      name: "Jagung Saja",
      category: "energy",
      pricePerKg: 5000,
      dryMatter: 88,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 8.5, cf: 2.2 },
      source: "Fixture",
    };
    const impossibleReq: Requirement = {
      id: "req-impossible",
      name: "Infeasible Test",
      species: "layer",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 25, enabled: true },
        { nutrientId: "cf", max: 10, enabled: true },
      ],
    };

    const model = buildLpModel([feed], impossibleReq, {
      ...baseLeastCostConfig,
      rubberBandStrength: "balanced",
    });
    const lp = toLpString(model);
    expect(lp).toContain("rbo1_");
    expect(lp).toContain("rbu1_");

    const iis = await findMinimalIis(
      [feed],
      impossibleReq,
      { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
      solveLpInNode,
    );
    expect(iis.some((item) => item.kind === "nutrient" && item.targetId === "cp")).toBe(true);
    // Baris soft rubber band pada cf tidak boleh membuat cf masuk IIS
    expect(iis.some((item) => item.targetId === "cf")).toBe(false);
  });

  it("Rentang lebar [min, max] mendapat tarikan lembut ke zona nyaman sedangkan rentang ketat tidak membuat baris redundan", () => {
    const feed: Ingredient = {
      id: "f1",
      name: "Pakan Uji",
      category: "energy",
      pricePerKg: 5000,
      dryMatter: 88,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 20, ee: 5 },
      source: "Fixture",
    };

    const req: Requirement = {
      id: "req-ranges",
      name: "Rentang Ketat vs Lebar",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 21, max: 23, enabled: true }, // ketat: 21*1.10 = 23.1 >= 23
        { nutrientId: "ee", min: 3, max: 10, enabled: true }, // lebar: 3*1.15 = 3.45 < 10
      ],
    };

    const model = buildLpModel([feed], req, {
      ...baseLeastCostConfig,
      rubberBandStrength: "balanced",
    });

    const cpRb = model.rows.find(
      (r) => r.meta.kind === "rubber_band_over" && r.meta.nutrientId === "cp",
    );
    const eeRb = model.rows.find(
      (r) => r.meta.kind === "rubber_band_over" && r.meta.nutrientId === "ee",
    );
    expect(cpRb).toBeUndefined();
    expect(eeRb).toBeDefined();
  });

  describe("Integrasi Saran Bahan (ingredientAdvisor) Sadar Rubber Band", () => {
    it("Mode Rentang: mendeteksi over-formulation PK (> soft_max) & under-formulation SK (< soft_min) lalu menyarankan bahan penyeimbang", async () => {
      // Hanya 1 bahan aktif (PK 24%, SK 6%) -> secara hard constraint lolos (PK >= 17, SK <= 13),
      // tetapi melenceng dari zona nyaman rubber band di kedua sisi.
      const unbalancedActive: Ingredient = {
        id: "active-unbalanced",
        name: "Bungkil Protein Rendah Serat",
        category: "protein",
        pricePerKg: 3500,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 24, cf: 6, ee: 4, ca: 0.4, p: 0.5 },
        source: "Fixture",
      };
      const riceBranCandidate: Ingredient = {
        id: "rice-bran",
        name: "Dedak Padi Halus",
        category: "energy",
        pricePerKg: 3200,
        dryMatter: 90,
        basis: "as_fed",
        isActive: false,
        inclusion: { min: 0, max: 40 },
        nutrients: { cp: 12.5, cf: 12.5, ee: 5.0, ca: 0.1, p: 1.2 },
        source: "Fixture",
      };

      const req: Requirement = {
        id: "req-advisor-rb",
        name: "Uji Saran Bahan Rubber Band",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 17, enabled: true },
          { nutrientId: "cf", max: 13, enabled: true },
        ],
      };

      const pool = [unbalancedActive, riceBranCandidate];
      const rbCfg: FormulationConfig = { ...baseLeastCostConfig, rubberBandStrength: "balanced" };
      const offCfg: FormulationConfig = { ...baseLeastCostConfig, rubberBandStrength: "off" };

      const res = await solveFormulationWithRunner(pool, req, rbCfg, solveLpInNode);
      expect(res.status).toBe("optimal");

      // Dengan rubber band aktif, keduanya terdeteksi sebagai celah lunak Rubber Band
      const gapsRb = detectNutrientGaps(pool, req, rbCfg, res);
      expect(
        gapsRb.some(
          (g) => g.nutrientId === "cp" && g.direction === "decrease" && g.isRubberBandGap === true,
        ),
      ).toBe(true);
      expect(
        gapsRb.some(
          (g) => g.nutrientId === "cf" && g.direction === "increase" && g.isRubberBandGap === true,
        ),
      ).toBe(true);

      // Saran bahan menyarankan Dedak Padi Halus untuk menyeimbangkan PK & menjaga SK
      const suggestions = recommendIngredientsForGaps(pool, req, rbCfg, res, MOCK_NUTRIENTS);
      expect(suggestions.length).toBeGreaterThan(0);
      expect(suggestions[0]!.ingredient.id).toBe("rice-bran");
      expect(suggestions[0]!.targetNutrientIds).toContain("cp");
      expect(suggestions[0]!.targetNutrientIds).toContain("cf");

      // Penyimpangan ekstrem > ±2,5% (PK 24% vs 17%, SK 6% vs 13%) tetap terdeteksi sebagai celah meski rubberBandStrength = "off",
      // sedangkan hasil di dalam ±2,5% (status "met") tidak memicu celah palsu saat rubberBandStrength = "off".
      const gapsOffUnbalanced = detectNutrientGaps(pool, req, offCfg, res);
      expect(gapsOffUnbalanced.length).toBeGreaterThanOrEqual(2);
      const balancedRes: FormulationResult = {
        ...res,
        nutrients: [
          { nutrientId: "cp", value: 17.3, min: 17, status: "met" },
          { nutrientId: "cf", value: 12.8, max: 13, status: "met" },
        ],
      };
      const gapsOffBalanced = detectNutrientGaps(pool, req, offCfg, balancedRes);
      expect(gapsOffBalanced).toHaveLength(0);
    });

    it("Menghukum kandidat ekstrem yang merusak nutrien lain (multi-nutrient side-effect) sehingga bahan penyeimbang menang", async () => {
      // Kondisi ransum saat ini: PK 24% (berlebih di atas soft_max 18.7%), SK 9.5% (di lantai ruminansia 9.75%), LK 5.2% (di atas soft_max 3.45%)
      const activeFeed: Ingredient = {
        id: "active-base",
        name: "Konsentrat Tinggi PK",
        category: "protein",
        pricePerKg: 4000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 24, cf: 9.5, ee: 5.2 },
        source: "Fixture",
      };
      // Kandidat A (ekstrem tidak rubber-band): PK 0% (pengenceran PK maksimal), tapi SK 0% & LK 99% (merusak SK & LK!)
      const extremeOil: Ingredient = {
        id: "cpo-oil",
        name: "Minyak Sawit (CPO)",
        category: "energy",
        pricePerKg: 4200,
        dryMatter: 99,
        basis: "as_fed",
        isActive: false,
        inclusion: { min: 0, max: 50 },
        nutrients: { cp: 0, cf: 0, ee: 99 },
        source: "Fixture",
      };
      // Kandidat B (seimbang rubber-band): PK 12% (mengencerkan PK), SK 12% (aman), LK 3% (aman!)
      const balancedPollard: Ingredient = {
        id: "hartadi-pollard",
        name: "Pollard Gandum",
        category: "energy",
        pricePerKg: 4200,
        dryMatter: 89,
        basis: "as_fed",
        isActive: false,
        inclusion: { min: 0, max: 50 },
        nutrients: { cp: 12, cf: 12, ee: 3 },
        source: "Fixture",
      };

      const req: Requirement = {
        id: "req-side-effect",
        name: "Uji Multi-Nutrien Side Effect",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 17, enabled: true },
          { nutrientId: "cf", max: 13, enabled: true },
          { nutrientId: "ee", min: 3, enabled: true },
        ],
      };

      const pool = [activeFeed, extremeOil, balancedPollard];
      const cfg: FormulationConfig = { ...baseLeastCostConfig, rubberBandStrength: "balanced" };
      const res = await solveFormulationWithRunner(pool, req, cfg, solveLpInNode);

      const suggestions = recommendIngredientsForGaps(pool, req, cfg, res, MOCK_NUTRIENTS);
      expect(suggestions.length).toBeGreaterThanOrEqual(1);
      // Pollard yang seimbang WAJIB mengalahkan Minyak CPO ekstrem di peringkat #1
      expect(suggestions[0]!.ingredient.id).toBe("hartadi-pollard");
    });

    it("Tidak pernah menyarankan bahan untuk menaikkan Kadar Air, Abu, Tanin, atau Lemak Cair Mixer meski di Mode 1 Angka", async () => {
      const cleanFeed: Ingredient = {
        id: "clean",
        name: "Jagung Bersih",
        category: "energy",
        pricePerKg: 4500,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 20, tannin: 0, liquid_fat: 0, ash: 1, moisture: 5 },
        source: "Fixture",
      };
      const highAnfFeed: Ingredient = {
        id: "high-anf",
        name: "Dedak Tinggi Tanin",
        category: "energy",
        pricePerKg: 3000,
        dryMatter: 85,
        basis: "as_fed",
        isActive: false,
        inclusion: { min: 0, max: 50 },
        nutrients: { cp: 20, tannin: 0.9, liquid_fat: 2.5, ash: 7, moisture: 11 },
        source: "Fixture",
      };

      const customAnf: readonly Nutrient[] = [
        { id: "ash", name: "Abu", unit: "%", tier: "anf_physical", isCustom: true },
        { id: "moisture", name: "Kadar Air", unit: "%", tier: "anf_physical", isCustom: true },
      ];
      const req: Requirement = {
        id: "req-no-anf-lift",
        name: "Uji Tanpa Saran Naik ANF",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 20, enabled: true },
          { nutrientId: "tannin", max: 1.0, isAdvance: true, enabled: true },
          { nutrientId: "liquid_fat", max: 3.0, isAdvance: true, enabled: true },
          { nutrientId: "ash", max: 8.0, enabled: true },
          { nutrientId: "moisture", max: 12.0, enabled: true },
        ],
      };

      for (const mode of ["range", "single"] as const) {
        const cfg: FormulationConfig = {
          ...baseLeastCostConfig,
          targetInputMode: mode,
          enableAdvanceNutrients: true,
          customNutrients: customAnf,
          rubberBandStrength: "balanced",
        };
        const res = await solveFormulationWithRunner(
          [cleanFeed, highAnfFeed],
          req,
          cfg,
          solveLpInNode,
        );
        const gaps = detectNutrientGaps([cleanFeed, highAnfFeed], req, cfg, res);
        expect(
          gaps.some((g) => ["tannin", "liquid_fat", "ash", "moisture"].includes(g.nutrientId)),
        ).toBe(false);
        const sugs = recommendIngredientsForGaps([cleanFeed, highAnfFeed], req, cfg, res, [
          ...MOCK_NUTRIENTS,
          ...customAnf,
        ]);
        expect(sugs).toHaveLength(0);
      }
    });

    it("Menyelaraskan stochasticMargin di detectNutrientGaps & menghukum efek samping DCAD negatif", () => {
      const baseFeed: Ingredient = {
        id: "active-cow-mix",
        name: "Ransum Transisi Aktif",
        category: "forage",
        pricePerKg: 3500,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 19.5, na: 0.1, k: 0.8, cl: 0.9, s: 0.3 },
        source: "Fixture",
      };
      const reqSlp: Requirement = {
        id: "req-slp-advisor",
        name: "Uji SLP Advisor",
        species: "cattle_dairy",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 17, enabled: true }],
      };
      const fakeSlpResult: FormulationResult = {
        status: "optimal",
        basis: "as_fed",
        costPerKg: 3500,
        composition: [
          {
            ingredientId: "active-cow-mix",
            fraction: 1,
            weightKg: 100,
            costContribution: 3500,
          },
        ],
        nutrients: [
          {
            nutrientId: "cp",
            value: 19.5,
            min: 17,
            stochasticMargin: 1.5, // effMin + margin = 18.5 -> soft_max = 18.5 * 1.10 = 20.35
            status: "met",
          },
        ],
        messages: [],
        solvedAt: new Date().toISOString(),
      };
      const gapsSlp = detectNutrientGaps(
        [baseFeed],
        reqSlp,
        { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
        fakeSlpResult,
      );
      // 19.5% masih di bawah soft_max stokastik 20.35%, sehingga tidak boleh memicu false gap
      expect(gapsSlp).toHaveLength(0);

      // Uji penalti efek samping DCAD negatif (close-up dairy <= -50 mEq/kg)
      const lowCpBase: Ingredient = {
        id: "closeup-base",
        name: "Hijauan Rendah PK",
        category: "forage",
        pricePerKg: 3000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 10, na: 1000, k: 6000, cl: 5000, s: 2200 }, // DCAD ≈ -81 mEq/kg
        source: "Fixture",
      };
      const highDcadCand: Ingredient = {
        id: "high-dcad-prot",
        name: "Protein Tinggi Kalium",
        category: "protein",
        pricePerKg: 4200,
        dryMatter: 90,
        basis: "as_fed",
        isActive: false,
        inclusion: { min: 0, max: 40 },
        nutrients: { cp: 32, na: 3000, k: 18000, cl: 1000, s: 1000 }, // DCAD sangat positif (≈ +500 mEq/kg)
        source: "Fixture",
      };
      const anionicCand: Ingredient = {
        id: "low-dcad-prot",
        name: "Protein Anionik Rendah Kalium",
        category: "protein",
        pricePerKg: 4200,
        dryMatter: 90,
        basis: "as_fed",
        isActive: false,
        inclusion: { min: 0, max: 40 },
        nutrients: { cp: 32, na: 500, k: 4000, cl: 6000, s: 2500 }, // DCAD negatif (≈ -201 mEq/kg)
        source: "Fixture",
      };
      const dcadReq: Requirement = {
        id: "req-dcad-advisor",
        name: "Close-Up Dairy DCAD",
        species: "cattle_dairy",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 14, enabled: true },
          { nutrientId: "dcad", min: -150, max: -50, isAdvance: true, enabled: true },
        ],
      };
      const dcadRes: FormulationResult = {
        status: "near_feasible",
        basis: "as_fed",
        costPerKg: 3000,
        composition: [
          {
            ingredientId: "closeup-base",
            fraction: 1,
            weightKg: 100,
            costContribution: 3000,
          },
        ],
        nutrients: [
          { nutrientId: "cp", value: 10, min: 14, status: "below_min" },
          { nutrientId: "dcad", value: -80, min: -150, max: -50, status: "met" },
        ],
        messages: [],
        solvedAt: new Date().toISOString(),
      };
      const dcadSugs = recommendIngredientsForGaps(
        [lowCpBase, highDcadCand, anionicCand],
        dcadReq,
        { ...baseLeastCostConfig, enableAdvanceNutrients: true, rubberBandStrength: "balanced" },
        dcadRes,
        MOCK_NUTRIENTS,
      );
      expect(dcadSugs.length).toBeGreaterThanOrEqual(2);
      expect(dcadSugs[0]!.ingredient.id).toBe("low-dcad-prot");
      expect(dcadSugs[0]!.score).toBeGreaterThan(dcadSugs[1]!.score);
    });

    it("Membandingkan harga bahan secara adil pada basis Dry Matter (DM)", () => {
      const dryActive: Ingredient = {
        id: "dry-base",
        name: "Konsentrat Kering",
        category: "energy",
        pricePerKg: 5000,
        dryMatter: 90,
        basis: "dry_matter",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 10 },
        source: "Fixture",
      };
      // Bahan basah: tampak murah as-fed (Rp 6.000/kg), tetapi pada 15% BK = Rp 40.000/kg BK!
      const wetExpensiveDm: Ingredient = {
        id: "wet-expensive-dm",
        name: "Ampas Protein Basah Mahal",
        category: "protein",
        pricePerKg: 6000,
        dryMatter: 15,
        basis: "dry_matter",
        isActive: false,
        inclusion: { min: 0, max: 50 },
        nutrients: { cp: 35 },
        source: "Fixture",
      };
      // Bahan kering: Rp 8.000/kg as-fed pada 90% BK = Rp 8.889/kg BK (jauh lebih ekonomis per kg BK)
      const dryFairDm: Ingredient = {
        id: "dry-fair-dm",
        name: "Bungkil Protein Kering Ekonomis",
        category: "protein",
        pricePerKg: 8000,
        dryMatter: 90,
        basis: "dry_matter",
        isActive: false,
        inclusion: { min: 0, max: 50 },
        nutrients: { cp: 35 },
        source: "Fixture",
      };
      const dmReq: Requirement = {
        id: "req-dm-price",
        name: "Uji Harga Basis BK",
        species: "cattle_beef",
        basis: "dry_matter",
        constraints: [{ nutrientId: "cp", min: 16, enabled: true }],
      };
      const dmRes: FormulationResult = {
        status: "near_feasible",
        basis: "dry_matter",
        costPerKg: 5556,
        composition: [
          {
            ingredientId: "dry-base",
            fraction: 1,
            weightKg: 100,
            costContribution: 5556,
          },
        ],
        nutrients: [{ nutrientId: "cp", value: 10, min: 16, status: "below_min" }],
        messages: [],
        solvedAt: new Date().toISOString(),
      };
      const sugs = recommendIngredientsForGaps(
        [dryActive, wetExpensiveDm, dryFairDm],
        dmReq,
        { ...baseLeastCostConfig, activeBasis: "dry_matter", rubberBandStrength: "balanced" },
        dmRes,
        MOCK_NUTRIENTS,
      );
      expect(sugs.length).toBeGreaterThanOrEqual(2);
      expect(sugs[0]!.ingredient.id).toBe("dry-fair-dm");
      expect(sugs[0]!.score).toBeGreaterThan(sugs[1]!.score);
    });
  });

  describe("Audit Fixes: Koherensi priceRange, idealTarget, Broiler CF, DCAD, Skala Mata Uang & SLP", () => {
    it("Mode 1 + Rubber Band: priceRange koheren dengan basis aktif x_RB* dan pureCostPerKg dicatat", async () => {
      const cheapHighCp: Ingredient = {
        id: "cheap-high-cp",
        name: "Bungkil Protein Murah",
        category: "protein",
        pricePerKg: 3400,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 25 },
        source: "Fixture",
      };
      const balancedEnergy: Ingredient = {
        id: "balanced-energy",
        name: "Jagung Standar",
        category: "energy",
        pricePerKg: 3900,
        dryMatter: 89,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 10 },
        source: "Fixture",
      };
      const req: Requirement = {
        id: "req-pricerange-rb",
        name: "Koherensi Price Range",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 17, enabled: true }],
      };

      const res = await solveFormulationWithRunner(
        [cheapHighCp, balancedEnergy],
        req,
        { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      expect(res.pureCostPerKg).toBeCloseTo(3400, 2);

      // Kedua bahan aktif pada solusi Rubber Band dan rentang harganya WAJIB mengapit harga aktual masing-masing
      const activeItems = res.composition.filter((c) => c.fraction > 1e-6);
      expect(activeItems).toHaveLength(2);
      for (const item of activeItems) {
        const actualPrice = item.ingredientId === "cheap-high-cp" ? 3400 : 3900;
        expect(item.priceRange).toBeDefined();
        expect(item.priceRange!.minPrice).toBeLessThanOrEqual(actualPrice + 1e-3);
        expect(item.priceRange!.maxPrice).toBeGreaterThanOrEqual(actualPrice - 1e-3);
      }
    });

    it("Melindungi idealTarget pada kendala min-only terbuka & meredam penalti pada Mode 2-4", () => {
      const meProfile = resolveNutrientRubberBandProfile("me_poultry", "broiler");
      const rbOpenIdeal = computeConstraintRubberBand({
        constraint: { nutrientId: "me_poultry", min: 2950, idealTarget: 3100 },
        effMin: 2950,
        profile: meProfile,
        priceAnchor: 6000,
        costObjFactor: 1,
        strength: "balanced",
      });
      // Tanpa perlindungan idealTarget: 2950 * 1.04 = 3068 (< 3100). Dengan perbaikan: >= 3100.
      expect(rbOpenIdeal.over).toBeDefined();
      expect(rbOpenIdeal.over!.threshold).toBeGreaterThanOrEqual(3100 - 1e-6);

      const rbGoalDamped = computeConstraintRubberBand({
        constraint: { nutrientId: "me_poultry", min: 2950 },
        effMin: 2950,
        goalTarget: 3150,
        goalModeDamping: RUBBER_BAND_GOAL_MODE_DAMPING,
        profile: meProfile,
        priceAnchor: 6000,
        costObjFactor: 1,
        strength: "balanced",
      });
      expect(rbGoalDamped.over).toBeDefined();
      expect(rbGoalDamped.over!.threshold).toBeGreaterThanOrEqual(3150 - 1e-6);
      expect(rbGoalDamped.over!.stage1ObjCoeff / rbOpenIdeal.over!.stage1ObjCoeff).toBeCloseTo(
        RUBBER_BAND_GOAL_MODE_DAMPING,
        6,
      );
    });

    it("Broiler bebas under-pull serat, Ca lebih ketat (+8% vs P +10%), & DCAD negatif tidak ditarik satu sisi", async () => {
      expect(resolveNutrientRubberBandProfile("cf", "broiler").penalizeUnder).toBe(false);
      expect(resolveNutrientRubberBandProfile("cf", "poultry_meat").penalizeUnder).toBe(false);
      expect(resolveNutrientRubberBandProfile("cf", "layer").penalizeUnder).toBe(true);
      expect(resolveNutrientRubberBandProfile("ca", "broiler").overBufferRatio).toBeCloseTo(
        0.08,
        6,
      );
      expect(resolveNutrientRubberBandProfile("p", "broiler").overBufferRatio).toBeCloseTo(0.1, 6);

      // Broiler starter corn-SBM alami (CF 2.8%) tidak boleh dipaksa menambah pengisi berserat (CF 11%)
      const cornSbmBase: Ingredient = {
        id: "broiler-base",
        name: "Jagung-SBM Starter",
        category: "energy",
        pricePerKg: 6500,
        dryMatter: 89,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 22, cf: 2.8, me_poultry: 3000 },
        source: "Fixture",
      };
      const fibrousFiller: Ingredient = {
        id: "fibrous-filler",
        name: "Sekam / Dedak Kasar",
        category: "forage",
        pricePerKg: 6700,
        dryMatter: 89,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 22, cf: 11.0, me_poultry: 3000 },
        source: "Fixture",
      };
      const broilerReq: Requirement = {
        id: "req-broiler-cf",
        name: "Broiler Starter",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 21, enabled: true },
          { nutrientId: "cf", max: 5, enabled: true },
        ],
      };
      const broilerRes = await solveFormulationWithRunner(
        [cornSbmBase, fibrousFiller],
        broilerReq,
        { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
        solveLpInNode,
      );
      expect(broilerRes.status).toBe("optimal");
      expect(broilerRes.nutrients.find((n) => n.nutrientId === "cf")!.value).toBeCloseTo(2.8, 3);

      // DCAD negatif close-up dairy [-150, -50]: tidak boleh menciptakan tarikan over ke -150
      const dcadProfile = resolveNutrientRubberBandProfile("dcad", "cattle_dairy");
      const dcadRb = computeConstraintRubberBand({
        constraint: { nutrientId: "dcad", min: -150, max: -50 },
        effMin: -150,
        effMax: -50,
        profile: dcadProfile,
        priceAnchor: 5000,
        costObjFactor: 1,
        strength: "balanced",
      });
      expect(dcadRb.over).toBeUndefined();
      expect(dcadRb.under).toBeUndefined();
    });

    it("Invarian skala mata uang (IDR vs USD), tahan outlier harga premix, & satuan rubberBandPenalty ekuivalen Rp/kg", async () => {
      const makeFeeds = (scale: number): readonly Ingredient[] => [
        {
          id: "cheap-high-cp",
          name: "Protein Murah",
          category: "protein",
          pricePerKg: 3400 * scale,
          dryMatter: 90,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 100 },
          nutrients: { cp: 25 },
          source: "Fixture",
        },
        {
          id: "balanced-energy",
          name: "Energi Standar",
          category: "energy",
          pricePerKg: 3900 * scale,
          dryMatter: 89,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 100 },
          nutrients: { cp: 10 },
          source: "Fixture",
        },
        {
          id: "premix-outlier",
          name: "Premix Mahal Tidak Terpakai",
          category: "premix",
          pricePerKg: 58000 * scale,
          dryMatter: 98,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 1 },
          nutrients: { cp: 0 },
          source: "Fixture",
        },
      ];
      const req: Requirement = {
        id: "req-currency",
        name: "Invariansi Mata Uang",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 17, enabled: true }],
      };

      const idrRes = await solveFormulationWithRunner(
        makeFeeds(1),
        req,
        { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
        solveLpInNode,
      );
      const usdRes = await solveFormulationWithRunner(
        makeFeeds(1 / 15000),
        req,
        { ...baseLeastCostConfig, rubberBandStrength: "balanced" },
        solveLpInNode,
      );
      expect(idrRes.status).toBe("optimal");
      expect(usdRes.status).toBe("optimal");

      // Proporsi bahan WAJIB identik antara skala IDR (~Rp3.400) dan skala USD (~$0.23)
      const idrFrac = idrRes.composition.find((c) => c.ingredientId === "cheap-high-cp")!.fraction;
      const usdFrac = usdRes.composition.find((c) => c.ingredientId === "cheap-high-cp")!.fraction;
      expect(usdFrac).toBeCloseTo(idrFrac, 4);

      // Uji rubberBandPenalty pada Mode 3 (costObjFactor != 1) tetap berada pada satuan ekuivalen Rp/kg
      const onlyCheap: Ingredient = {
        id: "only-cheap",
        name: "Protein Tinggi Tunggal",
        category: "protein",
        pricePerKg: 3000,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 26 },
        source: "Fixture",
      };
      const mode1Pen = await solveFormulationWithRunner(
        [onlyCheap],
        req,
        { ...baseLeastCostConfig, optimizationMode: 1, rubberBandStrength: "balanced" },
        solveLpInNode,
      );
      const mode3Pen = await solveFormulationWithRunner(
        [onlyCheap],
        req,
        { ...baseLeastCostConfig, optimizationMode: 3, rubberBandStrength: "balanced" },
        solveLpInNode,
      );
      expect(mode1Pen.rubberBandPenalty ?? 0).toBeGreaterThan(100);
      // Mode 3 memiliki redaman 0.35x pada slope, namun tetap dalam orde ratusan Rp/kg (bukan ~0.01 dimensi mentah)
      expect(mode3Pen.rubberBandPenalty ?? 0).toBeGreaterThan(30);
      expect(mode3Pen.rubberBandPenalty!).toBeCloseTo(
        mode1Pen.rubberBandPenalty! * RUBBER_BAND_GOAL_MODE_DAMPING,
        1,
      );
    });

    it("SLP stokastik + Rubber Band konvergen stasioner dengan rubberBandAnchorX", async () => {
      const varProt: Ingredient = {
        id: "var-prot",
        name: "Bungkil Protein Variatif",
        category: "protein",
        pricePerKg: 3400,
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 26 },
        stdDev: { cp: 2.2 },
        source: "Fixture",
      };
      const stableEnergy: Ingredient = {
        id: "stable-energy",
        name: "Jagung Stabil",
        category: "energy",
        pricePerKg: 4200,
        dryMatter: 89,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 10 },
        stdDev: { cp: 0.4 },
        source: "Fixture",
      };
      const slpReq: Requirement = {
        id: "req-slp-rb",
        name: "SLP + Rubber Band",
        species: "cattle_beef",
        basis: "as_fed",
        constraints: [{ nutrientId: "cp", min: 17, targetProbability: 0.85, enabled: true }],
      };

      const res = await solveFormulationWithRunner(
        [varProt, stableEnergy],
        slpReq,
        {
          ...baseLeastCostConfig,
          enableStochasticSlp: true,
          stochasticMaxIter: 12,
          rubberBandStrength: "balanced",
        },
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      expect(res.stochasticIterations ?? 0).toBeGreaterThan(0);
      const cpEntry = res.nutrients.find((n) => n.nutrientId === "cp")!;
      expect(cpEntry.stochasticMargin ?? 0).toBeGreaterThan(0);
      expect(cpEntry.value - (cpEntry.stochasticMargin ?? 0)).toBeGreaterThanOrEqual(17 - 1e-4);
    });
  });
});
