import { describe, expect, it } from "vitest";
import {
  computeNutrientProximityColors,
  computeNutrientProximityMeter,
} from "../src/components/formulation/nutrient-proximity";

describe("R4 — Dynamic Nutrient Proximity Score (0-100) & Continuous HSL Colors", () => {
  it("target >= min (tanpa max) bernilai 100% di dalam buffer [min, 1.2*min] dan menurun di atas 1.2*min", () => {
    expect(
      computeNutrientProximityMeter({
        actual: 61,
        min: 61,
        max: undefined,
        singleMode: false,
        singleTarget: null,
        isUpperOnly: false,
        status: "met",
      }),
    ).toEqual({ pct: 100, tone: "exact", isOver: false });

    // Di dalam buffer proporsional (+20% -> 73.2) tetap 100% exact
    expect(
      computeNutrientProximityMeter({
        actual: 70,
        min: 61,
        max: undefined,
        singleMode: false,
        singleTarget: null,
        isUpperOnly: false,
        status: "met",
      }),
    ).toEqual({ pct: 100, tone: "exact", isOver: false });

    // Melebihi ambang 1.2 * 61 = 73.2 -> skor turun bertahap & isOver: true
    const farOver = computeNutrientProximityMeter({
      actual: 91.5, // +0.3 * 61 di atas ceiling 73.2 -> ~70%
      min: 61,
      max: undefined,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: false,
      status: "met",
    });
    expect(farOver.pct).toBeLessThan(100);
    expect(farOver.pct).toBeCloseTo(70, 1);
    expect(farOver.tone).toBe("over");
    expect(farOver.isOver).toBe(true);

    // Di bawah min -> alert merah & isOver: false
    const under = computeNutrientProximityMeter({
      actual: 48.8, // 20% di bawah 61 -> 80
      min: 61,
      max: undefined,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: false,
      status: "below_min",
    });
    expect(under.pct).toBeCloseTo(80, 1);
    expect(under.tone).toBe("alert");
    expect(under.isOver).toBe(false);
  });

  it("rentang [min, max] optimal di titik tengah (100), melandai ke 92 di tepi dengan isOver: false, dan mendukung rentang negatif DCAD", () => {
    const mid = computeNutrientProximityMeter({
      actual: 22,
      min: 21,
      max: 23,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: false,
      status: "met",
    });
    expect(mid).toEqual({ pct: 100, tone: "exact", isOver: false });

    const atUpperEdge = computeNutrientProximityMeter({
      actual: 23,
      min: 21,
      max: 23,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: false,
      status: "met",
    });
    expect(atUpperEdge.pct).toBeCloseTo(92, 4);
    expect(atUpperEdge.tone).toBe("exact");
    expect(atUpperEdge.isOver).toBe(false);

    const atLowerEdge = computeNutrientProximityMeter({
      actual: 21,
      min: 21,
      max: 23,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: false,
      status: "met",
    });
    expect(atLowerEdge.pct).toBeCloseTo(92, 4);
    expect(atLowerEdge.tone).toBe("exact");
    expect(atLowerEdge.isOver).toBe(false);

    // DCAD negatif [-150, -50]: midpoint -100 harus bernilai 100 & isOver: false
    const dcadMid = computeNutrientProximityMeter({
      actual: -100,
      min: -150,
      max: -50,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: false,
      status: "met",
    });
    expect(dcadMid).toEqual({ pct: 100, tone: "exact", isOver: false });
  });

  it("computeNutrientProximityColors menghasilkan interpolasi HSL kontinu 0..145 deg di mode terang & gelap", () => {
    const c0 = computeNutrientProximityColors(0, { isDark: false });
    const c50 = computeNutrientProximityColors(50, { isDark: false });
    const c82 = computeNutrientProximityColors(82, { isDark: false });
    const c100 = computeNutrientProximityColors(100, { isDark: false });

    expect(c0.hue).toBe(0);
    expect(c50.hue).toBeLessThan(c82.hue);
    expect(c82.hue).toBeLessThan(c100.hue);
    expect(c100.hue).toBe(145);
    expect(c50.barColor).toContain("hsl(");
    expect(c50.thumbColor).toContain("hsl(");
    expect(c50.badgeBgColor).toContain("hsla(");

    const dark50 = computeNutrientProximityColors(50, { isDark: true });
    expect(dark50.hue).toBe(c50.hue);
    expect(dark50.barColor).not.toBe(c50.barColor);
  });

  it("batas maksimal <= max (non-ANF seperti SK) menyusut saat jauh di bawah target di Mode 1 Angka & di bawah -20% di Mode Rentang, sedangkan ANF tetap 100%", () => {
    // Mode 1 Angka: SK <= 5.00 -> 3.28 adalah 65.6% (bukan 100% palsu), 5.00 adalah 100%
    const cfSingleLow = computeNutrientProximityMeter({
      actual: 3.28,
      min: undefined,
      max: 5,
      singleMode: true,
      singleTarget: 5,
      isUpperOnly: true,
      status: "met",
      nutrientId: "cf",
    });
    expect(cfSingleLow.pct).toBeCloseTo(65.6, 1);
    expect(cfSingleLow.tone).toBe("exact");
    expect(cfSingleLow.isOver).toBe(false);

    const cfSingleExact = computeNutrientProximityMeter({
      actual: 5.0,
      min: undefined,
      max: 5,
      singleMode: true,
      singleTarget: 5,
      isUpperOnly: true,
      status: "met",
      nutrientId: "cf",
    });
    expect(cfSingleExact).toEqual({ pct: 100, tone: "exact", isOver: false });

    // Mode Rentang: SK <= 5.00 -> zona [4.0, 5.0] adalah 100%, 3.28 di bawah 4.0 menyusut (~85.6%)
    const cfRangeInBuffer = computeNutrientProximityMeter({
      actual: 4.5,
      min: undefined,
      max: 5,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: true,
      status: "met",
      nutrientId: "cf",
    });
    expect(cfRangeInBuffer).toEqual({ pct: 100, tone: "exact", isOver: false });

    const cfRangeTooLow = computeNutrientProximityMeter({
      actual: 3.28,
      min: undefined,
      max: 5,
      singleMode: false,
      singleTarget: null,
      isUpperOnly: true,
      status: "met",
      nutrientId: "cf",
    });
    expect(cfRangeTooLow.pct).toBeCloseTo(85.6, 1);
    expect(cfRangeTooLow.isOver).toBe(false);

    // ANF (tannin <= 0.5): nilai rendah 0.05 tetap 100% ideal
    expect(
      computeNutrientProximityMeter({
        actual: 0.05,
        min: undefined,
        max: 0.5,
        singleMode: true,
        singleTarget: 0.5,
        isUpperOnly: true,
        status: "met",
        nutrientId: "tannin",
      }),
    ).toEqual({ pct: 100, tone: "exact", isOver: false });
  });
});
