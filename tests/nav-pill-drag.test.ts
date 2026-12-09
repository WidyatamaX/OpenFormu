import { describe, expect, it } from "vitest";
import {
  applyNavRubberBand,
  computePillStretch,
  resolveNavPillReleaseTarget,
  resolveNavPillSlotIndex,
  type NavTabRect,
} from "../src/hooks/use-nav-pill-drag";

const FOUR_TABS: readonly NavTabRect[] = [
  { left: 0, width: 90 },
  { left: 90, width: 90 },
  { left: 180, width: 90 },
  { left: 270, width: 90 },
];

describe("MobileBottomNav pill release-target & physics helpers", () => {
  it("stays on the starting tab until the pill center crosses strictly past 50% of tab width", () => {
    // Tab 0 center = 45, Tab 1 center = 135, midpoint = 90 (pillLeft = 45 for width 90)
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 44,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: 0,
      }),
    ).toBe(0);

    // Exact 50% midpoint breaks tie in favor of startIndex
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 45,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: 0,
      }),
    ).toBe(0);

    // Strictly past 50% (> 90 center) switches to slot 1
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 46,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: 0,
      }),
    ).toBe(1);
  });

  it("handles symmetric >50% threshold when dragging right-to-left", () => {
    // Starting at slot 2 (left = 180, center = 225); midpoint to slot 1 is center = 180 (pillLeft = 135)
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 135,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 2,
        velocityPxPerSec: 0,
      }),
    ).toBe(2);

    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 134,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 2,
        velocityPxPerSec: 0,
      }),
    ).toBe(1);
  });

  it("lands directly on the destination tab during a multi-tab drag even with release velocity", () => {
    // Dragged from Formulasi (0) to Resep (2) and released while still moving right
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 182,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: 650,
      }),
    ).toBe(2);

    // Dragged from Resep (2) back to Formulasi (0)
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 2,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 2,
        velocityPxPerSec: -700,
      }),
    ).toBe(0);
  });

  it("advances one tab on a deliberate fast flick even under 50% distance, and clamps at edges", () => {
    // Short right flick (25px right of slot 0) at 520 px/s -> advances to slot 1
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 25,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: 520,
      }),
    ).toBe(1);

    // Short left flick from slot 2 -> advances to slot 1
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 155,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 2,
        velocityPxPerSec: -500,
      }),
    ).toBe(1);

    // Flick past left edge clamps to 0; past right edge clamps to 3
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: -15,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: -600,
      }),
    ).toBe(0);

    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 290,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 3,
        velocityPxPerSec: 600,
      }),
    ).toBe(3);

    // Slow movement under 50% does NOT flick
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 25,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: 180,
      }),
    ).toBe(0);
  });

  it("maps out-of-bounds centers safely to edge slots", () => {
    expect(resolveNavPillSlotIndex(-40, FOUR_TABS)).toBe(0);
    expect(resolveNavPillSlotIndex(500, FOUR_TABS)).toBe(3);
  });

  it("tracks 1:1 inside bounds and applies damped rubber-band resistance outside bounds", () => {
    expect(applyNavRubberBand(120, 0, 270)).toBe(120);
    const overLeft = applyNavRubberBand(-100, 0, 270);
    expect(overLeft).toBeLessThan(0);
    expect(overLeft).toBeGreaterThan(-18);

    const overRight = applyNavRubberBand(400, 0, 270);
    expect(overRight).toBeGreaterThan(270);
    expect(overRight).toBeLessThan(288);
  });

  it("computes directional velocity stretch, squash, and leading-edge bias", () => {
    const right = computePillStretch(800, 90, true);
    expect(right.scaleX).toBeGreaterThan(1.08);
    expect(right.scaleX).toBeLessThanOrEqual(1.22);
    expect(right.scaleY).toBeLessThan(1);
    expect(right.scaleY).toBeGreaterThanOrEqual(0.86);
    expect(right.leadOffsetPx).toBeGreaterThan(0);

    const left = computePillStretch(-800, 90, true);
    expect(left.scaleX).toBeCloseTo(right.scaleX, 4);
    expect(left.scaleY).toBeCloseTo(right.scaleY, 4);
    expect(left.leadOffsetPx).toBeLessThan(0);

    expect(computePillStretch(800, 90, false)).toEqual({
      scaleX: 1,
      scaleY: 1,
      leadOffsetPx: 0,
    });
    expect(computePillStretch(0, 90, true)).toEqual({
      scaleX: 1,
      scaleY: 1,
      leadOffsetPx: 0,
    });
  });

  it("computes vertical-axis velocity stretch (scaleY > 1, scaleX < 1) for desktop sidebar", () => {
    const down = computePillStretch(800, 44, true, "vertical");
    expect(down.scaleY).toBeGreaterThan(1.08);
    expect(down.scaleY).toBeLessThanOrEqual(1.22);
    expect(down.scaleX).toBeLessThan(1);
    expect(down.scaleX).toBeGreaterThanOrEqual(0.86);
    expect(down.leadOffsetPx).toBeGreaterThan(0);

    const up = computePillStretch(-800, 44, true, "vertical");
    expect(up.scaleY).toBeCloseTo(down.scaleY, 4);
    expect(up.scaleX).toBeCloseTo(down.scaleX, 4);
    expect(up.leadOffsetPx).toBeLessThan(0);
  });

  it("resolves live-hover slot transitions across variable-height vertical sidebar slots", () => {
    // 6 sidebar slots: primary hub 60px + divider gap + 5x 40px items
    const SIDEBAR_SLOTS: readonly NavTabRect[] = [
      { left: 0, width: 60 },
      { left: 80, width: 40 },
      { left: 124, width: 40 },
      { left: 168, width: 40 },
      { left: 212, width: 40 },
      { left: 256, width: 40 },
    ];

    // Sweep center from top (30px) down through every item center
    const centers = [30, 64, 66, 100, 123, 144, 188, 232, 276];
    let hovered = 0;
    const transitions: number[] = [hovered];
    for (const c of centers) {
      const next = resolveNavPillSlotIndex(c, SIDEBAR_SLOTS, hovered);
      if (next !== hovered) {
        hovered = next;
        transitions.push(hovered);
      }
    }
    expect(transitions).toEqual([0, 1, 2, 3, 4, 5]);

    // Release directly over slot 3 (Resep) settles cleanly on 3 even with downward velocity
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 170,
        pillWidth: 40,
        tabs: SIDEBAR_SLOTS,
        startIndex: 0,
        velocityPxPerSec: 600,
      }),
    ).toBe(3);
  });
});
