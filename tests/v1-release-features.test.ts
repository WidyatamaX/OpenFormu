import { describe, expect, it } from "vitest";
import { MOCK_INGREDIENTS, MOCK_NUTRIENTS, MOCK_REQUIREMENTS } from "../src/data/mock-state";
import { computeCriticalRegionStepping } from "../src/solver/criticalStepping";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import { solveFormulationWithRunner } from "../src/solver/solveFormulation";
import {
  isCustomIngredient,
  mergeCatalogIngredients,
  validateCatalogIngredients,
  validateCatalogManifest,
} from "../src/storage/catalogSync";
import { generateFormulationPdf, type PdfThemeStyle } from "../src/storage/exportPdf";
import type { FormulationConfig, Ingredient } from "../src/types";

describe("OpenFormu v1.0.0 release features", () => {
  it("prevents Mode 5 Chebyshev sensitivity & price ladder runaway (no trillion Rp)", async () => {
    const requirement = MOCK_REQUIREMENTS[0]!;
    const activeFeeds = MOCK_INGREDIENTS.filter((i) => i.isActive !== false);
    const config: FormulationConfig = {
      optimizationMode: 5,
      activeBasis: requirement.basis,
      batchSizeKg: 100,
      enableAdvanceNutrients: false,
      enableDigestibleBasis: false,
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: false },
    };

    const result = await solveFormulationWithRunner(
      activeFeeds,
      requirement,
      config,
      solveLpInNode,
    );
    expect(["optimal", "near_feasible"]).toContain(result.status);

    for (const item of result.composition) {
      if (item.priceRange?.maxPrice !== null && item.priceRange?.maxPrice !== undefined) {
        expect(item.priceRange.maxPrice).toBeLessThan(1_000_000);
      }
    }
    for (const bd of result.boundDuals ?? []) {
      expect(Math.abs(bd.dualValue)).toBeLessThan(10_000);
    }

    const targetId = result.composition[0]?.ingredientId ?? activeFeeds[0]!.id;
    const ladder = await computeCriticalRegionStepping(
      activeFeeds,
      requirement,
      config,
      solveLpInNode,
      targetId,
    );
    expect(ladder.length).toBeGreaterThanOrEqual(1);
    for (const step of ladder) {
      expect(step.price).toBeGreaterThanOrEqual(0);
      expect(step.price).toBeLessThanOrEqual(500_000);
    }
  });

  it("preserves custom ingredients and local overrides during GitHub catalog merge", () => {
    const customFeed: Ingredient = {
      id: "custom-1700000001",
      name: "Ampas Singkong Fermentasi Kebun",
      category: "energy",
      feedClass: 4,
      pricePerKg: 1800,
      dryMatter: 85,
      basis: "as_fed",
      isActive: true,
      isCustom: true,
      nutrients: { cp: 8.5, me_poultry: 2550, ca: 0.2, p: 0.15 },
      source: "Lab Lokal Peternak",
    };
    const existingOfficial: Ingredient = {
      ...MOCK_INGREDIENTS[0]!,
      priceOverride: 7777,
      isActive: true,
    };
    const newRemoteFeed: Ingredient = {
      id: "official-new-feed-v1",
      name: "Bungkil Kelapa Baru",
      category: "protein",
      feedClass: 5,
      pricePerKg: 4200,
      dryMatter: 90,
      basis: "as_fed",
      isActive: false,
      nutrients: { cp: 21.5, me_poultry: 1750, ca: 0.2, p: 0.55 },
      source: "Hartadi (1980) IFN 5-01-573",
    };

    const validatedRemote = validateCatalogIngredients({
      version: "1.0.0",
      ingredients: [MOCK_INGREDIENTS[0]!, newRemoteFeed],
    });
    expect(validatedRemote).toHaveLength(2);

    const summary = mergeCatalogIngredients([existingOfficial, customFeed], validatedRemote);
    expect(summary.addedCount).toBe(1);
    expect(summary.preservedCustomCount).toBe(1);

    const preservedCustom = summary.merged.find((i) => i.id === customFeed.id);
    expect(preservedCustom).toBeDefined();
    expect(isCustomIngredient(preservedCustom!)).toBe(true);

    const preservedOfficial = summary.merged.find((i) => i.id === existingOfficial.id);
    expect(preservedOfficial?.priceOverride).toBe(7777);
    expect(preservedOfficial?.isActive).toBe(true);

    const added = summary.merged.find((i) => i.id === newRemoteFeed.id);
    expect(added).toBeDefined();
    expect(added?.isActive).toBe(false);

    const manifest = validateCatalogManifest({
      version: "1.0.0-20261201",
      updatedAt: "2026-12-01T14:00:00.000Z",
      feedCount: 344,
      catalogUrl: "https://widyatama-pro.github.io/OpenFormu/catalog/feeds-catalog.json",
      supportUrl: "https://trakteer.id/reza_widya_utama/tip?open=true",
    });
    expect(manifest?.version).toBe("1.0.0-20261201");
    expect(manifest?.supportUrl).toContain("trakteer.id");
  });

  it("fills missing EE and CF on all nutrient standards with explicit literature citations", () => {
    expect(MOCK_REQUIREMENTS.length).toBeGreaterThan(150);
    for (const req of MOCK_REQUIREMENTS) {
      const ee = req.constraints.find((c) => c.nutrientId === "ee");
      const cf = req.constraints.find((c) => c.nutrientId === "cf");
      expect(ee, `Missing EE on ${req.id}`).toBeDefined();
      expect(cf, `Missing CF on ${req.id}`).toBeDefined();
      if (ee?.sourceType === "literature_range") {
        expect(ee.sourceCitation?.length ?? 0).toBeGreaterThan(10);
      }
      if (cf?.sourceType === "literature_range") {
        expect(cf.sourceCitation?.length ?? 0).toBeGreaterThan(10);
      }
    }
  });

  it("generates valid PDF reports across all 3 premium styles including moisture field note", async () => {
    const requirement = MOCK_REQUIREMENTS[0]!;
    const activeFeeds = MOCK_INGREDIENTS.filter((i) => i.isActive !== false);
    const config: FormulationConfig = {
      optimizationMode: 1,
      activeBasis: requirement.basis,
      batchSizeKg: 100,
      enableAdvanceNutrients: false,
      enableDigestibleBasis: false,
      enableElasticFallback: true,
      globalZeroInclusion: { enforceNonZero: false },
    };
    const result = await solveFormulationWithRunner(
      activeFeeds,
      requirement,
      config,
      solveLpInNode,
    );
    expect(result.status).toBe("optimal");

    const styles: readonly PdfThemeStyle[] = [
      "executive_slate",
      "swiss_minimal",
      "botanical_atelier",
    ];
    for (const themeStyle of styles) {
      const pdfBytes = generateFormulationPdf({
        recipeName: "Uji Ekspor Premium",
        mode: "full",
        ingredients: activeFeeds,
        nutrientsCatalog: MOCK_NUTRIENTS,
        requirement,
        result,
        themeStyle,
      });
      const text = new TextDecoder().decode(pdfBytes);
      expect(text.startsWith("%PDF-1.4")).toBe(true);
      expect(text).toContain("KADAR AIR");
    }
  });
});
