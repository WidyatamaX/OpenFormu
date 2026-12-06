import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HARTADI_FEEDS } from "../src/data/hartadi-feeds";
import {
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  MOCK_SAVED_RECIPES,
} from "../src/data/mock-state";
import { enrichRequirementWithLiteratureRanges } from "../src/data/standard-nutrient-ranges";
import type { Ingredient, Nutrient, Requirement } from "../src/types";
import { normalizeIngredientToBasis } from "../src/utils/basis";
import { parseAndMergeIngredientsCsv } from "../src/utils/ingredientCsvImport";
import {
  isThousandGroupedNutrient,
  parseLocaleDecimal,
  resolveDisplayDigits,
} from "../src/utils/locale-number";
import { applyTsvGridPaste, isNutrientValueWithinBounds } from "../src/utils/tsvPaste";

describe("Catalog & Parser Audit Fixes — Locale Number Parsing (C2, M6, m7)", () => {
  it("parses both Indonesian dot and English comma thousands when treatSingleThousandDot is true", () => {
    expect(parseLocaleDecimal("5,500", { treatSingleThousandDot: true })).toBe(5500);
    expect(parseLocaleDecimal("12,000", { treatSingleThousandDot: true })).toBe(12000);
    expect(parseLocaleDecimal("-1,200", { treatSingleThousandDot: true })).toBe(-1200);
    expect(parseLocaleDecimal("3.350", { treatSingleThousandDot: true })).toBe(3350);
    expect(parseLocaleDecimal("19.600", { treatSingleThousandDot: true })).toBe(19600);
    expect(parseLocaleDecimal("-1.200", { treatSingleThousandDot: true })).toBe(-1200);
    expect(parseLocaleDecimal("+250", { treatSingleThousandDot: true })).toBe(250);
    // Leading zero must remain a decimal fraction even in thousand-grouped fields
    expect(parseLocaleDecimal("0,500", { treatSingleThousandDot: true })).toBeCloseTo(0.5, 6);
    expect(parseLocaleDecimal("0.500", { treatSingleThousandDot: true })).toBeCloseTo(0.5, 6);
    // Malformed grouping remains rejected
    expect(parseLocaleDecimal("12,34,56", { treatSingleThousandDot: true })).toBeNull();
  });

  it("keeps single dot/comma as decimal on default percent fields and supports scientific notation", () => {
    expect(parseLocaleDecimal("1.250")).toBeCloseTo(1.25, 6);
    expect(parseLocaleDecimal("1,250")).toBeCloseTo(1.25, 6);
    expect(parseLocaleDecimal("1,250.5")).toBeCloseTo(1250.5, 6);
    expect(parseLocaleDecimal("1.250,5")).toBeCloseTo(1250.5, 6);
    expect(parseLocaleDecimal("1e3")).toBe(1000);
    expect(parseLocaleDecimal("2.5E-2")).toBeCloseTo(0.025, 6);
    expect(parseLocaleDecimal("1,5e3")).toBe(1500);
    expect(parseLocaleDecimal("-1.2e-3")).toBeCloseTo(-0.0012, 7);
    expect(parseLocaleDecimal("+3.5e2")).toBe(350);
    expect(parseLocaleDecimal(".5")).toBeCloseTo(0.5, 6);
    expect(parseLocaleDecimal(",5")).toBeCloseTo(0.5, 6);
    expect(parseLocaleDecimal("-.5")).toBeCloseTo(-0.5, 6);
  });

  it("identifies thousand-grouped nutrients by ID and unit, and uses >=2 decimals for MJ/kg", () => {
    expect(isThousandGroupedNutrient("me_poultry")).toBe(true);
    expect(isThousandGroupedNutrient("na")).toBe(true);
    expect(isThousandGroupedNutrient("k")).toBe(true);
    expect(isThousandGroupedNutrient("cl")).toBe(true);
    expect(isThousandGroupedNutrient("s")).toBe(true);
    expect(isThousandGroupedNutrient("deb")).toBe(true);
    expect(isThousandGroupedNutrient("dcad")).toBe(true);
    expect(isThousandGroupedNutrient("custom_vit_a", "IU/kg")).toBe(true);
    expect(isThousandGroupedNutrient("custom_me", "kcal/kg")).toBe(true);
    expect(isThousandGroupedNutrient("cp", "%")).toBe(false);
    expect(isThousandGroupedNutrient("ca", "%")).toBe(false);
    expect(isThousandGroupedNutrient("custom_me_mj", "MJ/kg")).toBe(false);

    expect(resolveDisplayDigits("MJ/kg", "custom_me", 0)).toBe(2);
    expect(resolveDisplayDigits("MJ/kg", "custom_me", 1)).toBe(2);
    expect(resolveDisplayDigits("MJ/kg", "custom_me", 2)).toBe(2);
  });
});

