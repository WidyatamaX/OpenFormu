# Contributing to OpenFormu

OpenFormu sits between software engineering and livestock nutrition. Code fixes, solver tests, equation audits, and verified local feed ingredient data are all useful contributions.

## Workflow

1. Check existing issues first, or open a new one if your topic is not tracked yet.
2. Fork the repository and create a branch named after the change type (`feat/...`, `fix/...`, `docs/...`, `data/...`).
3. Make your changes, add unit tests where applicable, and update affected docs.
4. Follow [Conventional Commits](https://www.conventionalcommits.org/), for example `feat(solver): add bag rounding constraint` or `data(ingredients): add palm kernel meal`.
5. Open a pull request and fill out the PR checklist.

## For developers

- TypeScript runs in `strict` mode. Avoid `any` unless unavoidable, and leave a short comment explaining why if you use it.
- Keep solver logic and nutrition equations under `src/solver/` and `src/utils/` free of React imports so they remain deterministic and testable directly in Vitest.
- Every change to the LP model or nutrition equations needs unit tests verifiable by hand, covering both `feasible` and `infeasible` cases.
- Do not add runtime dependencies that require network access or a remote API. Offline-first execution is a hard requirement.
- Run all checks before opening a PR:

```bash
npm run format:check
npm run typecheck
npm run lint
npm test
npm run build
```

- UI changes should work on both mobile and desktop screens, include accessible labels, maintain color contrast, and remain usable with a keyboard.

## For animal nutritionists and practitioners

Additional local feed ingredients and corrections to livestock requirement profiles are always welcome when backed by traceable figures:

- Cite a clear source (SNI, NRC, Hartadi, Kearl, Feedipedia, peer-reviewed papers, or proximate lab assay reports).
- State the measurement basis (`as_fed` or `dry_matter`) and Dry Matter percentage (`DM %`).
- Use standard units: `%` for CP, CF, EE, Ca, P, TDN, and amino acids; `kcal/kg` for poultry ME; `mg/kg` for trace minerals and electrolytes (`Na`, `K`, `Cl`, `S`).

### Adding a feed ingredient

For new ingredients meant for the official synced catalog, add a row to `catalog-source/additions.csv` and rebuild the static catalog files with `node scripts/build-catalog.mjs`. For JSON structure details, see [docs/data-schema.md](docs/data-schema.md):

```json
{
  "id": "corn-ground",
  "name": "Jagung Giling",
  "nameEn": "Ground Corn",
  "category": "energy",
  "pricePerKg": 5500,
  "dryMatter": 86,
  "basis": "as_fed",
  "nutrients": { "cp": 8.5, "me_poultry": 3350, "cf": 2.2, "ca": 0.02, "p": 0.28 },
  "source": "NRC (1994) Nutrient Requirements of Poultry"
}
```

If you prefer not to edit code or CSV files, submit the data using the **Feed Ingredient Data** issue template instead.

## Reporting calculation bugs

When reporting unexpected formulation output, attach the exported `.feed.json` file (or list the active ingredients, prices, basis, and nutrient bounds), along with your hand-calculated expected result and what the app produced.

## Discussion etiquette

Keep issues and pull requests direct, factual, and respectful across both software and livestock nutrition backgrounds.
