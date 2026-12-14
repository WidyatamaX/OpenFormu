# Formulation Math and Nutrition Equations

This document describes the Linear Programming (LP) model, basis conversions, nutrition equations, and soft-target balancing implemented in `src/solver/` and `src/utils/`.

## Notation

| Symbol                 | Meaning                                               |
| ---------------------- | ----------------------------------------------------- |
| $i = 1..n$             | index of active feed ingredients                      |
| $k = 1..m$             | index of nutrient constraints                         |
| $x_i$                  | fraction of ingredient $i$ in the ration (`0` to `1`) |
| $c_i$                  | cost of ingredient $i$ per kg on the active basis     |
| $a_{ki}$               | content of nutrient $k$ in ingredient $i$             |
| $b_k^{min}, b_k^{max}$ | lower and upper bounds for nutrient $k$               |
| $L_i, U_i$             | minimum and maximum inclusion bounds for feed $i$     |

## Base least-cost model

$$
\min_{x} \; Z = \sum_{i=1}^{n} c_i x_i
$$

subject to:

$$
\sum_{i=1}^{n} x_i = 1
$$

$$
b_k^{min} \le \sum_{i=1}^{n} a_{ki} x_i \le b_k^{max} \quad \forall k
$$

$$
L_i \le x_i \le U_i, \quad 0 \le L_i \le U_i \le 1 \quad \forall i
$$

Mixture nutrient content is linear because every value is expressed per unit mass (`%`, `kcal/kg`, `mg/kg`, or `mEq/kg`).

## Nutrient ratio constraints

Ratios such as Calcium to Phosphorus ($r^{min} \le \frac{\sum a_{pi}x_i}{\sum a_{qi}x_i} \le r^{max}$) are linearized below. A hard denominator floor $\sum_i a_{qi} x_i \ge 10^{-5}$ is added to avoid `0/0` division, sign flips on negative denominators, and `1e-6` solver tolerance edge cases:

$$
\sum_i (a_{pi} - r^{min} a_{qi}) x_i \ge 0, \qquad \sum_i (a_{pi} - r^{max} a_{qi}) x_i \le 0, \qquad \sum_i a_{qi} x_i \ge 10^{-5}
$$

## As-Fed and Dry Matter (DM) basis conversion

When formulating on a **Dry Matter** basis, nutrient contents and prices are converted from **As-Fed** values using each ingredient's dry matter percentage ($DM$):

$$
a^{DM} = a^{AF} \cdot \frac{100}{DM}, \qquad c^{DM} = c^{AF} \cdot \frac{100}{DM}
$$

Once DM fractions ($x_i$) are solved, physical As-Fed mixing fractions and batch cost are converted back so weights match actual bags on the feed mill scale:

$$
x_i^{AF} = \frac{x_i / DM_i}{\sum_j x_j / DM_j}, \qquad c_{\text{mix}}^{AF} = \sum_i x_i^{AF} c_i^{AF}, \qquad \text{batchTotalCost} = c_{\text{mix}}^{AF} \cdot B_{\text{batch}}
$$

When switching basis in the UI, animal requirement bounds are also converted via `convertRequirementToBasis` ([basis.ts](../src/utils/basis.ts)). If `config.activeBasis` does not match `requirement.basis`, `precheck` flags `BASIS_MISMATCH`.

## Feasibility and tolerance bounds

A model is `infeasible` when no vector $x$ satisfies all active bounds. Before calling HiGHS, `precheck` runs basic necessary checks:

- $\max_i a_{ki} \ge b_k^{min}$ and $\min_i a_{ki} \le b_k^{max}$ across active ingredients
- $\sum_i L_i \le 1 \le \sum_i U_i$

When Target Tolerance ($\ell_1$ elastic relaxation) is enabled, three hard guardrails apply:

- Antinutrient, toxin, and physical upper ceilings (`tannin`, `liquid_fat`, `ash`, `moisture`, `aflatoxin`, `mycotoxin`, `mimosin`, `hcn`) and strict `P1` limits stay locked at `0%` over-allowance.
- Non-ANF upper bounds at priorities `P2` through `P5` are capped globally at `+2.5%` relaxation (and revert to `0%` in Strict / No-Tolerance mode).
- Crude fiber (`cf`) overage has a hard ceiling of $\sum a_{\text{cf},i} x_i \le 1.15 \cdot b_{\text{cf}}^{max}$. If no mix stays under that threshold, the formulation is rejected as `infeasible`.

## Manual verification example (2 ingredients)

Take two feeds: Ground Corn (CP `8.5%`, price `5,500 IDR/kg`) and Soybean Meal (CP `44%`, price `8,200 IDR/kg`), with a CP target of exactly `20%`:

