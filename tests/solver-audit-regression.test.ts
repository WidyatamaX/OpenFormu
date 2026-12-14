import { createElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UnifiedFeedDatabaseTable } from "../src/components/database/VirtualizedFeedClassTable";
import { SavedRecipesPage } from "../src/components/recipes/SavedRecipesPage";
import { SheetDialog } from "../src/components/ui/SheetDialog";
import { FEED_CLASSES } from "../src/data/feed-classes";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
} from "../src/data/mock-state";
import {
  buildLpModel,
  diagnoseAdvisorBottleneck,
  recommendIngredientsForGapsVerified,
  solveFormulationWithRunner,
} from "../src/solver";
import { solveLpInNode } from "../src/solver/highsNodeRunner";
import type {
  FeedClassCode,
  FormulationConfig,
  Ingredient,
  Recipe,
  Requirement,
} from "../src/types";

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

const KEARL_HARTADI_STARTER_IDS = new Set([
  "hartadi-rumput-gajah",
  "hartadi-jerami-padi",
  "hartadi-lamtoro",
  "hartadi-bungkil-kelapa",
  "hartadi-pollard",
  "hartadi-onggok-kering",
  "hartadi-molases",
  "hartadi-bis-ekspeller",
]);

function starterPoolFor(req: Requirement): readonly Ingredient[] {
  if (req.id.startsWith("kearl") || req.id.startsWith("nrc88-")) {
    return MOCK_INGREDIENTS.map((i) => ({ ...i, isActive: KEARL_HARTADI_STARTER_IDS.has(i.id) }));
  }
  if (req.species.startsWith("cattle")) {
    return MOCK_INGREDIENTS.map((i) => ({
      ...i,
      isActive: i.id === "napier-grass" ? true : i.isActive !== false,
    }));
  }
  return MOCK_INGREDIENTS.map((i) => ({ ...i, isActive: POULTRY_STARTER_IDS.has(i.id) }));
}

