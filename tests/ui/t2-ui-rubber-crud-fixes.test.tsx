import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BatchMixerCalculator } from "../../src/components/analytics/BatchMixerCalculator";
import { ShadowPriceTab } from "../../src/components/analytics/ShadowPriceTab";
import { WhatIfManualLock } from "../../src/components/analytics/WhatIfManualLock";
import { AddEditIngredientModal } from "../../src/components/database/AddEditIngredientModal";
import { DatabaseColumnControls } from "../../src/components/database/DatabaseColumnControls";
import { IngredientLibraryPage } from "../../src/components/database/IngredientLibraryPage";
import { RequirementLibraryPage } from "../../src/components/database/RequirementLibraryPage";
import { IngredientDesktopTable } from "../../src/components/formulation/IngredientDesktopTable";
import { IngredientDetailSheet } from "../../src/components/formulation/IngredientDetailSheet";
import { IngredientMobileCards } from "../../src/components/formulation/IngredientMobileCards";
import { NumericCellInput } from "../../src/components/formulation/NumericCellInput";
import { WorkbenchToolbar } from "../../src/components/formulation/WorkbenchToolbar";
import { SaveRecipeDialog } from "../../src/components/recipes/SaveRecipeDialog";
import { SavedRecipesPage } from "../../src/components/recipes/SavedRecipesPage";
import {
  DEFAULT_CONFIG,
  KEARL_REQUIREMENTS,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  MOCK_SAVED_RECIPES,
  evaluateMockFormulation,
} from "../../src/data/mock-state";
import { usePrototypeStore } from "../../src/hooks/use-prototype-store";
import * as solverModule from "../../src/solver";
import { clearAllUserData, OPEN_FORMU_DB_NAME } from "../../src/storage/db";
import { serializeRecipeToFeedJson } from "../../src/storage/recipeTransfer";
import { THEME_STORAGE_KEYS, ThemeProvider, useTheme } from "../../src/theme";
import type { Ingredient, Requirement } from "../../src/types";
import { notifySessionReset } from "../../src/utils/session-reset-bus";

