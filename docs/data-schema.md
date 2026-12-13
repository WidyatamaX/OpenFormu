# Skema Data

Definisi tipe kanonik berada di [`src/types/index.ts`](../src/types/index.ts). Setiap perubahan struktur data harus selalu diselaraskan dengan berkas tersebut.

## Tipe Dasar

- `Basis`: `"as_fed" | "dry_matter"`
- `NutrientUnit`: `"%" | "kcal/kg" | "MJ/kg" | "mg/kg" | "IU/kg" | "mEq/kg"`
- `NutrientTier`: `"basic" | "amino_acid" | "fiber_carb" | "mineral_electrolyte" | "anf_physical"`
- `IngredientCategory`: `"energy" | "protein" | "mineral" | "premix" | "forage" | "additive" | "enzyme"`
- `FeedClassCode`: `1 | 2 | 3 | 4 | 5 | 6 | 7 | 8` (8 kelas bahan pakan IFN / NRC / Hartadi 1980 Tabel 7: `1` Hijauan Kering, `2` Hijauan Segar, `3` Silase, `4` Sumber Energi, `5` Sumber Protein, `6` Sumber Mineral, `7` Sumber Vitamin, `8` Aditif)
- `ConstraintTier`: `"P1" | "P2" | "P3" | "P4" | "P5"` (default `"P3"`; kompatibel mundur dengan `LegacyConstraintTier`: `"tier0" | "tier1" | "tier2" | "tier3"`)
- `OptimizationMode`: `1 | 2 | 3 | 4 | 5` (`1` Hemat, `2` Agak Hemat, `3` Seimbang, `4` Presisi, `5` Presisi Tinggi)
- `TargetInputMode`: `"range" | "single"`
- `RubberBandStrength`: `"off" | "gentle" | "balanced"` (default `"balanced"`)
- `FormulationStatus`: `"optimal" | "near_feasible" | "infeasible" | "error"`
- `NutrientStatus`: `"met" | "below_min" | "above_max" | "unconstrained"`
- `AppLanguage`: `"id" | "en" | "es" | "fr" | "de" | "zh-CN" | "ja" | "ko"`
- `UiMode`: `"biasa" | "enhanced" | "profesional"` (default `"enhanced"`; nilai lama `"anti-slop"` dimigrasikan ke `"profesional"`)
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