$$
8.5 x_1 + 44 x_2 = 20,\quad x_1 + x_2 = 1 \Rightarrow x_2 = \frac{11.5}{35.5} \approx 0.3239,\quad x_1 \approx 0.6761
$$

The mix cost is $5500 \cdot 0.6761 + 8200 \cdot 0.3239 \approx 6{,}374\text{ IDR/kg}$. This example is checked as a unit test in `tests/solver-highs.test.ts`.

## Single-Target mode

When `targetInputMode = "single"`, each active nutrient maps to a single target scalar $T_k$ via `resolveSingleTargetValue`. The solver minimizes $\ell_1$ deviation ($\sum a_{ki} x_i - d_k^+ + d_k^- = T_k$) while protecting minimum adequacy.

For Crude Fiber (`cf`) in Single-Target mode, the solver applies species-specific internal fiber bands (poultry and ruminant) so fiber neither collapses too low nor drifts high enough to break Calcium and Phosphorus targets. If a mix falls outside acceptable bounds, the status is reported directly as `near_feasible` or `infeasible` ([parseResult.ts](../src/solver/parseResult.ts)).

## Rubber Band soft-target balancing

Pure least-cost LP can push cheap nutrients well past minimums (for example, `24%` CP when the floor is `17%`) or drop crude fiber far below its upper limit. To dampen those swings without changing hard constraints, [rubberBand.ts](../src/solver/rubberBand.ts) adds a convex two-piece linear deviation penalty ($0 \le d_k^{(1)} \le \Delta_k$, $d_k^{(2)} \ge 0$, slopes $s_1 = 0.35 < s_2 = 1.10$) across Modes 1 through 4:

$$
\text{Over side:} \quad \sum_{i} a_{ki} x_i - d_{k,\text{over}}^{(1)} - d_{k,\text{over}}^{(2)} \le b_k^{\text{soft,max}}
$$

$$
\text{Under side (max-only fiber):} \quad \sum_{i} a_{ki} x_i + d_{k,\text{under}}^{(1)} + d_{k,\text{under}}^{(2)} \ge b_k^{\text{soft,min}}
$$

Each nutrient deviation is normalized by its reference bound ($r_k = \max(|b_k^{\text{ref}}|, 10^{-3})$, or a floor of `50` for `deb`/`dcad`), then scaled by an inclusion-capacity-weighted median price anchor ($P_{\text{anchor}}$). Using a weighted median keeps penalties stable against expensive premixes or synthetic amino acids and preserves currency invariance.

Domain profiles vary by nutrient class:

- Energy (`ME`, `TDN`): tight `+4%` upper buffer (`1.25x` weight).
- Macro-minerals (`Ca` `+8%`, `P`/`AvP` `+10%`, `1.45x` weight).
- Protein and amino acids: `+10%` to `+12%` upper buffer, no lower pull.
- Fiber (`CF`, `NDF`, `ADF`): `+12%` upper buffer; lower pull applies to max-only bounds for ruminants (`75%`, `1.15x` weight) and layers/ducks/quail (`55%`, `0.55x` weight), but is disabled for broilers so low-fiber starter diets are not forced to add fibrous fillers.
- Moisture, ash, tannin, liquid mixer fat, ANFs, and negative upper bounds such as close-up dairy `dcad` (`[-150, -50]` mEq/kg) are excluded from Rubber Band penalties.

Displayed ration costs (`costPerKg`, `costPerKgAsFed`, `batchTotalCost`) are always computed strictly from real ingredient prices ($\sum x_i c_i$). `rubberBandPenalty` is tracked separately, and the unpenalized least-cost reference is reported in `pureCostPerKg`.

## Nutrition equations and dynamic cattle calculators

All equations in [equations.ts](../src/utils/equations.ts) run on a Dry Matter basis with non-negative floors ($\ge 0$):

- **Forage/Silage Digestible Protein** (Knight & Harris, 1966; Hartadi et al., 1980 Table 10): $\text{DP}\% = \max(0,\, 0.908 \cdot \text{CP}\% - 3.77)$.
- **Digestible Energy** (Crampton et al., 1957; Swift, 1957): $\text{DE}_{\text{cattle/sheep}}(\text{Mcal/kg}) = 0.04409 \cdot \text{TDN}\%$.
- **Ruminant Metabolizable Energy**: $\text{ME}_{\text{reg}} = \max(0,\, -0.45 + 1.01 \cdot \text{DE})$ (Moe & Tyrrell, 1976; Hartadi Table 12) and $\text{ME}_{0.82} = 0.82 \cdot \text{DE}$ as input to the Garrett (1977) polynomials.
- **Beef Cattle Net Energy** (Garrett, 1977):
  - $\text{NE}_m = \max(0,\, 1.115 - 0.8971\text{ME} + 0.6507\text{ME}^2 - 0.1028\text{ME}^3 + 0.005725\text{ME}^4)$
  - $\text{NE}_g = \max(0,\, 3.178\text{ME} - 0.8646\text{ME}^2 + 0.1275\text{ME}^3 - 0.006787\text{ME}^4 - 3.325)$
