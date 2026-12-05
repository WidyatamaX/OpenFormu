import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NutrientTargetsPanel } from "../../src/components/formulation/NutrientTargetsPanel";
import {
  DEFAULT_CONFIG,
  MOCK_INGREDIENTS,
  MOCK_NUTRIENTS,
  MOCK_REQUIREMENTS,
  evaluateMockFormulation,
} from "../../src/data/mock-state";
import type {
  ConstraintTier,
  NutrientConstraint,
  Requirement,
  TableViewTier,
} from "../../src/types";

describe("R2 & R3 UI — 0,00 Default per Tier & 5-Scale Prioritas Batas (P1-P5)", () => {
  function Harness(props: {
    readonly initialTier: TableViewTier;
    readonly language?: "id" | "en";
    readonly onUpdateSpy?: ((nutrientId: string, patch: unknown) => void) | undefined;
  }) {
    const [req, setReq] = useState<Requirement>(() => MOCK_REQUIREMENTS[0]!);
    const evalRes = evaluateMockFormulation(MOCK_INGREDIENTS, req, DEFAULT_CONFIG);
    return (
      <div>
        <button
          type="button"
          onClick={() =>
            setReq((prev) => ({
              ...prev,
              constraints: prev.constraints.map((c) =>
                c.nutrientId === "cp" ? { ...c, min: (c.min ?? 21) + 0.5 } : c,
              ),
            }))
          }
        >
          Bump CP Target
        </button>
        <NutrientTargetsPanel
          requirement={req}
          allNutrients={MOCK_NUTRIENTS}
          allIngredients={MOCK_INGREDIENTS}
          config={DEFAULT_CONFIG}
          result={evalRes}
          activeBasis="as_fed"
          targetInputMode="range"
          enableAdvance={props.initialTier === "advanced"}
          tableViewTier={props.initialTier}
          decimalPlaces={0}
          simpleMode
          enableDigestible={false}
          onToggleDigestible={vi.fn()}
          nutrientResults={evalRes.nutrients}
          conflicts={[]}
          language={props.language ?? "id"}
          onUpdateConstraint={(nutrientId, patch) => {
            props.onUpdateSpy?.(nutrientId, patch);
            setReq((prev) => ({
              ...prev,
              constraints: prev.constraints.map((c): NutrientConstraint => {
                if (c.nutrientId !== nutrientId) return c;
                const { min: prevMin, max: prevMax, ...rest } = c;
                const nextMin = patch.min === undefined ? prevMin : (patch.min ?? undefined);
                const nextMax = patch.max === undefined ? prevMax : (patch.max ?? undefined);
                return {
                  ...rest,
                  ...(nextMin !== undefined ? { min: nextMin } : {}),
                  ...(nextMax !== undefined ? { max: nextMax } : {}),
                  ...(patch.tier !== undefined ? { tier: patch.tier } : {}),
                  ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
                };
              }),
            }));
          }}
        />
      </div>
    );
  }

  it("R2: tombol 0,00 aktif default di mode standard & advanced, nonaktif di basic, dan pilihan manual tetap bertahan saat target berubah", async () => {
    const user = userEvent.setup();

    const basicView = render(<Harness initialTier="basic" />);
    const basicToggle = screen.getByRole("button", { name: /Tampilkan detail 2 angka/i });
    expect(basicToggle).toHaveAttribute("aria-pressed", "false");
    await user.click(basicToggle);
    expect(basicToggle).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Bump CP Target" }));
    expect(basicToggle).toHaveAttribute("aria-pressed", "true");
    basicView.unmount();

    const standardView = render(<Harness initialTier="standard" />);
    const standardToggle = screen.getByRole("button", { name: /Tampilkan detail 2 angka/i });
    expect(standardToggle).toHaveAttribute("aria-pressed", "true");
    await user.click(standardToggle);
    expect(standardToggle).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "Bump CP Target" }));
    expect(standardToggle).toHaveAttribute("aria-pressed", "false");
    standardView.unmount();

    const advancedView = render(<Harness initialTier="advanced" />);
    const advancedToggle = screen.getByRole("button", { name: /Tampilkan detail 2 angka/i });
    expect(advancedToggle).toHaveAttribute("aria-pressed", "true");
    advancedView.unmount();
  });

  it("R3 UI: Prioritas Batas 5 skala (P1-P5) disembunyikan di basic, tampil di standard & advanced, dan memilih langsung tanpa cycling (ID & EN)", async () => {
    const user = userEvent.setup();
    const onUpdateSpy = vi.fn();

    // Basic tier: Prioritas Batas radiogroup must be hidden
    const basicView = render(<Harness initialTier="basic" onUpdateSpy={onUpdateSpy} />);
    await user.click(screen.getByRole("button", { name: /Atur batas Min dan Max Protein Kasar/i }));
    expect(screen.queryByRole("radiogroup", { name: /Prioritas Batas/i })).not.toBeInTheDocument();
    basicView.unmount();

    // Standard tier (ID): 5-button quick selector jumps straight to P1 or P5
    const stdView = render(
      <Harness initialTier="standard" language="id" onUpdateSpy={onUpdateSpy} />,
    );
    await user.click(screen.getByRole("button", { name: /Atur batas Min dan Max Protein Kasar/i }));

    const radioGroupId = screen.getByRole("radiogroup", {
      name: /Prioritas Batas Protein Kasar/i,
    });
    const radiosId = within(radioGroupId).getAllByRole("radio");
    expect(radiosId.map((r) => r.textContent?.trim())).toEqual(["P1", "P2", "P3", "P4", "P5"]);
    expect(within(radioGroupId).getByRole("radio", { name: /P3 · Standar/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    await user.click(within(radioGroupId).getByRole("radio", { name: /P1 · Mutlak/i }));
    expect(onUpdateSpy).toHaveBeenLastCalledWith("cp", { tier: "P1" satisfies ConstraintTier });
    expect(within(radioGroupId).getByRole("radio", { name: /P1 · Mutlak/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    await user.click(within(radioGroupId).getByRole("radio", { name: /P5 · Minimal/i }));
    expect(onUpdateSpy).toHaveBeenLastCalledWith("cp", { tier: "P5" satisfies ConstraintTier });
    expect(within(radioGroupId).getByRole("radio", { name: /P5 · Minimal/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    stdView.unmount();

    // Advanced tier (EN): clean bilingual labels
    render(<Harness initialTier="advanced" language="en" onUpdateSpy={onUpdateSpy} />);
    await user.click(
      screen.getByRole("button", { name: /Edit Min and Max bounds for Crude Protein/i }),
    );
    const radioGroupEn = screen.getByRole("radiogroup", {
      name: /Bound Priority Crude Protein/i,
    });
    expect(
      within(radioGroupEn).getByRole("radio", { name: /P1 · Mandatory/i }),
    ).toBeInTheDocument();
    expect(within(radioGroupEn).getByRole("radio", { name: /P2 · High/i })).toBeInTheDocument();
    expect(within(radioGroupEn).getByRole("radio", { name: /P3 · Standard/i })).toBeInTheDocument();
    expect(within(radioGroupEn).getByRole("radio", { name: /P4 · Flexible/i })).toBeInTheDocument();
    expect(within(radioGroupEn).getByRole("radio", { name: /P5 · Minimal/i })).toBeInTheDocument();
  });
});