| Field                 | Tipe            | Keterangan                                                               |
| --------------------- | --------------- | ------------------------------------------------------------------------ |
| `id`                  | `string`        | kode unik (`cp`, `me_poultry`, `ca`, `sid_lys`, `avp`, `custom_*`, dll.) |
| `name` / `nameEn`     | `string`        | nama bahasa Indonesia dan opsional bahasa Inggris                        |
| `unit`                | `NutrientUnit`  | satuan nutrien                                                           |
| `tier`                | `NutrientTier?` | pengelompokan nutrien dasar vs lanjutan                                  |
| `isDigestibleVariant` | `boolean?`      | penanda fraksi tercerna (`SID` asam amino atau `AvP`)                    |
| `isCustom`            | `boolean?`      | penanda nutrien kustom buatan pengguna                                   |
| `defaultBasis`        | `Basis?`        | basis bawaan nutrien kustom (`as_fed` atau `dry_matter`)                 |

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
  "source": "Tabel Pakan Indonesia / NRC (1994)"
}
```

| Field               | Tipe                             | Keterangan                                                                           |
| ------------------- | -------------------------------- | ------------------------------------------------------------------------------------ |
| `id`                | `string`                         | identifier unik bahan                                                                |
| `name` / `nameEn`   | `string`                         | nama bahan bahasa Indonesia dan Inggris                                              |
| `category`          | `IngredientCategory`             | kategori nutrisi utama                                                               |
| `feedClass`         | `FeedClassCode?`                 | kode kelas pakan `1`-`8` (diinferensi otomatis bila kosong)                          |
| `pricePerKg`        | `number`                         | harga acuan per kg As-Fed (IDR)                                                      |
| `priceOverride`     | `number?`                        | harga sementara sesi pengguna (menimpa `pricePerKg`)                                 |
| `dryMatter`         | `number`                         | kadar Bahan Kering dalam persen `(0, 100]`                                           |
| `basis`             | `Basis`                          | basis pengukuran nilai `nutrients`                                                   |
| `isActive`          | `boolean?`                       | status bahan ikut dihitung di workbench                                              |
| `nutrients`         | `Record<string, number \| null>` | nilai nutrien; `null` berarti data tidak tersedia (N/A), `0` berarti benar-benar nol |
| `stdDev`            | `Record<string, number>?`        | standar deviasi lab ($\sigma$) untuk formulasi stokastik                             |
| `inclusion`         | `Bounds?`                        | batas inklusi `{ min?, max? }` dalam persen (`0`-`100`)                              |
| `zeroInclusionRule` | `ZeroInclusionRule?`             | aturan Anti-Nol `{ enforceNonZero, minIfSelected? }`                                 |
| `groupId`           | `string?`                        | kode grup bahan opsional                                                             |
| `phytateP`          | `number?`                        | kadar fosfor fitat untuk batasan pelepasan enzim fitase                              |
| `isCustom`          | `boolean?`                       | penanda bahan buatan pengguna; dilindungi saat Update Database dan boleh dihapus     |
| `source`            | `string`                         | sumber pustaka atau hasil uji lab (wajib diisi)                                      |

## `Requirement`

Menyimpan profil standar kebutuhan nutrien ternak:

- `id`, `name`, `nameEn?`, `species`, `phase?`, `basis`, `source?`
- `constraints`: array `NutrientConstraint` (`nutrientId`, `min?`, `max?`, `isAdvance?`, `enabled?`, `idealTarget?`, `tier?`, `requirementStdDev?`, `targetProbability?`, `useCantelli?`, `sourceType?`, `sourceCitation?`)
- `ratios?`: array `RatioConstraint` (`id?`, `label?`, `numerator`, `denominator`, `min?`, `max?`, `tier?`)
- `ingredientGroups?`: array `IngredientGroupConstraint` (`id`, `name`, `ingredientIds`, `min?`, `max?`, `tier?`)
- `dynamicCalculation?`: rincian langkah hitung untuk profil Sapi Potong/Perah dinamis (`standardName`, `method`, `inputsSummaryId`, `inputsSummaryEn`, `dmiKg`, `fcm4PctKg?`, `steps`)

## `FormulationConfig`

Menyimpan pengaturan aktif pada sesi formulasi:

- `optimizationMode`: `1 | 2 | 3 | 4 | 5`
- `activeBasis`: `"as_fed" | "dry_matter"`
- `batchSizeKg`: berat total adukan (default `100` kg)
- `targetInputMode?`: `"range" | "single"`
- `enableAdvanceNutrients`, `showNdf?`, `showBetn?`, `enableDigestibleBasis`, `enableElasticFallback`
- `globalZeroInclusion`: aturan Anti-Nol global
- `manualLocks?`: `Record<string, number>` untuk kunci persentase What-If
- `customNutrients?`: array `Nutrient` buatan pengguna (maksimal 50, divalidasi oleh `validateCustomNutrient`)
- `fractionalObjective?`: `{ mode: "cost_per_nutrient", nutrientId, denominatorEpsilon? }`
- `enableStochasticSlp?`, `stochasticMaxIter?`, `stochasticDamping?`, `stochasticTolerance?`
- `enzymes?`: array `EnzymeConfig` (`id`, `type`, `basis?`, `matrix`, `thermalRetention?`, `inclusionFraction?`, `substrateNutrientId?`) dan `enzymeSubAdditiveCap?`
- `rubberBandStrength?` (`"off" | "gentle" | "balanced"`) dan `rubberBandOverrides?`

## `FormulationResult`

Keluaran dari mesin LP HiGHS WASM (`solveFormulation`):

- `status`: `"optimal" | "near_feasible" | "infeasible" | "error"`
- `basis`: basis aktif saat kalkulasi
- `costPerKg`: biaya per kg pada basis model aktif (`null` bila tidak layak)
- `costPerKgAsFed?`: biaya per kg fisik segar (As-Fed) sehingga `batchTotalCost = costPerKgAsFed * batchSizeKg` tetap konsisten saat meramu di basis BK
- `batchTotalCost?`, `batchSizeKg?`
- `composition`: array `CompositionItem` (`ingredientId`, `fraction`, `asFedFraction?`, `weightKg?`, `costContribution?`, `priceRange?`)
- `nutrients`: array `NutrientResult` (`nutrientId`, `value`, `min?`, `max?`, `target?`, `status`, `deviation?`, `shadowPrice?`, `shadowPriceDown?`, `shadowPriceUp?`, `isDegenerate?`, `rhsRange?`, `stochasticMargin?`)
- `opportunityCosts?`, `boundDuals?`, `conflicts?`, `iis?`
- `relaxationPenalty?`, `rubberBandPenalty?`, `pureCostPerKg?`, `fractionalCost?`, `stochasticIterations?`
- `rumenEvaluation?`: `forageFractionPct`, `ndfPct`, `peuNdf240Pct`, `estimatedDmiPctBw`, `kpForagePctPerH`, `kpConcPctPerH`, `microbialProteinGPerKgDm`, `predictedMethaneGPerKgDm`, `acidosisRisk`
- `messages`: catatan ringkas untuk pengguna
- `solvedAt`: timestamp ISO 8601

## `Recipe` dan `UserPreferences`

- `Recipe` dipakai pada penyimpanan lokal maupun ekspor/impor `.feed.json` (`schemaVersion: 1`, `id`, `name`, `notes?`, `ingredients`, `requirement`, `config?`, `result`, `createdAt`, `updatedAt`).
- `UserPreferences` menyimpan `language` (8 bahasa), `theme` (`light`/`dark`), `themePalette?` (6 palet), `themeModeSetting?`, `uiMode?` (`biasa`/`enhanced`/`profesional`), `uiEnhancer?` (kompatibilitas balik), `renderingEngine?` (`ultra`/`balanced`/`crisp`), `motionEngine?` (`gpu_flip`/`css_native`), `glassBlurPx?`, `glowIntensityPct?`, `defaultBasis`, `defaultBatchKg`, `zeroInclusionDefaultPct`, `simpleMode?`, `decimalPlaces?` (`0 | 1 | 2`), dan `tableViewTier?`.

## Penyimpanan Lokal dan Validasi

Database IndexedDB bernama `"openformu-db"` (`src/storage/db.ts`) dengan 5 _object store_: `ingredients`, `requirements`, `recipes`, `active_session` (`id: "current"`), dan `preferences` (`id: "user"`). Saat memuat ulang sesi, `active_session` turut menjaga `sessionIngredientOverrides`, `sessionExtraIngredients`, dan jangkar konversi basis agar edit di formulasi tidak mengotori katalog permanen.

Seluruh input sebelum masuk ke state dan solver melewati validator di `src/utils/validators.ts` untuk memastikan `dryMatter` berada pada `(0, 100]`, harga tidak negatif, nilai numerik berhingga, karakter kontrol dibersihkan, serta palet/mode lama dari `localStorage` dimigrasikan aman (`template-03 -> terrakota-lempung`, `template-05 -> original-default`, `anti-slop -> profesional`).
