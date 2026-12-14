# Data Schema

Canonical TypeScript definitions live in [`src/types/index.ts`](../src/types/index.ts). Any change to the data structures should stay in sync with that file.

## Base types

- `Basis`: `"as_fed" | "dry_matter"`
- `NutrientUnit`: `"%" | "kcal/kg" | "MJ/kg" | "mg/kg" | "IU/kg" | "mEq/kg"`
- `NutrientTier`: `"basic" | "amino_acid" | "fiber_carb" | "mineral_electrolyte" | "anf_physical"`
- `IngredientCategory`: `"energy" | "protein" | "mineral" | "premix" | "forage" | "additive" | "enzyme"`
- `FeedClassCode`: `1 | 2 | 3 | 4 | 5 | 6 | 7 | 8` (8 IFN / NRC / Hartadi 1980 Table 7 feed classes: `1` Dry Forages & Roughages, `2` Pasture & Green Forages, `3` Silages, `4` Energy Feeds, `5` Protein Supplements, `6` Mineral Supplements, `7` Vitamin Supplements, `8` Additives)
- `ConstraintTier`: `"P1" | "P2" | "P3" | "P4" | "P5"` (default `"P3"`; backwards-compatible with `LegacyConstraintTier`: `"tier0" | "tier1" | "tier2" | "tier3"`)
- `OptimizationMode`: `1 | 2 | 3 | 4 | 5` (`1` Least-Cost, `2` Cost-Focused, `3` Balanced, `4` Precision, `5` High Precision / Chebyshev)
- `TargetInputMode`: `"range" | "single"`
- `RubberBandStrength`: `"off" | "gentle" | "balanced"` (default `"balanced"`)
- `FormulationStatus`: `"optimal" | "near_feasible" | "infeasible" | "error"`
- `NutrientStatus`: `"met" | "below_min" | "above_max" | "unconstrained"`
- `AppLanguage`: `"id" | "en" | "es" | "fr" | "de" | "zh-CN" | "ja" | "ko"`
- `UiMode`: `"biasa" | "enhanced" | "profesional"` (default `"enhanced"`; legacy `"anti-slop"` migrates to `"profesional"`)
- `ThemePaletteId`: `"template-04" | "original-default" | "template-01" | "terrakota-lempung" | "kobalt-pesisir" | "bordeaux-arsip"`
- `ThemeModeSetting`: `"light" | "dark" | "system"`
- `TableViewTier`: `"basic" | "standard" | "advanced"`

## `Nutrient`

```json
{
  "id": "cp",
  "name": "Protein Kasar",
  "nameEn": "Crude Protein",
  "unit": "%",
  "tier": "basic"
}
```

| Field                 | Type            | Description                                                               |
| --------------------- | --------------- | ------------------------------------------------------------------------- |
| `id`                  | `string`        | Unique key (`cp`, `me_poultry`, `ca`, `sid_lys`, `avp`, `custom_*`, etc.) |
| `name` / `nameEn`     | `string`        | Indonesian name and optional English display name                         |
| `unit`                | `NutrientUnit`  | Measurement unit                                                          |
| `tier`                | `NutrientTier?` | Grouping between basic and advanced nutrients                             |
| `isDigestibleVariant` | `boolean?`      | Marks digestible fractions (`SID` amino acids or `AvP`)                   |
| `isCustom`            | `boolean?`      | Marks a user-defined custom nutrient                                      |
| `defaultBasis`        | `Basis?`        | Default basis for custom nutrients (`as_fed` or `dry_matter`)             |

## `Ingredient`

```json
{
  "id": "corn-ground",
  "name": "Jagung Giling Kuning",
  "nameEn": "Ground Yellow Corn",
  "category": "energy",
  "pricePerKg": 5500,
  "dryMatter": 89,
  "basis": "as_fed",
  "isActive": true,
  "inclusion": { "min": 0, "max": 70 },
  "nutrients": { "cp": 8.5, "me_poultry": 3350, "trp": 0.07 },
  "source": "Indonesian Feed Table / NRC (1994)"
}
```

