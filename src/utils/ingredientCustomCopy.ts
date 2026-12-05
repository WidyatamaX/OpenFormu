import type { Ingredient } from "../types";

export const BASIC_NUTRIENT_IDS = [
  "cp",
  "me_poultry",
  "tdn",
  "ee",
  "cf",
  "ca",
  "p",
] as const;

export type BasicNutrientId = (typeof BASIC_NUTRIENT_IDS)[number];

function collectNormalizedIngredientNames(
  existingIngredients: readonly Pick<Ingredient, "name" | "nameEn">[],
): Set<string> {
  const names = new Set<string>();
  for (const ing of existingIngredients) {
    const n = ing.name.trim().toLowerCase();
    if (n) names.add(n);
    const nEn = ing.nameEn?.trim().toLowerCase();
    if (nEn) names.add(nEn);
  }
  return names;
}

export function generateCustomUserCopyName(
  originalName: string,
  existingIngredients: readonly Pick<Ingredient, "name" | "nameEn">[],
): string {
  const baseName = originalName.trim();
  const existingNames = collectNormalizedIngredientNames(existingIngredients);
  let n = 1;
  while (existingNames.has(`${baseName} (Custom User ${n})`.toLowerCase())) {
    n += 1;
  }
  return `${baseName} (Custom User ${n})`;
}

export function generateCustomUserCopyNames(
  originalName: string,
  originalNameEn: string | undefined,
  existingIngredients: readonly Pick<Ingredient, "name" | "nameEn">[],
): { readonly name: string; readonly nameEn?: string } {
  const baseName = originalName.trim();
  const baseNameEn = originalNameEn?.trim();
  const existingNames = collectNormalizedIngredientNames(existingIngredients);
  let n = 1;
  while (
    existingNames.has(`${baseName} (Custom User ${n})`.toLowerCase()) ||
    (baseNameEn ? existingNames.has(`${baseNameEn} (Custom User ${n})`.toLowerCase()) : false)
  ) {
    n += 1;
  }
  return {
    name: `${baseName} (Custom User ${n})`,
    ...(baseNameEn ? { nameEn: `${baseNameEn} (Custom User ${n})` } : {}),
  };
}
