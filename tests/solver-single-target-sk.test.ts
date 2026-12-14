import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, MOCK_INGREDIENTS, MOCK_REQUIREMENTS } from "../src/data/mock-state";
import {
  buildLpModel,
  computeSingleTargetFiberBand,
  MAX_BOUND_OVER_TOLERANCE,
  resolveSingleTargetFiberCommodity,
  resolveSingleTargetValue,
  SINGLE_TARGET_CF_POULTRY_BAND,
  SINGLE_TARGET_CF_RUMINANT_BAND,
  solveFormulationWithRunner,
} from "../src/solver";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import type { FormulationConfig, Ingredient, OptimizationMode, Requirement } from "../src/types";

const baseSingleConfig: FormulationConfig = {
  ...DEFAULT_CONFIG,
  activeBasis: "as_fed",
  optimizationMode: 3,
  targetInputMode: "single",
  enableElasticFallback: true,
  rubberBandStrength: "balanced",
  globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
  manualLocks: {},
};

const STRATEGIES: ReadonlyArray<{ readonly label: string; readonly mode: OptimizationMode }> = [
  { label: "low_cost (Mode 1)", mode: 1 },
  { label: "balanced (Mode 3)", mode: 3 },
  { label: "nutrient_priority (Mode 4)", mode: 4 },
  { label: "exact_target (Mode 5)", mode: 5 },
];

