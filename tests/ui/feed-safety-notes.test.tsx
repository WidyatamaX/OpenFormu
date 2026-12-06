import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ResultsPanel } from "../../src/components/analytics/ResultsPanel";
import { HARTADI_FEEDS } from "../../src/data/hartadi-feeds";
import {
  DEFAULT_CONFIG,
  KEARL_REQUIREMENTS,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
} from "../../src/data/mock-state";
import { generateFormulationCsv, generateFormulationXlsx } from "../../src/storage/exportCsvXlsx";
import { generateFormulationPdf, type PdfThemeStyle } from "../../src/storage/exportPdf";
import { ThemeProvider } from "../../src/theme";
import type {
  CompositionItem,
  FormulationResult,
  Ingredient,
  Requirement,
} from "../../src/types";
import {
  buildFeedSafetyNotes,
  detectAnimalOriginFeeds,
  isAnimalOriginFeed,
} from "../../src/utils/feed-safety-notes";

function decodePdfText(pdfBytes: Uint8Array): string {
  const raw = new TextDecoder("latin1").decode(pdfBytes);
  const tjMatches = Array.from(raw.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g));
  return tjMatches
    .map((m) =>
      (m[1] ?? "")
        .replace(/\\\(/g, "(")
        .replace(/\\\)/g, ")")
        .replace(/\\\\/g, "\\"),
    )
    .join(" ");
}

function extractXlsxSheet1Xml(xlsxBytes: Uint8Array): string {
  const raw = new TextDecoder("utf-8").decode(xlsxBytes);
  const start = raw.indexOf("xl/worksheets/sheet1.xml");
  if (start === -1) return "";
  const end = raw.indexOf("</worksheet>", start);
  return end === -1 ? raw.slice(start) : raw.slice(start, end + "</worksheet>".length);
}