describe("Catalog & Parser Audit Fixes — TSV Grid Paste (C2, m5, m6, m7)", () => {
  const sampleRows: Ingredient[] = [
    {
      ...MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!,
    },
  ];

  it("parses thousand-grouped prices, kcal/kg, mg/kg, and negative mEq/kg without 1000x shrinkage", () => {
    const res = applyTsvGridPaste({
      clipboardText: "5,500\t3.350\t19.600\t-1.200\t0,500",
      startRowIdx: 0,
      startColKey: "price",
      orderedCols: ["price", "me_poultry", "k", "dcad", "ca"],
      activeIngredients: sampleRows,
      allIngredients: sampleRows,
      activeBasis: "as_fed",
    });

    expect(res.appliedCells).toBe(5);
    const updated = res.ingredients[0]!;
    expect(updated.pricePerKg).toBe(5500);
    expect(updated.nutrients.me_poultry).toBeCloseTo(3350, 4);
    expect(updated.nutrients.k).toBeCloseTo(19600, 4);
    expect(updated.nutrients.dcad).toBeCloseTo(-1200, 4);
    expect(updated.nutrients.ca).toBeCloseTo(0.5, 4);
  });

  it("pre-scans DM in the same pasted row before converting nutrient columns across bases", () => {
    const dmFeed: Ingredient = {
      ...MOCK_INGREDIENTS.find((i) => i.id === "napier-grass")!,
      dryMatter: 20,
      basis: "dry_matter",
    };

    // Column order places CP before DM while viewing in as_fed basis:
    // Pasting CP = 2.5% AF and DM = 25% must store CP = 2.5 / 0.25 = 10.0% DM (not 2.5 / 0.20 = 12.5% DM)
    const res = applyTsvGridPaste({
      clipboardText: "2.5\t25",
      startRowIdx: 0,
      startColKey: "cp",
      orderedCols: ["cp", "dm"],
      activeIngredients: [dmFeed],
      allIngredients: [dmFeed],
      activeBasis: "as_fed",
    });

    expect(res.appliedCells).toBe(2);
    expect(res.ingredients[0]!.dryMatter).toBe(25);
    expect(res.ingredients[0]!.nutrients.cp).toBeCloseTo(10.0, 4);
  });

  it("rejects physically out-of-bounds nutrients and supports negative custom_* nutrients", () => {
    const customDcad: Nutrient = {
      id: "custom_dcad_alt",
      name: "DCAD Alt",
      nameEn: "DCAD Alt",
      unit: "mEq/kg",
      isCustom: true,
    };

    expect(isNutrientValueWithinBounds("cp", 287.5)).toBe(true);
    expect(isNutrientValueWithinBounds("cp", 500)).toBe(false);
    expect(isNutrientValueWithinBounds("tdn", 225)).toBe(true);
    expect(isNutrientValueWithinBounds("ee", 120)).toBe(false);
    expect(isNutrientValueWithinBounds("custom_dcad_alt", -250, "mEq/kg")).toBe(true);

    const res = applyTsvGridPaste({
      clipboardText: "500\t-250",
      startRowIdx: 0,
      startColKey: "cp",
      orderedCols: ["cp", "custom_dcad_alt"],
      activeIngredients: sampleRows,
      allIngredients: sampleRows,
      activeBasis: "as_fed",
      customNutrients: [...MOCK_NUTRIENTS, customDcad],
    });

    expect(res.appliedCells).toBe(1);
    expect(res.skippedCells).toBe(1);
    // Original CP preserved; negative custom nutrient accepted
    expect(res.ingredients[0]!.nutrients.cp).toBe(sampleRows[0]!.nutrients.cp);
    expect(res.ingredients[0]!.nutrients.custom_dcad_alt).toBe(-250);
  });
});