describe("Zero-Conflict LP Engine & UI Regression Suite (TC-01 .. TC-09)", () => {
  it("TC-01 & TC-02: Mode Single semua preset unggas default 100% HIJAU (0 merah) & nol status 'optimal' palsu", async () => {
    const greenPresets = [
      "broiler-starter",
      "sni-8173-1-2015",
      "sni-8173-2-2015",
      "sni-8173-3-2015",
      "layer-peak",
    ];

    for (const id of greenPresets) {
      const req = MOCK_REQUIREMENTS.find((r) => r.id === id)!;
      const cfg: FormulationConfig = {
        ...DEFAULT_CONFIG,
        activeBasis: req.basis,
        targetInputMode: "single",
        optimizationMode: 3,
      };
      const res = await solveFormulationWithRunner(starterPoolFor(req), req, cfg, solveLpInNode, {
        skipSensitivity: true,
      });
      const reds = res.nutrients.filter(
        (n) => n.status === "below_min" || n.status === "above_max",
      );
      expect(res.status, `${id} harus optimal`).toBe("optimal");
      expect(reds.length, `${id} harus 0 nutrien merah`).toBe(0);
    }

    // Cek konsistensi mutlak: tidak pernah ada status "optimal" ketika masih ada nutrien merah
    const tightPresets = [
      "sni-8290-5-2016",
      "beef-fattening",
      "kearl-beef-300-100",
      "kearl-dairy-400-10l",
    ];
    for (const id of tightPresets) {
      const req = MOCK_REQUIREMENTS.find((r) => r.id === id)!;
      const cfg: FormulationConfig = {
        ...DEFAULT_CONFIG,
        activeBasis: req.basis,
        targetInputMode: "single",
        optimizationMode: 3,
      };
      const res = await solveFormulationWithRunner(starterPoolFor(req), req, cfg, solveLpInNode, {
        skipSensitivity: true,
      });
      const reds = res.nutrients.filter(
        (n) => n.status === "below_min" || n.status === "above_max",
      );
      if (reds.length > 0) {
        expect(res.status, `${id} tidak boleh optimal palsu saat ada merah`).toBe("near_feasible");
      } else {
        expect(res.status).toBe("optimal");
      }
    }
  });

  it("TC-03: Anti-Bomb 1-Klik P1 — klik P1 pada SK kearl-beef & nutrien ketat TIDAK meledak infeasible saat Elastic ON, namun ANF & Mode Ketat tetap keras", async () => {
    const kearlReq = MOCK_REQUIREMENTS.find((r) => r.id === "kearl-beef-300-100")!;
    const pool = starterPoolFor(kearlReq);
    const cfP1Req: Requirement = {
      ...kearlReq,
      constraints: kearlReq.constraints.map((c) =>
        c.nutrientId === "cf" ? { ...c, tier: "P1" as const } : c,
      ),
    };

    for (const mode of [3, 5] as const) {
      const res = await solveFormulationWithRunner(
        pool,
        cfP1Req,
        {
          ...DEFAULT_CONFIG,
          activeBasis: kearlReq.basis,
          targetInputMode: "single",
          optimizationMode: mode,
          enableElasticFallback: true,
        },
        solveLpInNode,
        { skipSensitivity: true },
      );
      expect(res.status, `Mode ${mode} klik cf=P1 tidak boleh infeasible`).not.toBe("infeasible");
      const cf = res.nutrients.find((n) => n.nutrientId === "cf")!;
      expect(cf.value).toBeLessThanOrEqual(18.0 + 1e-4);
    }

    // Batas ANF/toksin (tanin) tetap keras 0% non-relaxable bahkan saat Elastic ON
    const highTanninOnly: readonly Ingredient[] = [
      {
        id: "tannin-feed",
        name: "Sorgum Tanin Tinggi",
        category: "energy",
        pricePerKg: 4500,
        dryMatter: 88,
        basis: "as_fed",
        isActive: true,
        inclusion: { min: 0, max: 100 },
        nutrients: { cp: 11, me_poultry: 3100, tannin: 1.5 },
        source: "test",
      },
    ];
    const anfReq: Requirement = {
      id: "req-anf-hard",
      name: "ANF Hard Cap",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 10, tier: "P3", enabled: true },
        { nutrientId: "tannin", max: 0.5, tier: "P1", enabled: true },
      ],
    };
    const anfRes = await solveFormulationWithRunner(
      highTanninOnly,
      anfReq,
      { ...DEFAULT_CONFIG, enableAdvanceNutrients: true, enableElasticFallback: true },
      solveLpInNode,
      { skipSensitivity: true },
    );
    expect(anfRes.status).toBe("infeasible");
  });

  it("TC-04: Monotonisitas & Skala Setara P1-P5 — nutrien skala kecil (Ca=0.42) & skala ribuan (ME=3050) sama-sama merespons klik P1-P5", async () => {
    // 1) Skala kecil (Ca = 0.42% pada kearl-beef-300-100 Mode Single): P1 <= P3 <= P5 deviasi
    const kearlReq = MOCK_REQUIREMENTS.find((r) => r.id === "kearl-beef-300-100")!;
    const kearlPool = starterPoolFor(kearlReq);
    const solveCaTier = async (tier: "P1" | "P3" | "P5") => {
      const modReq: Requirement = {
        ...kearlReq,
        constraints: kearlReq.constraints.map((c) => (c.nutrientId === "ca" ? { ...c, tier } : c)),
      };
      return solveFormulationWithRunner(
        kearlPool,
        modReq,
        {
          ...DEFAULT_CONFIG,
          activeBasis: kearlReq.basis,
          targetInputMode: "single",
          optimizationMode: 3,
        },
        solveLpInNode,
        { skipSensitivity: true },
      );
    };
    const [caP1, caP3, caP5] = await Promise.all([
      solveCaTier("P1"),
      solveCaTier("P3"),
      solveCaTier("P5"),
    ]);
    const errCa = (r: typeof caP1) =>
      Math.abs(r.nutrients.find((n) => n.nutrientId === "ca")!.value - 0.42);
    expect(errCa(caP1)).toBeLessThan(errCa(caP3));
    expect(errCa(caP3)).toBeLessThan(errCa(caP5));

    // 2) Skala ribuan (ME = 3050 kcal/kg pada broiler-starter Mode Single): P1 menempel tepat ke 3050
    const broilerReq = MOCK_REQUIREMENTS.find((r) => r.id === "broiler-starter")!;
    const broilerPool = starterPoolFor(broilerReq);
    const meP1Req: Requirement = {
      ...broilerReq,
      constraints: broilerReq.constraints.map((c) =>
        c.nutrientId === "me_poultry" ? { ...c, tier: "P1" as const } : c,
      ),
    };
    const meP1Res = await solveFormulationWithRunner(
      broilerPool,
      meP1Req,
      {
        ...DEFAULT_CONFIG,
        activeBasis: broilerReq.basis,
        targetInputMode: "single",
        optimizationMode: 3,
      },
      solveLpInNode,
      { skipSensitivity: true },
    );
    expect(meP1Res.status).toBe("optimal");
    expect(meP1Res.nutrients.find((n) => n.nutrientId === "me_poultry")!.value).toBeCloseTo(
      3050,
      1,
    );
  });

  it("TC-05: Rubber Band non-aktif di Mode Single & SK band tidak membajak EE/P pada layer-peak", async () => {
    const layerReq = MOCK_REQUIREMENTS.find((r) => r.id === "layer-peak")!;
    const pool = starterPoolFor(layerReq);
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: layerReq.basis,
      targetInputMode: "single",
      optimizationMode: 3,
      rubberBandStrength: "balanced",
    };
    const model = buildLpModel(pool, layerReq, cfg);
    expect(model.rubberBandActive).toBe(false);

    const res = await solveFormulationWithRunner(pool, layerReq, cfg, solveLpInNode, {
      skipSensitivity: true,
    });
    expect(res.status).toBe("optimal");
    expect(res.nutrients.find((n) => n.nutrientId === "ee")!.status).toBe("met");
    expect(res.nutrients.find((n) => n.nutrientId === "p")!.status).toBe("met");
    expect(res.nutrients.find((n) => n.nutrientId === "cf")!.status).toBe("met");
  });

  it("TC-06 & TC-07: Saran Bahan 1-klik hijau pada kearl-beef & kearl-dairy + Diagnosis Bottleneck tidak pernah senyap", async () => {
    for (const presetId of ["kearl-beef-300-100", "kearl-dairy-400-10l"]) {
      const req = MOCK_REQUIREMENTS.find((r) => r.id === presetId)!;
      const pool = starterPoolFor(req);
      const cfg: FormulationConfig = {
        ...DEFAULT_CONFIG,
        activeBasis: req.basis,
        targetInputMode: "single",
        optimizationMode: 3,
      };
      const baseRes = await solveFormulationWithRunner(pool, req, cfg, solveLpInNode, {
        skipSensitivity: true,
      });
      const suggestions = await recommendIngredientsForGapsVerified(
        pool,
        req,
        cfg,
        baseRes,
        MOCK_NUTRIENTS,
        solveLpInNode,
        { maxSuggestions: 3 },
      );
      expect(suggestions.length, `${presetId} wajib menghasilkan saran`).toBeGreaterThan(0);
      const top = suggestions[0]!;
      expect(top.achievesAllGreen, `${presetId} saran #1 wajib 1-klik ALL GREEN`).toBe(true);

      const nextPool = pool.map((i) => (i.id === top.ingredient.id ? { ...i, isActive: true } : i));
      const afterRes = await solveFormulationWithRunner(nextPool, req, cfg, solveLpInNode, {
        skipSensitivity: true,
      });
      const redsAfter = afterRes.nutrients.filter(
        (n) => n.status === "below_min" || n.status === "above_max",
      );
      expect(afterRes.status).toBe("optimal");
      expect(redsAfter.length).toBe(0);
    }

    // TC-07: Saat seluruh bahan aktif dikunci ketat, bottleneck report menjelaskan penyebabnya secara eksplisit
    const broilerReq = MOCK_REQUIREMENTS.find((r) => r.id === "broiler-starter")!;
    const lockedPool = starterPoolFor(broilerReq).map((i) =>
      i.id === "sbm-44" ? { ...i, inclusion: { min: 0, max: 15 } } : i,
    );
    const lockedCfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      activeBasis: "as_fed",
      targetInputMode: "single",
      optimizationMode: 3,
      manualLocks: { "corn-ground": 75 },
    };
    const lockedRes = await solveFormulationWithRunner(
      lockedPool,
      broilerReq,
      lockedCfg,
      solveLpInNode,
      { skipSensitivity: true },
    );
    const report = diagnoseAdvisorBottleneck(
      lockedPool,
      broilerReq,
      lockedCfg,
      lockedRes,
      MOCK_NUTRIENTS,
    );
    expect(report).not.toBeNull();
    expect(report!.reasonsId.some((r) => /terkunci manual|maksimum/i.test(r))).toBe(true);
  });

  it("TC-08 & TC-09 (UI): Header Database sticky + Nama Bahan sticky mobile, SavedRecipes mobile cards + lebar 820px, dan SheetDialog bottom-sheet solid", () => {
    // 1. UnifiedFeedDatabaseTable: satu <table> + satu kontainer overflow-auto (0ms sync horizontal),
    // thead sticky top-0, baris virtual tanpa transform/contain (mencegah sticky dropout & tile eviction),
    // dan handle resize tersembunyi di mobile (hidden md:flex).
    const sampleGroups = [
      {
        meta: FEED_CLASSES[0]!,
        items: MOCK_INGREDIENTS.slice(0, 40),
      },
    ];
    const { container: dbContainer } = render(
      createElement(UnifiedFeedDatabaseTable, {
        groups: sampleGroups,
        collapsedClasses: new Set<FeedClassCode>(),
        language: "id",
        decimalPlaces: 1,
        simpleMode: true,
        isProfesional: false,
        expandNameCol: false,
        nameColWidth: 220,
        coreCols: { basis: true, price: true, dm: true, bounds: false },
        visibleNutrients: MOCK_NUTRIENTS.slice(0, 4),
        hasSearchQuery: false,
        hasClassFilter: false,
        filterResetKey: "all",
        onToggleGroupCollapse: () => {},
        onToggleExpandNameCol: () => {},
        onStartResizeNameCol: () => {},
        onToggleActive: () => {},
        onResetSearch: () => {},
        onResetClassFilter: () => {},
      }),
    );
    expect(dbContainer.querySelectorAll("table").length).toBe(1);
    expect(dbContainer.querySelector("thead.sticky.top-0")).not.toBeNull();
    const tbody = dbContainer.querySelector("tbody")!;
    expect(tbody.style.contain).toBe("");
    const firstBodyRow = tbody.querySelector("tr")!;
    expect(firstBodyRow.style.transform).toBe("");
    expect(firstBodyRow.style.contain).toBe("");
    const resizer = screen.getByRole("separator", { name: /Geser lebar kolom nama bahan/i });
    expect(resizer.className).toContain("hidden");
    expect(resizer.className).toContain("md:flex");
    const useHeader = screen.getByRole("columnheader", { name: "Pakai" });
    expect(useHeader.className).toContain("md:sticky");
    const nameHeader = screen.getByRole("columnheader", { name: /Nama Bahan/i });
    expect(nameHeader.className).toContain("sticky");
    expect(nameHeader.className).toContain("left-0");
    expect(nameHeader.className).toContain("md:left-14");

    // 2. SavedRecipesPage: desktop table minWidth 820px (tanpa celah kanan thead) & mobile cards saat < 768px
    const sampleRecipe: Recipe = {
      schemaVersion: 1,
      id: "rec-test-1",
      name: "Broiler Starter Uji",
      createdAt: "2026-12-14T00:00:00Z",
      updatedAt: "2026-12-14T00:00:00Z",
      requirement: MOCK_REQUIREMENTS[0]!,
      ingredients: MOCK_INGREDIENTS.slice(0, 5),
      config: DEFAULT_CONFIG,
      result: null,
    };
    const { container: recContainer } = render(
      createElement(SavedRecipesPage, {
        recipes: [sampleRecipe],
        language: "id",
        onLoadRecipe: () => {},
        onDeleteRecipe: () => {},
        onOpenSaveCurrent: () => {},
        onOpenExport: () => {},
      }),
    );
    const desktopTable = recContainer.querySelector("table");
    expect(desktopTable?.style.minWidth).toBe("820px");

    // 3. SheetDialog bottom-sheet: memakai kelas solid slide-up & header shrink-0
    render(
      createElement(SheetDialog, {
        open: true,
        onClose: () => {},
        title: "Menu & Pengaturan",
        variant: "bottom-sheet",
        language: "id",
        children: createElement("div", null, "Isi Menu"),
      }),
    );
    const dialog = screen.getByRole("dialog", { name: "Menu & Pengaturan" });
    expect(dialog.querySelector(".sheet-bottom-panel-enter")).not.toBeNull();
    expect(dialog.querySelector(".landscape-dialog-head.shrink-0")).not.toBeNull();
  });
});