function makeAllCatalogIngredients(): Ingredient[] {
  const map = new Map<string, Ingredient>();
  for (const item of [...MOCK_INGREDIENTS, ...HARTADI_FEEDS]) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

function makeSyntheticResult(
  basis: "as_fed" | "dry_matter",
  composition: readonly CompositionItem[],
): FormulationResult {
  return {
    status: "optimal",
    basis,
    costPerKg: 5400,
    costPerKgAsFed: 5400,
    batchTotalCost: 540000,
    batchSizeKg: 100,
    composition,
    nutrients: [
      { nutrientId: "cp", value: 16.2, min: 14, status: "met" },
      { nutrientId: "tdn", value: 68.5, min: 65, status: "met" },
      { nutrientId: "me_poultry", value: 2950, min: 2900, status: "met" },
    ],
    messages: [],
    solvedAt: "2026-12-06T12:00:00.000Z",
  };
}

describe("Feed Safety & Estimation Notes (UI + PDF + CSV/XLSX + Animal-Origin Detection)", () => {
  const allCatalog = makeAllCatalogIngredients();
  const poultryReq: Requirement = MOCK_REQUIREMENTS.find((r) => r.species === "broiler")!;
  const ruminantReq: Requirement = KEARL_REQUIREMENTS.find((r) => r.species === "cattle_beef")!;

  const poultryCompWithFish: readonly CompositionItem[] = [
    { ingredientId: "corn-ground", fraction: 0.6, asFedFraction: 0.6, weightKg: 60 },
    { ingredientId: "sbm-44", fraction: 0.3, asFedFraction: 0.3, weightKg: 30 },
    { ingredientId: "fish-meal-local", fraction: 0.08, asFedFraction: 0.08, weightKg: 8 },
    { ingredientId: "limestone", fraction: 0.02, asFedFraction: 0.02, weightKg: 2 },
  ];

  const ruminantCleanComp: readonly CompositionItem[] = [
    { ingredientId: "hartadi-rumput-gajah", fraction: 0.55, asFedFraction: 0.72, weightKg: 72 },
    { ingredientId: "corn-ground", fraction: 0.25, asFedFraction: 0.16, weightKg: 16 },
    { ingredientId: "sbm-44", fraction: 0.18, asFedFraction: 0.1, weightKg: 10 },
    { ingredientId: "dcp-mineral", fraction: 0.02, asFedFraction: 0.02, weightKg: 2 },
  ];

  const ruminantWithFishComp: readonly CompositionItem[] = [
    { ingredientId: "hartadi-rumput-gajah", fraction: 0.5, asFedFraction: 0.68, weightKg: 68 },
    { ingredientId: "corn-ground", fraction: 0.28, asFedFraction: 0.18, weightKg: 18 },
    { ingredientId: "sbm-44", fraction: 0.12, asFedFraction: 0.08, weightKg: 8 },
    { ingredientId: "fish-meal-local", fraction: 0.1, asFedFraction: 0.06, weightKg: 6 },
  ];

  it("detectAnimalOriginFeeds: zero false positives on plant/mineral/dairy feeds & accurate detection on animal feeds", () => {
    const mustNotFlagIds = [
      "corn-ground",
      "sbm-44",
      "hartadi-rumput-gajah",
      "hartadi-lamtoro",
      "limestone",
      "dcp-mineral",
      "premix-vitmin",
      // Plant/mineral/dairy lookalikes in HARTADI_FEEDS
      "hartadi-t12-0023", // Daging buah (Breadfruit)
      "hartadi-t12-0127", // Tepung daging buah kelapa (Coconut, meats)
      "hartadi-t12-0129", // Coconut, meats, meal mechanical extracted
      "hartadi-t12-0309", // Palm, cohune, meats
      "hartadi-t12-0209", // Kacang bulu (Soybean, perennial)
      "hartadi-t15-043", // Kulit kerang / Oystershell
      "hartadi-t12-0033", // Sapi, air susu, segar (dairy exempt)
      "hartadi-t12-0039", // Sapi, air susu, whey (dairy exempt)
    ];

    for (const id of mustNotFlagIds) {
      const ing = allCatalog.find((item) => item.id === id);
      expect(ing, `Expected catalog ingredient ${id}`).toBeDefined();
      expect(isAnimalOriginFeed(ing!), `False positive on ${id} (${ing!.name})`).toBe(false);
    }

    const mustFlagIds = [
      "fish-meal-local",
      "hartadi-t12-0007", // Blood meal
      "hartadi-t12-0009", // Meat meal
      "hartadi-t12-0011", // MBM
      "hartadi-t12-0069", // Fish hydrolyzed
      "hartadi-t12-0125", // Fish sardine
      "hartadi-t12-0175", // Fish anchovy
      "hartadi-t12-0343", // Shrimp carapaces
      "hartadi-t12-0345", // Shrimp whole
      "hartadi-t12-0383", // Feather meal
      "hartadi-t12-0385", // Poultry hatchery by-product
      "hartadi-t15-005", // Bone meal
      "kearl-t26-silkworm-pupae", // Silkworm pupae
      "nrc94-fish-meal-anchovy-65",
      "nrc94-poultry-byproduct-meal",
    ];

    for (const id of mustFlagIds) {
      const ing = allCatalog.find((item) => item.id === id);
      expect(ing, `Expected catalog ingredient ${id}`).toBeDefined();
      expect(isAnimalOriginFeed(ing!), `Missed animal feed ${id} (${ing!.name})`).toBe(true);
    }

    // Custom user-added animal-origin feeds are caught by semantic pattern fallback
    const customMbm: Ingredient = {
      id: "custom-mbm-50",
      name: "Tepung Daging & Tulang (MBM 50%)",
      nameEn: "Meat and Bone Meal 50%",
      category: "protein",
      pricePerKg: 11000,
      dryMatter: 93,
      basis: "as_fed",
      nutrients: { cp: 50 },
      source: "Custom",
    };
    const customMaggot: Ingredient = {
      id: "custom-bsf-maggot",
      name: "Tepung Maggot BSF Kering",
      category: "protein",
      pricePerKg: 14000,
      dryMatter: 91,
      basis: "as_fed",
      nutrients: { cp: 42 },
      source: "Custom",
    };
    expect(isAnimalOriginFeed(customMbm)).toBe(true);
    expect(isAnimalOriginFeed(customMaggot)).toBe(true);

    // Zero-inclusion animal feeds are ignored by detectAnimalOriginFeeds
    const detected = detectAnimalOriginFeeds(
      [
        { ingredientId: "corn-ground", fraction: 0.7 },
        { ingredientId: "fish-meal-local", fraction: 0 },
        { ingredientId: "hartadi-t12-0011", fraction: 0.05 },
        { ingredientId: "custom-mbm-50", fraction: 0.1 },
      ],
      [...allCatalog, customMbm],
    );
    expect(detected.map((d) => d.ingredientId)).toEqual(["custom-mbm-50", "hartadi-t12-0011"]);

    // Full-catalog invariant: no forage, premix, additive, or oilseed meal is ever flagged
    for (const ing of allCatalog) {
      if (ing.category === "forage" || ing.category === "premix" || ing.category === "additive") {
        expect(isAnimalOriginFeed(ing), `Unexpected flag on ${ing.id}`).toBe(false);
      }
    }
  });

  it("ResultsPanel (UI): removes (+/- 0,5%)/(+/- 0.5%), renders antinutrient note in ID & EN, and gates ruminant animal-protein warning by species", () => {
    // 1. Poultry (ID) WITH fish-meal-local: estimation + antinutrient shown, NO 0,5%, NO ruminant prohibition or alert
    const poultryId = render(
      <ThemeProvider>
        <ResultsPanel
          result={makeSyntheticResult("as_fed", poultryCompWithFish)}
          ingredients={allCatalog}
          allNutrients={MOCK_NUTRIENTS}
          requirement={poultryReq}
          config={{ ...DEFAULT_CONFIG, activeBasis: "as_fed" }}
          language="id"
          onSetBatchSize={vi.fn()}
          onToggleElastic={vi.fn()}
          onSetManualLock={vi.fn()}
          onClearManualLocks={vi.fn()}
        />
      </ThemeProvider>,
    );
    const poultryNoteId = screen.getByRole("note");
    expect(poultryNoteId).toHaveTextContent(/Catatan lapangan:/i);
    expect(poultryNoteId).toHaveTextContent(/kadar air \(Bahan Kering\)/i);
    expect(poultryNoteId).toHaveTextContent(/Zat antinutrisi:/i);
    expect(poultryNoteId).toHaveTextContent(/tanin/i);
    expect(poultryNoteId).toHaveTextContent(/mimosin/i);
    expect(poultryNoteId).toHaveTextContent(/sianida\/HCN/i);
    expect(poultryNoteId).not.toHaveTextContent(/0,5%|0\.5%/);
    expect(poultryNoteId).not.toHaveTextContent(/BSE|sapi gila|ruminansia/i);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(poultryNoteId.textContent).not.toContain("\u2014");
    poultryId.unmount();

    // 2. Poultry (EN): clean English estimation + antinutrient, NO 0.5%, NO ruminant prohibition
    const poultryEn = render(
      <ThemeProvider>
        <ResultsPanel
          result={makeSyntheticResult("as_fed", poultryCompWithFish)}
          ingredients={allCatalog}
          allNutrients={MOCK_NUTRIENTS}
          requirement={poultryReq}
          config={{ ...DEFAULT_CONFIG, activeBasis: "as_fed" }}
          language="en"
          onSetBatchSize={vi.fn()}
          onToggleElastic={vi.fn()}
          onSetManualLock={vi.fn()}
          onClearManualLocks={vi.fn()}
        />
      </ThemeProvider>,
    );
    const poultryNoteEn = screen.getByRole("note");
    expect(poultryNoteEn).toHaveTextContent(/Field note:/i);
    expect(poultryNoteEn).toHaveTextContent(/moisture content \(Dry Matter\)/i);
    expect(poultryNoteEn).toHaveTextContent(/Antinutritional factors:/i);
    expect(poultryNoteEn).toHaveTextContent(/mimosine/i);
    expect(poultryNoteEn).toHaveTextContent(/hydrocyanic acid\/HCN/i);
    expect(poultryNoteEn).not.toHaveTextContent(/0,5%|0\.5%/);
    expect(poultryNoteEn).not.toHaveTextContent(/BSE|mad cow/i);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(poultryNoteEn.textContent).not.toContain("\u2014");
    poultryEn.unmount();

    // 3. Ruminant (ID) WITHOUT animal feed: shows ruminant animal-protein caution note, NO active danger alert
    const ruminantClean = render(
      <ThemeProvider>
        <ResultsPanel
          result={makeSyntheticResult("dry_matter", ruminantCleanComp)}
          ingredients={allCatalog}
          allNutrients={MOCK_NUTRIENTS}
          requirement={ruminantReq}
          config={{ ...DEFAULT_CONFIG, activeBasis: "dry_matter" }}
          language="id"
          onSetBatchSize={vi.fn()}
          onToggleElastic={vi.fn()}
          onSetManualLock={vi.fn()}
          onClearManualLocks={vi.fn()}
        />
      </ThemeProvider>,
    );
    const rumCleanNote = screen.getByRole("note");
    expect(rumCleanNote).toHaveTextContent(/Protein hewani pada ruminansia:/i);
    expect(rumCleanNote).toHaveTextContent(/MBM/i);
    expect(rumCleanNote).toHaveTextContent(/BSE \(penyakit sapi gila\)/i);
    expect(rumCleanNote).not.toHaveTextContent(/0,5%|0\.5%/);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    ruminantClean.unmount();

    // 4. Ruminant (ID) WITH fish-meal-local: elevates prominent alert naming "Tepung Ikan Lokal (55%)"
    const ruminantAlertId = render(
      <ThemeProvider>
        <ResultsPanel
          result={makeSyntheticResult("dry_matter", ruminantWithFishComp)}
          ingredients={allCatalog}
          allNutrients={MOCK_NUTRIENTS}
          requirement={ruminantReq}
          config={{ ...DEFAULT_CONFIG, activeBasis: "dry_matter" }}
          language="id"
          onSetBatchSize={vi.fn()}
          onToggleElastic={vi.fn()}
          onSetManualLock={vi.fn()}
          onClearManualLocks={vi.fn()}
        />
      </ThemeProvider>,
    );
    const alertId = screen.getByRole("alert");
    expect(alertId).toHaveTextContent(/PERINGATAN KEAMANAN RUMINANSIA/i);
    expect(alertId).toHaveTextContent("Tepung Ikan Lokal (55%)");
    expect(alertId).toHaveTextContent(/BSE/i);
    expect(alertId.textContent).not.toContain("\u2014");
    ruminantAlertId.unmount();

    // 5. Ruminant (EN) WITH fish-meal-local: elevates English alert naming "Local Fish Meal 55%"
    const ruminantAlertEn = render(
      <ThemeProvider>
        <ResultsPanel
          result={makeSyntheticResult("dry_matter", ruminantWithFishComp)}
          ingredients={allCatalog}
          allNutrients={MOCK_NUTRIENTS}
          requirement={ruminantReq}
          config={{ ...DEFAULT_CONFIG, activeBasis: "dry_matter" }}
          language="en"
          onSetBatchSize={vi.fn()}
          onToggleElastic={vi.fn()}
          onSetManualLock={vi.fn()}
          onClearManualLocks={vi.fn()}
        />
      </ThemeProvider>,
    );
    const alertEn = screen.getByRole("alert");
    expect(alertEn).toHaveTextContent(/RUMINANT SAFETY WARNING/i);
    expect(alertEn).toHaveTextContent("Local Fish Meal 55%");
    const rumNoteEn = screen.getByRole("note");
    expect(rumNoteEn).toHaveTextContent(/Avoid animal-origin protein \(ruminants\)/i);
    expect(rumNoteEn).toHaveTextContent(/mad cow disease/i);
    expect(rumNoteEn).not.toHaveTextContent(/0,5%|0\.5%/);
    ruminantAlertEn.unmount();
  });

  it("PDF Export (full & batch_only, ID & EN, all 3 themes): removes (+/- 0,5%), includes antinutrient + ruminant alerts, and keeps safe footer spacing", () => {
    const themes: readonly PdfThemeStyle[] = [
      "executive_slate",
      "swiss_minimal",
      "botanical_atelier",
    ];

    // 1. Poultry PDF (ID & EN): no 0,5%/0.5%, includes antinutrient, excludes ruminant ban
    for (const mode of ["full", "batch_only"] as const) {
      const pdfId = generateFormulationPdf({
        recipeName: "Broiler Safety Check",
        mode,
        ingredients: allCatalog,
        nutrientsCatalog: MOCK_NUTRIENTS,
        requirement: poultryReq,
        result: makeSyntheticResult("as_fed", poultryCompWithFish),
        language: "id",
      });
      const textId = decodePdfText(pdfId);
      expect(textId).not.toMatch(/0,5%|0\.5%/);
      expect(textId).toContain("KADAR AIR");
      expect(textId).toMatch(/Zat antinutrisi/i);
      expect(textId).toMatch(/mimosin/i);
      expect(textId).toMatch(/HCN/i);
      expect(textId).not.toMatch(/penyakit sapi gila|PERINGATAN KEAMANAN RUMINANSIA/i);

      const pdfEn = generateFormulationPdf({
        recipeName: "Broiler Safety Check EN",
        mode,
        ingredients: allCatalog,
        nutrientsCatalog: MOCK_NUTRIENTS,
        requirement: poultryReq,
        result: makeSyntheticResult("as_fed", poultryCompWithFish),
        language: "en",
      });
      const textEn = decodePdfText(pdfEn);
      expect(textEn).not.toMatch(/0,5%|0\.5%/);
      expect(textEn).toMatch(/Antinutritional factors/i);
      expect(textEn).toMatch(/mimosine/i);
      expect(textEn).not.toMatch(/mad cow disease|RUMINANT SAFETY WARNING/i);
    }

    // 2. Ruminant PDF WITH fish-meal-local across all 3 themes (ID & EN)
    for (const themeStyle of themes) {
      const pdfRumId = generateFormulationPdf({
        recipeName: "Sapi Potong Uji Keamanan",
        mode: "full",
        ingredients: allCatalog,
        nutrientsCatalog: MOCK_NUTRIENTS,
        requirement: ruminantReq,
        result: makeSyntheticResult("dry_matter", ruminantWithFishComp),
        themeStyle,
        language: "id",
      });
      const rawId = new TextDecoder("latin1").decode(pdfRumId);
      const textRumId = decodePdfText(pdfRumId);
      expect(textRumId).not.toMatch(/0,5%|0\.5%/);
      expect(textRumId).toContain("PERINGATAN KEAMANAN RUMINANSIA");
      expect(textRumId).toContain("Tepung Ikan Lokal (55%)");
      expect(textRumId).toMatch(/Zat antinutrisi/i);
      expect(textRumId).toMatch(/BSE \(penyakit sapi gila\)/i);

      // Verify all non-footer text baselines sit strictly above the footer line (y = 40)
      const tdYs = Array.from(rawId.matchAll(/(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+Td/g)).map((m) =>
        Number(m[2]),
      );
      const nonFooterYs = tdYs.filter((yVal) => yVal !== 27);
      expect(nonFooterYs.length).toBeGreaterThan(0);
      expect(Math.min(...nonFooterYs)).toBeGreaterThanOrEqual(42);
    }

    const pdfRumEn = generateFormulationPdf({
      recipeName: "Beef Cattle Safety EN",
      mode: "full",
      ingredients: allCatalog,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: ruminantReq,
      result: makeSyntheticResult("dry_matter", ruminantWithFishComp),
      language: "en",
    });
    const textRumEn = decodePdfText(pdfRumEn);
    expect(textRumEn).not.toMatch(/0,5%|0\.5%/);
    expect(textRumEn).toContain("RUMINANT SAFETY WARNING");
    expect(textRumEn).toContain("Local Fish Meal 55%");
    expect(textRumEn).toMatch(/Antinutritional factors/i);
    expect(textRumEn).toMatch(/mad cow disease/i);
  });

  it("CSV & XLSX Exports (ID & EN): remove 0,5%/0.5%, include antinutrient note, and elevate ruminant animal-protein warning only for ruminants", () => {
    // 1. Poultry CSV & XLSX (ID & EN)
    const poultryCsvId = generateFormulationCsv({
      recipeName: "Broiler CSV ID",
      ingredients: allCatalog,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: poultryReq,
      result: makeSyntheticResult("as_fed", poultryCompWithFish),
      language: "id",
    });
    expect(poultryCsvId).not.toMatch(/0,5%|0\.5%/);
    expect(poultryCsvId).toContain("CATATAN LAPANGAN DAN KEAMANAN PAKAN");
    expect(poultryCsvId).toMatch(/Zat antinutrisi/i);
    expect(poultryCsvId).toMatch(/mimosin/i);
    expect(poultryCsvId).not.toMatch(/penyakit sapi gila|PERINGATAN KEAMANAN RUMINANSIA/i);

    const poultryCsvEn = generateFormulationCsv({
      recipeName: "Broiler CSV EN",
      ingredients: allCatalog,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: poultryReq,
      result: makeSyntheticResult("as_fed", poultryCompWithFish),
      language: "en",
    });
    expect(poultryCsvEn).not.toMatch(/0,5%|0\.5%/);
    expect(poultryCsvEn).toContain("FIELD AND FEED SAFETY NOTES");
    expect(poultryCsvEn).toMatch(/Antinutritional factors/i);
    expect(poultryCsvEn).toMatch(/mimosine/i);
    expect(poultryCsvEn).not.toMatch(/mad cow disease|RUMINANT SAFETY WARNING/i);

    const poultryXlsxId = extractXlsxSheet1Xml(
      generateFormulationXlsx({
        recipeName: "Broiler XLSX ID",
        ingredients: allCatalog,
        nutrientsCatalog: MOCK_NUTRIENTS,
        requirement: poultryReq,
        result: makeSyntheticResult("as_fed", poultryCompWithFish),
        language: "id",
      }),
    );
    expect(poultryXlsxId).not.toMatch(/0,5%|0\.5%/);
    expect(poultryXlsxId).toContain("CATATAN LAPANGAN DAN KEAMANAN PAKAN");
    expect(poultryXlsxId).toMatch(/Zat antinutrisi/i);
    expect(poultryXlsxId).not.toMatch(/penyakit sapi gila|PERINGATAN KEAMANAN RUMINANSIA/i);

    const poultryXlsxEn = extractXlsxSheet1Xml(
      generateFormulationXlsx({
        recipeName: "Broiler XLSX EN",
        ingredients: allCatalog,
        nutrientsCatalog: MOCK_NUTRIENTS,
        requirement: poultryReq,
        result: makeSyntheticResult("as_fed", poultryCompWithFish),
        language: "en",
      }),
    );
    expect(poultryXlsxEn).not.toMatch(/0,5%|0\.5%/);
    expect(poultryXlsxEn).toContain("FIELD AND FEED SAFETY NOTES");
    expect(poultryXlsxEn).toMatch(/Antinutritional factors/i);
    expect(poultryXlsxEn).not.toMatch(/mad cow disease|RUMINANT SAFETY WARNING/i);

    // 2. Ruminant CSV & XLSX WITH fish-meal-local (ID & EN)
    const rumCsvId = generateFormulationCsv({
      recipeName: "Sapi CSV ID",
      ingredients: allCatalog,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: ruminantReq,
      result: makeSyntheticResult("dry_matter", ruminantWithFishComp),
      language: "id",
    });
    expect(rumCsvId).not.toMatch(/0,5%|0\.5%/);
    expect(rumCsvId).toContain("PERINGATAN KEAMANAN RUMINANSIA");
    expect(rumCsvId).toContain("Tepung Ikan Lokal (55%)");
    expect(rumCsvId).toMatch(/Zat antinutrisi/i);
    expect(rumCsvId).toMatch(/BSE \(penyakit sapi gila\)/i);

    const rumCsvEn = generateFormulationCsv({
      recipeName: "Beef CSV EN",
      ingredients: allCatalog,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: ruminantReq,
      result: makeSyntheticResult("dry_matter", ruminantWithFishComp),
      language: "en",
    });
    expect(rumCsvEn).not.toMatch(/0,5%|0\.5%/);
    expect(rumCsvEn).toContain("RUMINANT SAFETY WARNING");
    expect(rumCsvEn).toContain("Local Fish Meal 55%");
    expect(rumCsvEn).toMatch(/Antinutritional factors/i);
    expect(rumCsvEn).toMatch(/mad cow disease/i);

    const rumXlsxId = extractXlsxSheet1Xml(
      generateFormulationXlsx({
        recipeName: "Sapi XLSX ID",
        ingredients: allCatalog,
        nutrientsCatalog: MOCK_NUTRIENTS,
        requirement: ruminantReq,
        result: makeSyntheticResult("dry_matter", ruminantWithFishComp),
        language: "id",
      }),
    );
    expect(rumXlsxId).not.toMatch(/0,5%|0\.5%/);
    expect(rumXlsxId).toContain("PERINGATAN KEAMANAN RUMINANSIA");
    expect(rumXlsxId).toContain("Tepung Ikan Lokal (55%)");
    expect(rumXlsxId).toMatch(/Zat antinutrisi/i);
    expect(rumXlsxId).toMatch(/BSE \(penyakit sapi gila\)/i);

    const rumXlsxEn = extractXlsxSheet1Xml(
      generateFormulationXlsx({
        recipeName: "Beef XLSX EN",
        ingredients: allCatalog,
        nutrientsCatalog: MOCK_NUTRIENTS,
        requirement: ruminantReq,
        result: makeSyntheticResult("dry_matter", ruminantWithFishComp),
        language: "en",
      }),
    );
    expect(rumXlsxEn).not.toMatch(/0,5%|0\.5%/);
    expect(rumXlsxEn).toContain("RUMINANT SAFETY WARNING");
    expect(rumXlsxEn).toContain("Local Fish Meal 55%");
    expect(rumXlsxEn).toMatch(/Antinutritional factors/i);
    expect(rumXlsxEn).toMatch(/mad cow disease/i);
  });

  it("buildFeedSafetyNotes handles all ruminant species (cattle_beef, cattle_dairy, goat, sheep, buffalo) and never emits em-dashes or (+/- 0,5%)", () => {
    for (const species of ["cattle_beef", "cattle_dairy", "goat", "sheep", "buffalo"]) {
      for (const language of ["id", "en"] as const) {
        const bundle = buildFeedSafetyNotes({
          species,
          composition: ruminantCleanComp,
          ingredients: allCatalog,
          language,
        });
        expect(bundle.isRuminant).toBe(true);
        expect(bundle.ruminantAnimalProteinNote).not.toBeNull();
        expect(bundle.ruminantActiveAlert).toBeNull();
        const combined = [
          bundle.sectionTitle,
          bundle.pdfNoteBoxTitle,
          bundle.estimation.fullText,
          bundle.antinutrient.text,
          bundle.ruminantAnimalProteinNote?.text ?? "",
        ].join(" ");
        expect(combined).not.toMatch(/0,5%|0\.5%/);
        expect(combined).not.toContain("\u2014");
      }
    }
  });
});
