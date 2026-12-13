import type { Highs, HighsSolution } from "highs";

export type { Highs, HighsSolution };

export interface LpSolveRanging {
  readonly colCostUp: readonly number[];
  readonly colCostDown: readonly number[];
  readonly rowBoundUp: readonly number[];
  readonly rowBoundDown: readonly number[];
}

export interface LpSolveOutput {
  readonly solution: HighsSolution;
  readonly ranging?: LpSolveRanging;
}

export interface LpSolveRunOptions {
  /** Hitung sensitivity ranging (`highs.withModel` pass ke-2); default `true`. Set `false` untuk probe internal (advisor, IIS, perturbasi ±δ). */
  readonly includeRanging?: boolean;
}

export type LpRunner = (lpString: string, options?: LpSolveRunOptions) => Promise<LpSolveOutput>;

/**
 * Mengeksekusi LP lewat simplex HiGHS (`presolve: "off"`) agar status dual & basis akurat,
 * lalu mengekstrak cost sensitivity ranging bila `includeRanging !== false` dan solusi `Optimal`.
 */
export function executeHighsInstance(
  highs: Highs,
  lpString: string,
  options?: LpSolveRunOptions,
): LpSolveOutput {
  const solution = highs.solve(lpString, {
    solver: "simplex",
    presolve: "off",
  });

  if (solution.Status !== "Optimal" || options?.includeRanging === false) {
    return { solution };
  }

  try {
    const ranging = highs.withModel({ format: "lp", data: lpString }, (model) => {
      model.options.set("solver", "simplex");
      model.options.set("presolve", "off");
      const runStatus = model.run();
      if (runStatus.modelStatus !== 7) {
        return undefined;
      }
      const rawRanging = model.getRanging();
      return {
        colCostUp: Array.from(rawRanging.colCostUp.value),
        colCostDown: Array.from(rawRanging.colCostDown.value),
        rowBoundUp: Array.from(rawRanging.rowBoundUp.value),
        rowBoundDown: Array.from(rawRanging.rowBoundDown.value),
      };
    });
    return ranging ? { solution, ranging } : { solution };
  } catch {
    return { solution };
  }
}
