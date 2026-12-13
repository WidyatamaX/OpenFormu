import { describe, expect, it } from "vitest";
import {
  applyCarouselRubberBand,
  applyNavRubberBand,
  carouselProgressToPillLeft,
  computePillStretch,
  interpolateNavPillSize,
  pillLeftToCarouselProgress,
  resolveCarouselSwipeTarget,
  resolveNavPillReleaseTarget,
  resolveNavPillSlotIndex,
  shouldIgnoreCarouselSwipeTarget,
  type NavTabRect,
} from "../src/hooks/use-nav-pill-drag";

const FOUR_TABS: readonly NavTabRect[] = [
  { left: 0, width: 90 },
  { left: 90, width: 90 },
  { left: 180, width: 90 },
  { left: 270, width: 90 },
];

describe("MobileBottomNav pill release-target & physics helpers", () => {
  it("stays on the starting tab until moving strictly past 30% of tab width", () => {
    // Tab 0 center = 45, Tab 1 center = 135, step = 90 -> 30% threshold = 27px (pillLeft = 27)
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 26,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: 0,
      }),
    ).toBe(0);

    // Exact 30% stays on startIndex
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 27,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: 0,
      }),
    ).toBe(0);

    // Strictly past 30% (28px / 90px = 31.1%) switches cleanly to slot 1
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 28,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 0,
        velocityPxPerSec: 0,
      }),
    ).toBe(1);
  });

  it("handles symmetric >30% threshold when dragging right-to-left", () => {
    // Starting at slot 2 (left = 180, center = 225); 30% toward slot 1 is pillLeft = 180 - 27 = 153
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 153,
        pillWidth: 90,
        tabs: FOUR_TABS,
        startIndex: 2,
        velocityPxPerSec: 0,
      }),
    ).toBe(2);

    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 152,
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

    // Slow movement under 30% (20px / 90px = 22%) does NOT flick
    expect(
      resolveNavPillReleaseTarget({
        pillLeft: 20,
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

  it("smoothly interpolates sidebar pill height across variable-height buttons without abrupt jumps", () => {
    const SIDEBAR_SLOTS: readonly NavTabRect[] = [
      { left: 0, width: 60 }, // center = 30
      { left: 80, width: 40 }, // center = 100
      { left: 124, width: 40 }, // center = 144
    ];

    expect(interpolateNavPillSize(30, SIDEBAR_SLOTS)).toBeCloseTo(60, 4);
    expect(interpolateNavPillSize(65, SIDEBAR_SLOTS)).toBeCloseTo(50, 4); // exact midpoint -> 50px
    expect(interpolateNavPillSize(47.5, SIDEBAR_SLOTS)).toBeCloseTo(55, 4); // 25% -> 55px
    expect(interpolateNavPillSize(82.5, SIDEBAR_SLOTS)).toBeCloseTo(45, 4); // 75% -> 45px
    expect(interpolateNavPillSize(100, SIDEBAR_SLOTS)).toBeCloseTo(40, 4);
    expect(interpolateNavPillSize(144, SIDEBAR_SLOTS)).toBeCloseTo(40, 4);
    // Clamps cleanly outside edge centers
    expect(interpolateNavPillSize(0, SIDEBAR_SLOTS)).toBeCloseTo(60, 4);
    expect(interpolateNavPillSize(220, SIDEBAR_SLOTS)).toBeCloseTo(40, 4);
  });

  it("maps bottom-nav pill coordinates <-> 3-panel carousel progress bidirectionally 1:1 and clamps Menu slot", () => {
    // 0 = Formulasi, 1 = Bahan, 2 = Resep, 3 = Menu
    expect(pillLeftToCarouselProgress(0, 90, FOUR_TABS, 3)).toBeCloseTo(0, 4);
    expect(pillLeftToCarouselProgress(45, 90, FOUR_TABS, 3)).toBeCloseTo(0.5, 4);
    expect(pillLeftToCarouselProgress(90, 90, FOUR_TABS, 3)).toBeCloseTo(1, 4);
    expect(pillLeftToCarouselProgress(135, 90, FOUR_TABS, 3)).toBeCloseTo(1.5, 4);
    expect(pillLeftToCarouselProgress(180, 90, FOUR_TABS, 3)).toBeCloseTo(2, 4);
    // Hovering Menu (slot 3) clamps carousel at pane 2 (Resep) so it never slides into blank space
    expect(pillLeftToCarouselProgress(270, 90, FOUR_TABS, 3)).toBeCloseTo(2, 4);

    // Reverse mapping: carousel progress -> pillLeft
    expect(carouselProgressToPillLeft(0, FOUR_TABS, 3)).toBeCloseTo(0, 4);
    expect(carouselProgressToPillLeft(0.4, FOUR_TABS, 3)).toBeCloseTo(36, 4);
    expect(carouselProgressToPillLeft(1, FOUR_TABS, 3)).toBeCloseTo(90, 4);
    expect(carouselProgressToPillLeft(1.6, FOUR_TABS, 3)).toBeCloseTo(144, 4);
    expect(carouselProgressToPillLeft(2, FOUR_TABS, 3)).toBeCloseTo(180, 4);

    // Edge rubber-band propagates cleanly in both directions
    const rbLeft = applyCarouselRubberBand(-0.4, 0, 2);
    expect(rbLeft).toBeLessThan(0);
    expect(rbLeft).toBeGreaterThan(-0.16);
    expect(carouselProgressToPillLeft(rbLeft, FOUR_TABS, 3)).toBeLessThan(0);
  });

  it("resolves mobile carousel swipe targets with >30% threshold, fast flick velocity, and edge clamping", () => {
    // <= 30% slow swipe stays on Formulasi (0)
    expect(
      resolveCarouselSwipeTarget({
        currentProgress: 0.29,
        startIndex: 0,
        maxIndex: 2,
        velocityProgressPerSec: 0.1,
      }),
    ).toBe(0);

    // > 30% (e.g. 40% swipe) advances cleanly to Bahan (1)
    expect(
      resolveCarouselSwipeTarget({
        currentProgress: 0.4,
        startIndex: 0,
        maxIndex: 2,
        velocityProgressPerSec: 0,
      }),
    ).toBe(1);

    // Symmetric right swipe from Bahan (1) > 30% returns to Formulasi (0)
    expect(
      resolveCarouselSwipeTarget({
        currentProgress: 0.68,
        startIndex: 1,
        maxIndex: 2,
        velocityProgressPerSec: 0,
      }),
    ).toBe(0);

    // Fast flick under 30% advances one pane
    expect(
      resolveCarouselSwipeTarget({
        currentProgress: 0.14,
        startIndex: 0,
        maxIndex: 2,
        velocityProgressPerSec: 1.5,
      }),
    ).toBe(1);

    // Edge clamping at 0 and 2
    expect(
      resolveCarouselSwipeTarget({
        currentProgress: -0.08,
        startIndex: 0,
        maxIndex: 2,
        velocityProgressPerSec: -2.0,
      }),
    ).toBe(0);
    expect(
      resolveCarouselSwipeTarget({
        currentProgress: 2.08,
        startIndex: 2,
        maxIndex: 2,
        velocityProgressPerSec: 2.0,
      }),
    ).toBe(2);
  });

  it("skips carousel swipe capture inside form inputs, opt-out zones, and horizontally scrollable containers", () => {
    const boundary = document.createElement("div");
    const input = document.createElement("input");
    const optOut = document.createElement("div");
    optOut.setAttribute("data-swipe-ignore", "true");
    const optOutChild = document.createElement("span");
    optOut.appendChild(optOutChild);

    const normalCard = document.createElement("div");
    boundary.append(input, optOut, normalCard);

    expect(shouldIgnoreCarouselSwipeTarget(input, boundary)).toBe(true);
    expect(shouldIgnoreCarouselSwipeTarget(optOutChild, boundary)).toBe(true);
    expect(shouldIgnoreCarouselSwipeTarget(normalCard, boundary)).toBe(false);
  });
});
