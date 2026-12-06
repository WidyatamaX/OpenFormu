import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ResultsPanel } from "../src/components/analytics/ResultsPanel";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
} from "../src/data/mock-state";
import {
  evaluateNutrientTargetStatus,
  MAX_BOUND_OVER_TOLERANCE,
  recommendIngredientsForGapsVerified,
  solveFormulationWithRunner,
} from "../src/solver";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import type { FormulationConfig, FormulationResult, Ingredient, Requirement } from "../src/types";

describe("Perbaikan 4 Poin: Prioritas/Rubber Band, Saran Bahan > 0%, Toleransi Maks +2,5% Global & Status ±2,5%", () => {
  it("Poin 3: Toleransi batas maksimal +2,5% berlaku untuk nutrien non-ANF P2/P3 (mis. LK/ee, Ca, PK), sedangkan P1 max bersifat keras 0%", async () => {
    const baseFeedA: Ingredient = {
      id: "feed-a",
      name: "Konsentrat Lemak Sedang",
      category: "energy",
      pricePerKg: 4500,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 16, ee: 6.1, cf: 8, ca: 1.02, p: 0.5 },
      source: "Fixture",
    };
    const baseFeedB: Ingredient = {
      id: "feed-b",
      name: "Konsentrat Protein",
      category: "protein",
      pricePerKg: 6000,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 28, ee: 6.3, cf: 7, ca: 1.05, p: 0.6 },
      source: "Fixture",
    };

    // Semua bahan punya EE >= 6.1% dan Ca >= 1.02%.
    // Kasus A: EE max = 6.0 (P3, plafon +2,5% = 6.15 >= 6.1) dan Ca max = 1.00 (P2, plafon +2,5% = 1.025 >= 1.02) -> FEASIBLE & OPTIMAL!
    const reqWithin25: Requirement = {
      id: "req-all-max-25",
      name: "Uji Toleransi Maks Semua Nutrien",
      species: "cattle_beef",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 16, enabled: true },
        { nutrientId: "ee", max: 6.0, tier: "P3", enabled: true },
        { nutrientId: "ca", max: 1.0, tier: "P2", enabled: true },
      ],
    };

    const tolCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
    };
    const resWithin = await solveFormulationWithRunner(
      [baseFeedA, baseFeedB],
      reqWithin25,
      tolCfg,
      solveLpInNode,
    );
    expect(resWithin.status).toBe("optimal");
    const eeRes = resWithin.nutrients.find((n) => n.nutrientId === "ee")!;
    const caRes = resWithin.nutrients.find((n) => n.nutrientId === "ca")!;
    expect(eeRes.status).toBe("met");
    expect(eeRes.value).toBeLessThanOrEqual(6.0 * (1 + MAX_BOUND_OVER_TOLERANCE) + 1e-6);
    expect(caRes.status).toBe("met");
    expect(caRes.value).toBeLessThanOrEqual(1.0 * (1 + MAX_BOUND_OVER_TOLERANCE) + 1e-6);

    // Kasus B: Mode No Toleransi (enableElasticFallback: false) menegakkan batas ketat 0% -> infeasible saat EE min 6.1 > 6.0
    const resNoTol = await solveFormulationWithRunner(
      [baseFeedA, baseFeedB],
      reqWithin25,
      { ...tolCfg, enableElasticFallback: false },
      solveLpInNode,
    );
    expect(resNoTol.status).toBe("infeasible");

    // Kasus C: EE max = 5.8 (plafon +2,5% = 5.945 < 6.1) -> ditolak infeasible meski Toleransi Target aktif!
    const reqBeyond25: Requirement = {
      ...reqWithin25,
      id: "req-all-max-beyond-25",
      constraints: [
        { nutrientId: "cp", min: 16, enabled: true },
        { nutrientId: "ee", max: 5.8, tier: "P3", enabled: true },
        { nutrientId: "ca", max: 1.0, tier: "P2", enabled: true },
      ],
    };
    const resBeyond = await solveFormulationWithRunner(
      [baseFeedA, baseFeedB],
      reqBeyond25,
      tolCfg,
      solveLpInNode,
    );
    expect(resBeyond.status).toBe("infeasible");

    // Kasus D: Menaikkan Ca max = 1.0 ke prioritas P1 (Mutlak) mengunci batas keras 0% -> infeasible saat Ca min 1.02 > 1.0 meski Toleransi Target aktif!
    const reqP1MaxHard: Requirement = {
      ...reqWithin25,
      id: "req-p1-max-hard",
      constraints: [
        { nutrientId: "cp", min: 16, enabled: true },
        { nutrientId: "ee", max: 6.0, tier: "P3", enabled: true },
        { nutrientId: "ca", max: 1.0, tier: "P1", enabled: true },
      ],
    };
    const resP1Hard = await solveFormulationWithRunner(
      [baseFeedA, baseFeedB],
      reqP1MaxHard,
      tolCfg,
      solveLpInNode,
    );
    expect(resP1Hard.status).toBe("infeasible");
  });

  it("Poin 2: Saran bahan terverifikasi LP HiGHS selalu terpakai > 0% inklusi dan menolak bahan deadweight 0%", async () => {
    // Pool aktif hanya Jagung + Dedak (defisit PK & Ca untuk Broiler Starter)
    // Tambahkan 1 kandidat overpriced deadweight yang secara heuristik tinggi PK tapi pasti diberi 0% oleh HiGHS
    const deadweightProtein: Ingredient = {
      id: "deadweight-ultra-expensive",
      name: "Bungkil Kedelai Impor Super Mahal",
      category: "protein",
      pricePerKg: 250000,
      dryMatter: 89,
      basis: "as_fed",
      isActive: false,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 46, me_poultry: 2400, cf: 6, ee: 1.5, ca: 0.25, p: 0.65 },
      source: "Fixture",
    };

    const pool: readonly Ingredient[] = [
      ...MOCK_INGREDIENTS.map((ing) => ({
        ...ing,
        isActive: ing.id === "corn-ground" || ing.id === "rice-bran",
      })),
      deadweightProtein,
    ];
    const req = MOCK_REQUIREMENTS[0]!;
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      targetInputMode: "single",
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
    };

    const baseRes = await solveFormulationWithRunner(pool, req, cfg, solveLpInNode);
    const verified = await recommendIngredientsForGapsVerified(
      pool,
      req,
      cfg,
      baseRes,
      MOCK_NUTRIENTS,
      solveLpInNode,
      { maxSuggestions: 3 },
    );

    expect(verified.length).toBeGreaterThan(0);
    // Setiap bahan yang disarankan WAJIB benar-benar masuk > 0% ketika diaktifkan ke solver HiGHS tanpa Anti-Nol!
    for (const sug of verified) {
      expect(sug.estimatedInclusionPct ?? 0).toBeGreaterThan(0);
      const nextPool = pool.map((ing) =>
        ing.id === sug.ingredient.id ? { ...ing, isActive: true } : ing,
      );
      const afterRes = await solveFormulationWithRunner(nextPool, req, cfg, solveLpInNode);
      expect(afterRes.status).not.toBe("infeasible");
      const used = afterRes.composition.find((c) => c.ingredientId === sug.ingredient.id);
      expect(used?.fraction ?? 0).toBeGreaterThan(1e-4);
    }
  });

  it("Poin 4: Status 'Terpenuhi' pada tabel Selisih/Kedekatan hanya berlaku di rentang -2,5% s.d. +2,5% (penyimpangan +14% / +21% ditandai tidak memenuhi)", () => {
    // Cek unit fungsi evaluateNutrientTargetStatus
    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "cp",
        actual: 12.95, // +2.05% dari 12.69 -> Terpenuhi
        min: 12.69,
        species: "cattle_beef",
        allowBoundTolerance: true,
      }).status,
    ).toBe("met");

    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "cp",
        actual: 14.5, // +14.3% dari 12.69 -> Tidak memenuhi (above_max)
        min: 12.69,
        species: "cattle_beef",
        allowBoundTolerance: true,
      }).status,
    ).toBe("above_max");

    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "cf",
        actual: 3.85, // -85% di bawah Maks 26.47 (ruminansia) -> Tidak memenuhi (below_min)
        max: 26.47,
        species: "cattle_beef",
        allowBoundTolerance: true,
      }).status,
    ).toBe("below_min");

    // Pengecualian fisiologis: SK Broiler rendah & ANF (tanin) rendah tetap Terpenuhi
    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "cf",
        actual: 3.1,
        max: 5.0,
        species: "broiler",
        allowBoundTolerance: true,
      }).status,
    ).toBe("met");
    expect(
      evaluateNutrientTargetStatus({
        nutrientId: "tannin",
        actual: 0.05,
        max: 0.5,
        species: "cattle_beef",
        allowBoundTolerance: true,
      }).status,
    ).toBe("met");

    // Verifikasi tampilan ResultsPanel (tabel Capaian Nutrien & kolom Selisih/Kedekatan)
    const req: Requirement = {
      id: "req-table-tol",
      name: "Sapi Potong Uji Tabel",
      species: "cattle_beef",
      basis: "dry_matter",
      constraints: [
        { nutrientId: "cp", min: 12.69, enabled: true },
        { nutrientId: "tdn", min: 64.12, enabled: true },
        { nutrientId: "ee", min: 2.0, max: 6.5, enabled: true },
        { nutrientId: "cf", min: 15.23, max: 26.47, enabled: true },
        { nutrientId: "ca", min: 0.44, max: 1.0, enabled: true },
        { nutrientId: "p", min: 0.3, max: 0.6, enabled: true },
      ],
    };

    const syntheticRes: FormulationResult = {
      status: "near_feasible",
      basis: "dry_matter",
      costPerKg: 4500,
      costPerKgAsFed: 4000,
      batchTotalCost: 400000,
      batchSizeKg: 100,
      composition: [
        {
          ingredientId: "corn-ground",
          fraction: 1,
          asFedFraction: 1,
          weightKg: 100,
          costContribution: 4500,
        },
      ],
      nutrients: [
        { nutrientId: "cp", value: 14.47, min: 12.69, status: "above_max", deviation: 1.78 }, // +14.0%
        { nutrientId: "tdn", value: 77.59, min: 64.12, status: "above_max", deviation: 13.47 }, // +21.0%
        { nutrientId: "ee", value: 5.65, min: 2.0, max: 6.5, status: "met" }, // Tepat Target
        {
          nutrientId: "cf",
          value: 13.86,
          min: 15.23,
          max: 26.47,
          status: "below_min",
          deviation: -1.37,
        }, // -9.0%
        { nutrientId: "ca", value: 0.888, min: 0.44, max: 1.0, status: "met" }, // Tepat Target
        { nutrientId: "p", value: 0.45, min: 0.3, max: 0.6, status: "met" }, // Tepat Target
      ],
      messages: [],
      solvedAt: new Date().toISOString(),
    };

    render(
      <ResultsPanel
        result={syntheticRes}
        ingredients={MOCK_INGREDIENTS}
        allNutrients={MOCK_NUTRIENTS}
        requirement={req}
        config={{ ...DEFAULT_CONFIG, activeBasis: "dry_matter" }}
        decimalPlaces={1}
        simpleMode
        language="id"
        onSetBatchSize={vi.fn()}
        onToggleElastic={vi.fn()}
        onSetManualLock={vi.fn()}
        onClearManualLocks={vi.fn()}
      />,
    );

    const summary = screen.getByLabelText("Ringkasan Capaian Nutrien Hasil Formulasi");
    // Hanya 3 dari 6 nutrien (LK, Ca, P) yang Terpenuhi; PK (+14%), TDN (+21%), dan SK (-9%) TIDAK boleh Terpenuhi!
    expect(within(summary).getByText(/3\/6\s+Terpenuhi/)).toBeInTheDocument();
    expect(within(summary).getByText(/\+14,0%/)).toBeInTheDocument();
    expect(within(summary).getByText(/\+21,0%/)).toBeInTheDocument();
    expect(within(summary).getByText(/-9,0%/)).toBeInTheDocument();
  });

  it("Poin 1: Prioritas & Rubber Band bekerja lembut (soft constraint) menarik nutrien satu batas mendekati target tanpa gagal", async () => {
    const cheapHighCp: Ingredient = {
      id: "cheap-cp",
      name: "Bungkil Lokal Murah",
      category: "protein",
      pricePerKg: 3500,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 26, cf: 6, tdn: 72 },
      source: "Fixture",
    };
    const balancedForage: Ingredient = {
      id: "forage-mid",
      name: "Hijauan Seimbang",
      category: "forage",
      pricePerKg: 3900,
      dryMatter: 90,
      basis: "as_fed",
      isActive: true,
      inclusion: { min: 0, max: 100 },
      nutrients: { cp: 10, cf: 24, tdn: 62 },
      source: "Fixture",
    };

    const req: Requirement = {
      id: "req-soft-pull",
      name: "Uji Soft Constraint Prioritas & Rubber Band",
      species: "cattle_beef",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 14, tier: "P2", enabled: true },
        { nutrientId: "cf", max: 20, tier: "P2", enabled: true },
      ],
    };

    const res = await solveFormulationWithRunner(
      [cheapHighCp, balancedForage],
      req,
      {
        ...DEFAULT_CONFIG,
        optimizationMode: 3,
        targetInputMode: "range",
        rubberBandStrength: "balanced",
        enableElasticFallback: true,
        globalZeroInclusion: { enforceNonZero: false, minIfSelected: 0 },
      },
      solveLpInNode,
    );

    expect(res.status).toBe("optimal");
    const cp = res.nutrients.find((n) => n.nutrientId === "cp")!;
    const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
    // Keduanya ditarik lembut mendekati target (tidak melonjak +25% maupun anjlok jauh di bawah maks)
    expect(cp.value).toBeGreaterThanOrEqual(14 - 1e-4);
    expect(cp.value).toBeLessThanOrEqual(14 * 1.025 + 1e-4);
    expect(cp.status).toBe("met");
    expect(cf.value).toBeLessThanOrEqual(20 * 1.025 + 1e-4);
    expect(cf.value).toBeGreaterThan(15);
  });
});