describe("Catalog & Parser Audit Fixes — CSV Import (C2, C3, M6, M15, m4, m5, m6)", () => {
  it("auto-converts MJ/kg, Mcal/kg, %, g/kg, and mEq/100g header units to canonical schema units", () => {
    const csv = [
      "ID,Nama Bahan,Kategori,Harga (Rp/kg),BK (%),Basis,ME Unggas (MJ/kg),Na (%),K (%),Ca (g/kg),P (g/kg),DCAD (mEq/100g)",
      'conv-1,Jagung MJ,energy,"5,500",88,as_fed,13.5,0.20,0.30,10,4.5,-12',
      'conv-2,Jagung Mcal,energy,"5.500",88,as_fed,3.35,0.10,0.40,12,5.0,15',
    ].join("\n");

    const res = parseAndMergeIngredientsCsv(csv, [], MOCK_NUTRIENTS);
    expect(res.errors).toHaveLength(0);
    expect(res.addedCount).toBe(2);

    const row1 = res.ingredients.find((i) => i.id === "conv-1")!;
    expect(row1.pricePerKg).toBe(5500);
    expect(row1.nutrients.me_poultry).toBeCloseTo((13.5 * 1000) / 4.184, 2);
    expect(row1.nutrients.na).toBeCloseTo(2000, 4);
    expect(row1.nutrients.k).toBeCloseTo(3000, 4);
    expect(row1.nutrients.ca).toBeCloseTo(1.0, 4);
    expect(row1.nutrients.p).toBeCloseTo(0.45, 4);
    expect(row1.nutrients.dcad).toBeCloseTo(-120, 4);

    // Explicitly test Mcal/kg -> kcal/kg too
    const mcalCsv = [
      "ID,Nama Bahan,Kategori,Harga (Rp/kg),BK (%),Basis,ME Unggas (Mcal/kg)",
      "mcal-1,Jagung Mcal,energy,5500,88,as_fed,3.35",
    ].join("\n");
    const mcalRes = parseAndMergeIngredientsCsv(mcalCsv, [], MOCK_NUTRIENTS);
    expect(mcalRes.errors).toHaveLength(0);
    expect(mcalRes.ingredients[0]!.nutrients.me_poultry).toBeCloseTo(3350, 4);
  });

  it("rejects incompatible or unrecognized column units with row-1 error instead of silent corruption", () => {
    const csv = [
      "ID,Nama Bahan,Kategori,Harga (Rp/kg),BK (%),Basis,Ca (kcal/kg),ME Unggas (oz),Kolom Aneh",
      "bad-u,Bahan Uji,energy,4000,88,as_fed,500,100,999",
    ].join("\n");

    const res = parseAndMergeIngredientsCsv(csv, [], MOCK_NUTRIENTS);
    expect(res.errors.some((e) => e.row === 1 && /kcal\/kg/i.test(e.message))).toBe(true);
    expect(res.errors.some((e) => e.row === 1 && /\(oz\)/i.test(e.message))).toBe(true);
    expect(res.warnings.some((w) => /Kolom Aneh/i.test(w))).toBe(true);

    const row = res.ingredients.find((i) => i.id === "bad-u")!;
    // Incompatible columns must not overwrite canonical fields with corrupt magnitudes
    expect(row.nutrients.ca).toBeNull();
    expect(row.nutrients.me_poultry).toBeNull();
  });

  it("supports XLSX Sheet 4 Indonesian display headers and RFC-4180 multiline quoted cells", () => {
    const csv = [
      "ID,Nama Bahan,Kategori,Harga (Rp/kg),BK (%),Basis,Energi Metabolis Unggas (kcal/kg),Fosfor Total (%),Fosfor Tersedia (%),SID Lisin (%),Natrium (mg/kg),Kalium (mg/kg),Klorida (mg/kg),Sulfur (mg/kg),BETN (%),TDN Ruminansia (%),Sumber",
      'ml-1,"Jagung\nLokal",energy,"5,200",88,as_fed,"3.350",0.28,0.08,0.22,200,"3.200",400,1100,72.5,82,"Lab\nBatch A"',
    ].join("\n");

    const res = parseAndMergeIngredientsCsv(csv, [], MOCK_NUTRIENTS);
    expect(res.errors).toHaveLength(0);
    expect(res.addedCount).toBe(1);
    const ing = res.ingredients[0]!;
    expect(ing.name).toBe("Jagung Lokal");
    expect(ing.source).toBe("Lab Batch A");
    expect(ing.pricePerKg).toBe(5200);
    expect(ing.nutrients.me_poultry).toBe(3350);
    expect(ing.nutrients.p).toBeCloseTo(0.28, 4);
    expect(ing.nutrients.avp).toBeCloseTo(0.08, 4);
    expect(ing.nutrients.sid_lys).toBeCloseTo(0.22, 4);
    expect(ing.nutrients.na).toBe(200);
    expect(ing.nutrients.k).toBe(3200);
    expect(ing.nutrients.cl).toBe(400);
    expect(ing.nutrients.s).toBe(1100);
    expect(ing.nutrients.betn).toBeCloseTo(72.5, 4);
    expect(ing.nutrients.tdn).toBeCloseTo(82, 4);
  });

  it("prevents DM-to-As-Fed basis drift when partial CSV updates both DM and basis (M15)", () => {
    const napier = MOCK_INGREDIENTS.find((i) => i.id === "napier-grass")!;
    // napier-grass is stored on dry_matter with DM=22, cp=9.2, tdn=56
    expect(napier.basis).toBe("dry_matter");
    expect(napier.dryMatter).toBe(22);

    const origTdn = napier.nutrients.tdn!;
    const origCp = napier.nutrients.cp!;

    const csv = ["ID,BK (%),Basis", "napier-grass,25,as_fed"].join("\n");
    const res = parseAndMergeIngredientsCsv(csv, [napier], MOCK_NUTRIENTS);
    expect(res.errors).toHaveLength(0);
    expect(res.updatedCount).toBe(1);

    const merged = res.ingredients[0]!;
    expect(merged.basis).toBe("as_fed");
    expect(merged.dryMatter).toBe(25);
    // Untouched DM nutrients must scale by nextDm (0.25), not oldDm (0.22)
    expect(merged.nutrients.tdn).toBeCloseTo(origTdn * 0.25, 4);
    expect(merged.nutrients.cp).toBeCloseTo(origCp * 0.25, 4);

    // Converting back to dry_matter must recover the exact original DM values (0% drift)
    const backToDm = normalizeIngredientToBasis(merged, "dry_matter");
    expect(backToDm.nutrients.tdn).toBeCloseTo(origTdn, 4);
    expect(backToDm.nutrients.cp).toBeCloseTo(origCp, 4);
  });

  it("preserves existing priceOverride on partial CSV merge and rejects out-of-bounds nutrients", () => {
    const base: Ingredient = {
      ...MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!,
      pricePerKg: 5800,
      priceOverride: 6200,
    };

    const csv = ["ID,PK (%)", "corn-ground,9.1"].join("\n");
    const res = parseAndMergeIngredientsCsv(csv, [base], MOCK_NUTRIENTS);
    expect(res.errors).toHaveLength(0);
    expect(res.ingredients[0]!.priceOverride).toBe(6200);
    expect(res.ingredients[0]!.nutrients.cp).toBeCloseTo(9.1, 4);

    const badBoundsCsv = [
      "ID,Nama Bahan,Kategori,Harga (Rp/kg),BK (%),Basis,PK (%),Ca (%)",
      "oob-1,Bahan Mustahil,protein,5000,90,as_fed,500,150",
    ].join("\n");
    const badRes = parseAndMergeIngredientsCsv(badBoundsCsv, [], MOCK_NUTRIENTS);
    expect(badRes.errors.length).toBeGreaterThanOrEqual(2);
    expect(badRes.addedCount).toBe(0);
    expect(badRes.ingredients.find((i) => i.id === "oob-1")).toBeUndefined();
  });
});