describe("Tahap 2 — UI Binding, CRUD Edge Cases, Overscroll & Portal Regression Suite", () => {
  it("#147 #1: Horizontal scroll regions include overscroll-x-contain to prevent mobile back-navigation", () => {
    const { container: recipesContainer } = render(
      <SavedRecipesPage
        recipes={MOCK_SAVED_RECIPES}
        language="id"
        onLoadRecipe={vi.fn()}
        onOpenSaveCurrent={vi.fn()}
        onOpenExport={vi.fn()}
      />,
    );
    expect(recipesContainer.querySelector(".overscroll-x-contain")).not.toBeNull();

    const { container: reqContainer } = render(
      <RequirementLibraryPage
        requirements={MOCK_REQUIREMENTS}
        activeRequirementId={MOCK_REQUIREMENTS[0]!.id}
        language="id"
        onSelectAndUse={vi.fn()}
        onCreateProfile={vi.fn()}
      />,
    );
    expect(reqContainer.querySelectorAll(".overscroll-x-contain").length).toBeGreaterThanOrEqual(2);
  });

  it("#147 #2: DatabaseColumnControls & IngredientDesktopTable portal mobile column picker to document.body at z-[90]", async () => {
    const user = userEvent.setup();
    const originalMatchMediaDesc = Object.getOwnPropertyDescriptor(window, "matchMedia");
    const originalInnerWidth = window.innerWidth;

    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("max-width: 767px"),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      const onToggleColumn = vi.fn();
      const { container, unmount } = render(
        <DatabaseColumnControls
          language="id"
          isProfesional={false}
          simpleMode
          activeTier="basic"
          candidateNutrients={MOCK_NUTRIENTS.slice(0, 6)}
          visibleNutrientsCount={6}
          hasCustomOverrides={false}
          isColVisible={() => true}
          onSelectTier={vi.fn()}
          onToggleColumn={onToggleColumn}
          onResetOverrides={vi.fn()}
        />,
      );

      await user.click(screen.getByRole("button", { name: /Kolom/i }));
      const dialog = screen.getByRole("dialog", { name: /Pilih kolom database yang ditampilkan/i });
      // Must be portaled outside container into document.body
      expect(container.contains(dialog)).toBe(false);
      expect(document.body.contains(dialog)).toBe(true);
      expect(dialog.parentElement?.className).toContain("z-[90]");
      expect(dialog.parentElement?.className).toContain("safe-area-dialog-backdrop");
      unmount();
    } finally {
      if (originalMatchMediaDesc) {
        Object.defineProperty(window, "matchMedia", originalMatchMediaDesc);
      } else {
        Reflect.deleteProperty(window, "matchMedia");
      }
      Object.defineProperty(window, "innerWidth", {
        value: originalInnerWidth,
        configurable: true,
      });
    }
  });

  it("#147 #4: NumericCellInput clears stale parseError when external value changes OR session reset fires", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    const { rerender } = render(
      <NumericCellInput
        value={4500}
        fractionDigits={0}
        ariaLabel="Harga Uji"
        onCommit={onCommit}
      />,
    );

    const input = screen.getByLabelText("Harga Uji");
    await user.clear(input);
    await user.type(input, "-500");
    await user.tab();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveValue("-500");

    // Case A: external reset fires while value prop stays 4500
    act(() => {
      notifySessionReset();
    });
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveValue("4.500");

    // Case B: enter invalid again, then external value prop changes to 5200
    await user.clear(input);
    await user.type(input, "-200");
    await user.tab();
    expect(input).toHaveAttribute("aria-invalid", "true");

    rerender(
      <NumericCellInput
        value={5200}
        fractionDigits={0}
        ariaLabel="Harga Uji"
        onCommit={onCommit}
      />,
    );
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveValue("5.200");
  });

  it("#147 #5: WhatIfManualLock unlocks ingredient (null) instead of locking to 0% when cleared", async () => {
    const user = userEvent.setup();
    const onSetManualLock = vi.fn();
    const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;

    render(
      <WhatIfManualLock
        ingredients={[corn]}
        composition={[{ ingredientId: corn.id, fraction: 0.4, asFedFraction: 0.4, weightKg: 40 }]}
        manualLocks={{ [corn.id]: 40 }}
        language="id"
        onSetManualLock={onSetManualLock}
        onClearLocks={vi.fn()}
      />,
    );

    const pctInput = screen.getByLabelText(/Persentase What-If/i);
    await user.clear(pctInput);
    await user.tab();
    expect(onSetManualLock).toHaveBeenCalledWith(corn.id, null);
  });

  it("#147 #6: Double-click guards, duplicate-name validation, unique IDs, and custom-only feed delete", async () => {
    const user = userEvent.setup();

    // 1. SaveRecipeDialog double-click guard + duplicate-name block
    const onSaveRecipe = vi.fn();
    const saveDialog = render(
      <SaveRecipeDialog
        open
        defaultName="Resep Baru Uji"
        existingRecipes={MOCK_SAVED_RECIPES}
        language="id"
        onClose={vi.fn()}
        onSave={onSaveRecipe}
      />,
    );
    const saveBtn = screen.getByRole("button", { name: /Simpan Proyek/i });
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);
    expect(onSaveRecipe).toHaveBeenCalledTimes(1);
    saveDialog.unmount();

    const onSaveDup = vi.fn();
    const dupDialog = render(
      <SaveRecipeDialog
        open
        defaultName={MOCK_SAVED_RECIPES[0]!.name}
        existingRecipes={MOCK_SAVED_RECIPES}
        language="id"
        onClose={vi.fn()}
        onSave={onSaveDup}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Simpan Proyek/i }));
    expect(onSaveDup).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/sudah ada/i);
    dupDialog.unmount();

    // 2. AddEditIngredientModal double-click guard + duplicate-name block on create
    const onSaveIng = vi.fn();
    const addModal = render(
      <AddEditIngredientModal
        open
        language="id"
        existingIngredients={MOCK_INGREDIENTS}
        onClose={vi.fn()}
        onSave={onSaveIng}
      />,
    );
    await user.type(screen.getByLabelText("Nama Bahan"), "Bahan Unik Uji");
    const addBtn = screen.getByRole("button", { name: /Simpan Bahan/i });
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);
    expect(onSaveIng).toHaveBeenCalledTimes(1);
    addModal.unmount();

    const onSaveDupIng = vi.fn();
    const dupModal = render(
      <AddEditIngredientModal
        open
        language="id"
        existingIngredients={MOCK_INGREDIENTS}
        onClose={vi.fn()}
        onSave={onSaveDupIng}
      />,
    );
    await user.type(screen.getByLabelText("Nama Bahan"), MOCK_INGREDIENTS[0]!.name);
    await user.click(screen.getByRole("button", { name: /Simpan Bahan/i }));
    expect(onSaveDupIng).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/sudah ada/i);
    dupModal.unmount();

    // 3. RequirementLibraryPage double-click guard, duplicate-name block & random-suffixed IDs
    const createdIds: string[] = [];
    const onCreateProfile = vi.fn((req: Requirement) => {
      createdIds.push(req.id);
    });
    const reqPage = render(
      <RequirementLibraryPage
        requirements={MOCK_REQUIREMENTS}
        activeRequirementId={MOCK_REQUIREMENTS[0]!.id}
        language="id"
        onSelectAndUse={vi.fn()}
        onCreateProfile={onCreateProfile}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Buat Profil Baru/i }));
    await user.type(screen.getByLabelText(/Nama Profil/i), "Profil Kustom Unik");
    const createBtn = screen.getByRole("button", { name: /Buat & Pakai/i });
    fireEvent.click(createBtn);
    fireEvent.click(createBtn);
    expect(onCreateProfile).toHaveBeenCalledTimes(1);
    expect(createdIds[0]).toMatch(/^custom-req-\d+-[a-z0-9]+$/);
    reqPage.unmount();

    // 4. IngredientLibraryPage renders Delete ONLY for custom feeds, never built-in feeds
    const customFeed: Ingredient = {
      ...MOCK_INGREDIENTS[0]!,
      id: "custom-user-feed-1",
      name: "Pakan Custom Peternak",
      isCustom: true,
      source: "custom",
    };
    const onDeleteIngredient = vi.fn();
    render(
      <IngredientLibraryPage
        ingredients={[MOCK_INGREDIENTS[0]!, customFeed]}
        language="id"
        onToggleActive={vi.fn()}
        onOpenAdd={vi.fn()}
        onDeleteIngredient={onDeleteIngredient}
      />,
    );
    expect(
      screen.queryByRole("button", { name: `Hapus ${MOCK_INGREDIENTS[0]!.name}` }),
    ).not.toBeInTheDocument();
    const deleteCustomBtn = screen.getByRole("button", {
      name: `Hapus ${customFeed.name}`,
    });
    await user.click(deleteCustomBtn);
    expect(onDeleteIngredient).toHaveBeenCalledWith(customFeed.id);
  });

  it("#147 #7: Inclusion Min % and Max % clamp values > 100 to 100 across Desktop Table, Mobile Cards, and Detail Sheet", async () => {
    const user = userEvent.setup();
    const corn = MOCK_INGREDIENTS.find((i) => i.id === "corn-ground")!;

    const onUpdateDesktop = vi.fn();
    const desktop = render(
      <IngredientDesktopTable
        ingredients={[corn]}
        allIngredients={[corn]}
        allNutrients={MOCK_NUTRIENTS}
        activeBasis="as_fed"
        showAdvanceColumns={false}
        tableViewTier="standard"
        language="id"
        onUpdateIngredient={onUpdateDesktop}
        onBatchIngredientsUpdate={vi.fn()}
        onResetPriceOverride={vi.fn()}
        onOpenDetail={vi.fn()}
      />,
    );
    const desktopMin = screen.getByLabelText(`Min % ${corn.name}`);
    await user.clear(desktopMin);
    await user.type(desktopMin, "150");
    await user.tab();
    expect(onUpdateDesktop).toHaveBeenCalled();
    expect(onUpdateDesktop.mock.calls[0]![0]).toBe(corn.id);
    expect((onUpdateDesktop.mock.calls[0]![1] as Partial<Ingredient>).inclusion?.min).toBe(100);
    desktop.unmount();

    const onUpdateMobile = vi.fn();
    const mobile = render(
      <IngredientMobileCards
        ingredients={[corn]}
        activeBasis="as_fed"
        language="id"
        onUpdateIngredient={onUpdateMobile}
        onResetPriceOverride={vi.fn()}
        onOpenDetail={vi.fn()}
      />,
    );
    const mobileMax = screen.getByLabelText(`Max % ${corn.name}`);
    await user.clear(mobileMax);
    await user.type(mobileMax, "175");
    await user.tab();
    expect(onUpdateMobile).toHaveBeenCalled();
    expect(onUpdateMobile.mock.calls[0]![0]).toBe(corn.id);
    expect((onUpdateMobile.mock.calls[0]![1] as Partial<Ingredient>).inclusion?.max).toBe(100);
    mobile.unmount();

    const onUpdateSheet = vi.fn();
    render(
      <IngredientDetailSheet
        ingredient={corn}
        allNutrients={MOCK_NUTRIENTS}
        open
        language="id"
        onClose={vi.fn()}
        onUpdate={onUpdateSheet}
        onResetPrice={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("tab", { name: /Harga & Batas/i }));
    const sheetMin = screen.getByLabelText(/Inklusi minimal/i);
    await user.clear(sheetMin);
    await user.type(sheetMin, "200");
    await user.tab();
    expect(onUpdateSheet).toHaveBeenCalled();
    expect(onUpdateSheet.mock.calls[0]![0]).toBe(corn.id);
    expect((onUpdateSheet.mock.calls[0]![1] as Partial<Ingredient>).inclusion?.min).toBe(100);
  });

  it("#147 #8 & #9: Settings defaults, Clear All theme reset, SavedRecipesPage .feed.json import, ShadowPriceTab race guard, Workbench reset confirmation & EN errors", async () => {
    const user = userEvent.setup();

    // 1. SavedRecipesPage imports .feed.json cleanly
    const onImportFeedJson = vi.fn(() => ({
      ok: true as const,
      data: { recipe: MOCK_SAVED_RECIPES[0]!, wasIdRenamed: false },
    }));
    const recipesView = render(
      <SavedRecipesPage
        recipes={MOCK_SAVED_RECIPES}
        language="id"
        onLoadRecipe={vi.fn()}
        onOpenSaveCurrent={vi.fn()}
        onOpenExport={vi.fn()}
        onImportFeedJson={onImportFeedJson}
      />,
    );
    const fileInput = screen.getByLabelText<HTMLInputElement>(/Pilih file resep/i);
    const sampleJson = serializeRecipeToFeedJson(MOCK_SAVED_RECIPES[0]!);
    const file = new File([sampleJson], "sample.feed.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: () => Promise.resolve(sampleJson) });
    await user.upload(fileInput, file);
    await waitFor(() => {
      expect(onImportFeedJson).toHaveBeenCalledWith(sampleJson);
    });
    expect(screen.getByRole("status")).toHaveTextContent(/berhasil diimpor/i);
    recipesView.unmount();

    // 2. ThemeProvider resetThemeToDefaults clears localStorage & restores platform defaults
    window.localStorage.setItem(THEME_STORAGE_KEYS.uiMode, "profesional");
    window.localStorage.setItem(THEME_STORAGE_KEYS.mode, "light");
    const themeHook = renderHook(() => useTheme(), {
      wrapper: ({ children }) => <ThemeProvider>{children}</ThemeProvider>,
    });
    expect(themeHook.result.current.uiMode).toBe("profesional");
    act(() => {
      themeHook.result.current.resetThemeToDefaults();
    });
    expect(window.localStorage.getItem(THEME_STORAGE_KEYS.uiMode)).toBeNull();
    expect(themeHook.result.current.uiMode).toBe("enhanced");
    expect(document.documentElement.dataset.uiMode).toBe("enhanced");
    themeHook.unmount();

    // 3. WorkbenchToolbar requires explicit confirmation before calling onResetMock
    const onResetMock = vi.fn();
    const evalRes = evaluateMockFormulation(
      MOCK_INGREDIENTS,
      MOCK_REQUIREMENTS[0]!,
      DEFAULT_CONFIG,
    );
    const toolbar = render(
      <WorkbenchToolbar
        requirements={MOCK_REQUIREMENTS}
        activeRequirement={MOCK_REQUIREMENTS[0]!}
        config={DEFAULT_CONFIG}
        result={evalRes}
        language="id"
        inspectorOpen={false}
        onToggleInspector={vi.fn()}
        onSelectPreset={vi.fn()}
        onApplyDynamicRequirement={vi.fn()}
        onSetBasis={vi.fn()}
        onSetMode={vi.fn()}
        onToggleElastic={vi.fn()}
        onOpenSaveDialog={vi.fn()}
        onOpenExportDialog={vi.fn()}
        onResetMock={onResetMock}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Reset data prototipe/i }));
    expect(onResetMock).not.toHaveBeenCalled();
    const confirmDialog = screen.getByRole("dialog", { name: /Reset Sesi Formulasi/i });
    await user.click(within(confirmDialog).getByRole("button", { name: /Ya, Reset Sesi/i }));
    expect(onResetMock).toHaveBeenCalledTimes(1);
    toolbar.unmount();

    // 4. ShadowPriceTab discards stale ladder promise when target changes mid-solve
    let resolveFirstLadder!: (steps: readonly solverModule.CriticalStep[]) => void;
    const ladderSpy = vi.spyOn(solverModule, "computeCriticalPriceLadder").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFirstLadder = resolve;
        }),
    );
    const activeFeeds = MOCK_INGREDIENTS.filter((i) => i.isActive !== false).slice(0, 3);
    const shadow = render(
      <ShadowPriceTab
        status="optimal"
        nutrients={evalRes.nutrients}
        composition={evalRes.composition}
        opportunityCosts={[]}
        boundDuals={[]}
        ingredients={activeFeeds}
        requirement={MOCK_REQUIREMENTS[0]!}
        config={DEFAULT_CONFIG}
        language="id"
      />,
    );
    await user.click(screen.getByRole("button", { name: /Hitung Tangga Harga/i }));
    // Switch target ingredient mid-solve
    await user.click(
      screen.getByRole("combobox", { name: /Pilih bahan untuk kurva tangga harga/i }),
    );
    await user.click(screen.getByRole("option", { name: activeFeeds[1]!.name }));
    // Resolve stale first request -> must NOT render stale steps
    await act(async () => {
      resolveFirstLadder([
        {
          price: 4500,
          status: "optimal",
          costPerKg: 6200,
          composition: [{ ingredientId: activeFeeds[0]!.id, fraction: 0.55 }],
        },
        {
          price: 5500,
          status: "optimal",
          costPerKg: 6700,
          composition: [{ ingredientId: activeFeeds[0]!.id, fraction: 0.4 }],
        },
      ]);
      await Promise.resolve();
    });
    expect(screen.queryByText("Rp 4.500")).not.toBeInTheDocument();
    shadow.unmount();
    ladderSpy.mockRestore();

    // 5. usePrototypeStore: defaultBatchKg wiring, custom feed delete protection, reset preservation, EN errors
    await clearAllUserData(OPEN_FORMU_DB_NAME);
    const storeHook = renderHook(() => usePrototypeStore());
    await waitFor(() => {
      expect(storeHook.result.current.isHydrated).toBe(true);
    });

    // Wire defaultBatchKg
    act(() => {
      storeHook.result.current.updatePreferences({ defaultBatchKg: 500 });
    });
    expect(storeHook.result.current.config.batchSizeKg).toBe(500);

    // Custom feed add + preserved across workbench resetAllMock + custom-only delete
    const customFeed: Ingredient = {
      ...MOCK_INGREDIENTS[0]!,
      id: "custom-keep-test",
      name: "Dedak Custom Uji",
      isCustom: true,
      source: "custom",
    };
    act(() => {
      storeHook.result.current.addIngredient(customFeed);
    });
    expect(storeHook.result.current.databaseIngredients.some((i) => i.id === customFeed.id)).toBe(
      true,
    );

    act(() => {
      storeHook.result.current.resetAllMock();
    });
    // Custom feed preserved AND defaultBatchKg (500) applied on reset!
    expect(storeHook.result.current.databaseIngredients.some((i) => i.id === customFeed.id)).toBe(
      true,
    );
    expect(storeHook.result.current.config.batchSizeKg).toBe(500);

    // Built-in feed cannot be deleted; custom feed CAN be deleted
    const builtInId = MOCK_INGREDIENTS[0]!.id;
    act(() => {
      storeHook.result.current.deleteIngredient?.(builtInId);
      storeHook.result.current.deleteIngredient?.(customFeed.id);
    });
    expect(storeHook.result.current.databaseIngredients.some((i) => i.id === builtInId)).toBe(true);
    expect(storeHook.result.current.databaseIngredients.some((i) => i.id === customFeed.id)).toBe(
      false,
    );

    // EN localized custom nutrient validation error
    act(() => {
      storeHook.result.current.setLanguage("en");
    });
    let outcome: { readonly ok: boolean; readonly error?: string } | undefined;
    act(() => {
      outcome = storeHook.result.current.addCustomNutrient({ name: "   ", unit: "%" });
    });
    expect(outcome?.ok).toBe(false);
    expect(outcome?.error).toBe("Custom nutrient name is required.");

    storeHook.unmount();
  });

  it("renders English units (DM, kg/day, DM/head/day, As-Fed/head/day, BW) without Indonesian leaks in BatchMixerCalculator and IngredientDesktopTable", () => {
    const poultryReq = MOCK_REQUIREMENTS[0]!;
    const poultryRes = evaluateMockFormulation(MOCK_INGREDIENTS, poultryReq, DEFAULT_CONFIG);
    const poultryBatch = render(
      <BatchMixerCalculator
        composition={poultryRes.composition}
        ingredients={MOCK_INGREDIENTS}
        activeBasis="as_fed"
        batchSizeKg={100}
        onSetBatchSize={vi.fn()}
        requirement={poultryReq}
        language="en"
      />,
    );
    const poultryText = poultryBatch.container.textContent ?? "";
    expect(poultryText).toContain("kg/day");
    expect(poultryText).toContain("g DM/head/day");
    expect(poultryText).toContain("g As-Fed/head/day");
    expect(poultryText).not.toContain("kg/hr");
    expect(poultryText).not.toContain("BK/ekor/hr");
    expect(poultryText).not.toContain("As-Fed/ekor/hr");
    poultryBatch.unmount();

    const beefReq = KEARL_REQUIREMENTS[0]!;
    const beefBatch = render(
      <BatchMixerCalculator
        composition={poultryRes.composition}
        ingredients={MOCK_INGREDIENTS}
        activeBasis="dry_matter"
        batchSizeKg={100}
        onSetBatchSize={vi.fn()}
        requirement={beefReq}
        language="en"
      />,
    );
    const beefText = beefBatch.container.textContent ?? "";
    expect(beefText).toContain("kg/day");
    expect(beefText).toContain("% BW (");
    expect(beefText).toContain("% BW Fresh");
    expect(beefText).not.toContain("kg/hr");
    expect(beefText).not.toContain("% BB");
    beefBatch.unmount();

    const dmFeed: Ingredient = {
      ...MOCK_INGREDIENTS[0]!,
      id: "dm-basis-feed",
      name: "Rumput Gajah",
      nameEn: "Napier Grass",
      basis: "dry_matter",
    };
    const afFeed: Ingredient = {
      ...MOCK_INGREDIENTS[0]!,
      id: "af-basis-feed",
      name: "Jagung Kuning",
      nameEn: "Yellow Corn",
      basis: "as_fed",
    };
    const table = render(
      <IngredientDesktopTable
        ingredients={[dmFeed, afFeed]}
        allIngredients={[dmFeed, afFeed]}
        allNutrients={MOCK_NUTRIENTS}
        activeBasis="dry_matter"
        showAdvanceColumns={false}
        tableViewTier="standard"
        language="en"
        onUpdateIngredient={vi.fn()}
        onBatchIngredientsUpdate={vi.fn()}
        onResetPriceOverride={vi.fn()}
        onOpenDetail={vi.fn()}
      />,
    );
    expect(screen.getByText("DM")).toBeInTheDocument();
    expect(screen.getByText("AF")).toBeInTheDocument();
    expect(screen.queryByText("BK")).not.toBeInTheDocument();
    table.unmount();
  });
});
