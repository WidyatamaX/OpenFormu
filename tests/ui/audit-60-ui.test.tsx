import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FormulationCharts } from "../../src/components/analytics/FormulationCharts";
import { ResultsPanel } from "../../src/components/analytics/ResultsPanel";
import { WhatIfManualLock } from "../../src/components/analytics/WhatIfManualLock";
import { IngredientDesktopTable } from "../../src/components/formulation/IngredientDesktopTable";
import { NutrientTargetsPanel } from "../../src/components/formulation/NutrientTargetsPanel";
import { DEFAULT_CONFIG, MOCK_NUTRIENTS } from "../../src/data/mock-state";
import { usePrototypeStore } from "../../src/hooks/use-prototype-store";
import { ThemeProvider } from "../../src/theme";
import type {
  FormulationConfig,
  FormulationResult,
  Ingredient,
  NutrientResult,
  Requirement,
} from "../../src/types";

const sampleIng: Ingredient = {
  id: "corn-af",
  name: "Jagung Kuning",
  category: "energy",
  pricePerKg: 5000,
  dryMatter: 80,
  basis: "as_fed",
  isActive: true,
  inclusion: { min: 0, max: 100 },
  nutrients: { cp: 8, me_poultry: 3200, tdn: 72, ee: 3.2, cf: 2.4, ca: null, p: 0.24 },
  source: "audit-ui",
};

const inactiveIng: Ingredient = {
  ...sampleIng,
  id: "inactive-sbm",
  name: "SBM Nonaktif",
  isActive: false,
};

