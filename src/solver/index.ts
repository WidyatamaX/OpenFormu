export {
  buildLpModel,
  CRUDE_FIBER_MAX_OVER_TOLERANCE,
  MAX_BOUND_OVER_TOLERANCE,
  RATIO_DENOMINATOR_FLOOR,
} from "./buildModel";
export { computeCriticalRegionStepping, type CriticalStep } from "./criticalStepping";
export { computeEnzymeUplift, computeIngredientEnzymeUplift } from "./enzymes";
export { findMinimalIis } from "./iis";
export {
  detectNutrientGaps,
  diagnoseAdvisorBottleneck,
  getIndonesiaAvailabilityTier,
  recommendIngredientsForGaps,
  recommendIngredientsForGapsVerified,
  type AdvisorBottleneckReport,
  type IndonesiaAvailabilityTier,
  type IngredientSuggestion,
  type NutrientGapInfo,
} from "./ingredientAdvisor";
export {
  evaluateNutrientTargetStatus,
  isAnfOrPhysicalMaxNutrient,
  isCeilingOnlyMaxNutrient,
  isHardZeroMaxTolerance,
  isUpperBoundOnlyNutrient,
  normalizeConstraintTier,
  resolveEffectiveConstraintBounds,
  resolveSingleModeGreenBounds,
  resolveSingleTargetValue,
  TARGET_STATUS_TOLERANCE,
  type EvaluatedNutrientTargetStatus,
  type EvaluateNutrientTargetStatusInput,
  type SingleModeGreenBounds,
} from "./modelHelpers";
export { runPrecheck } from "./precheck";
export { evaluateRumenBiology, isRumenEvaluationRelevant } from "./rumenEvaluator";
export {
  computeConstraintRubberBand,
  DEFAULT_CUSTOM_RUBBER_BAND_PROFILE,
  DEFAULT_RUBBER_BAND_STRENGTH,
  resolveNutrientRubberBandProfile,
  RUBBER_BAND_BOUNDED_RANGE_DAMPING,
  RUBBER_BAND_GOAL_MODE_DAMPING,
  RUBBER_BAND_STAGE1_OVER_SPAN,
  RUBBER_BAND_STAGE1_SLOPE,
  RUBBER_BAND_STAGE1_UNDER_SPAN,
  RUBBER_BAND_STAGE2_SLOPE,
  RUBBER_BAND_STRENGTH_MULTIPLIERS,
  type ComputeConstraintRubberBandInput,
  type ResolvedConstraintRubberBand,
  type RubberBandSideSpec,
} from "./rubberBand";
export {
  computeSingleTargetFiberBand,
  resolveSingleTargetFiberCommodity,
  SINGLE_TARGET_CF_POULTRY_BAND,
  SINGLE_TARGET_CF_RUMINANT_BAND,
  type ComputeSingleTargetFiberBandInput,
  type SingleTargetFiberBandRatios,
  type SingleTargetFiberBandSpec,
  type SingleTargetFiberCommodity,
} from "./singleTargetFiberBand";
export { solveFormulationWithRunner, type SolveOptions } from "./solveFormulation";
export {
  computeCriticalPriceLadder,
  prewarmSolver,
  recommendVerifiedIngredients,
  solveFormulation,
} from "./solverClient";
export { toLpString } from "./toLpString";
export type { LpRunner, LpSolveOutput, LpSolveRanging } from "./highsTypes";
export type {
  BuildModelOptions,
  GroupLimitRule,
  LpConstraintSense,
  LpModel,
  LpRow,
  LpRowMeta,
  LpTerm,
  LpVariable,
  LpVariableRole,
  PrecheckResult,
} from "./types";