| Field               | Type                             | Description                                                                        |
| ------------------- | -------------------------------- | ---------------------------------------------------------------------------------- |
| `id`                | `string`                         | Unique ingredient identifier                                                       |
| `name` / `nameEn`   | `string`                         | Indonesian and English ingredient names                                            |
| `category`          | `IngredientCategory`             | Primary nutritional category                                                       |
| `feedClass`         | `FeedClassCode?`                 | IFN feed class `1`-`8` (inferred automatically when omitted)                       |
| `pricePerKg`        | `number`                         | Reference price per kg As-Fed (IDR)                                                |
| `priceOverride`     | `number?`                        | Session-level user price override (takes precedence over `pricePerKg`)             |
| `dryMatter`         | `number`                         | Dry Matter percentage in `(0, 100]`                                                |
| `basis`             | `Basis`                          | Basis used for values inside `nutrients`                                           |
| `isActive`          | `boolean?`                       | Whether the ingredient is enabled in the formulation workbench                     |
| `nutrients`         | `Record<string, number \| null>` | Nutrient map; `null` means missing data (N/A), while `0` means a true zero value   |
| `stdDev`            | `Record<string, number>?`        | Lab standard deviations ($\sigma$) used by stochastic SLP formulation              |
| `inclusion`         | `Bounds?`                        | Inclusion percentage limits `{ min?, max? }` in `[0, 100]`                         |
| `zeroInclusionRule` | `ZeroInclusionRule?`             | Anti-Zero rule `{ enforceNonZero, minIfSelected? }`                                |
| `groupId`           | `string?`                        | Optional ingredient group key                                                      |
| `phytateP`          | `number?`                        | Phytate phosphorus content used to bound phytase enzyme release                    |
| `isCustom`          | `boolean?`                       | Marks user-created ingredients; preserved on Update Database and deletable by user |
| `source`            | `string`                         | Literature citation or lab assay reference (required)                              |

## `Requirement`

Stores a livestock nutrient requirement profile:

- `id`, `name`, `nameEn?`, `species`, `phase?`, `basis`, `source?`
- `constraints`: array of `NutrientConstraint` (`nutrientId`, `min?`, `max?`, `isAdvance?`, `enabled?`, `idealTarget?`, `tier?`, `requirementStdDev?`, `targetProbability?`, `useCantelli?`, `sourceType?`, `sourceCitation?`)
- `ratios?`: array of `RatioConstraint` (`id?`, `label?`, `numerator`, `denominator`, `min?`, `max?`, `tier?`)
- `ingredientGroups?`: array of `IngredientGroupConstraint` (`id`, `name`, `ingredientIds`, `min?`, `max?`, `tier?`)
- `dynamicCalculation?`: calculation trace for dynamic Beef/Dairy cattle presets (`standardName`, `method`, `inputsSummaryId`, `inputsSummaryEn`, `dmiKg`, `fcm4PctKg?`, `steps`)

## `FormulationConfig`

Stores active settings for a formulation session:

- `optimizationMode`: `1 | 2 | 3 | 4 | 5`
- `activeBasis`: `"as_fed" | "dry_matter"`
- `batchSizeKg`: total batch weight (default `100` kg)
- `targetInputMode?`: `"range" | "single"`
- `enableAdvanceNutrients`, `showNdf?`, `showBetn?`, `enableDigestibleBasis`, `enableElasticFallback`
- `globalZeroInclusion`: global Anti-Zero inclusion rule
- `manualLocks?`: `Record<string, number>` for What-If fixed inclusion locks
- `customNutrients?`: array of user-defined `Nutrient` entries (max 50, checked by `validateCustomNutrient`)
- `fractionalObjective?`: `{ mode: "cost_per_nutrient", nutrientId, denominatorEpsilon? }`
- `enableStochasticSlp?`, `stochasticMaxIter?`, `stochasticDamping?`, `stochasticTolerance?`
- `enzymes?`: array of `EnzymeConfig` (`id`, `type`, `basis?`, `matrix`, `thermalRetention?`, `inclusionFraction?`, `substrateNutrientId?`) plus `enzymeSubAdditiveCap?`
- `rubberBandStrength?` (`"off" | "gentle" | "balanced"`) and `rubberBandOverrides?`