describe("Audit 60 UI Fixes — Basis Grid Alignment (#40), Negative DCAD (#3, #35, #57) & What-If Lock (#33, #59)", () => {
  it("#40: IngredientDesktopTable displays nutrients aligned to activeBasis and converts edits back to ing.basis without blur drift", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();

    render(
      <ThemeProvider>
        <IngredientDesktopTable
          ingredients={[sampleIng]}
          allIngredients={[sampleIng]}
          allNutrients={MOCK_NUTRIENTS}
          activeSpecies="broiler"
          activeBasis="dry_matter"
          showAdvanceColumns={false}
          decimalPlaces={1}
          language="id"
          onUpdateIngredient={onUpdate}
          onBatchIngredientsUpdate={vi.fn()}
          onResetPriceOverride={vi.fn()}
          onOpenDetail={vi.fn()}
        />
      </ThemeProvider>,
    );

    // 8% CP as-fed at 80% DM displays as 10,0% DM
    const cpInput = screen.getByLabelText<HTMLInputElement>("Protein Kasar Jagung Kuning");
    expect(cpInput.value).toBe("10,0");

    // Focusing and blurring without editing must NOT trigger drift update (neither numeric nor empty N/A cells)
    fireEvent.focus(cpInput);
    fireEvent.blur(cpInput);
    const caInput = screen.getByLabelText<HTMLInputElement>("Kalsium Jagung Kuning");
    expect(caInput.value).toBe("");
    fireEvent.focus(caInput);
    fireEvent.blur(caInput);
    expect(onUpdate).not.toHaveBeenCalled();

    // Editing to 12% DM commits 12 * 0.80 = 9.6% as_fed
    await user.clear(cpInput);
    await user.type(cpInput, "12");
    fireEvent.blur(cpInput);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    const [, patch] = onUpdate.mock.calls[0] as [string, Partial<Ingredient>];
    expect(patch.nutrients?.cp).toBeCloseTo(9.6, 6);
  });

  it("#3 & #35: NutrientTargetsPanel flags basis mismatch and accepts negative DCAD targets", async () => {
    const user = userEvent.setup();
    const onUpdateConstraint = vi.fn();
    const req: Requirement = {
      id: "req-dcad-ui",
      name: "Sapi Perah Pre-Partum",
      species: "cattle_dairy",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 14, enabled: true },
        { nutrientId: "dcad", min: -120, max: -50, enabled: true },
      ],
    };

    render(
      <ThemeProvider>
        <NutrientTargetsPanel
          requirement={req}
          nutrientResults={[]}
          conflicts={[]}
          activeBasis="dry_matter"
          targetInputMode="range"
          enableAdvance
          enableDigestible={false}
          onToggleDigestible={vi.fn()}
          language="id"
          onUpdateConstraint={onUpdateConstraint}
        />
      </ThemeProvider>,
    );

    // #3: Mismatch badge shown when activeBasis (dry_matter) !== requirement.basis (as_fed)
    expect(screen.getByText(/Target: As-Fed ≠ Model/i)).toBeInTheDocument();

    // #35: Negative DCAD target input commits negative numbers cleanly
    const dcadToggle = screen.getByRole("button", { name: /DCAD/i });
    await user.click(dcadToggle);
    const dcadMinInput = screen.getByLabelText<HTMLInputElement>(/Target Min .*DCAD/i);
    await user.clear(dcadMinInput);
    await user.type(dcadMinInput, "-150");
    fireEvent.blur(dcadMinInput);
    expect(onUpdateConstraint).toHaveBeenCalledWith("dcad", { min: -150 });
  });

  it("#33 & #59: WhatIfManualLock excludes inactive locks from total and avoids phantom locks on untouched blur", () => {
    const onSetManualLock = vi.fn();

    render(
      <ThemeProvider>
        <WhatIfManualLock
          ingredients={[sampleIng, inactiveIng]}
          composition={[{ ingredientId: "corn-af", fraction: 0.625 }]}
          manualLocks={{ "inactive-sbm": 40 }}
          language="id"
          onSetManualLock={onSetManualLock}
          onClearLocks={vi.fn()}
        />
      </ThemeProvider>,
    );

    // Inactive ingredient lock (40%) must not count toward active locked total (0%)
    expect(screen.getByText(/^0%$/)).toBeInTheDocument();

    // Focus + blur on unlocked input without typing must NOT lock the ingredient
    const input = screen.getByLabelText<HTMLInputElement>("Persentase What-If Jagung Kuning");
    fireEvent.focus(input);
    fireEvent.blur(input);
    expect(onSetManualLock).not.toHaveBeenCalled();
  });

  it("#57: FormulationCharts renders Radar SVG and range bars cleanly for negative DCAD bounds", () => {
    const nutrients: readonly NutrientResult[] = [
      { nutrientId: "cp", value: 15, min: 14, max: 16, status: "met" },
      { nutrientId: "tdn", value: 70, min: 68, max: 74, status: "met" },
      { nutrientId: "dcad", value: -100, min: -150, max: -50, status: "met" },
    ];

    const { container } = render(
      <ThemeProvider>
        <FormulationCharts
          composition={[{ ingredientId: "corn-af", fraction: 1, costContribution: 5000 }]}
          nutrients={nutrients}
          allNutrients={MOCK_NUTRIENTS}
          ingredients={[sampleIng]}
          batchTotalCost={500000}
          language="id"
        />
      </ThemeProvider>,
    );

    const polygons = container.querySelectorAll("polygon");
    expect(polygons.length).toBe(2);
    for (const poly of polygons) {
      const pts = poly.getAttribute("points") ?? "";
      expect(pts).not.toContain("NaN");
      expect(pts.trim().length).toBeGreaterThan(10);
    }
    expect(screen.getByText(/-100\s*mEq\/kg/)).toBeInTheDocument();
  });

  it("#57: FormulationCharts places negative max-only DCAD (met) thumb inside the valid green band", () => {
    const { container } = render(
      <ThemeProvider>
        <FormulationCharts
          composition={[{ ingredientId: "corn-af", fraction: 1, costContribution: 5000 }]}
          nutrients={[
            { nutrientId: "cp", value: 15, min: 14, max: 16, status: "met" },
            { nutrientId: "tdn", value: 70, min: 68, max: 74, status: "met" },
            { nutrientId: "dcad", value: -100, max: -50, status: "met" },
          ]}
          allNutrients={MOCK_NUTRIENTS}
          ingredients={[sampleIng]}
          batchTotalCost={500000}
          language="id"
        />
      </ThemeProvider>,
    );

    const dcadSpan = screen.getAllByText("DCAD").find((el) => el.tagName.toLowerCase() === "span");
    expect(dcadSpan).toBeDefined();
    const dcadCard = dcadSpan!.closest("div")?.parentElement;
    expect(dcadCard).toBeTruthy();
    const bandEl = dcadCard!.querySelector<HTMLDivElement>('div[style*="width:"]');
    const thumbEl = dcadCard!.querySelector<HTMLSpanElement>('span[style*="left:"]');
    expect(bandEl).toBeTruthy();
    expect(thumbEl).toBeTruthy();
    const bandLeft = Number.parseFloat(bandEl!.style.left);
    const bandWidth = Number.parseFloat(bandEl!.style.width);
    const thumbLeft = Number.parseFloat(thumbEl!.style.left);
    expect(thumbLeft).toBeGreaterThanOrEqual(bandLeft - 0.1);
    expect(thumbLeft).toBeLessThanOrEqual(bandLeft + bandWidth + 0.1);
    expect(container.querySelectorAll("polygon").length).toBe(2);
  });

  it("#50: ResultsPanel shows 'Bebas' for inactive advance constraints (enabled: undefined / unconstrained)", () => {
    const req: Requirement = {
      id: "req-uncon",
      name: "Uji Unconstrained",
      species: "broiler",
      basis: "as_fed",
      constraints: [
        { nutrientId: "cp", min: 20, enabled: true },
        { nutrientId: "lys", min: 1.2 },
      ],
    };
    const cfg: FormulationConfig = {
      ...DEFAULT_CONFIG,
      enableAdvanceNutrients: true,
      enableDigestibleBasis: false,
      targetInputMode: "range",
    };
    const res: FormulationResult = {
      status: "optimal",
      basis: "as_fed",
      costPerKg: 5000,
      costPerKgAsFed: 5000,
      batchTotalCost: 500000,
      batchSizeKg: 100,
      composition: [
        {
          ingredientId: "corn-af",
          fraction: 1,
          asFedFraction: 1,
          weightKg: 100,
          costContribution: 5000,
        },
      ],
      nutrients: [
        { nutrientId: "cp", value: 20, min: 20, status: "met" },
        { nutrientId: "lys", value: 0.5, status: "unconstrained" },
      ],
      messages: [],
      solvedAt: "2026-12-02T00:00:00.000Z",
    };

    render(
      <ThemeProvider>
        <ResultsPanel
          result={res}
          ingredients={[sampleIng]}
          requirement={req}
          config={cfg}
          language="id"
          onSetBatchSize={vi.fn()}
          onToggleElastic={vi.fn()}
          onSetManualLock={vi.fn()}
          onClearManualLocks={vi.fn()}
        />
      </ThemeProvider>,
    );

    const lysRow = screen.getByText("Lisin").closest("tr");
    expect(lysRow).toBeTruthy();
    const cells = lysRow!.querySelectorAll("td");
    expect(cells[1]?.textContent?.trim()).toBe("Bebas");
  });

  it("#3: usePrototypeStore setActiveBasis roundtrips accurately and invalidates cache after constraint edit", async () => {
    const { result, unmount } = renderHook(() => usePrototypeStore());
    await waitFor(() => expect(result.current.isHydrated).toBe(true));

    const initialCpMin = result.current.activeRequirement.constraints.find(
      (c) => c.nutrientId === "cp",
    )?.min;
    expect(result.current.activeRequirement.basis).toBe("as_fed");
    expect(initialCpMin).toBeDefined();

    act(() => {
      result.current.setActiveBasis("dry_matter");
    });
    expect(result.current.config.activeBasis).toBe("dry_matter");
    expect(result.current.activeRequirement.basis).toBe("dry_matter");
    const dmCpMin = result.current.activeRequirement.constraints.find(
      (c) => c.nutrientId === "cp",
    )?.min;
    expect(dmCpMin).toBeGreaterThan(initialCpMin!);

    act(() => {
      result.current.setActiveBasis("as_fed");
    });
    expect(result.current.activeRequirement.basis).toBe("as_fed");
    expect(
      result.current.activeRequirement.constraints.find((c) => c.nutrientId === "cp")?.min,
    ).toBe(initialCpMin);

    act(() => {
      result.current.setActiveBasis("dry_matter");
    });
    act(() => {
      result.current.updateConstraint("cp", { min: 25 });
    });
    act(() => {
      result.current.setActiveBasis("as_fed");
    });
    const convertedBackCp = result.current.activeRequirement.constraints.find(
      (c) => c.nutrientId === "cp",
    )?.min;
    expect(convertedBackCp).toBeDefined();
    expect(convertedBackCp!).not.toBe(initialCpMin);
    expect(convertedBackCp!).toBeLessThan(25);
    unmount();
  });

  it("Re-Audit #5 & #6: FormulationCharts Radar preserves monotone direction on negative DCAD & Range Bar avoids phantom negative domain for 0 <= max < 1", () => {
    const parsePolygonRadius = (pointsAttr: string, vertexIndex: number): number => {
      const pt = pointsAttr.trim().split(/\s+/)[vertexIndex]!;
      const [x, y] = pt.split(",").map(Number);
      return Math.hypot(x! - 110, y! - 110);
    };

    // High cationic excess (+50 vs [-150, -50]) MUST have larger radar radius than acidic deficit (-200 vs [-150, -50])
    const renderRadar = (dcadVal: number) =>
      render(
        <ThemeProvider>
          <FormulationCharts
            composition={[{ ingredientId: "corn-af", fraction: 1, costContribution: 5000 }]}
            nutrients={[
              { nutrientId: "cp", value: 15, min: 14, max: 16, status: "met" },
              { nutrientId: "tdn", value: 70, min: 68, max: 74, status: "met" },
              {
                nutrientId: "dcad",
                value: dcadVal,
                min: -150,
                max: -50,
                status: dcadVal > -50 ? "above_max" : dcadVal < -150 ? "below_min" : "met",
              },
            ]}
            allNutrients={MOCK_NUTRIENTS}
            ingredients={[sampleIng]}
            batchTotalCost={500000}
            language="id"
          />
        </ThemeProvider>,
      );

    const excessView = renderRadar(50);
    const excessPoly = excessView.container.querySelectorAll("polygon")[1]!.getAttribute("points")!;
    const excessRadius = parsePolygonRadius(excessPoly, 2);
    excessView.unmount();

    const deficitView = renderRadar(-200);
    const deficitPoly = deficitView.container
      .querySelectorAll("polygon")[1]!
      .getAttribute("points")!;
    const deficitRadius = parsePolygonRadius(deficitPoly, 2);
    deficitView.unmount();

    expect(excessRadius).toBeGreaterThan(deficitRadius + 40);

    // Re-Audit #6: max-only positive nutrient 0 <= max < 1 (tannin max 0.5%, value 0.0%) starts at 0% (no phantom negative domain)
    const tanninView = render(
      <ThemeProvider>
        <FormulationCharts
          composition={[{ ingredientId: "corn-af", fraction: 1, costContribution: 5000 }]}
          nutrients={[
            { nutrientId: "cp", value: 15, min: 14, max: 16, status: "met" },
            { nutrientId: "tdn", value: 70, min: 68, max: 74, status: "met" },
            { nutrientId: "tannin", value: 0, max: 0.5, status: "met" },
          ]}
          allNutrients={MOCK_NUTRIENTS}
          ingredients={[sampleIng]}
          batchTotalCost={500000}
          language="id"
        />
      </ThemeProvider>,
    );
    const tanninLabel = screen
      .getAllByText(/Tanin/i)
      .find((el) => el.tagName.toLowerCase() === "span");
    expect(tanninLabel).toBeDefined();
    const tanninCard = tanninLabel!.closest("div")?.parentElement;
    const bandEl = tanninCard!.querySelector<HTMLDivElement>('div[style*="width:"]');
    const thumbEl = tanninCard!.querySelector<HTMLSpanElement>('span[style*="left:"]');
    expect(Number.parseFloat(bandEl!.style.left)).toBeCloseTo(0, 1);
    expect(Number.parseFloat(thumbEl!.style.left)).toBeCloseTo(0, 1);
    tanninView.unmount();
  });
});
