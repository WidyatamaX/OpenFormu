import {
  FEED_CLASSES,
  getFeedClassLabel,
  resolveFeedClass,
  type FeedClassDefinition,
} from "../../data/feed-classes";
import { isCustomIngredient } from "../../storage/catalogSync";
import type { AppLanguage, FeedClassCode, Ingredient } from "../../types";

export interface IndexedIngredientEntry {
  readonly ing: Ingredient;
  readonly code: FeedClassCode;
  readonly isCustom: boolean;
  readonly haystack: string;
}

export interface FeedClassGroup {
  readonly meta: FeedClassDefinition;
  readonly items: readonly Ingredient[];
}

export interface CachedIngredientIndex {
  readonly entries: readonly IndexedIngredientEntry[];
  readonly customCount: number;
  readonly classCounts: ReadonlyMap<FeedClassCode, number>;
  readonly allGroups: readonly FeedClassGroup[];
  readonly customGroups: readonly FeedClassGroup[];
  readonly byClassGroups: ReadonlyMap<FeedClassCode, readonly FeedClassGroup[]>;
}

const feedClassCache = new WeakMap<Ingredient, FeedClassCode>();
const indexCache = new WeakMap<readonly Ingredient[], Map<AppLanguage, CachedIngredientIndex>>();

/**
 * WeakMap-cached feed class resolver (O(1) on repeat renders/scrolls, zero regex churn).
 */
export function getFeedClassCached(ingredient: Ingredient): FeedClassCode {
  const cached = feedClassCache.get(ingredient);
  if (cached !== undefined) return cached;
  const resolved = resolveFeedClass(ingredient);
  feedClassCache.set(ingredient, resolved);
  return resolved;
}

/**
 * Returns a WeakMap-cached pre-indexed structure keyed by `(ingredients, language)`.
 * Re-opening Database or toggling unrelated UI controls performs ZERO O(N) re-indexing,
 * regex classification, or grouping work on the main thread.
 */
export function getCachedIngredientIndex(
  ingredients: readonly Ingredient[],
  language: AppLanguage,
): CachedIngredientIndex {
  let langMap = indexCache.get(ingredients);
  if (!langMap) {
    langMap = new Map<AppLanguage, CachedIngredientIndex>();
    indexCache.set(ingredients, langMap);
  }
  const existing = langMap.get(language);
  if (existing) return existing;

  const classLabelByCode = new Map<FeedClassCode, string>();
  const classBuckets = new Map<FeedClassCode, Ingredient[]>();
  const customBuckets = new Map<FeedClassCode, Ingredient[]>();
  const classCounts = new Map<FeedClassCode, number>();

  for (const fc of FEED_CLASSES) {
    classLabelByCode.set(fc.code, getFeedClassLabel(language, fc.code));
    classBuckets.set(fc.code, []);
    customBuckets.set(fc.code, []);
    classCounts.set(fc.code, 0);
  }

  const entries: IndexedIngredientEntry[] = [];
  let customCount = 0;

  for (let i = 0; i < ingredients.length; i++) {
    const ing = ingredients[i]!;
    const code = getFeedClassCached(ing);
    const isCustom = isCustomIngredient(ing);
    if (isCustom) {
      customCount += 1;
      customBuckets.get(code)?.push(ing);
    }
    classBuckets.get(code)?.push(ing);
    classCounts.set(code, (classCounts.get(code) ?? 0) + 1);
    const classLabel = classLabelByCode.get(code) ?? "";
    entries.push({
      ing,
      code,
      isCustom,
      haystack: `${ing.name} ${ing.source} ${ing.nameEn ?? ""} ${classLabel}`.toLowerCase(),
    });
  }

  const allGroups: FeedClassGroup[] = [];
  const customGroups: FeedClassGroup[] = [];
  const byClassGroups = new Map<FeedClassCode, readonly FeedClassGroup[]>();

  for (const fc of FEED_CLASSES) {
    const items = classBuckets.get(fc.code) ?? [];
    const customItems = customBuckets.get(fc.code) ?? [];
    const group: FeedClassGroup = { meta: fc, items };
    byClassGroups.set(fc.code, [group]);
    if (items.length > 0) {
      allGroups.push(group);
    }
    if (customItems.length > 0) {
      customGroups.push({ meta: fc, items: customItems });
    }
  }

  const built: CachedIngredientIndex = {
    entries,
    customCount,
    classCounts,
    allGroups,
    customGroups,
    byClassGroups,
  };
  langMap.set(language, built);
  return built;
}

/**
 * Filters and groups ingredients using the pre-indexed cache.
 * Fast-paths empty queries in O(1) with zero array allocations.
 */
export function filterAndGroupIngredients(
  index: CachedIngredientIndex,
  deferredQuery: string,
  classFilter: "all" | "custom" | FeedClassCode,
): readonly FeedClassGroup[] {
  const q = deferredQuery.trim().toLowerCase();
  if (!q) {
    if (classFilter === "all") return index.allGroups;
    if (classFilter === "custom") return index.customGroups;
    return index.byClassGroups.get(classFilter) ?? [];
  }

  const buckets = new Map<FeedClassCode, Ingredient[]>();
  for (const fc of FEED_CLASSES) {
    buckets.set(fc.code, []);
  }

  for (let i = 0; i < index.entries.length; i++) {
    const entry = index.entries[i]!;
    if (classFilter === "custom" && !entry.isCustom) continue;
    if (typeof classFilter === "number" && entry.code !== classFilter) continue;
    if (!entry.haystack.includes(q)) continue;
    buckets.get(entry.code)?.push(entry.ing);
  }

  const groups: FeedClassGroup[] = [];
  for (const fc of FEED_CLASSES) {
    const items = buckets.get(fc.code) ?? [];
    if (classFilter === "all" || classFilter === "custom") {
      if (items.length > 0) {
        groups.push({ meta: fc, items });
      }
    } else if (fc.code === classFilter) {
      groups.push({ meta: fc, items });
    }
  }
  return groups;
}
