import { describe, expect, it } from "vitest";
import { KEARL_REQUIREMENTS, NRC_1988_DAIRY_REQUIREMENTS } from "../src/data/kearl-requirements";
import { DEFAULT_CONFIG, HARTADI_FEEDS, MOCK_INGREDIENTS } from "../src/data/mock-state";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import { solveFormulationWithRunner } from "../src/solver/solveFormulation";
import { computeAsFedFractions, convertRequirementToBasis } from "../src/utils/basis";
import {
  computeDynamicBeefRequirement,
  computeDynamicDairyRequirement,
  type BeefPhysiologicalState,
  type DairyStandard,
} from "../src/utils/cattle-requirements";
import {
  computeCattleNetEnergyGain,
  computeCattleNetEnergyMaintenance,
  computeFatCorrectedMilk4Pct,
  computeKearlLactationRequirement,
  computeSwineDigestibleFat,
  estimateCattleDryMatterIntakePctBw,
  resolveNutrientValue,
} from "../src/utils/equations";

describe("Phase 2 Calculation Audit Fixes (cattle-requirements, equations, basis, kearl-requirements)", () => {
  describe("[M1] Dry Pregnant Dairy Cow DMI, NRC Table 6-5 targets, & NRC labeling", () => {
    it("matches NRC (1988) Table 6-5 concentrations (~12% CP, ~56% TDN, ~0.39% Ca, ~0.24% P) and labels NRC 1988 even when standard defaults to kearl_1982", () => {
      const dry600 = computeDynamicDairyRequirement({
        bodyWeightKg: 600,
        milkKgPerDay: 20,
        fatPct: 4.0,
        standard: "kearl_1982",
        isDryPregnant: true,
      });

      // DMI scales by 0.0828 * BW^0.75 (~1.67% BW for 600 kg = 10.04 kg), not inflated 2.0% BW (12 kg)
      expect(dry600.dmiKg).toBeGreaterThan(9.5);
      expect(dry600.dmiKg).toBeLessThan(10.5);

      const cp = dry600.requirement.constraints.find((c) => c.nutrientId === "cp")!;
      const tdn = dry600.requirement.constraints.find((c) => c.nutrientId === "tdn")!;
      const ca = dry600.requirement.constraints.find((c) => c.nutrientId === "ca")!;
      const p = dry600.requirement.constraints.find((c) => c.nutrientId === "p")!;

      expect(cp.min).toBeCloseTo(12.0, 1);
      expect(tdn.min).toBeCloseTo(56.0, 1);
      expect(ca.min).toBeCloseTo(0.39, 2);
      expect(p.min).toBeCloseTo(0.24, 2);

      // Must never mislabel NRC dry pregnant calculation as Kearl 1982
      expect(dry600.requirement.name).toContain("NRC (1988) Dry Pregnant");
      expect(dry600.requirement.name).not.toContain("Kearl");
      expect(dry600.requirement.nameEn).toContain("NRC (1988) Dry Pregnant");
      expect(dry600.requirement.nameEn).not.toContain("Kearl");
      expect(dry600.sourceLabel).toContain("NRC 1988");
      expect(dry600.sourceLabel).not.toContain("Kearl");
      expect(dry600.requirement.source).toContain("NRC 1988");
      expect(dry600.requirement.source).not.toContain("Kearl");
      expect(dry600.requirement.dynamicCalculation?.standardName).toBe("NRC (1988) Dry Pregnant");

      // CP step explicitly documents NRC Table 6-5 floor when raw Table 6-3 CP% < 12%
      const cpStep = dry600.requirement.dynamicCalculation!.steps.find(
        (s) => s.nutrientId === "cp",
      )!;
      expect(cpStep.formulaText).toContain("floor 12% BK");

      // Across all mature & extrapolated dry weights (200..900 kg), TDN stays ~56% and CP stays >= 12%
      for (const bw of [200, 300, 400, 500, 600, 700, 800, 900]) {
        const res = computeDynamicDairyRequirement({
          bodyWeightKg: bw,
          milkKgPerDay: 0,
          fatPct: 4.0,
          isDryPregnant: true,
        });
        const tdnMin = res.requirement.constraints.find((c) => c.nutrientId === "tdn")!.min!;
        const cpMin = res.requirement.constraints.find((c) => c.nutrientId === "cp")!.min!;
        expect(tdnMin).toBeGreaterThanOrEqual(55.5);
        expect(tdnMin).toBeLessThanOrEqual(56.5);
        expect(cpMin).toBeGreaterThanOrEqual(12.0);
      }
    });
  });

  describe("[M2] Ca:P idealTarget ratio consistency across dynamic & static Kearl/NRC presets", () => {
    it("maintains ratioMin <= ca.idealTarget / p.idealTarget <= ratioMax across all dynamic beef & dairy grids", () => {
      const states: BeefPhysiologicalState[] = [
        "growth",
        "gestation_heifer",
        "gestation_cow",
        "work_moderate",
        "work_heavy",
      ];
      for (const state of states) {
        const adgs = state === "growth" ? [0, 0.5, 1.0, 1.2, 1.5] : [0];
        for (const bw of [80, 150, 250, 350, 450, 600, 900]) {
          for (const adg of adgs) {
            const { requirement } = computeDynamicBeefRequirement({
              bodyWeightKg: bw,
              adgKgPerDay: adg,
              physiologicalState: state,
            });
            const ca = requirement.constraints.find((c) => c.nutrientId === "ca")!;
            const p = requirement.constraints.find((c) => c.nutrientId === "p")!;
            const ratio = requirement.ratios!.find((r) => r.numerator === "ca")!;
            expect(ca.idealTarget!).toBeGreaterThanOrEqual(ca.min!);
            expect(ca.idealTarget!).toBeLessThanOrEqual(ca.max!);
            expect(p.idealTarget!).toBeGreaterThanOrEqual(p.min!);
            expect(p.idealTarget!).toBeLessThanOrEqual(p.max!);
            expect(ca.idealTarget! / p.idealTarget!).toBeGreaterThanOrEqual(ratio.min! - 1e-9);
            expect(ca.idealTarget! / p.idealTarget!).toBeLessThanOrEqual(ratio.max! + 1e-9);
          }
        }
      }

      const standards: DairyStandard[] = ["kearl_1982", "nrc_1988"];
      for (const standard of standards) {
        for (const bw of [200, 350, 450, 600, 800, 900]) {
          for (const milk of [0, 2, 5, 15, 30, 50]) {
            const { requirement } = computeDynamicDairyRequirement({
              bodyWeightKg: bw,
              milkKgPerDay: milk,
              fatPct: 3.8,
              standard,
            });
            const ca = requirement.constraints.find((c) => c.nutrientId === "ca")!;
            const p = requirement.constraints.find((c) => c.nutrientId === "p")!;
            const ratio = requirement.ratios!.find((r) => r.numerator === "ca")!;
            expect(ca.idealTarget!).toBeGreaterThanOrEqual(ca.min!);
            expect(ca.idealTarget!).toBeLessThanOrEqual(ca.max!);
            expect(ca.idealTarget! / p.idealTarget!).toBeGreaterThanOrEqual(ratio.min! - 1e-9);
            expect(ca.idealTarget! / p.idealTarget!).toBeLessThanOrEqual(ratio.max! + 1e-9);
          }
        }
      }
    });

    it("maintains ratioMin <= ca.idealTarget / p.idealTarget <= ratioMax across all 98 KEARL_REQUIREMENTS & 24 NRC_1988_DAIRY_REQUIREMENTS", () => {
      for (const req of [...KEARL_REQUIREMENTS, ...NRC_1988_DAIRY_REQUIREMENTS]) {
        const ca = req.constraints.find((c) => c.nutrientId === "ca");
        const p = req.constraints.find((c) => c.nutrientId === "p");
        const ratio = req.ratios?.find((r) => r.numerator === "ca" && r.denominator === "p");
        if (!ca || !p || !ratio || ca.idealTarget === undefined || p.idealTarget === undefined) {
          continue;
        }
        expect(ca.idealTarget, `${req.id} ca.idealTarget >= min`).toBeGreaterThanOrEqual(
          ca.min ?? 0,
        );
        if (ca.max !== undefined) {
          expect(ca.idealTarget, `${req.id} ca.idealTarget <= max`).toBeLessThanOrEqual(ca.max);
        }
        expect(
          ca.idealTarget / p.idealTarget,
          `${req.id} Ca:P idealTarget >= ${ratio.min}`,
        ).toBeGreaterThanOrEqual((ratio.min ?? 1.2) - 1e-9);
        expect(
          ca.idealTarget / p.idealTarget,
          `${req.id} Ca:P idealTarget <= ${ratio.max}`,
        ).toBeLessThanOrEqual((ratio.max ?? 2.5) + 1e-9);
      }
    });

    it("keeps Ca & P status 'met' in live HiGHS Single-Target Mode for Kearl 400kg 10L & 450kg 2L dairy", async () => {
      const starter = HARTADI_FEEDS.map((ing) => ({
        ...ing,
        isActive: [
          "hartadi-rumput-gajah",
          "hartadi-jerami-padi",
          "hartadi-lamtoro",
          "hartadi-bungkil-kelapa",
          "hartadi-pollard",
          "hartadi-onggok-kering",
          "hartadi-molases",
          "hartadi-bis-ekspeller",
          "hartadi-t15-039",
        ].includes(ing.id),
      }));

      for (const input of [
        { bodyWeightKg: 400, milkKgPerDay: 10, fatPct: 4.0, standard: "kearl_1982" as const },
        { bodyWeightKg: 450, milkKgPerDay: 2, fatPct: 3.5, standard: "kearl_1982" as const },
      ]) {
        const { requirement } = computeDynamicDairyRequirement(input);
        const res = await solveFormulationWithRunner(
          starter,
          requirement,
          {
            ...DEFAULT_CONFIG,
            activeBasis: "dry_matter",
            targetInputMode: "single",
            optimizationMode: 1,
            enableElasticFallback: false,
          },
          solveLpInNode,
        );
        expect(res.status).toBe("optimal");
        expect(res.nutrients.find((n) => n.nutrientId === "ca")?.status).toBe("met");
        expect(res.nutrients.find((n) => n.nutrientId === "p")?.status).toBe("met");
      }
    });
  });

  describe("[M3 & m1] Beef extrapolation monotonicity, no Ca < P inversion, & exact-BW isExtrapolated", () => {
    it("never drops CP%, DMI, or inverts Ca < P on heavy extrapolated cattle (BW 400..900, ADG 1.0..1.5)", () => {
      // BW=400 ADG=1.5 must not drop DMI below ADG=1.2 (9.2 kg)
      const b400_12 = computeDynamicBeefRequirement({ bodyWeightKg: 400, adgKgPerDay: 1.2 });
      const b400_15 = computeDynamicBeefRequirement({ bodyWeightKg: 400, adgKgPerDay: 1.5 });
      expect(b400_15.dmiKg).toBeGreaterThanOrEqual(b400_12.dmiKg);
      expect(
        b400_15.requirement.constraints.find((c) => c.nutrientId === "cp")!.min!,
      ).toBeGreaterThan(b400_12.requirement.constraints.find((c) => c.nutrientId === "cp")!.min!);

      // BW=600 & BW=900: CP% must monotonically increase with ADG and Ca >= P everywhere
      for (const bw of [600, 900]) {
        let prevCp = 0;
        for (const adg of [1.0, 1.1, 1.2, 1.3, 1.4, 1.5]) {
          const r = computeDynamicBeefRequirement({ bodyWeightKg: bw, adgKgPerDay: adg });
          const cp = r.requirement.constraints.find((c) => c.nutrientId === "cp")!.min!;
          const ca = r.requirement.constraints.find((c) => c.nutrientId === "ca")!.min!;
          const p = r.requirement.constraints.find((c) => c.nutrientId === "p")!.min!;
          expect(cp).toBeGreaterThan(prevCp);
          expect(ca).toBeGreaterThanOrEqual(p);
          prevCp = cp;
        }
      }

      // Low-BW work_heavy (80 kg) must not spike to 82% TDN
      const work80 = computeDynamicBeefRequirement({
        bodyWeightKg: 80,
        adgKgPerDay: 0,
        physiologicalState: "work_heavy",
      });
      const work80Tdn = work80.requirement.constraints.find((c) => c.nutrientId === "tdn")!.min!;
      expect(work80Tdn).toBeLessThan(62);
      expect(work80.dmiKg).toBeGreaterThan(2.0);
    });

    it("reports isExtrapolated = false on exact Kearl Table 14 rows BW=250 ADG=1.1 & BW=350 ADG=1.2", () => {
      const r250 = computeDynamicBeefRequirement({ bodyWeightKg: 250, adgKgPerDay: 1.1 });
      const r350 = computeDynamicBeefRequirement({ bodyWeightKg: 350, adgKgPerDay: 1.2 });
      expect(r250.isExtrapolated).toBe(false);
      expect(r350.isExtrapolated).toBe(false);
      expect(r250.sourceLabel).toContain("Interpolasi");
      expect(r350.sourceLabel).toContain("Interpolasi");

      // Exact row outside BW 200 max gain (1.0) still extrapolates
      const r200 = computeDynamicBeefRequirement({ bodyWeightKg: 200, adgKgPerDay: 1.1 });
      expect(r200.isExtrapolated).toBe(true);
    });

    it("documents clamped CP/TDN transparently in beef steps & source", () => {
      const maint300 = computeDynamicBeefRequirement({ bodyWeightKg: 300, adgKgPerDay: 0 });
      const cpStep = maint300.requirement.dynamicCalculation!.steps.find(
        (s) => s.nutrientId === "cp",
      )!;
      expect(cpStep.formulaText).toContain("floor 6% BK");
      expect(maint300.requirement.source).toContain("floor 6% BK");
    });
  });

  describe("[M4] Kearl 1982 Dairy maintenance Ca >= 1.2*P, exact base-point DMI, monotonic TDN, & extrapolated flag", () => {
    it("eliminates Ca < P inversion at low milk yield (0-5 kg/day) and keeps Ca/P >= 1.2", () => {
      for (const milk of [0, 1, 2, 4, 5, 10]) {
        const res = computeDynamicDairyRequirement({
          bodyWeightKg: 400,
          milkKgPerDay: milk,
          fatPct: 4.0,
          standard: "kearl_1982",
        });
        const caMin = res.requirement.constraints.find((c) => c.nutrientId === "ca")!.min!;
        const pMin = res.requirement.constraints.find((c) => c.nutrientId === "p")!.min!;
        expect(caMin).toBeGreaterThanOrEqual(pMin);
      }
    });

    it("matches exact Kearl Table 14 base-point DMI (600kg 5kg FCM = 11.7 kg), prevents 30L->40L TDN dip, and propagates DMI extrapolation", () => {
      const base600 = computeDynamicDairyRequirement({
        bodyWeightKg: 600,
        milkKgPerDay: 5,
        fatPct: 4.0,
        standard: "kearl_1982",
      });
      expect(base600.dmiKg).toBeCloseTo(11.7, 2);
      expect(base600.isExtrapolated).toBe(false);

      const m30 = computeDynamicDairyRequirement({
        bodyWeightKg: 400,
        milkKgPerDay: 30,
        fatPct: 4.0,
        standard: "kearl_1982",
      });
      const m40 = computeDynamicDairyRequirement({
        bodyWeightKg: 400,
        milkKgPerDay: 40,
        fatPct: 4.0,
        standard: "kearl_1982",
      });
      expect(m40.requirement.constraints.find((c) => c.nutrientId === "tdn")!.min!).toBeGreaterThan(
        m30.requirement.constraints.find((c) => c.nutrientId === "tdn")!.min!,
      );

      // Out-of-NRC-DMI-grid yields must set isExtrapolated = true
      const small300 = computeDynamicDairyRequirement({
        bodyWeightKg: 300,
        milkKgPerDay: 20,
        fatPct: 4.0,
        standard: "kearl_1982",
      });
      const high400 = computeDynamicDairyRequirement({
        bodyWeightKg: 400,
        milkKgPerDay: 45,
        fatPct: 4.0,
        standard: "kearl_1982",
      });
      expect(small300.isExtrapolated).toBe(true);
      expect(high400.isExtrapolated).toBe(true);
    });
  });

  describe("[M5, m3, m4] equations.ts NaN propagation, stored dEB/DCAD preservation, Garrett bounds, & input guards", () => {
    it("propagates NaN mineral corruption instead of coercing to 0, preserves stored dEB/DCAD on partial assays, and keeps pure mineral salts working", () => {
      const corrupt = { nutrients: { na: Number.NaN, k: 5000, cl: 1000, s: 1000 } };
      expect(Number.isNaN(resolveNutrientValue(corrupt, "deb"))).toBe(true);
      expect(Number.isNaN(resolveNutrientValue(corrupt, "dcad"))).toBe(true);

      const partialWithStored = {
        nutrients: { na: 1000, k: null, cl: null, s: null, deb: 250, dcad: -120 },
      };
      expect(resolveNutrientValue(partialWithStored, "deb")).toBe(250);
      expect(resolveNutrientValue(partialWithStored, "dcad")).toBe(-120);

      // Pure Hartadi mineral salt (KHCO3) still computes full dEB/DCAD accurately
      const khco3 = HARTADI_FEEDS.find((f) => f.id === "hartadi-t15-051")!;
      expect(resolveNutrientValue(khco3, "deb")).toBeCloseTo(390500 / 39.1, 1);
      expect(resolveNutrientValue(khco3, "dcad")).toBeCloseTo(390500 / 39.1, 1);
    });

    it("keeps Garrett (1977) NEm and NEg strictly monotonic and bounded outside [1.4, 4.5] Mcal/kg", () => {
      let prevNem = 0;
      let prevNeg = 0;
      for (let i = 1; i <= 120; i++) {
        const me = i / 10; // 0.1 .. 12.0
        const nem = computeCattleNetEnergyMaintenance(me);
        const neg = computeCattleNetEnergyGain(me);
        expect(nem).toBeGreaterThanOrEqual(prevNem);
        expect(neg).toBeGreaterThanOrEqual(prevNeg);
        expect(nem).toBeLessThan(me);
        expect(neg).toBeLessThan(nem);
        prevNem = nem;
        prevNeg = neg;
      }
      // At ME=10.5, NEg must not collapse to 0
      expect(computeCattleNetEnergyGain(10.5)).toBeGreaterThan(4.5);
    });

    it("guards NaN & negative inputs in computeKearlLactationRequirement, estimateCattleDryMatterIntakePctBw, FCM, & swine DEE", () => {
      const nanDmi = computeKearlLactationRequirement(
        { dmiKg: Number.NaN, meMcal: 10, tdnKg: 3, cpG: 400, caG: 15, pG: 12 },
        10,
        4.0,
      );
      expect(nanDmi.dmiKg).toBe(0);
      expect(nanDmi.tdnPctDm).toBe(0);

      const nanFat = computeKearlLactationRequirement(
        { dmiKg: 10, meMcal: 10, tdnKg: 3, cpG: 400, caG: 15, pG: 12 },
        10,
        Number.NaN,
      );
      expect(nanFat.dmiKg).toBe(0);

      expect(estimateCattleDryMatterIntakePctBw(Number.NaN, 20)).toBe(0);
      expect(estimateCattleDryMatterIntakePctBw(500, Number.NaN)).toBe(0);

      expect(computeFatCorrectedMilk4Pct(20, -1)).toBeCloseTo(8, 6);
      expect(computeFatCorrectedMilk4Pct(Number.NaN, 4)).toBe(0);

      expect(computeSwineDigestibleFat(0, -100)).toBe(0);
      expect(computeSwineDigestibleFat(Number.NaN, 10)).toBe(0);
    });
  });

  describe("[m5 & m6] basis.ts dynamicCalculation label sync, IEEE-754 cleanup, & negative fraction clamping", () => {
    it("updates dynamicCalculation.steps and source labels cleanly and removes IEEE-754 noise on DM -> As-Fed conversion", () => {
      const dynBeef = computeDynamicBeefRequirement({
        bodyWeightKg: 350,
        adgKgPerDay: 1.0,
      }).requirement;
      const afReq = convertRequirementToBasis(dynBeef, "as_fed", 55);

      expect(afReq.basis).toBe("as_fed");
      expect(afReq.constraints[0]!.min).toBe(5.159);
      expect(afReq.constraints[1]!.min).toBe(37.532);

      const cpStep = afReq.dynamicCalculation!.steps.find((s) => s.nutrientId === "cp")!;
      expect(cpStep.resultLabel).toContain("% As-Fed");
      expect(cpStep.resultLabel).not.toContain("% BK");
      expect(afReq.source).toContain("Basis As-Fed");

      // Round-trip back to DM restores % BK labels cleanly
      const dmRoundtrip = convertRequirementToBasis(afReq, "dry_matter", 55);
      expect(dmRoundtrip.constraints[0]!.min).toBeCloseTo(9.38, 9);
      expect(
        dmRoundtrip.dynamicCalculation!.steps.find((s) => s.nutrientId === "cp")!.resultLabel,
      ).toContain("% BK");
    });

    it("clamps negative and NaN fractions to 0 in computeAsFedFractions", () => {
      const napier = MOCK_INGREDIENTS.find((i) => i.id === "napier-grass")!;
      const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;

      const afDm = computeAsFedFractions(
        [
          { ingredient: napier, fraction: -0.1 },
          { ingredient: corn, fraction: 1.1 },
        ],
        "dry_matter",
      );
      expect(afDm.get(napier.id)).toBe(0);
      expect(afDm.get(corn.id)).toBe(1);

      const afDirect = computeAsFedFractions(
        [
          { ingredient: napier, fraction: Number.NaN },
          { ingredient: corn, fraction: -0.2 },
        ],
        "as_fed",
      );
      expect(afDirect.get(napier.id)).toBe(0);
      expect(afDirect.get(corn.id)).toBe(0);
    });
  });
});