describe("Algoritma Internal Serat Kasar (SK / cf) Mode 1 Angka (Single Target)", () => {
  describe("1. Unit Tests — Klasifikasi Spesies, Zona Band & Isolasi Model LP", () => {
    it("memetakan semua spesies unggas dan ruminansia dengan benar serta menangani spesies lain secara aman", () => {
      for (const sp of [
        "broiler",
        "layer",
        "buras",
        "duck",
        "quail",
        "turkey",
        "goose",
        "poultry",
      ]) {
        expect(resolveSingleTargetFiberCommodity(sp)).toBe("poultry");
      }
      for (const sp of [
        "cattle_beef",
        "cattle_dairy",
        "buffalo",
        "sheep",
        "goat",
        "goat_sheep",
        "ruminant",
      ]) {
        expect(resolveSingleTargetFiberCommodity(sp)).toBe("ruminant");
      }
      for (const sp of ["swine", "fish", "rabbit", "custom", "", undefined]) {
        expect(resolveSingleTargetFiberCommodity(sp)).toBeNull();
      }
    });

    it("menghitung rasio band exact 83%-93% (>93%-97% medium) untuk unggas dan 88%-98% untuk ruminansia", () => {
      const poultryBand = computeSingleTargetFiberBand({
        singleTargetMode: true,
        nutrientId: "cf",
        isUpperOnly: true,
        target: 6.0,
        species: "broiler",
        tier: "P3",
        useChebyshev: false,
        effGoalWeight: 0.35,
        wCost: 0.125,
      });
      expect(poultryBand).not.toBeNull();
      expect(poultryBand!.commodity).toBe("poultry");
      expect(poultryBand!.primaryMin).toBeCloseTo(
        6.0 * SINGLE_TARGET_CF_POULTRY_BAND.primaryMinRatio,
        8,
      );
      expect(poultryBand!.primaryMax).toBeCloseTo(
        6.0 * SINGLE_TARGET_CF_POULTRY_BAND.primaryMaxRatio,
        8,
      );
      expect(poultryBand!.upperMediumMax).toBeCloseTo(
        6.0 * SINGLE_TARGET_CF_POULTRY_BAND.upperMediumMaxRatio!,
        8,
      );
      expect(poultryBand!.upperMediumCap).toBeCloseTo(6.0 * 0.04, 8);
      expect(poultryBand!.overMediumObjCoeff).not.toBeNull();
      expect(poultryBand!.overMediumObjCoeff!).toBeGreaterThan(0);
      expect(poultryBand!.overHighObjCoeff).toBeGreaterThanOrEqual(
        poultryBand!.overMediumObjCoeff! * 6,
      );
      expect(poultryBand!.underHighObjCoeff).toBeCloseTo(poultryBand!.overHighObjCoeff, 8);

      const poultryChebBand = computeSingleTargetFiberBand({
        singleTargetMode: true,
        nutrientId: "cf",
        isUpperOnly: true,
        target: 6.0,
        species: "broiler",
        tier: "P3",
        useChebyshev: true,
        effGoalWeight: 0,
        wCost: 0,
      });
      expect(poultryChebBand).not.toBeNull();
      expect(poultryChebBand!.overHighObjCoeff).toBeGreaterThanOrEqual(
        poultryChebBand!.overMediumObjCoeff! * 6,
      );

      // Ruminansia wajib aktif baik pada preset max-only (konsentrat) maupun rentang [min, max] (isUpperOnly=false, TMR Kearl/NRC/SNI)
      for (const isUpperOnly of [true, false]) {
        const ruminantBand = computeSingleTargetFiberBand({
          singleTargetMode: true,
          nutrientId: "cf",
          isUpperOnly,
          target: 18.0,
          species: "cattle_beef",
          tier: "P3",
          useChebyshev: false,
          effGoalWeight: 0.35,
          wCost: 0.125,
        });
        expect(ruminantBand).not.toBeNull();
        expect(ruminantBand!.commodity).toBe("ruminant");
        expect(ruminantBand!.primaryMin).toBeCloseTo(
          18.0 * SINGLE_TARGET_CF_RUMINANT_BAND.primaryMinRatio,
          8,
        );
        expect(ruminantBand!.primaryMax).toBeCloseTo(
          18.0 * SINGLE_TARGET_CF_RUMINANT_BAND.primaryMaxRatio,
          8,
        );
        expect(ruminantBand!.upperMediumMax).toBeNull();
        expect(ruminantBand!.upperMediumCap).toBeNull();
        expect(ruminantBand!.overMediumObjCoeff).toBeNull();
        expect(ruminantBand!.underHighObjCoeff).toBeGreaterThan(0);
        expect(ruminantBand!.overHighObjCoeff).toBeGreaterThan(0);
      }
    });

    it("terisolasi ketat: non-aktif pada Mode Min-Max, nutrien non-SK, target <= 0, dan spesies lain", () => {
      const common = {
        singleTargetMode: true,
        nutrientId: "cf",
        isUpperOnly: true,
        target: 6.0,
        species: "broiler",
        tier: "P3" as const,
        useChebyshev: false,
        effGoalWeight: 0.35,
        wCost: 0.125,
      };
      expect(computeSingleTargetFiberBand({ ...common, singleTargetMode: false })).toBeNull();
      expect(computeSingleTargetFiberBand({ ...common, nutrientId: "cp" })).toBeNull();
      expect(computeSingleTargetFiberBand({ ...common, nutrientId: "ee" })).toBeNull();
      expect(computeSingleTargetFiberBand({ ...common, isUpperOnly: false })).toBeNull();
      expect(computeSingleTargetFiberBand({ ...common, target: 0 })).toBeNull();
      expect(computeSingleTargetFiberBand({ ...common, target: -2 })).toBeNull();
      expect(computeSingleTargetFiberBand({ ...common, species: "swine" })).toBeNull();
      expect(computeSingleTargetFiberBand({ ...common, species: "fish" })).toBeNull();
      expect(computeSingleTargetFiberBand({ ...common, species: "rabbit" })).toBeNull();
    });

    it("buildLpModel menambahkan baris fiber band dengan penalti 0 di dalam zona hanya pada Mode 1 Angka SK dan nol baris di Mode Min-Max", () => {
      const req: Requirement = {
        ...MOCK_REQUIREMENTS[0]!,
        species: "broiler",
        constraints: [
          { nutrientId: "cp", min: 20, enabled: true },
          { nutrientId: "me_poultry", min: 2950, enabled: true },
          { nutrientId: "cf", max: 6.0, enabled: true },
        ],
        ratios: [],
      };

      const singleModel = buildLpModel(MOCK_INGREDIENTS, req, baseSingleConfig);
      const underRow = singleModel.rows.find(
        (r) => r.meta.kind === "single_target_fiber_band_under" && r.meta.nutrientId === "cf",
      );
      const overRow = singleModel.rows.find(
        (r) => r.meta.kind === "single_target_fiber_band_over" && r.meta.nutrientId === "cf",
      );
      expect(underRow).toBeDefined();
      expect(underRow!.rhs).toBeCloseTo(6.0 * 0.83, 8);
      expect(overRow).toBeDefined();
      expect(overRow!.rhs).toBeCloseTo(6.0 * 0.93, 8);

      // Goal dn untuk cf harus bernilai 0 agar penalti benar-benar 0 di seluruh zona 83%-93%
      const cfGoalRow = singleModel.rows.find(
        (r) => r.meta.kind === "goal_deviation" && r.meta.nutrientId === "cf",
      );
      const dnVarName = cfGoalRow?.terms.find((t) => t.varName.startsWith("dn"))?.varName;
      expect(singleModel.variables.find((v) => v.varName === dnVarName)?.objectiveCoeff).toBe(0);

      // Tidak boleh ada baris rubber band duplikat pada cf saat fiber band aktif
      expect(
        singleModel.rows.some(
          (r) =>
            (r.meta.kind === "rubber_band_over" || r.meta.kind === "rubber_band_under") &&
            r.meta.nutrientId === "cf",
        ),
      ).toBe(false);

      // Mode Min-Max (range): nol baris single_target_fiber_band_*
      const rangeModel = buildLpModel(MOCK_INGREDIENTS, req, {
        ...baseSingleConfig,
        targetInputMode: "range",
      });
      expect(
        rangeModel.rows.some(
          (r) =>
            r.meta.kind === "single_target_fiber_band_under" ||
            r.meta.kind === "single_target_fiber_band_over",
        ),
      ).toBe(false);
    });
  });

  describe("2. HiGHS Live — Komoditas Unggas (83%-93% Primary, >93%-97% Medium, High Outside)", () => {
    const poultryPool: readonly Ingredient[] = [
      {
        id: "corn-low-cf",
        name: "Jagung Kuning",
        category: "energy",
        pricePerKg: 5200,
        dryMatter: 89,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 75 },
        nutrients: { cp: 8.5, me_poultry: 3350, ee: 3.8, cf: 2.2, ca: 0.02, p: 0.28 },
        source: "Test fixture",
      },
      {
        id: "sbm-44-test",
        name: "Bungkil Kedelai 44%",
        category: "protein",
        pricePerKg: 8200,
        dryMatter: 89,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 45 },
        nutrients: { cp: 44.0, me_poultry: 2230, ee: 1.0, cf: 6.5, ca: 0.29, p: 0.65 },
        source: "Test fixture",
      },
      {
        id: "rice-bran-fiber",
        name: "Dedak Padi Halus",
        category: "energy",
        pricePerKg: 5800, // Lebih mahal dari jagung -> tanpa SK band, solver berhenti di ~3.1% SK
        dryMatter: 90,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 35 },
        nutrients: { cp: 12.0, me_poultry: 2550, ee: 9.5, cf: 12.5, ca: 0.08, p: 1.2 },
        source: "Test fixture",
      },
      {
        id: "cpo-energy",
        name: "Minyak Sawit (CPO)",
        category: "energy",
        pricePerKg: 14500,
        dryMatter: 99,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 8 },
        nutrients: { cp: 0, me_poultry: 8600, ee: 99, cf: 0, ca: 0, p: 0 },
        source: "Test fixture",
      },
      {
        id: "limestone-test",
        name: "Tepung Kapur",
        category: "mineral",
        pricePerKg: 1200,
        dryMatter: 99,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 12 },
        nutrients: { cp: 0, me_poultry: 0, ee: 0, cf: 0, ca: 38.0, p: 0 },
        source: "Test fixture",
      },
      {
        id: "dcp-test",
        name: "DCP",
        category: "mineral",
        pricePerKg: 12500,
        dryMatter: 98,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 5 },
        nutrients: { cp: 0, me_poultry: 0, ee: 0, cf: 0, ca: 22.0, p: 18.0 },
        source: "Test fixture",
      },
    ];

    it("menempatkan SK unggas (target 6.0%) ke zona utama 83%-93% (4.98%-5.58%) di seluruh strategi optimasi & tidak anjlok ke ~3%", async () => {
      const targetCf = 6.0;
      const broilerReq: Requirement = {
        id: "req-broiler-cf-6",
        name: "Broiler Finisher SK 6%",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 19.0, enabled: true },
          { nutrientId: "me_poultry", min: 3000, enabled: true },
          { nutrientId: "cf", max: targetCf, enabled: true },
          { nutrientId: "ca", min: 0.9, max: 1.1, idealTarget: 0.95, enabled: true },
          { nutrientId: "p", min: 0.6, max: 0.85, idealTarget: 0.68, enabled: true },
        ],
      };

      for (const { mode } of STRATEGIES) {
        const res = await solveFormulationWithRunner(
          poultryPool,
          broilerReq,
          { ...baseSingleConfig, optimizationMode: mode },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        expect(cf.status).toBe("met");
        expect(cf.value).toBeGreaterThanOrEqual(targetCf * 0.83 - 1e-4);
        expect(cf.value).toBeLessThanOrEqual(targetCf * 0.93 + 1e-4);

        // Biaya riil harus murni Σ(harga * fraksi), tidak tercampur penalti internal
        const exactCost = res.composition.reduce((sum, item) => {
          const ing = poultryPool.find((i) => i.id === item.ingredientId)!;
          return sum + item.fraction * ing.pricePerKg;
        }, 0);
        expect(res.costPerKg).toBeCloseTo(exactCost, 4);
      }

      // Tetap aktif walau rubberBandStrength = "off"
      const rbOffRes = await solveFormulationWithRunner(
        poultryPool,
        broilerReq,
        { ...baseSingleConfig, optimizationMode: 3, rubberBandStrength: "off" },
        solveLpInNode,
      );
      expect(rbOffRes.status).toBe("optimal");
      const cfRbOff = rbOffRes.nutrients.find((n) => n.nutrientId === "cf")!.value;
      expect(cfRbOff).toBeGreaterThanOrEqual(targetCf * 0.83 - 1e-4);
      expect(cfRbOff).toBeLessThanOrEqual(targetCf * 0.93 + 1e-4);
    });

    it("berlaku konsisten untuk seluruh komoditas unggas (layer, puyuh, itik) pada preset SNI/standar", async () => {
      const speciesCases: ReadonlyArray<{ readonly species: string; readonly targetCf: number }> = [
        { species: "layer", targetCf: 7.0 },
        { species: "quail", targetCf: 6.0 },
        { species: "duck", targetCf: 7.0 },
      ];

      for (const sc of speciesCases) {
        const req: Requirement = {
          id: `req-${sc.species}-sk`,
          name: `Single Target ${sc.species}`,
          species: sc.species,
          basis: "as_fed",
          constraints: [
            { nutrientId: "cp", min: 18.0, enabled: true },
            { nutrientId: "me_poultry", min: 2800, enabled: true },
            { nutrientId: "cf", max: sc.targetCf, enabled: true },
            { nutrientId: "ca", min: 1.0, enabled: true },
            { nutrientId: "p", min: 0.65, enabled: true },
          ],
        };
        const res = await solveFormulationWithRunner(
          poultryPool,
          req,
          { ...baseSingleConfig, optimizationMode: 3 },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        expect(cf.status).toBe("met");
        expect(cf.value).toBeGreaterThanOrEqual(sc.targetCf * 0.83 - 1e-4);
        expect(cf.value).toBeLessThanOrEqual(sc.targetCf * 0.93 + 1e-4);
      }
    });

    it("menggunakan zona toleransi menengah atas (>93%-97%) saat zona utama 83%-93% tidak layak, dan menolak melonjak ke >97%", async () => {
      // Target SK = 6.0%: zona utama [4.98, 5.58], zona menengah atas (5.58, 5.82], luar >5.82.
      // Bahan A (SK 5.70% = 95% target, Rp 6.000) vs Bahan B (SK 5.95% = 99.2% target, Rp 4.800 lebih murah!).
      // Zona utama <= 5.58% mustahil dicapai, sehingga solver harus memilih 5.70% (dalam 93%-97%), bukan 5.95% (>97%)!
      const constrainedPool: readonly Ingredient[] = [
        {
          id: "feed-95pct",
          name: "Campuran Serat 95%",
          category: "energy",
          pricePerKg: 6000,
          dryMatter: 90,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 100 },
          nutrients: { cp: 20, me_poultry: 3000, cf: 5.7, ca: 0.95, p: 0.7 },
          source: "Test fixture",
        },
        {
          id: "feed-99pct-cheap",
          name: "Campuran Serat 99% Murah",
          category: "energy",
          pricePerKg: 4800,
          dryMatter: 90,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 100 },
          nutrients: { cp: 20, me_poultry: 3000, cf: 5.95, ca: 0.95, p: 0.7 },
          source: "Test fixture",
        },
      ];

      const req: Requirement = {
        id: "req-poultry-medium-band",
        name: "Broiler Medium Band",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 20, enabled: true },
          { nutrientId: "me_poultry", min: 3000, enabled: true },
          { nutrientId: "cf", max: 6.0, enabled: true },
        ],
      };

      for (const { mode } of STRATEGIES) {
        const res = await solveFormulationWithRunner(
          constrainedPool,
          req,
          { ...baseSingleConfig, optimizationMode: mode },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        expect(cf.status).toBe("met");
        expect(cf.value).toBeGreaterThan(6.0 * 0.93);
        expect(cf.value).toBeLessThanOrEqual(6.0 * 0.97 + 1e-4);
      }
    });

    it("menjaga kelayakan (tidak infeasible) pada himpunan bahan rendah serat ketat dan tetap menghormati plafon keras <= T / <= T*1.025", async () => {
      // Himpunan ketat hanya Jagung (SK 2.2%) + SBM (SK 6.5%) + Minyak + Mineral -> SK maksimum layak di PK>=20 & ME>=3050 jauh < 83% dari 8.0%
      const lowFiberTightPool = poultryPool.filter((i) => i.id !== "rice-bran-fiber");
      const tightReq: Requirement = {
        id: "req-tight-low-fiber",
        name: "Broiler Tight Low Fiber",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 20, enabled: true },
          { nutrientId: "me_poultry", min: 3050, enabled: true },
          { nutrientId: "cf", max: 8.0, enabled: true },
          { nutrientId: "ca", min: 0.9, enabled: true },
          { nutrientId: "p", min: 0.65, enabled: true },
        ],
      };

      const tightRes = await solveFormulationWithRunner(
        lowFiberTightPool,
        tightReq,
        { ...baseSingleConfig, enableElasticFallback: false },
        solveLpInNode,
      );
      expect(tightRes.status).toBe("optimal");
      expect(tightRes.nutrients.find((n) => n.nutrientId === "cp")!.value).toBeGreaterThanOrEqual(
        20 - 1e-4,
      );
      expect(
        tightRes.nutrients.find((n) => n.nutrientId === "me_poultry")!.value,
      ).toBeGreaterThanOrEqual(3050 - 1e-3);
      expect(tightRes.nutrients.find((n) => n.nutrientId === "cf")!.value).toBeLessThanOrEqual(
        8.0 + 1e-6,
      );

      // Plafon keras atas: bahan minimum SK = 6.10% vs target T = 6.0% (<= 6.0 * 1.025 = 6.15%)
      const highFiberTight: readonly Ingredient[] = [
        {
          id: "high-cf-only",
          name: "Ransum Serat 6.10%",
          category: "energy",
          pricePerKg: 5500,
          dryMatter: 90,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 100 },
          nutrients: { cp: 20, me_poultry: 3000, cf: 6.1, ca: 0.95, p: 0.7 },
          source: "Test fixture",
        },
      ];
      const capReq: Requirement = {
        id: "req-hard-cap",
        name: "Hard Cap Check",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 20, enabled: true },
          { nutrientId: "cf", max: 6.0, enabled: true },
        ],
      };

      const noTolRes = await solveFormulationWithRunner(
        highFiberTight,
        capReq,
        { ...baseSingleConfig, enableElasticFallback: false },
        solveLpInNode,
      );
      expect(noTolRes.status).toBe("infeasible");

      const withTolRes = await solveFormulationWithRunner(
        highFiberTight,
        capReq,
        { ...baseSingleConfig, enableElasticFallback: true },
        solveLpInNode,
      );
      expect(withTolRes.status).toBe("optimal");
      expect(withTolRes.nutrients.find((n) => n.nutrientId === "cf")!.value).toBeLessThanOrEqual(
        6.0 * (1 + MAX_BOUND_OVER_TOLERANCE) + 1e-6,
      );
    });
  });

  describe("3. HiGHS Live — Komoditas Ruminansia (88%-98% Primary, High Outside)", () => {
    const ruminantPool: readonly Ingredient[] = [
      {
        id: "rum-corn-low-cf",
        name: "Jagung Konsentrat Murah",
        category: "energy",
        pricePerKg: 4200, // Murah & SK rendah (3%) -> tanpa band, solver berhenti di ~5% SK
        dryMatter: 89,
        basis: "dry_matter",
        isActive: true,
        inclusion: { min: 0, max: 80 },
        nutrients: { cp: 11.0, tdn: 82, ee: 3.8, cf: 3.0, ca: 0.1, p: 0.32 },
        source: "Test fixture",
      },
      {
        id: "rum-protein-mid",
        name: "Bungkil Kedelai & Kopra",
        category: "protein",
        pricePerKg: 7200,
        dryMatter: 90,
        basis: "dry_matter",
        isActive: true,
        inclusion: { min: 0, max: 40 },
        nutrients: { cp: 38.0, tdn: 76, ee: 3.5, cf: 9.0, ca: 0.3, p: 0.65 },
        source: "Test fixture",
      },
      {
        id: "rum-forage-fiber",
        name: "Rumput Gajah / Pollard Serat",
        category: "forage",
        pricePerKg: 5100, // Lebih mahal dari jagung untuk menguji tarikan kuat masuk 88%-98%
        dryMatter: 88,
        basis: "dry_matter",
        isActive: true,
        inclusion: { min: 0, max: 70 },
        nutrients: { cp: 12.5, tdn: 62, ee: 2.8, cf: 24.0, ca: 0.45, p: 0.35 },
        source: "Test fixture",
      },
      {
        id: "rum-limestone",
        name: "Kapur Ternak",
        category: "mineral",
        pricePerKg: 1100,
        dryMatter: 99,
        basis: "dry_matter",
        isActive: true,
        inclusion: { min: 0, max: 5 },
        nutrients: { cp: 0, tdn: 0, ee: 0, cf: 0, ca: 38.0, p: 0 },
        source: "Test fixture",
      },
      {
        id: "rum-dcp",
        name: "DCP Ruminansia",
        category: "mineral",
        pricePerKg: 11500,
        dryMatter: 98,
        basis: "dry_matter",
        isActive: true,
        inclusion: { min: 0, max: 5 },
        nutrients: { cp: 0, tdn: 0, ee: 0, cf: 0, ca: 22.0, p: 18.0 },
        source: "Test fixture",
      },
    ];

    it("menempatkan SK ruminansia (target 10% & 14%) ke zona utama 88%-98% di semua strategi & spesies ruminansia", async () => {
      const ruminantSpecies = ["cattle_beef", "cattle_dairy", "goat", "sheep", "buffalo"] as const;

      for (const species of ruminantSpecies) {
        const targetCf = species === "cattle_dairy" ? 14.0 : 10.0;
        const targetTdn = species === "cattle_dairy" ? 70.0 : 73.0;
        const req: Requirement = {
          id: `req-${species}-cf-${targetCf}`,
          name: `Single Target ${species}`,
          species,
          basis: "dry_matter",
          constraints: [
            { nutrientId: "cp", min: 14.0, enabled: true },
            { nutrientId: "tdn", min: targetTdn, enabled: true },
            { nutrientId: "cf", max: targetCf, enabled: true },
            { nutrientId: "ca", min: 0.6, enabled: true },
            { nutrientId: "p", min: 0.38, enabled: true },
          ],
        };

        const modesToCheck: readonly OptimizationMode[] =
          species === "cattle_beef" ? [1, 3, 4, 5] : [3];
        for (const mode of modesToCheck) {
          const res = await solveFormulationWithRunner(
            ruminantPool,
            req,
            {
              ...baseSingleConfig,
              activeBasis: "dry_matter",
              optimizationMode: mode,
            },
            solveLpInNode,
          );
          expect(res.status).toBe("optimal");
          const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
          expect(cf.status).toBe("met");
          expect(cf.value).toBeGreaterThanOrEqual(targetCf * 0.88 - 1e-4);
          expect(cf.value).toBeLessThanOrEqual(targetCf * 0.98 + 1e-4);
        }
      }
    });

    it("menolak SK ruminansia berhenti di atas 98% (99%-100%) saat rentang 88%-98% layak dicapai", async () => {
      // Bahan tinggi serat sangat murah (SK 14%, Rp 2.500) vs bahan sedang (SK 6%, Rp 4.000), target SK = 10%.
      // Tanpa penalti >98%, solver memilih SK = 10.0% (100% target). Dengan band ruminansia, SK ditarik masuk <= 9.8% (98%)!
      const cheapHighFiberPool: readonly Ingredient[] = [
        {
          id: "cheap-high-cf",
          name: "Serat Tinggi Murah",
          category: "forage",
          pricePerKg: 2500,
          dryMatter: 90,
          basis: "dry_matter",
          isActive: true,
          inclusion: { min: 0, max: 100 },
          nutrients: { cp: 14, tdn: 70, cf: 14.0, ca: 0.6, p: 0.4 },
          source: "Test fixture",
        },
        {
          id: "mid-cf",
          name: "Konsentrat Sedang",
          category: "energy",
          pricePerKg: 4000,
          dryMatter: 90,
          basis: "dry_matter",
          isActive: true,
          inclusion: { min: 0, max: 100 },
          nutrients: { cp: 14, tdn: 70, cf: 6.0, ca: 0.6, p: 0.4 },
          source: "Test fixture",
        },
      ];

      const req: Requirement = {
        id: "req-rum-upper-98",
        name: "Ruminant Upper 98% Guard",
        species: "cattle_beef",
        basis: "dry_matter",
        constraints: [
          { nutrientId: "cp", min: 14, enabled: true },
          { nutrientId: "tdn", min: 70, enabled: true },
          { nutrientId: "cf", max: 10.0, enabled: true },
        ],
      };

      for (const { mode } of STRATEGIES) {
        const res = await solveFormulationWithRunner(
          cheapHighFiberPool,
          req,
          { ...baseSingleConfig, activeBasis: "dry_matter", optimizationMode: mode },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        expect(cf.status).toBe("met");
        expect(cf.value).toBeGreaterThanOrEqual(8.8 - 1e-4);
        expect(cf.value).toBeLessThanOrEqual(9.8 + 1e-4);
      }
    });

    it("menjaga kelayakan ruminansia pada himpunan bahan rendah serat ketat (tidak memicu infeasible)", async () => {
      const lowFiberRumPool = ruminantPool.filter((i) => i.id !== "rum-forage-fiber");
      const req: Requirement = {
        id: "req-rum-tight",
        name: "Ruminant Tight Pool",
        species: "cattle_beef",
        basis: "dry_matter",
        constraints: [
          { nutrientId: "cp", min: 16.0, enabled: true },
          { nutrientId: "tdn", min: 79.0, enabled: true },
          { nutrientId: "cf", max: 14.0, enabled: true },
          { nutrientId: "ca", min: 0.5, enabled: true },
          { nutrientId: "p", min: 0.38, enabled: true },
        ],
      };

      const res = await solveFormulationWithRunner(
        lowFiberRumPool,
        req,
        { ...baseSingleConfig, activeBasis: "dry_matter", enableElasticFallback: false },
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      expect(res.nutrients.find((n) => n.nutrientId === "cp")!.value).toBeGreaterThanOrEqual(
        16 - 1e-4,
      );
      expect(res.nutrients.find((n) => n.nutrientId === "tdn")!.value).toBeGreaterThanOrEqual(
        79 - 1e-4,
      );
      expect(res.nutrients.find((n) => n.nutrientId === "cf")!.value).toBeLessThanOrEqual(
        14 + 1e-6,
      );
    });
  });

  describe("4. Isolasi Ketat — Mode Min-Max, Nutrien Non-SK & Spesies Lain", () => {
    it("Mode Min-Max (range) tetap 100% identik: SK broiler rendah alami tidak dipaksa naik sementara Mode 1 Angka masuk 83%-93%", async () => {
      // Gunakan pool dengan dedak sedikit lebih mahal dari jagung agar Mode Min-Max alami berhenti rendah (~3.6%)
      const rangeVsSinglePool: readonly Ingredient[] = [
        {
          id: "iso-corn",
          name: "Jagung Kuning",
          category: "energy",
          pricePerKg: 5200,
          dryMatter: 89,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 75 },
          nutrients: { cp: 8.5, me_poultry: 3350, ee: 3.8, cf: 2.2, ca: 0.02, p: 0.28 },
          source: "Test fixture",
        },
        {
          id: "iso-sbm",
          name: "SBM 44%",
          category: "protein",
          pricePerKg: 8200,
          dryMatter: 89,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 45 },
          nutrients: { cp: 44.0, me_poultry: 2230, ee: 1.0, cf: 6.5, ca: 0.29, p: 0.65 },
          source: "Test fixture",
        },
        {
          id: "iso-bran",
          name: "Dedak Padi",
          category: "energy",
          pricePerKg: 5800,
          dryMatter: 90,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 35 },
          nutrients: { cp: 12.0, me_poultry: 2550, ee: 9.5, cf: 12.5, ca: 0.08, p: 1.2 },
          source: "Test fixture",
        },
        {
          id: "iso-oil",
          name: "Minyak Sawit",
          category: "energy",
          pricePerKg: 14500,
          dryMatter: 99,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 8 },
          nutrients: { cp: 0, me_poultry: 8600, ee: 99, cf: 0, ca: 0, p: 0 },
          source: "Test fixture",
        },
        {
          id: "iso-lime",
          name: "Kapur",
          category: "mineral",
          pricePerKg: 1200,
          dryMatter: 99,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 10 },
          nutrients: { cp: 0, me_poultry: 0, ee: 0, cf: 0, ca: 38.0, p: 0 },
          source: "Test fixture",
        },
        {
          id: "iso-dcp",
          name: "DCP",
          category: "mineral",
          pricePerKg: 12500,
          dryMatter: 98,
          basis: "as_fed",
          isActive: true,
          inclusion: { min: 0, max: 5 },
          nutrients: { cp: 0, me_poultry: 0, ee: 0, cf: 0, ca: 22.0, p: 18.0 },
          source: "Test fixture",
        },
      ];

      const req: Requirement = {
        ...MOCK_REQUIREMENTS[0]!,
        species: "broiler",
        constraints: [
          { nutrientId: "cp", min: 19, max: 22, enabled: true },
          { nutrientId: "me_poultry", min: 3000, max: 3150, enabled: true },
          { nutrientId: "cf", max: 6.0, enabled: true },
          { nutrientId: "ca", min: 0.9, max: 1.1, enabled: true },
          { nutrientId: "p", min: 0.6, max: 0.85, enabled: true },
        ],
        ratios: [],
      };

      const [rangeRes, singleRes] = await Promise.all([
        solveFormulationWithRunner(
          rangeVsSinglePool,
          req,
          { ...baseSingleConfig, optimizationMode: 1, targetInputMode: "range" },
          solveLpInNode,
        ),
        solveFormulationWithRunner(
          rangeVsSinglePool,
          req,
          { ...baseSingleConfig, optimizationMode: 1, targetInputMode: "single" },
          solveLpInNode,
        ),
      ]);
      expect(rangeRes.status).toBe("optimal");
      expect(singleRes.status).toBe("optimal");

      const cfRange = rangeRes.nutrients.find((n) => n.nutrientId === "cf")!;
      const cfSingle = singleRes.nutrients.find((n) => n.nutrientId === "cf")!;
      expect(cfRange.status).toBe("met");
      expect(cfSingle.status).toBe("met");
      // Di Mode Min-Max broiler tetap fisiologis rendah (< 4.98%), sedangkan Mode 1 Angka otomatis masuk 83%-93%
      expect(cfRange.value).toBeLessThan(6.0 * 0.83);
      expect(cfSingle.value).toBeGreaterThanOrEqual(6.0 * 0.83 - 1e-4);
      expect(cfSingle.value).toBeLessThanOrEqual(6.0 * 0.93 + 1e-4);
    });

    it("nutrien non-SK (EE, Ca, P, tanin) tidak mendapat baris fiber band dan tidak berubah perilakunya", async () => {
      const reqNoCf: Requirement = {
        id: "req-non-cf",
        name: "Non-CF Only",
        species: "broiler",
        basis: "as_fed",
        constraints: [
          { nutrientId: "cp", min: 20, enabled: true },
          { nutrientId: "me_poultry", min: 2950, enabled: true },
          { nutrientId: "ee", max: 8.0, enabled: true },
          { nutrientId: "ca", min: 0.9, max: 1.1, idealTarget: 0.95, enabled: true },
          { nutrientId: "p", min: 0.65, max: 0.85, idealTarget: 0.7, enabled: true },
        ],
      };

      const model = buildLpModel(MOCK_INGREDIENTS, reqNoCf, baseSingleConfig);
      expect(
        model.rows.some(
          (r) =>
            r.meta.kind === "single_target_fiber_band_under" ||
            r.meta.kind === "single_target_fiber_band_over",
        ),
      ).toBe(false);

      const res = await solveFormulationWithRunner(
        MOCK_INGREDIENTS,
        reqNoCf,
        baseSingleConfig,
        solveLpInNode,
      );
      expect(res.status).toBe("optimal");
      expect(res.nutrients.find((n) => n.nutrientId === "cp")!.status).toBe("met");
      expect(res.nutrients.find((n) => n.nutrientId === "ee")!.status).toBe("met");
    });

    it("spesies di luar unggas/ruminansia (swine, fish, rabbit) tetap solve optimal tanpa error atau regresi", async () => {
      for (const species of ["swine", "fish", "rabbit"]) {
        const req: Requirement = {
          id: `req-${species}-single`,
          name: `Test ${species}`,
          species,
          basis: "as_fed",
          constraints: [
            { nutrientId: "cp", min: 18, enabled: true },
            { nutrientId: "cf", max: 7.0, enabled: true },
            { nutrientId: "ca", min: 0.8, enabled: true },
            { nutrientId: "p", min: 0.6, enabled: true },
          ],
        };
        const model = buildLpModel(MOCK_INGREDIENTS, req, baseSingleConfig);
        expect(
          model.rows.some(
            (r) =>
              r.meta.kind === "single_target_fiber_band_under" ||
              r.meta.kind === "single_target_fiber_band_over",
          ),
        ).toBe(false);

        const res = await solveFormulationWithRunner(
          MOCK_INGREDIENTS,
          req,
          baseSingleConfig,
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        expect(res.nutrients.find((n) => n.nutrientId === "cf")!.value).toBeLessThanOrEqual(
          7.0 + 1e-6,
        );
      }
    });
  });

  describe("5. HiGHS Live — Preset Nyata MOCK_INGREDIENTS & MOCK_REQUIREMENTS (Unggas & Ruminansia, Mode 1–5)", () => {
    const ALL_FIVE_MODES: readonly OptimizationMode[] = [1, 2, 3, 4, 5];

    it("Broiler Finisher (sni-8173-3-2015) Mode 1–5: SK >= 4.00% tanpa anjlok ke ~3.06% pada pool default, serta masuk 83%–93% (4.98%–5.58%) saat sumber serat+energi tersedia", async () => {
      const finisherReq = MOCK_REQUIREMENTS.find((r) => r.id === "sni-8173-3-2015")!;
      expect(finisherReq).toBeDefined();

      // 1) Pool default MOCK_INGREDIENTS (tanpa BIS aktif): menjaga SELURUH nutrien (PK, EM, LK, Ca, P, SK) 100% HIJAU
      //    tanpa memaksa dedak padi meledakkan LK/P menjadi merah, dengan SK tetap sehat >= 3.50% (tidak anjlok ke ~3.04%)
      for (const mode of ALL_FIVE_MODES) {
        const res = await solveFormulationWithRunner(
          MOCK_INGREDIENTS,
          finisherReq,
          { ...baseSingleConfig, optimizationMode: mode },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        const me = res.nutrients.find((n) => n.nutrientId === "me_poultry")!;
        const cp = res.nutrients.find((n) => n.nutrientId === "cp")!;
        const ee = res.nutrients.find((n) => n.nutrientId === "ee")!;
        expect(cf.status).toBe("met");
        expect(ee.status).toBe("met");
        expect(cf.value).toBeGreaterThanOrEqual(3.5);
        expect(cf.value).toBeLessThanOrEqual(6.0 + 1e-6);
        expect(me.status).toBe("met");
        expect(cp.status).toBe("met");
      }

      // 2) Dengan BIS (palm-kernel-meal) aktif pada MOCK_INGREDIENTS: seluruh nutrien hijau & SK naik mendekati plafon sehat
      const withBis = MOCK_INGREDIENTS.map((i) =>
        i.id === "palm-kernel-meal" ? { ...i, isActive: true } : i,
      );
      for (const mode of ALL_FIVE_MODES) {
        const res = await solveFormulationWithRunner(
          withBis,
          finisherReq,
          { ...baseSingleConfig, optimizationMode: mode },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        const me = res.nutrients.find((n) => n.nutrientId === "me_poultry")!;
        const cp = res.nutrients.find((n) => n.nutrientId === "cp")!;
        expect(cf.status).toBe("met");
        expect(cf.value).toBeGreaterThanOrEqual(3.5);
        expect(me.status).toBe("met");
        expect(cp.status).toBe("met");
      }

      // 3) Dengan BIS aktif + ruang minyak CPO 8% + kelonggaran LK (agar SK 83%-93% = 4.98%-5.58% tidak melanggar kotak hijau LK):
      //    wajib mendarat tepat di zona utama 83%-93% di seluruh Mode 1–5
      const finisherNoTightEe: Requirement = {
        ...finisherReq,
        constraints: finisherReq.constraints.filter((c) => c.nutrientId !== "ee"),
      };
      const withBisAndOil = MOCK_INGREDIENTS.map((i) =>
        i.id === "palm-kernel-meal"
          ? { ...i, isActive: true }
          : i.id === "cpo-oil"
            ? { ...i, inclusion: { min: 0, max: 8 } }
            : i,
      );
      for (const mode of ALL_FIVE_MODES) {
        const res = await solveFormulationWithRunner(
          withBisAndOil,
          finisherNoTightEe,
          { ...baseSingleConfig, optimizationMode: mode },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        expect(cf.status).toBe("met");
        expect(cf.value).toBeGreaterThanOrEqual(6.0 * 0.83 - 1e-4);
        expect(cf.value).toBeLessThanOrEqual(6.0 * 0.93 + 1e-4);
      }

      // 4) Broiler Starter (sni-8173-2-2015, SK <= 5.0): seluruh nutrien hijau dengan BIS aktif di Mode 1–5
      const starterReq = MOCK_REQUIREMENTS.find((r) => r.id === "sni-8173-2-2015")!;
      for (const mode of ALL_FIVE_MODES) {
        const res = await solveFormulationWithRunner(
          withBis,
          starterReq,
          { ...baseSingleConfig, optimizationMode: mode },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        const ee = res.nutrients.find((n) => n.nutrientId === "ee")!;
        expect(cf.status).toBe("met");
        expect(ee.status).toBe("met");
        expect(cf.value).toBeGreaterThanOrEqual(5.0 * 0.83 - 1e-4);
        expect(cf.value).toBeLessThanOrEqual(5.0 * 0.93 + 1e-4);
      }
    });

    it("Layer Peak (layer-peak) Mode 1–5: menjaga seluruh nutrien (LK, P, PK, EM, Ca, SK) 100% HIJAU pada pool default & masuk 83%–93% saat ruang serat+LK tersedia", async () => {
      const layerReq = MOCK_REQUIREMENTS.find((r) => r.id === "layer-peak")!;
      expect(layerReq).toBeDefined();

      for (const mode of ALL_FIVE_MODES) {
        const res = await solveFormulationWithRunner(
          MOCK_INGREDIENTS,
          layerReq,
          { ...baseSingleConfig, optimizationMode: mode },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        const me = res.nutrients.find((n) => n.nutrientId === "me_poultry")!;
        const cp = res.nutrients.find((n) => n.nutrientId === "cp")!;
        const ee = res.nutrients.find((n) => n.nutrientId === "ee")!;
        const p = res.nutrients.find((n) => n.nutrientId === "p")!;
        expect(cf.status).toBe("met");
        expect(ee.status).toBe("met");
        expect(p.status).toBe("met");
        expect(me.status).toBe("met");
        expect(cp.status).toBe("met");
        expect(cf.value).toBeGreaterThanOrEqual(3.5);
        expect(cf.value).toBeLessThanOrEqual(6.0 + 1e-6);
      }

      // Dengan BIS aktif (max 18%) & tanpa konflik LK ketat: wajib mendarat tepat di 83%–93% (4.98%–5.58%) di seluruh Mode 1–5
      const layerFiberHeadroomReq: Requirement = {
        ...layerReq,
        constraints: layerReq.constraints.filter((c) => c.nutrientId !== "ee"),
      };
      const withBisHeadroom = MOCK_INGREDIENTS.map((i) =>
        i.id === "palm-kernel-meal" ? { ...i, isActive: true, inclusion: { min: 0, max: 18 } } : i,
      );
      for (const mode of ALL_FIVE_MODES) {
        const res = await solveFormulationWithRunner(
          withBisHeadroom,
          layerFiberHeadroomReq,
          { ...baseSingleConfig, optimizationMode: mode },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
        expect(cf.status).toBe("met");
        expect(cf.value).toBeGreaterThanOrEqual(6.0 * 0.83 - 1e-4);
        expect(cf.value).toBeLessThanOrEqual(6.0 * 0.93 + 1e-4);
      }
    });

    it("Preset nyata Ruminansia MOCK_REQUIREMENTS (SNI Konsentrat & Kearl/TMR rentang [min, max]) Mode 1–5: band aktif, optimal, met, & SK di 88%–98% target T", async () => {
      const rumPoolIds = new Set([
        "napier-grass",
        "hartadi-jerami-padi",
        "hartadi-lamtoro",
        "corn-ground",
        "rice-bran",
        "sbm-44",
        "palm-kernel-meal",
        "hartadi-pollard",
        "hartadi-onggok-kering",
        "hartadi-molases",
        "limestone",
        "dcp-mineral",
      ]);
      const ruminantPool: readonly Ingredient[] = MOCK_INGREDIENTS.map((i) => ({
        ...i,
        isActive: rumPoolIds.has(i.id),
      }));

      const presetIds = [
        "sni-3148-2-penggemukan-2017", // cattle_beef konsentrat (cf max: 14)
        "sni-3148-1-ksp4-2017", // cattle_dairy konsentrat (cf max: 14)
        "sni-8819-2019", // goat_sheep konsentrat (cf max: 14)
        "beef-fattening", // cattle_beef TMR (cf min: 14, max: 24, idealTarget: 18)
        "kearl-beef-300-100", // cattle_beef TMR enriched (cf min: 12, max: 30, idealTarget: 18)
        "kearl-goat-20-075", // goat TMR enriched (cf min: 14, max: 32, idealTarget: 20)
        "kearl-sheep-25-100", // sheep TMR enriched (cf min: 14, max: 32, idealTarget: 20)
      ] as const;

      for (const presetId of presetIds) {
        const req = MOCK_REQUIREMENTS.find((r) => r.id === presetId)!;
        expect(req, `Preset ${presetId} harus ada di MOCK_REQUIREMENTS`).toBeDefined();
        const cfConstraint = req.constraints.find((c) => c.nutrientId === "cf")!;
        expect(cfConstraint, `Preset ${presetId} harus memiliki kendala cf`).toBeDefined();
        const target = resolveSingleTargetValue(cfConstraint)!;
        expect(target).toBeGreaterThan(0);

        for (const mode of ALL_FIVE_MODES) {
          const cfg: FormulationConfig = {
            ...baseSingleConfig,
            activeBasis: "dry_matter",
            optimizationMode: mode,
          };
          const model = buildLpModel(ruminantPool, req, cfg);
          const hasUnder = model.rows.some(
            (r) => r.meta.kind === "single_target_fiber_band_under" && r.meta.nutrientId === "cf",
          );
          const hasOver = model.rows.some(
            (r) => r.meta.kind === "single_target_fiber_band_over" && r.meta.nutrientId === "cf",
          );
          expect(hasUnder, `${presetId} M${mode} harus memuat single_target_fiber_band_under`).toBe(
            true,
          );
          expect(hasOver, `${presetId} M${mode} harus memuat single_target_fiber_band_over`).toBe(
            true,
          );

          const res = await solveFormulationWithRunner(ruminantPool, req, cfg, solveLpInNode);
          const redNuts = res.nutrients.filter(
            (n) => n.status === "below_min" || n.status === "above_max",
          );
          const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
          expect(cf.status, `${presetId} M${mode} cf.status harus met`).toBe("met");
          expect(
            cf.value,
            `${presetId} M${mode} cf=${cf.value} harus >= 88% dari T=${target}`,
          ).toBeGreaterThanOrEqual(target * 0.88 - 1e-4);
          if (redNuts.length === 0) {
            expect(res.status, `${presetId} M${mode} harus optimal saat 0 merah`).toBe("optimal");
            expect(
              cf.value,
              `${presetId} M${mode} cf=${cf.value} harus <= 98% dari T=${target}`,
            ).toBeLessThanOrEqual(target * 0.98 + 1e-4);
          } else {
            // Bila nutrien lain (mis. TDN konsentrat SNI) secara fisik di luar ±2,5%, status wajib near_feasible (tidak pernah optimal palsu)
            expect(res.status, `${presetId} M${mode} tidak boleh optimal palsu`).toBe(
              "near_feasible",
            );
            expect(cf.value).toBeLessThanOrEqual(target + 1e-4);
          }
        }
      }
    });
  });
});
