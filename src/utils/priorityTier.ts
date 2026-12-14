import type { ConstraintTier, LegacyConstraintTier } from "../types";

export const CONSTRAINT_TIERS: readonly ConstraintTier[] = ["P1", "P2", "P3", "P4", "P5"];

export const DEFAULT_CONSTRAINT_TIER: ConstraintTier = "P3";

export const LEGACY_TIER_MIGRATION_MAP: Readonly<Record<LegacyConstraintTier, ConstraintTier>> = {
  tier0: "P1",
  tier1: "P2",
  tier2: "P3",
  tier3: "P4",
};

const CANONICAL_TIER_SET = new Set<string>(CONSTRAINT_TIERS);

export function isValidRawConstraintTier(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return (
    CANONICAL_TIER_SET.has(value) ||
    Object.prototype.hasOwnProperty.call(LEGACY_TIER_MIGRATION_MAP, value)
  );
}

export function normalizeConstraintTier(
  value: unknown,
  fallback: ConstraintTier = DEFAULT_CONSTRAINT_TIER,
): ConstraintTier {
  if (typeof value === "string") {
    if (CANONICAL_TIER_SET.has(value)) {
      return value as ConstraintTier;
    }
    if (Object.prototype.hasOwnProperty.call(LEGACY_TIER_MIGRATION_MAP, value)) {
      return LEGACY_TIER_MIGRATION_MAP[value as LegacyConstraintTier];
    }
  }
  return fallback;
}

const PRIORITY_GOAL_WEIGHTS: Readonly<Record<ConstraintTier, number>> = {
  P1: 16.0,
  P2: 4.0,
  P3: 1.0,
  P4: 0.25,
  P5: 0.0625,
};

export function getPriorityGoalWeight(
  tier: ConstraintTier | LegacyConstraintTier | (string & {}) | undefined,
): number {
  const canonical = normalizeConstraintTier(tier);
  return PRIORITY_GOAL_WEIGHTS[canonical];
}

export function getPriorityElasticPenalty(
  baseM: number,
  tier: ConstraintTier | LegacyConstraintTier | (string & {}) | undefined,
  allowRelaxP1 = false,
): number | null {
  const canonical = normalizeConstraintTier(tier);
  switch (canonical) {
    case "P1":
      return allowRelaxP1 ? baseM * 500 : null;
    case "P2":
      return baseM * 100;
    case "P3":
      return baseM * 10;
    case "P4":
      return baseM;
    case "P5":
      return baseM * 0.1;
  }
}