- **Net Energy for Lactation** (Moe & Tyrrell, 1976): $\text{NE}_l(\text{Mcal/kg}) = \max(0,\, -0.12 + 0.0245 \cdot \text{TDN}\%)$.
- **Swine ME** (Asplund & Harris, 1969): $\text{ME}(\text{kcal/kg}) = \max(0,\, (0.96 - 0.00202 \cdot \text{CP}\%) \cdot \text{DE})$.
- **4% Fat-Corrected Milk** (NRC, 1988 Table 6-1; Kearl, 1982 Table 15): $\text{FCM}(4\%) = 0.4 \cdot \text{Milk} + 0.15 \cdot \text{Milk} \cdot \text{Fat}\%$.
- **Electrolyte Balance**: $\text{dEB} = \frac{\text{Na}}{23.0} + \frac{\text{K}}{39.1} - \frac{\text{Cl}}{35.5}$ and $\text{DCAD} = \text{dEB} - \frac{2 \cdot \text{S}}{32.1}$ (`mEq/kg` from `mg/kg` concentrations).
- **Proximate NFE (`BETN`)**: $\text{NFE} = 100 - (\text{Moisture} + \text{Ash} + \text{CP} + \text{EE} + \text{CF})$, set to `0` for pure minerals and synthetic amino acids.

In [cattle-requirements.ts](../src/utils/cattle-requirements.ts), Beef Cattle requirements use bilinear interpolation and extrapolation on Kearl (1982) Table 14 (`150-600 kg` body weight, correcting the original print typo at `BW=300, ADG=1.10`). Dairy Cattle supports both Kearl (1982) and NRC (1988). Alongside energy, protein, and minerals, the calculator derives Ether Extract (`1.5-6.5%` DM beef; `2.0-6.5%` DM lactating dairy) and Crude Fiber (`13-31%` DM) bounds from TDN density and physiological stage.

## Advanced analysis and optimization modules

All advanced modules execute inside the HiGHS WASM Web Worker with no external services:

| Module                             | Source file                                                                                  | Method summary                                                                                                                                                                                                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Minimal IIS and `P1`-`P5` priority | [iis.ts](../src/solver/iis.ts)                                                               | Chinneck Deletion Filter isolates the smallest conflicting subset of nutrient, ratio, group, and inclusion bounds. Priorities `P1` (hardest) to `P5` (softest) weight elastic relaxation and Mode 5 Chebyshev ($\min D + 10^{-5}\sum c_j x_j$).                                                          |
| Economic sensitivity and ladders   | [criticalStepping.ts](../src/solver/criticalStepping.ts)                                     | Extracts shadow prices (including directional $\pm\delta$ values on degenerate bases), `0%` ingredient opportunity costs, RHS validity ranges, safe price bounds, and Buy/No-Buy critical stepping curves during the pure-cost economic pass.                                                            |
| Fractional Cost/Nutrient objective | [solveFormulation.ts](../src/solver/solveFormulation.ts)                                     | Parametric Dinkelbach iteration for $\min \frac{\sum c_j x_j}{\sum e_j x_j}$ with a `1e-4` denominator floor and `FRACTIONAL_DENOMINATOR_ZERO` guard.                                                                                                                                                    |
| Stochastic SLP formulation         | [stochastic.ts](../src/solver/stochastic.ts)                                                 | Iterative Munford linearization over ingredient and requirement variance ($\sqrt{\sum (\sigma_{ij} x_j)^2 + \sigma_{b_i}^2 + 10^{-12}}$) using Gaussian quantiles $\Phi^{-1}(p)$ or Cantelli bounds $\sqrt{p / (1 - p)}$ with damping $\alpha$.                                                          |
| Multi-enzyme and rumen evaluator   | [enzymes.ts](../src/solver/enzymes.ts), [rumenEvaluator.ts](../src/solver/rumenEvaluator.ts) | Phytase, xylanase, and protease uplifts capped by thermal retention, substrate pools (`phytateP` / `substrateNutrientId`), and sub-additive ceiling $\psi$. Post-solve ruminant checks estimate `peuNDF240`, DMI, passage rates `kp`, microbial protein (`MCP`), methane (`eCH4`), and acidosis risk.    |
| Solver-verified Ingredient Advisor | [ingredientAdvisor.ts](../src/solver/ingredientAdvisor.ts)                                   | Screens inactive species-safe feeds (blocking animal proteins for ruminants and excluding `dl-methionine` from generic suggestions), weights common Indonesian availability, and runs live HiGHS verification (including 2-feed pairs) so recommendations enter at `> 0%` without worsening feasibility. |
