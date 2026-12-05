import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AddEditIngredientModal } from "../../src/components/database/AddEditIngredientModal";
import { IngredientLibraryPage } from "../../src/components/database/IngredientLibraryPage";
import { IngredientDesktopTable } from "../../src/components/formulation/IngredientDesktopTable";
import { IngredientDetailSheet } from "../../src/components/formulation/IngredientDetailSheet";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_REQUIREMENTS,
} from "../../src/data/mock-state";
import { solveLpInNode } from "../../src/solver/highsNodeRunner";
import { solveFormulationWithRunner } from "../../src/solver/solveFormulation";
import type { Ingredient } from "../../src/types";
import { BASIC_NUTRIENT_IDS } from "../../src/utils/ingredientCustomCopy";
import { validateIngredient } from "../../src/utils/validators";

describe("R5 & R6 UI — Basic-Tier Add/Edit Modal, (Custom User N) Duplication & Ephemeral Formulation Session Edits", () => {
  it("R5: AddEditIngredientModal menampilkan tepat 7 nutrien dasar, menyimpan dengan nutrien lanjutan null/undefined, dan aman di LP solver", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();

    render(
      <AddEditIngredientModal
        open
        language="id"
        existingIngredients={MOCK_INGREDIENTS}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    // 7 nutrien dasar tampil: PK, EM, TDN, LK, SK, Ca, P
    expect(screen.getByLabelText("PK (%)")).toBeInTheDocument();
    expect(screen.getByLabelText("EM (kcal/kg)")).toBeInTheDocument();
    expect(screen.getByLabelText("TDN (%)")).toBeInTheDocument();
    expect(screen.getByLabelText("LK (%)")).toBeInTheDocument();
    expect(screen.getByLabelText("SK (%)")).toBeInTheDocument();
    expect(screen.getByLabelText("Ca (%)")).toBeInTheDocument();
    expect(screen.getByLabelText("P (%)")).toBeInTheDocument();

    // Nutrien lanjutan (Lisin, Metionin, SID Lys, AvP, NDF, DCAD) tidak ditampilkan
    expect(screen.queryByLabelText(/Lisin|Lys/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Metionin|Met/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/AvP|NDF|ADF|DCAD/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Nama Bahan"), "Bungkil Sawit Lokal");
    await user.clear(screen.getByLabelText("PK (%)"));
    await user.type(screen.getByLabelText("PK (%)"), "16.5");
    await user.clear(screen.getByLabelText("EM (kcal/kg)"));
    await user.type(screen.getByLabelText("EM (kcal/kg)"), "2150");
    // TDN, LK, SK dibiarkan kosong (null)
    await user.click(screen.getByRole("button", { name: "Simpan Bahan" }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0]![0] as Ingredient;
    expect(Object.keys(saved.nutrients).sort()).toEqual([...BASIC_NUTRIENT_IDS].sort());
    expect(saved.nutrients.cp).toBe(16.5);
    expect(saved.nutrients.me_poultry).toBe(2150);
    expect(saved.nutrients.tdn).toBeNull();
    expect(saved.nutrients.ee).toBeNull();
    expect(saved.nutrients.cf).toBeNull();
    expect(saved.nutrients.lys).toBeUndefined();
    expect(validateIngredient(saved).ok).toBe(true);

    // LP Solver harus bisa memakai bahan baru ini tanpa NaN atau crash walau nutrien lanjutan null/undefined
    const solverPool = [...MOCK_INGREDIENTS.filter((i) => i.isActive !== false), saved];
    const res = await solveFormulationWithRunner(
      solverPool,
      MOCK_REQUIREMENTS[0]!,
      { ...DEFAULT_CONFIG, enableAdvanceNutrients: true },
      solveLpInNode,
    );
    expect(res.status === "optimal" || res.status === "near_feasible").toBe(true);
    expect(res.nutrients.every((n) => Number.isFinite(n.value))).toBe(true);
  });

  it("R6 Database Edit: mengedit bahan root membuat '<Name> (Custom User 1)' -> '(Custom User 2)', sedangkan edit bahan custom memperbarui di tempat", async () => {
    const user = userEvent.setup();
    const rootCorn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;
    const onSave = vi.fn();

    // 1. Edit root -> menghasilkan (Custom User 1) dan mempertahankan nutrien lanjutan (lys, met, dll)
    const firstEdit = render(
      <AddEditIngredientModal
        open
        language="id"
        editingIngredient={rootCorn}
        existingIngredients={[rootCorn]}
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      `${rootCorn.name} (Custom User 1)`,
    );
    await user.clear(screen.getByLabelText("Harga / kg As-Fed (Rp)"));
    await user.type(screen.getByLabelText("Harga / kg As-Fed (Rp)"), "6100");
    await user.click(screen.getByRole("button", { name: "Simpan Salinan Custom" }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const custom1 = onSave.mock.calls[0]![0] as Ingredient;
    expect(custom1.id).not.toBe(rootCorn.id);
    expect(custom1.name).toBe(`${rootCorn.name} (Custom User 1)`);
    expect(custom1.nameEn).toBe(`${rootCorn.nameEn} (Custom User 1)`);
    expect(custom1.isCustom).toBe(true);
    expect(custom1.source).toBe("custom");
    expect(custom1.pricePerKg).toBe(6100);
    expect(custom1.nutrients.lys).toBe(rootCorn.nutrients.lys);
    firstEdit.unmount();

    // 2. Edit root lagi saat (Custom User 1) sudah ada -> menghasilkan (Custom User 2)
    const onSaveSecond = vi.fn();
    const secondEdit = render(
      <AddEditIngredientModal
        open
        language="id"
        editingIngredient={rootCorn}
        existingIngredients={[rootCorn, custom1]}
        onClose={vi.fn()}
        onSave={onSaveSecond}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      `${rootCorn.name} (Custom User 2)`,
    );
    await user.click(screen.getByRole("button", { name: "Simpan Salinan Custom" }));
    const custom2 = onSaveSecond.mock.calls[0]![0] as Ingredient;
    expect(custom2.name).toBe(`${rootCorn.name} (Custom User 2)`);
    secondEdit.unmount();

    // 3. Edit custom1 langsung -> tidak menggandakan, ID tetap custom1.id
    const onSaveInPlace = vi.fn();
    render(
      <AddEditIngredientModal
        open
        language="id"
        editingIngredient={custom1}
        existingIngredients={[rootCorn, custom1, custom2]}
        onClose={vi.fn()}
        onSave={onSaveInPlace}
      />,
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Harga / kg As-Fed (Rp)"));
    await user.type(screen.getByLabelText("Harga / kg As-Fed (Rp)"), "6350");
    await user.click(screen.getByRole("button", { name: "Simpan Perubahan" }));

    const updatedCustom1 = onSaveInPlace.mock.calls[0]![0] as Ingredient;
    expect(updatedCustom1.id).toBe(custom1.id);
    expect(updatedCustom1.name).toBe(custom1.name);
    expect(updatedCustom1.pricePerKg).toBe(6350);
    expect(updatedCustom1.isCustom).toBe(true);
  });

  it("R6 Database List: klik tombol Edit pada IngredientLibraryPage memanggil onEditIngredient tanpa bubbling", async () => {
    const user = userEvent.setup();
    const onEditIngredient = vi.fn();
    const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;

    render(
      <IngredientLibraryPage
        ingredients={[corn]}
        language="id"
        onToggleActive={vi.fn()}
        onOpenAdd={vi.fn()}
        onEditIngredient={onEditIngredient}
      />,
    );

    await user.click(screen.getByRole("button", { name: `Edit ${corn.name}` }));
    expect(onEditIngredient).toHaveBeenCalledTimes(1);
    expect(onEditIngredient).toHaveBeenCalledWith(corn);
  });

  it("R6 Formulation Session Edit UI: menampilkan badge Sesi dan tombol Reset ke DB pada tabel & Detail Sheet (ID & EN)", async () => {
    const user = userEvent.setup();
    const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;
    const onResetSession = vi.fn();

    const tableView = render(
      <IngredientDesktopTable
        ingredients={[{ ...corn, priceOverride: 6400 }]}
        composition={[]}
        activeSpecies="broiler"
        activeBasis="as_fed"
        showAdvanceColumns={false}
        language="id"
        sessionModifiedIngredientIds={new Set([corn.id])}
        onUpdateIngredient={vi.fn()}
        onResetPriceOverride={vi.fn()}
        onResetIngredientSessionEdit={onResetSession}
        onOpenDetail={vi.fn()}
      />,
    );

    const table = screen.getByRole("table");
    expect(within(table).getByText("Sesi")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `Reset ke DB ${corn.name}` }));
    expect(onResetSession).toHaveBeenCalledWith(corn.id);
    tableView.unmount();

    const onResetFromSheet = vi.fn();
    render(
      <IngredientDetailSheet
        ingredient={{ ...corn, dryMatter: 90 }}
        open
        language="en"
        isSessionModified
        onClose={vi.fn()}
        onUpdate={vi.fn()}
        onResetPrice={vi.fn()}
        onResetToDatabase={onResetFromSheet}
      />,
    );

    expect(screen.getByText("Session")).toBeInTheDocument();
    expect(
      screen.getByText(/Temporarily modified for this active session/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reset to DB" }));
    expect(onResetFromSheet).toHaveBeenCalledWith(corn.id);
  });
});