## `FormulationResult`

Output returned by the HiGHS WASM LP engine (`solveFormulation`):

- `status`: `"optimal" | "near_feasible" | "infeasible" | "error"`
- `basis`: active basis used during the solve
- `costPerKg`: cost per kg on the active model basis (`null` if infeasible)
- `costPerKgAsFed?`: physical As-Fed cost per kg so `batchTotalCost = costPerKgAsFed * batchSizeKg` stays accurate when formulating on a Dry Matter basis
- `batchTotalCost?`, `batchSizeKg?`
- `composition`: array of `CompositionItem` (`ingredientId`, `fraction`, `asFedFraction?`, `weightKg?`, `costContribution?`, `priceRange?`)
- `nutrients`: array of `NutrientResult` (`nutrientId`, `value`, `min?`, `max?`, `target?`, `status`, `deviation?`, `shadowPrice?`, `shadowPriceDown?`, `shadowPriceUp?`, `isDegenerate?`, `rhsRange?`, `stochasticMargin?`)
- `opportunityCosts?`, `boundDuals?`, `conflicts?`, `iis?`
- `relaxationPenalty?`, `rubberBandPenalty?`, `pureCostPerKg?`, `fractionalCost?`, `stochasticIterations?`
- `rumenEvaluation?`: `forageFractionPct`, `ndfPct`, `peuNdf240Pct`, `estimatedDmiPctBw`, `kpForagePctPerH`, `kpConcPctPerH`, `microbialProteinGPerKgDm`, `predictedMethaneGPerKgDm`, `acidosisRisk`
- `messages`: user-facing summary notes
- `solvedAt`: ISO 8601 timestamp

## `Recipe` and `UserPreferences`

- `Recipe` is used for local storage and `.feed.json` import/export (`schemaVersion: 1`, `id`, `name`, `notes?`, `ingredients`, `requirement`, `config?`, `result`, `createdAt`, `updatedAt`).
- `UserPreferences` stores `language` (8 languages), `theme` (`light`/`dark`), `themePalette?` (6 palettes), `themeModeSetting?`, `uiMode?` (`biasa`/`enhanced`/`profesional`), `uiEnhancer?` (backwards compatibility), `renderingEngine?` (`ultra`/`balanced`/`crisp`), `motionEngine?` (`gpu_flip`/`css_native`), `glassBlurPx?`, `glowIntensityPct?`, `defaultBasis`, `defaultBatchKg`, `zeroInclusionDefaultPct`, `simpleMode?`, `decimalPlaces?` (`0 | 1 | 2`), and `tableViewTier?`.

## Local storage and validation

The IndexedDB database `"openformu-db"` (`src/storage/db.ts`) holds 5 object stores: `ingredients`, `requirements`, `recipes`, `active_session` (`id: "current"`), and `preferences` (`id: "user"`). On reload, `active_session` also restores `sessionIngredientOverrides`, `sessionExtraIngredients`, and basis conversion anchors so workbench tweaks do not mutate the permanent Feed Database.

All user inputs pass through `src/utils/validators.ts` before entering state or the solver. Validators check that `dryMatter` is within `(0, 100]`, prices are non-negative, numeric values are finite, control characters are stripped, and legacy `localStorage` palette/mode keys migrate cleanly (`template-03 -> terrakota-lempung`, `template-05 -> original-default`, `anti-slop -> profesional`).
