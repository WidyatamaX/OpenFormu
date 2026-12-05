import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  BatchMixerCalculator,
  computeRationDryMatterPct,
  estimateDailyConsumption,
} from "../../src/components/analytics/BatchMixerCalculator";
import { NumericCellInput } from "../../src/components/formulation/NumericCellInput";
import { PrecisionEngineDialog } from "../../src/components/formulation/PrecisionEngineDialog";
import { SettingsPage } from "../../src/components/settings/SettingsPage";
import {
  DEFAULT_CONFIG,
  DEFAULT_PREFERENCES,
  HARTADI_FEEDS,
  KEARL_REQUIREMENTS,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  NRC_1994_POULTRY_REQUIREMENTS,
  evaluateMockFormulation,
} from "../../src/data/mock-state";
import { ThemeProvider } from "../../src/theme";
import {
  generateFormulationXlsx,
  generateIngredientDatabaseXlsx,
} from "../../src/storage/exportCsvXlsx";
import { generateFormulationPdf, generateIngredientDatabasePdf } from "../../src/storage/exportPdf";

describe("Revisi 8 — Input Numerik Bebas-Kosong, Presisi 0.00x, Konsumsi Harian (BK/As-Fed), Kalibrasi Kearl/NRC, .xlsx 4-Sheet & PDF Head/Tail Kop", () => {
  it("R8-01 & R8-02: NumericCellInput dapat dikosongkan ('') saat mengetik tanpa memaksa angka 0 dan mempertahankan desimal 0,00x (0,5 / 0,005)", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();

    render(
      <NumericCellInput
        value={1}
        fractionDigits={1}
        ariaLabel="Min % Premix"
        commitOnChange
        fallbackOnEmpty={0}
        onCommit={onCommit}
      />,
    );

    const input = screen.getByLabelText<HTMLInputElement>("Min % Premix");
    expect(input.value).toBe("1,0");

    // Saat pengguna menghapus seluruh isi input di tengah fokus, nilai input boleh "" (kosong)
    await user.clear(input);
    expect(input.value).toBe("");

    // Ketik 0,5 tanpa terganggu angka 0 di depan ("00,5")
    await user.type(input, "0,5");
    expect(input.value).toBe("0,5");
    expect(onCommit).toHaveBeenLastCalledWith(0.5);

    // Blur merapikan tampilan
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith(0.5);
  });

  it("R8-03: BatchMixerCalculator menampilkan Konsumsi Harian ringkas (BK & Segar As-Fed) dan format otomatis 2 angka di belakang koma", () => {
    const kearlReq = KEARL_REQUIREMENTS[0]!; // Sapi Potong 200 kg (BK 5,40 kg)
    const dmPct = 86.5;
    const est = estimateDailyConsumption(kearlReq, dmPct);
    expect(est.dmiKgPerHead).toBeCloseTo(5.4, 2);
    expect(est.asFedKgPerHead).toBeCloseTo(5.4 / 0.865, 2);

    const mockRes = evaluateMockFormulation(
      MOCK_INGREDIENTS,
      MOCK_REQUIREMENTS[0]!,
      DEFAULT_CONFIG,
    );
    const calcDm = computeRationDryMatterPct(mockRes.composition, MOCK_INGREDIENTS);
    expect(calcDm).toBeGreaterThan(80);
    expect(calcDm).toBeLessThan(95);

    render(
      <BatchMixerCalculator
        composition={mockRes.composition}
        ingredients={MOCK_INGREDIENTS}
        activeBasis="as_fed"
        batchSizeKg={100}
        onSetBatchSize={vi.fn()}
        costPerKg={6500}
        requirement={kearlReq}
        language="id"
      />,
    );

    expect(
      screen.getByText(/Total Konsumsi Harian Ternak \(BK & Segar As-Fed\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Konsumsi BK \/ Hari/i)).toBeInTheDocument();
    expect(screen.getByText(/Konsumsi Segar \(As-Fed\) \/ Hari/i)).toBeInTheDocument();
    expect(screen.getByText(/Takaran \(100 kg\)/i)).toBeInTheDocument();

    // Elemen yang disederhanakan / dihapus sesuai revisi terbaru
    expect(screen.queryByText(/Total 10 Ekor \/ Hari/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Estimasi Cukup/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Estimasi & Saran/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Target BK\/hr/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Populasi \(ekor\)/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /2 Versi/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Presisi 0,00x/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Bulat$/i })).not.toBeInTheDocument();
  });

  it("R8-04 & R8-05: Katalog terkalibrasi Kearl 1982 & NRC 1994 bebas duplikat, ekspor .xlsx 4-sheet lengkap, dan PDF memiliki Head Kop & Tail Kop", () => {
    // 1. Pastikan bahan Hartadi + Kearl + NRC memiliki nilai sid_lys, avp, na, k, cl, s terkalibrasi
    const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;
    expect(corn.nutrients.na).toBeGreaterThan(0);
    expect(corn.nutrients.k).toBeGreaterThan(0);
    expect(corn.nutrients.betn).toBeGreaterThan(0);

    const moringa = HARTADI_FEEDS.find((i) => i.id === "kearl-t26-moringa-leaves")!;
    expect(moringa).toBeDefined();
    expect(moringa.nutrients.cp).toBeCloseTo(27.9, 1);
    expect(moringa.nutrients.sid_lys).toBeGreaterThan(1.0);
    expect(moringa.nutrients.avp).toBeGreaterThan(0.1);

    const canola = HARTADI_FEEDS.find((i) => i.id === "nrc94-canola-meal")!;
    expect(canola).toBeDefined();
    expect(canola.nutrients.cp).toBeCloseTo(40.9, 1);
    expect(canola.nutrients.na).toBe(970);

    expect(NRC_1994_POULTRY_REQUIREMENTS.some((r) => r.species === "quail")).toBe(true);
    expect(NRC_1994_POULTRY_REQUIREMENTS.some((r) => r.species === "turkey")).toBe(true);
    expect(KEARL_REQUIREMENTS.some((r) => r.species === "buffalo")).toBe(true);

    // 2. Uji ekspor .xlsx 4-sheet dan database .xlsx 2-sheet
    const mockRes = evaluateMockFormulation(
      MOCK_INGREDIENTS,
      MOCK_REQUIREMENTS[0]!,
      DEFAULT_CONFIG,
    );
    const xlsxBytes = generateFormulationXlsx({
      recipeName: "Uji Revisi 8",
      ingredients: MOCK_INGREDIENTS,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: MOCK_REQUIREMENTS[0]!,
      result: { ...mockRes, status: "optimal" },
    });
    const xlsxText = new TextDecoder("latin1").decode(xlsxBytes);
    expect(xlsxText).toContain("Komposisi &amp; Timbang");
    expect(xlsxText).toContain("Profil Nutrien");
    expect(xlsxText).toContain("Shadow Price");
    expect(xlsxText).toContain("Matriks Nutrien Bahan");
    expect(xlsxText).toContain("Takaran Presisi (xx.xxx kg)");

    const dbXlsxBytes = generateIngredientDatabaseXlsx({
      ingredients: MOCK_INGREDIENTS.slice(0, 15),
      nutrientsCatalog: MOCK_NUTRIENTS,
    });
    const dbXlsxText = new TextDecoder("latin1").decode(dbXlsxBytes);
    expect(dbXlsxText).toContain("Katalog Nutrien Lengkap");
    expect(dbXlsxText).toContain("Ringkasan 8 Kelas IFN");

    // 3. Uji PDF Head Kop & Tail Kop
    const pdfBytes = generateFormulationPdf({
      recipeName: "Uji PDF Kop",
      mode: "full",
      ingredients: MOCK_INGREDIENTS,
      nutrientsCatalog: MOCK_NUTRIENTS,
      requirement: MOCK_REQUIREMENTS[0]!,
      result: { ...mockRes, status: "optimal" },
    });
    const pdfText = new TextDecoder("latin1").decode(pdfBytes);
    expect(pdfText).toContain("NO. DOK: OF-RSL-AF");
    expect(pdfText).toContain("PENGESAHAN, VERIFIKASI MUTU & OTORISASI DOKUMEN");
    expect(pdfText).toContain("Konsumsi Harian");

    const dbPdfBytes = generateIngredientDatabasePdf({
      ingredients: MOCK_INGREDIENTS.slice(0, 15),
    });
    const dbPdfText = new TextDecoder("latin1").decode(dbPdfBytes);
    expect(dbPdfText).toContain("NO. DOK: OF-DB-15ING");
    expect(dbPdfText).toContain("PENGESAHAN, VERIFIKASI MUTU");
  });

  it("NumericCellInput tidak menimpa lebar kustom (w-20 / w-[4.75rem]) dengan w-full", () => {
    render(
      <NumericCellInput
        value={450}
        fractionDigits={0}
        ariaLabel="Bobot badan uji"
        className="w-20"
        onCommit={vi.fn()}
      />,
    );
    const input = screen.getByLabelText<HTMLInputElement>("Bobot badan uji");
    const tokens = input.className.split(/\s+/);
    expect(tokens).toContain("w-20");
    expect(tokens).not.toContain("w-full");
  });

  it("R7: SettingsPage & PrecisionEngineDialog menampilkan 4 modul konsisten + Panduan Praktis bilingual tanpa em-dash", async () => {
    const user = userEvent.setup();

    // 1. SettingsPage (ID & EN): activePrecisionCount menghitung Rubber Band default (1 aktif) & menampilkan 4 modul
    const settingsId = render(
      <ThemeProvider>
        <SettingsPage
          preferences={DEFAULT_PREFERENCES}
          config={{ ...DEFAULT_CONFIG, rubberBandStrength: "balanced" }}
          onUpdate={vi.fn()}
          onOpenPrecisionDialog={vi.fn()}
        />
      </ThemeProvider>,
    );
    await user.click(screen.getByRole("tab", { name: /Pengaturan Lanjutan/i }));
    expect(screen.getByText("1 aktif")).toBeInTheDocument();
    expect(screen.getByText(/Mengatur 4 modul presisi/i)).toBeInTheDocument();
    expect(screen.getByText(/Keseimbangan Nutrien \(Rubber Band\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Sasaran Objektif Fraksional/i)).toBeInTheDocument();
    expect(screen.getByText(/Formulasi Stokastik SLP/i)).toBeInTheDocument();
    expect(screen.getByText(/Matriks Multi-Enzim Sub-Aditif/i)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("\u2014");
    settingsId.unmount();

    const settingsEn = render(
      <ThemeProvider>
        <SettingsPage
          preferences={{ ...DEFAULT_PREFERENCES, language: "en" }}
          config={{ ...DEFAULT_CONFIG, rubberBandStrength: "balanced" }}
          onUpdate={vi.fn()}
          onOpenPrecisionDialog={vi.fn()}
        />
      </ThemeProvider>,
    );
    await user.click(screen.getByRole("tab", { name: /Advanced Settings/i }));
    expect(screen.getByText("1 active")).toBeInTheDocument();
    expect(screen.getByText(/Configures 4 precision modules/i)).toBeInTheDocument();
    expect(screen.getByText(/Nutrient Balance \(Rubber Band\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Fractional Objective Target/i)).toBeInTheDocument();
    expect(screen.getByText(/Stochastic SLP Formulation/i)).toBeInTheDocument();
    expect(screen.getByText(/Sub-Additive Multi-Enzyme Matrix/i)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("\u2014");
    settingsEn.unmount();

    // 2. PrecisionEngineDialog (ID): semua 4 modul + expand semua Panduan Praktis
    const dialogId = render(
      <ThemeProvider>
        <PrecisionEngineDialog
          open
          onClose={vi.fn()}
          config={{ ...DEFAULT_CONFIG, rubberBandStrength: "balanced" }}
          allNutrients={MOCK_NUTRIENTS}
          language="id"
          onUpdatePrecision={vi.fn()}
        />
      </ThemeProvider>,
    );
    const dialogElId = screen.getByRole("dialog");
    expect(within(dialogElId).getByText(/4 modul presisi lanjutan/i)).toBeInTheDocument();
    const guideBtnsId = within(dialogElId).getAllByRole("button", { name: /Panduan Praktis:/i });
    expect(guideBtnsId).toHaveLength(4);
    for (const btn of guideBtnsId) {
      expect(btn).toHaveAttribute("aria-expanded", "false");
      await user.click(btn);
      expect(btn).toHaveAttribute("aria-expanded", "true");
    }
    expect(within(dialogElId).getAllByText(/1\. Fungsinya/i)).toHaveLength(4);
    expect(
      within(dialogElId).getAllByText(/2\. Masalah Lapangan, Kapan Dipakai & Contoh/i),
    ).toHaveLength(4);
    expect(within(dialogElId).getByText(/Jeda Otomatis:/i)).toBeInTheDocument();
    expect(
      within(dialogElId).getByText(/Biaya \/ Unit Energi atau Asam Amino:/i),
    ).toBeInTheDocument();
    expect(within(dialogElId).getByText(/Redaman α \(0,1-1,0\):/i)).toBeInTheDocument();
    expect(within(dialogElId).getByText(/Plafon Sub-Aditif Gabungan \(ψ\):/i)).toBeInTheDocument();
    expect(dialogElId.textContent).not.toContain("\u2014");
    dialogId.unmount();

    // 3. PrecisionEngineDialog (EN): bilingual Practical Guide
    render(
      <ThemeProvider>
        <PrecisionEngineDialog
          open
          onClose={vi.fn()}
          config={{ ...DEFAULT_CONFIG, rubberBandStrength: "balanced" }}
          allNutrients={MOCK_NUTRIENTS}
          language="en"
          onUpdatePrecision={vi.fn()}
        />
      </ThemeProvider>,
    );
    const dialogElEn = screen.getByRole("dialog");
    const guideBtnsEn = within(dialogElEn).getAllByRole("button", { name: /Practical Guide:/i });
    expect(guideBtnsEn).toHaveLength(4);
    for (const btn of guideBtnsEn) {
      await user.click(btn);
      expect(btn).toHaveAttribute("aria-expanded", "true");
    }
    expect(within(dialogElEn).getAllByText(/1\. What It Does/i)).toHaveLength(4);
    expect(
      within(dialogElEn).getByText(/Thermal Retention \(Mash \/ Pellet \/ Extruder\):/i),
    ).toBeInTheDocument();
    expect(dialogElEn.textContent).not.toContain("\u2014");
  });
});