describe("Catalog & Parser Audit Fixes — Feed Data Integrity (C4, C5, C6, M12, M13, M14, m1, m2)", () => {
  it("keeps public/catalog/feeds-catalog.json in exact sync with HARTADI_FEEDS", () => {
    const catalogPath = path.resolve(process.cwd(), "public/catalog/feeds-catalog.json");
    const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8")) as {
      ingredients: Ingredient[];
    };
    expect(catalog.ingredients).toHaveLength(HARTADI_FEEDS.length);

    const byId = new Map(catalog.ingredients.map((item) => [item.id, item]));
    for (const feed of HARTADI_FEEDS) {
      const pub = byId.get(feed.id);
      expect(pub, `missing ${feed.id} in feeds-catalog.json`).toBeDefined();
      expect(pub!.name).toBe(feed.name);
      expect(pub!.dryMatter).toBe(feed.dryMatter);
      expect(pub!.basis).toBe(feed.basis);
      expect(pub!.source).toBe(feed.source);
      expect(pub!.nutrients).toEqual(feed.nutrients);
    }
  });

  it("has zero proximate+mineral mass-balance violations and zero physically impossible TDN values across all 355 feeds", () => {
    const syntheticIds = new Set([
      "dl-methionine",
      "nrc94-l-lysine-hcl",
      "nrc94-l-threonine",
      "hartadi-t15-001",
      "hartadi-t15-003",
    ]);

    for (const raw of MOCK_INGREDIENTS) {
      if (syntheticIds.has(raw.id) || raw.category === "mineral" || raw.category === "premix") {
        continue;
      }
      const dm = normalizeIngredientToBasis(raw, "dry_matter");
      const n = dm.nutrients;
      const cp = n.cp ?? 0;
      const ee = n.ee ?? 0;
      const cf = n.cf ?? 0;
      const betn = n.betn ?? 0;
      const ca = n.ca ?? 0;

      // Pure proximate organic sum cannot exceed 105% DM
      expect(cp + ee + cf + betn, `${raw.id} proximate sum`).toBeLessThanOrEqual(105);
      // Organic matter + minimum CaCO3-equivalent ash cannot exceed 108% DM
      expect(
        cp + ee + cf + betn + ca * 2.5,
        `${raw.id} organic+CaCO3 mass balance`,
      ).toBeLessThanOrEqual(108);

      // When all 4 proximates and TDN are present, TDN cannot exceed 100%-digestible ceiling
      if (
        n.tdn !== null &&
        n.tdn !== undefined &&
        n.cp !== null &&
        n.cp !== undefined &&
        n.ee !== null &&
        n.ee !== undefined &&
        n.cf !== null &&
        n.cf !== undefined &&
        n.betn !== null &&
        n.betn !== undefined
      ) {
        const tdnCeiling = cp + cf + betn + 2.25 * ee + 2;
        expect(n.tdn, `${raw.id} TDN exceeds physical ceiling`).toBeLessThanOrEqual(tdnCeiling);
      }
    }
  });

  it("ensures zero plant feeds violate NDF >= ADF >= CF, and animal/marine/dairy feeds have non-phytate AvP & zero plant fiber (M12, M14)", () => {
    const animalOrNonPlantIds = new Set([
      "fish-meal-local",
      "hartadi-t12-0001",
      "hartadi-t12-0003",
      "hartadi-t12-0007",
      "hartadi-t12-0009",
      "hartadi-t12-0011",
      "hartadi-t12-0033",
      "hartadi-t12-0035",
      "hartadi-t12-0037",
      "hartadi-t12-0039",
      "hartadi-t12-0041",
      "hartadi-t12-0069",
      "hartadi-t12-0083",
      "hartadi-t12-0125",
      "hartadi-t12-0175",
      "hartadi-t12-0177",
      "hartadi-t12-0179",
      "hartadi-t12-0181",
      "hartadi-t12-0183",
      "hartadi-t12-0343",
      "hartadi-t12-0345",
      "hartadi-t12-0383",
      "hartadi-t12-0385",
      "hartadi-t12-0387",
      "hartadi-t12-0409",
      "hartadi-t12-0455",
      "kearl-t26-silkworm-pupae",
      "nrc94-fish-meal-anchovy-65",
      "nrc94-fish-meal-herring-72",
      "nrc94-fish-meal-menhaden-60",
      "nrc94-poultry-byproduct-meal",
      "nrc94-poultry-fat",
    ]);

    for (const ing of MOCK_INGREDIENTS) {
      const n = ing.nutrients;
      if (n.ndf !== null && n.ndf !== undefined && n.adf !== null && n.adf !== undefined) {
        expect(n.ndf, `${ing.id} ndf < adf`).toBeGreaterThanOrEqual(n.adf);
      }
      if (!animalOrNonPlantIds.has(ing.id)) {
        if (n.adf !== null && n.adf !== undefined && n.cf !== null && n.cf !== undefined) {
          expect(n.adf, `${ing.id} plant adf < cf`).toBeGreaterThanOrEqual(n.cf);
        }
        if (n.ndf !== null && n.ndf !== undefined && n.cf !== null && n.cf !== undefined) {
          expect(n.ndf, `${ing.id} plant ndf < cf`).toBeGreaterThanOrEqual(n.cf);
        }
      }
    }

    const fixedM12Ids = [
      "hartadi-t12-0035",
      "hartadi-t12-0039",
      "hartadi-t12-0069",
      "hartadi-t12-0083",
      "hartadi-t12-0125",
      "hartadi-t12-0175",
      "hartadi-t12-0177",
      "hartadi-t12-0179",
      "hartadi-t12-0181",
      "hartadi-t12-0183",
      "hartadi-t12-0343",
      "hartadi-t12-0345",
      "hartadi-t12-0385",
      "hartadi-t12-0387",
      "hartadi-t12-0409",
      "hartadi-t12-0455",
      "kearl-t26-silkworm-pupae",
    ];

    for (const id of fixedM12Ids) {
      const feed = HARTADI_FEEDS.find((f) => f.id === id)!;
      expect(feed, id).toBeDefined();
      expect(feed.nutrients.ndf, `${id} ndf`).toBe(0);
      expect(feed.nutrients.adf, `${id} adf`).toBe(0);
      if (feed.nutrients.p !== null && feed.nutrients.p !== undefined && feed.nutrients.p > 0) {
        expect(feed.nutrients.avp! / feed.nutrients.p, `${id} avp/p`).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  it("verifies spot corrections on OCR-shifted feeds, cpo-oil liquid_fat, and cassava fresh label", () => {
    const byId = new Map(MOCK_INGREDIENTS.map((f) => [f.id, f]));

    // C4 OCR shifts
    expect(byId.get("hartadi-t12-0043")!.dryMatter).toBe(20);
    expect(byId.get("hartadi-t12-0043")!.nutrients.cp).toBeCloseTo(11.2, 2);
    expect(byId.get("hartadi-t12-0159")!.nutrients.ee).toBeCloseTo(1.8, 2);
    expect(byId.get("hartadi-t12-0251")!.nutrients.ee).toBeCloseTo(1.3, 2);
    expect(byId.get("hartadi-t12-0251")!.nutrients.cf).toBeCloseTo(38.6, 2);
    expect(byId.get("hartadi-t12-0375")!.nutrients.ee).toBeCloseTo(3.1, 2);
    expect(byId.get("hartadi-t12-0459")!.nutrients.ee).toBeCloseTo(5.2, 2);
    expect(byId.get("hartadi-t12-0459")!.nutrients.betn).toBeCloseTo(63.5, 2);

    // C5 mass balance
    expect(byId.get("hartadi-t12-0009")!.nutrients.cp).toBeCloseTo(63.0, 2);
    expect(byId.get("hartadi-t12-0009")!.nutrients.betn).toBeCloseTo(2.0, 2);
    expect(byId.get("hartadi-t12-0385")!.nutrients.cp).toBeCloseTo(26.0, 2);
    expect(byId.get("hartadi-t12-0385")!.nutrients.ee).toBeCloseTo(12.0, 2);

    // C6 dairy swap
    expect(byId.get("hartadi-t12-0035")!.nutrients.cp).toBeCloseTo(36.8, 2);
    expect(byId.get("hartadi-t12-0035")!.nutrients.ee).toBeCloseTo(1.0, 2);
    expect(byId.get("hartadi-t12-0039")!.nutrients.cp).toBeCloseTo(13.3, 2);
    expect(byId.get("hartadi-t12-0039")!.nutrients.betn).toBeCloseTo(75.5, 2);

    // M13 outliers
    expect(byId.get("hartadi-t12-0071")!.nutrients.ee).toBeCloseTo(5.3, 2);
    expect(byId.get("hartadi-t12-0083")!.nutrients.tdn).toBeCloseTo(30.0, 2);
    expect(byId.get("hartadi-t12-0303")!.nutrients.ee).toBeCloseTo(1.3, 2);
    expect(byId.get("hartadi-t12-0303")!.nutrients.tdn).toBeCloseTo(74.0, 2);
    expect(byId.get("hartadi-t12-0387")!.nutrients.tdn).toBeCloseTo(78.0, 2);
    expect(byId.get("hartadi-t12-0407")!.nutrients.cf).toBeCloseTo(0.1, 2);
    expect(byId.get("hartadi-t12-0407")!.nutrients.tdn).toBeCloseTo(72.0, 2);

    // m1 cpo-oil & m2 cassava fresh name
    const cpo = byId.get("cpo-oil")!;
    expect(cpo.nutrients.liquid_fat).toBe(99.5);
    expect(normalizeIngredientToBasis(cpo, "dry_matter").nutrients.liquid_fat).toBeCloseTo(100, 4);
    expect(byId.get("hartadi-t12-0283")!.name).toContain("segar");
  });
});

describe("Catalog & Parser Audit Fixes — Requirements & Literature Ranges (m3)", () => {
  it("enriches MOCK_SAVED_RECIPES[2] with ee and cf constraints and keeps all 166 presets valid", () => {
    const kearlRecipe = MOCK_SAVED_RECIPES.find((r) => r.id === "recipe-sapi-kearl-300")!;
    expect(kearlRecipe.requirement.constraints.some((c) => c.nutrientId === "ee")).toBe(true);
    expect(kearlRecipe.requirement.constraints.some((c) => c.nutrientId === "cf")).toBe(true);

    for (const req of MOCK_REQUIREMENTS) {
      for (const c of req.constraints) {
        if (c.min !== undefined && c.max !== undefined) {
          expect(c.min, `${req.id}.${c.nutrientId} min > max`).toBeLessThanOrEqual(c.max);
        }
        if (c.idealTarget !== undefined) {
          if (c.min !== undefined) {
            expect(c.idealTarget, `${req.id}.${c.nutrientId} ideal < min`).toBeGreaterThanOrEqual(
              c.min,
            );
          }
          if (c.max !== undefined) {
            expect(c.idealTarget, `${req.id}.${c.nutrientId} ideal > max`).toBeLessThanOrEqual(
              c.max,
            );
          }
        }
      }
    }
  });

  it("converts literature EE/CF bounds when custom requirement basis differs from species native basis", () => {
    const customBeefAsFed: Requirement = {
      id: "custom-beef-af",
      name: "Sapi Potong Custom As-Fed",
      species: "cattle_beef",
      phase: "Penggemukan",
      basis: "as_fed",
      source: "Custom",
      constraints: [{ nutrientId: "cp", min: 7.0, enabled: true, tier: "P1" }],
    };

    const enrichedBeef = enrichRequirementWithLiteratureRanges(customBeefAsFed);
    const beefEe = enrichedBeef.constraints.find((c) => c.nutrientId === "ee")!;
    const beefCf = enrichedBeef.constraints.find((c) => c.nutrientId === "cf")!;
    // Native DM beef EE 2-6% (ideal 3.5%) converted to AF at 55% reference DM -> 1.1-3.3% (1.9%)
    expect(beefEe.min).toBeCloseTo(1.1, 1);
    expect(beefEe.max).toBeCloseTo(3.3, 1);
    expect(beefEe.idealTarget).toBeCloseTo(1.9, 1);
    expect(beefEe.sourceCitation).toContain("As-Fed");
    // Native DM beef CF 12-30% (ideal 18%) -> 6.6-16.5% (9.9%)
    expect(beefCf.min).toBeCloseTo(6.6, 1);
    expect(beefCf.max).toBeCloseTo(16.5, 1);
    expect(beefCf.idealTarget).toBeCloseTo(9.9, 1);

    const customBroilerDm: Requirement = {
      id: "custom-broiler-dm",
      name: "Broiler Custom BK",
      species: "broiler",
      phase: "Starter",
      basis: "dry_matter",
      source: "Custom",
      constraints: [{ nutrientId: "cp", min: 24.0, enabled: true, tier: "P1" }],
    };

    const enrichedBroiler = enrichRequirementWithLiteratureRanges(customBroilerDm);
    const broilerEe = enrichedBroiler.constraints.find((c) => c.nutrientId === "ee")!;
    const broilerCf = enrichedBroiler.constraints.find((c) => c.nutrientId === "cf")!;
    // Native AF broiler EE 3-8% (5%) converted to DM at 88% reference DM -> 3.4-9.1% (5.7%)
    expect(broilerEe.min).toBeCloseTo(3.4, 1);
    expect(broilerEe.max).toBeCloseTo(9.1, 1);
    expect(broilerEe.idealTarget).toBeCloseTo(5.7, 1);
    expect(broilerCf.max).toBeCloseTo(5.7, 1);
    expect(broilerCf.idealTarget).toBeCloseTo(4.0, 1);
    expect(broilerCf.sourceCitation).toContain("BK");
  });
});
