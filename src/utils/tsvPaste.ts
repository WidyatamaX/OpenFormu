import type { Basis, Ingredient } from "../types";
import { convertNutrientValue } from "./basis";
import { parseLocaleDecimal } from "./locale-number";

export type PasteColumnKey = "price" | "dm" | "min" | "max" | (string & {});

export interface TsvGridPasteInput {
  readonly clipboardText: string;
  readonly activeIngredients: readonly Ingredient[];
  readonly allIngredients: readonly Ingredient[];
  readonly orderedCols: readonly PasteColumnKey[];
  readonly startRowIdx: number;
  readonly startColKey: PasteColumnKey;
  /** Basis tampilan aktif grid; bila diberikan, nilai nutrien hasil tempel dikonversi kembali ke basis bahan. */
  readonly activeBasis?: Basis;
}

export interface TsvGridPasteResult {
  readonly isGrid: boolean;
  readonly ingredients: readonly Ingredient[];
  readonly appliedCells: number;
  readonly skippedCells: number;
  readonly warnings: readonly string[];
}

export function applyTsvGridPaste(input: TsvGridPasteInput): TsvGridPasteResult {
  const rawText = input.clipboardText;
  const hasTab = rawText.includes("\t");
  const normalizedLines = rawText.replace(/\r\n|\r/g, "\n").split("\n");
  while (normalizedLines.length > 1 && normalizedLines[normalizedLines.length - 1]?.trim() === "") {
    normalizedLines.pop();
  }

  if (!hasTab && normalizedLines.length <= 1) {
    return {
      isGrid: false,
      ingredients: input.allIngredients,
      appliedCells: 0,
      skippedCells: 0,
      warnings: [],
    };
  }

  const startColIdx = input.orderedCols.indexOf(input.startColKey);
  if (input.startRowIdx < 0 || startColIdx < 0) {
    return {
      isGrid: false,
      ingredients: input.allIngredients,
      appliedCells: 0,
      skippedCells: 0,
      warnings: ["Posisi awal kolom tidak dikenali."],
    };
  }

  const updatedById = new Map<string, Ingredient>();
  const activeCopy = [...input.activeIngredients];
  let appliedCells = 0;
  let skippedCells = 0;
  let overflowCount = 0;

  normalizedLines.forEach((line, rOffset) => {
    const targetRowIdx = input.startRowIdx + rOffset;
    const cols = line.split("\t");

    if (targetRowIdx >= activeCopy.length) {
      overflowCount += cols.length;
      return;
    }

    let rowIng = updatedById.get(activeCopy[targetRowIdx]!.id) ?? activeCopy[targetRowIdx]!;
    let pendingMinSet = false;
    let pendingMinVal: number | undefined;
    let pendingMaxSet = false;
    let pendingMaxVal: number | undefined;
    let pendingBoundCells = 0;

    cols.forEach((rawCell, cOffset) => {
      const targetColIdx = startColIdx + cOffset;
      if (targetColIdx >= input.orderedCols.length) {
        overflowCount += 1;
        return;
      }
      const colKey = input.orderedCols[targetColIdx]!;
      const cell = rawCell.trim();

      if (colKey === "price") {
        const cleaned = cell.replace(/^rp\.?\s*/i, "").trim();
        const parsed = parseLocaleDecimal(cleaned, { treatSingleThousandDot: true });
        if (parsed === null || parsed < 0) {
          skippedCells += 1;
          return;
        }
        const rounded = Math.round(parsed);
        if (rounded === rowIng.pricePerKg) {
          const { priceOverride: _removed, ...rest } = rowIng;
          void _removed;
          rowIng = rest;
        } else {
          rowIng = { ...rowIng, priceOverride: rounded };
        }
        appliedCells += 1;
        return;
      }

      if (colKey === "dm") {
        const parsed = parseLocaleDecimal(cell, { treatSingleThousandDot: false });
        if (parsed === null || parsed <= 0 || parsed > 100) {
          skippedCells += 1;
          return;
        }
        rowIng = { ...rowIng, dryMatter: parsed };
        appliedCells += 1;
        return;
      }

      if (colKey === "min" || colKey === "max") {
        if (cell === "" || cell === "-") {
          if (colKey === "min") {
            pendingMinSet = true;
            pendingMinVal = undefined;
          } else {
            pendingMaxSet = true;
            pendingMaxVal = undefined;
          }
          pendingBoundCells += 1;
          return;
        }
        const parsed = parseLocaleDecimal(cell, { treatSingleThousandDot: false });
        if (parsed === null || parsed < 0 || parsed > 100) {
          skippedCells += 1;
          return;
        }
        if (colKey === "min") {
          pendingMinSet = true;
          pendingMinVal = parsed;
        } else {
          pendingMaxSet = true;
          pendingMaxVal = parsed;
        }
        pendingBoundCells += 1;
        return;
      }

      // Kolom nutrien dinamis
      if (cell === "" || /^(n\/a|na|null|-)$/i.test(cell)) {
        rowIng = {
          ...rowIng,
          nutrients: { ...rowIng.nutrients, [colKey]: null },
        };
        appliedCells += 1;
        return;
      }

      const parsed = parseLocaleDecimal(cell, { treatSingleThousandDot: false });
      const allowNegative = colKey === "dcad" || colKey === "deb";
      if (parsed === null || (!allowNegative && parsed < 0)) {
        skippedCells += 1;
        return;
      }
      const storedValue =
        input.activeBasis !== undefined && input.activeBasis !== rowIng.basis
          ? (convertNutrientValue(parsed, input.activeBasis, rowIng.basis, rowIng.dryMatter) ??
            parsed)
          : parsed;
      rowIng = {
        ...rowIng,
        nutrients: { ...rowIng.nutrients, [colKey]: storedValue },
      };
      appliedCells += 1;
    });

    if (pendingBoundCells > 0) {
      const finalMin = pendingMinSet ? pendingMinVal : rowIng.inclusion?.min;
      const finalMax = pendingMaxSet ? pendingMaxVal : rowIng.inclusion?.max;
      if (finalMin !== undefined && finalMax !== undefined && finalMin > finalMax) {
        skippedCells += pendingBoundCells;
      } else {
        rowIng = {
          ...rowIng,
          inclusion: {
            ...(finalMin !== undefined ? { min: finalMin } : {}),
            ...(finalMax !== undefined ? { max: finalMax } : {}),
          },
        };
        appliedCells += pendingBoundCells;
      }
    }

    updatedById.set(rowIng.id, rowIng);
  });

  const nextAll = input.allIngredients.map((item) => updatedById.get(item.id) ?? item);
  const warnings: string[] = [];
  if (skippedCells > 0) {
    warnings.push(`${skippedCells} sel dilewati karena format angka atau rentang tidak valid.`);
  }
  if (overflowCount > 0) {
    warnings.push(`${overflowCount} sel berada di luar batas tabel aktif dan diabaikan.`);
  }

  return {
    isGrid: true,
    ingredients: nextAll,
    appliedCells,
    skippedCells,
    warnings,
  };
}
