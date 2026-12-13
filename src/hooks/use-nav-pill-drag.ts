import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { stepSpring, type SpringState } from "../theme/liquid-motion";

export type NavPillOrientation = "horizontal" | "vertical";

export interface NavTabRect {
  /** Primary-axis offset in track-local CSS pixels (left for horizontal, top for vertical). */
  readonly left: number;
  /** Primary-axis size in CSS pixels (width for horizontal, height for vertical). */
  readonly width: number;
}

export interface ResolveReleaseTargetInput {
  /** Current visual left edge of the pill in track-local pixels. */
  readonly pillLeft: number;
  /** Pill width in pixels. */
  readonly pillWidth: number;
  /** Measured tab button rects in track-local pixels, ordered 0..N-1. */
  readonly tabs: readonly NavTabRect[];
  /** Tab index where the drag started. */
  readonly startIndex: number;
  /** Horizontal release velocity in px/s (positive = right, negative = left). */
  readonly velocityPxPerSec: number;
  /** Fraction of adjacent tab center distance required to advance without a flick (default 0.3). */
  readonly distanceThresholdRatio?: number;
  /** Minimum release speed in px/s to trigger a directional flick to the adjacent tab. */
  readonly flickVelocityThreshold?: number;
  /** Minimum fraction of tab width moved in flick direction to count as an intentional flick. */
  readonly minFlickDisplacementRatio?: number;
}

export interface ResolveCarouselSwipeTargetInput {
  /** Current continuous carousel progress in pane units (0 = Formulasi, 1 = Bahan, 2 = Resep). */
  readonly currentProgress: number;
  /** Primary pane index where the swipe started. */
  readonly startIndex: number;
  /** Highest valid primary pane index (e.g. 2 for 3 primary panes). */
  readonly maxIndex: number;
  /** Release velocity in panes/second (positive = toward next pane / swiping left). */
  readonly velocityProgressPerSec: number;
  /** Fraction of pane width required to switch without a fast flick (default 0.30). */
  readonly distanceThreshold?: number;
  /** Minimum flick speed in panes/second to advance one pane (default 1.05). */
  readonly flickVelocityThreshold?: number;
  /** Minimum displacement in panes required for a flick to count (default 0.06). */
  readonly minFlickDisplacement?: number;
}

export interface PillStretchFrame {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly leadOffsetPx: number;
}

const DEFAULT_DISTANCE_THRESHOLD_RATIO = 0.3;
const DEFAULT_FLICK_VELOCITY_PX_S = 380;
const DEFAULT_MIN_FLICK_DISPLACEMENT_RATIO = 0.12;
const DEFAULT_CAROUSEL_DISTANCE_THRESHOLD = 0.3;
const DEFAULT_CAROUSEL_FLICK_VELOCITY = 1.05;
const DEFAULT_CAROUSEL_MIN_FLICK_DISP = 0.06;
const DRAG_SLOP_PX = 6;
const RUBBER_BAND_ELASTICITY = 0.22;
const RUBBER_BAND_MAX_OVER_PX = 18;
const VELOCITY_WINDOW_MS = 75;
const GHOST_CLICK_SUPPRESS_MS = 500;
const PENDING_COMMIT_TIMEOUT_MS = 900;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Resolves the tab index directly beneath `pillCenter`.
 * For contiguous equal-width tabs, crossing strictly past 50% of a tab's width from
 * `tieBreakIndex` crosses the midpoint between adjacent tab centers and selects the next tab.
 */
export function resolveNavPillSlotIndex(
  pillCenter: number,
  tabs: readonly NavTabRect[],
  tieBreakIndex = 0,
): number {
  if (tabs.length === 0) return 0;
  const safeTie = clamp(Math.round(tieBreakIndex), 0, tabs.length - 1);
  let bestIndex = safeTie;
  let bestDist = Number.POSITIVE_INFINITY;

  for (let i = 0; i < tabs.length; i += 1) {
    const tab = tabs[i]!;
    const center = tab.left + tab.width / 2;
    const dist = Math.abs(pillCenter - center);
    if (dist < bestDist - 0.001) {
      bestDist = dist;
      bestIndex = i;
    } else if (Math.abs(dist - bestDist) <= 0.001 && i === safeTie) {
      bestIndex = i;
    }
  }

  return bestIndex;
}

/**
 * Continuously interpolates the pill's primary-axis size (e.g. sidebar height between 60px and 40px)
 * as `pillCenter` moves across variable-sized slots, eliminating abrupt size jumps during drag.
 */
export function interpolateNavPillSize(pillCenter: number, tabs: readonly NavTabRect[]): number {
  if (tabs.length === 0) return 0;
  if (tabs.length === 1) return tabs[0]!.width;

  const first = tabs[0]!;
  const firstCenter = first.left + first.width * 0.5;
  if (pillCenter <= firstCenter) return first.width;

  const last = tabs[tabs.length - 1]!;
  const lastCenter = last.left + last.width * 0.5;
  if (pillCenter >= lastCenter) return last.width;

  for (let i = 0; i < tabs.length - 1; i += 1) {
    const cur = tabs[i]!;
    const next = tabs[i + 1]!;
    const curCenter = cur.left + cur.width * 0.5;
    const nextCenter = next.left + next.width * 0.5;
    if (pillCenter <= nextCenter) {
      const span = Math.max(0.001, nextCenter - curCenter);
      const t = clamp((pillCenter - curCenter) / span, 0, 1);
      return cur.width + (next.width - cur.width) * t;
    }
  }

  return last.width;
}

/**
 * Pure release-target resolver for navigation pills.
 * - Multi-tab rule: if the pill center has already entered another slot's Voronoi cell, lands directly there.
 * - Distance threshold rule: moving strictly past `distanceThresholdRatio` (default >30%) toward an adjacent
 *   tab advances cleanly to that adjacent tab.
 * - Velocity flick rule: a deliberate flick exceeding `flickVelocityThreshold` advances one tab in the flick direction.
 */
export function resolveNavPillReleaseTarget({
  pillLeft,
  pillWidth,
  tabs,
  startIndex,
  velocityPxPerSec,
  distanceThresholdRatio = DEFAULT_DISTANCE_THRESHOLD_RATIO,
  flickVelocityThreshold = DEFAULT_FLICK_VELOCITY_PX_S,
  minFlickDisplacementRatio = DEFAULT_MIN_FLICK_DISPLACEMENT_RATIO,
}: ResolveReleaseTargetInput): number {
  if (tabs.length === 0) return 0;
  const safeStart = clamp(Math.round(startIndex), 0, tabs.length - 1);
  const pillCenter = pillLeft + pillWidth / 2;
  const centerIndex = resolveNavPillSlotIndex(pillCenter, tabs, safeStart);

  if (centerIndex !== safeStart) {
    return centerIndex;
  }

  const startTab = tabs[safeStart]!;
  const startCenter = startTab.left + startTab.width / 2;
  const displacement = pillCenter - startCenter;

  if (Math.abs(displacement) > 0.001) {
    const dir = Math.sign(displacement);
    const adjIndex = clamp(safeStart + dir, 0, tabs.length - 1);
    if (adjIndex !== safeStart) {
      const adjTab = tabs[adjIndex]!;
      const adjCenter = adjTab.left + adjTab.width / 2;
      const stepDist = Math.max(1, Math.abs(adjCenter - startCenter));

      if (Math.abs(displacement) > stepDist * distanceThresholdRatio + 0.001) {
        return adjIndex;
      }

      const minDisp = Math.max(8, startTab.width * minFlickDisplacementRatio);
      if (
        Math.abs(velocityPxPerSec) >= flickVelocityThreshold &&
        displacement * Math.sign(velocityPxPerSec) >= minDisp
      ) {
        return adjIndex;
      }
    }
  }

  return safeStart;
}

/**
 * 1:1 tracking inside `[minX, maxX]` with smooth elastic rubber-band resistance past the edges.
 */
export function applyNavRubberBand(
  rawX: number,
  minX: number,
  maxX: number,
  elasticity = RUBBER_BAND_ELASTICITY,
): number {
  if (rawX < minX) {
    const over = minX - rawX;
    return (
      minX - RUBBER_BAND_MAX_OVER_PX * Math.tanh((over * elasticity) / RUBBER_BAND_MAX_OVER_PX)
    );
  }
  if (rawX > maxX) {
    const over = rawX - maxX;
    return (
      maxX + RUBBER_BAND_MAX_OVER_PX * Math.tanh((over * elasticity) / RUBBER_BAND_MAX_OVER_PX)
    );
  }
  return rawX;
}

/**
 * Smooth elastic rubber-band in continuous carousel pane progress units (e.g. `[0, 2]`).
 */
export function applyCarouselRubberBand(
  rawProgress: number,
  minProgress: number,
  maxProgress: number,
  maxOver = 0.16,
  elasticity = 0.32,
): number {
  if (rawProgress < minProgress) {
    const over = minProgress - rawProgress;
    return minProgress - maxOver * Math.tanh((over * elasticity) / maxOver);
  }
  if (rawProgress > maxProgress) {
    const over = rawProgress - maxProgress;
    return maxProgress + maxOver * Math.tanh((over * elasticity) / maxOver);
  }
  return rawProgress;
}

/**
 * Maps a bottom-nav pill position to continuous primary-pane carousel progress in `[..., primaryCount - 1]`.
 * Moving past the last primary tab toward the overflow Menu slot clamps the carousel cleanly at `primaryCount - 1`
 * so the content area never slides into blank space past the final primary panel.
 */
export function pillLeftToCarouselProgress(
  pillLeft: number,
  pillWidth: number,
  tabs: readonly NavTabRect[],
  primaryCount = 3,
): number {
  const usableCount = Math.min(primaryCount, tabs.length);
  if (usableCount <= 1) return 0;

  const pillCenter = pillLeft + pillWidth * 0.5;
  const first = tabs[0]!;
  const second = tabs[1]!;
  const firstCenter = first.left + first.width * 0.5;
  const secondCenter = second.left + second.width * 0.5;
  const firstStep = Math.max(1, secondCenter - firstCenter);

  if (pillCenter < firstCenter) {
    return (pillCenter - firstCenter) / firstStep;
  }

  const lastIdx = usableCount - 1;
  const last = tabs[lastIdx]!;
  const lastCenter = last.left + last.width * 0.5;
  if (pillCenter >= lastCenter) {
    return lastIdx;
  }

  for (let i = 0; i < lastIdx; i += 1) {
    const cur = tabs[i]!;
    const next = tabs[i + 1]!;
    const curCenter = cur.left + cur.width * 0.5;
    const nextCenter = next.left + next.width * 0.5;
    if (pillCenter <= nextCenter) {
      const span = Math.max(1, nextCenter - curCenter);
      return i + (pillCenter - curCenter) / span;
    }
  }

  return lastIdx;
}

/**
 * Maps continuous primary-pane carousel progress (including gentle edge rubber-band)
 * to track-local pill `left` coordinates in pixels for 1:1 bottom-nav synchronization.
 */
export function carouselProgressToPillLeft(
  progress: number,
  tabs: readonly NavTabRect[],
  primaryCount = 3,
): number {
  const usableCount = Math.min(primaryCount, tabs.length);
  if (usableCount === 0) return 0;
  if (usableCount === 1) return tabs[0]!.left;

  const lastIdx = usableCount - 1;
  const first = tabs[0]!;
  const second = tabs[1]!;
  const firstCenter = first.left + first.width * 0.5;
  const secondCenter = second.left + second.width * 0.5;
  const firstStep = Math.max(1, secondCenter - firstCenter);

  if (progress <= 0) {
    const center = firstCenter + progress * firstStep;
    return center - first.width * 0.5;
  }

  if (progress >= lastIdx) {
    const prev = tabs[lastIdx - 1]!;
    const last = tabs[lastIdx]!;
    const prevCenter = prev.left + prev.width * 0.5;
    const lastCenter = last.left + last.width * 0.5;
    const lastStep = Math.max(1, lastCenter - prevCenter);
    const center = lastCenter + (progress - lastIdx) * lastStep;
    return center - last.width * 0.5;
  }

  const baseIdx = Math.floor(progress);
  const frac = progress - baseIdx;
  const cur = tabs[baseIdx]!;
  const next = tabs[baseIdx + 1]!;
  const curCenter = cur.left + cur.width * 0.5;
  const nextCenter = next.left + next.width * 0.5;
  const center = curCenter + (nextCenter - curCenter) * frac;
  const width = cur.width + (next.width - cur.width) * frac;
  return center - width * 0.5;
}

/**
 * Pure release-target resolver for horizontal content-area carousel swipes (>30% threshold OR fast flick).
 */
export function resolveCarouselSwipeTarget({
  currentProgress,
  startIndex,
  maxIndex,
  velocityProgressPerSec,
  distanceThreshold = DEFAULT_CAROUSEL_DISTANCE_THRESHOLD,
  flickVelocityThreshold = DEFAULT_CAROUSEL_FLICK_VELOCITY,
  minFlickDisplacement = DEFAULT_CAROUSEL_MIN_FLICK_DISP,
}: ResolveCarouselSwipeTargetInput): number {
  if (maxIndex <= 0) return 0;
  const safeStart = clamp(Math.round(startIndex), 0, maxIndex);
  const delta = currentProgress - safeStart;

  if (Math.abs(delta) > distanceThreshold + 0.001) {
    if (Math.abs(delta) >= 1.3) {
      return clamp(Math.round(currentProgress), 0, maxIndex);
    }
    return clamp(safeStart + Math.sign(delta), 0, maxIndex);
  }

  if (
    Math.abs(velocityProgressPerSec) >= flickVelocityThreshold &&
    delta * Math.sign(velocityProgressPerSec) >= minFlickDisplacement
  ) {
    return clamp(safeStart + Math.sign(velocityProgressPerSec), 0, maxIndex);
  }

  return safeStart;
}

/**
 * Returns true if a pointer gesture originating on `target` should NOT be captured by the
 * horizontal content carousel (form controls, explicit opt-outs, or horizontally-scrollable tables/strips).
 */
export function shouldIgnoreCarouselSwipeTarget(
  target: EventTarget | null,
  stopBoundary: HTMLElement | null,
): boolean {
  if (!(target instanceof Element)) return false;
  let el: Element | null = target;
  while (el && el !== stopBoundary) {
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "OPTION") {
      return true;
    }
    if (el instanceof HTMLElement && el.isContentEditable) {
      return true;
    }
    if (
      el.hasAttribute("data-swipe-ignore") ||
      el.hasAttribute("data-nav-track") ||
      el.getAttribute("role") === "slider"
    ) {
      return true;
    }
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 2) {
      if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
        const overflowX = window.getComputedStyle(el).overflowX;
        if (overflowX === "auto" || overflowX === "scroll" || overflowX === "overlay") {
          return true;
        }
      }
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Computes compositor-only velocity-driven liquid stretch, area-preserving squash,
 * and leading-edge bias along the active orientation axis.
 */
export function computePillStretch(
  velocityPxPerSec: number,
  slotSize: number,
  enabled: boolean,
  orientation: NavPillOrientation = "horizontal",
): PillStretchFrame {
  if (!enabled || Math.abs(velocityPxPerSec) < 8 || slotSize <= 0) {
    return { scaleX: 1, scaleY: 1, leadOffsetPx: 0 };
  }
  const speed = Math.abs(velocityPxPerSec);
  const stretchDelta = 0.22 * Math.tanh(speed / 1150);
  const primaryScale = 1 + stretchDelta;
  const crossScale = Math.max(0.86, 1 / Math.pow(primaryScale, 0.62));
  const leadOffsetPx = Math.sign(velocityPxPerSec) * stretchDelta * slotSize * 0.22;
  if (orientation === "vertical") {
    return { scaleX: crossScale, scaleY: primaryScale, leadOffsetPx };
  }
  return { scaleX: primaryScale, scaleY: crossScale, leadOffsetPx };
}

export interface NavPillGeometrySnapshot {
  readonly trackWidth: number;
  readonly trackHeight: number;
  readonly pillLeft: number;
  readonly pillWidth: number;
  readonly pillTop: number;
  readonly pillHeight: number;
  readonly activeTab: NavTabRect;
}

export interface NavPillDragFrame {
  /** Primary-axis offset (left for horizontal, top for vertical). */
  readonly left: number;
  /** Primary-axis size (width for horizontal, height for vertical). */
  readonly width: number;
  readonly velocityPxPerSec: number;
}

export interface NavPillFlowEvent {
  readonly targetTab: NavTabRect;
  readonly initialVelocityPxPerSec: number;
  readonly isDragRelease: boolean;
}

export interface NavPillMotionFrame {
  /** Primary-axis offset (left for horizontal, top for vertical). */
  readonly left: number;
  /** Primary-axis size (width for horizontal, height for vertical). */
  readonly width: number;
  readonly velocityPxPerSec: number;
  readonly tabs: readonly NavTabRect[];
  /** True while actively dragging or springing; false once settled at rest. */
  readonly active: boolean;
}

/**
 * Shared zero-setState imperative sync bus connecting the mobile 3-panel content carousel
 * and MobileBottomNav Liquid Glass pill for bidirectional 1:1 gesture & spring synchronization.
 */
export interface MobileCarouselSyncBus {
  onPillMotionFrame:
    ((progress: number, velocityProgressPerSec: number, active: boolean) => void) | null;
  onCarouselMotionFrame:
    ((progress: number, velocityProgressPerSec: number, dragging: boolean) => void) | null;
  onCarouselReleaseSpring:
    | ((targetSlotIndex: number, velocityProgressPerSec: number, isDragRelease: boolean) => void)
    | null;
  onCarouselSettle: ((targetSlotIndex: number) => void) | null;
  ensurePrimaryTabsMounted: (() => void) | null;
}

export interface UseNavPillDragOptions {
  readonly trackRef: RefObject<HTMLElement | null>;
  readonly pillRef: RefObject<HTMLSpanElement | null>;
  readonly slotCount: number;
  /** Currently committed active slot index derived from app route. */
  readonly activeSlotIndex: number;
  /** Axis of travel: "horizontal" (mobile bottom nav) or "vertical" (desktop sidebar). */
  readonly orientation?: NavPillOrientation;
  /** Key that triggers immediate geometry re-measurement (e.g. uiMode or expanded). */
  readonly layoutKey: string;
  /** True when spring animation and velocity stretch should run. */
  readonly animate: boolean;
  /** True when velocity-based stretch/squash and subtle release bounce should run. */
  readonly liquidPhysics: boolean;
  /** Called once when the user crosses a tab boundary during an active drag. */
  readonly onBoundaryCross?: (slotIndex: number) => void;
  /** Called immediately whenever the pill center crosses into a new slot (>50% boundary) while dragging. */
  readonly onHoverSlotChange?: (slotIndex: number) => void;
  /**
   * Called once on drag release onto a target slot.
   * Return the slot index where the pill should visually settle (e.g. stay on activeSlotIndex
   * if releasing on the drawer button doesn't change the active route).
   */
  readonly onReleaseCommit: (targetSlot: number) => number;
  /** Optional imperative geometry sync hook (e.g. for WebGL overlay canvas). Zero setState. */
  readonly onGeometrySync?: (snapshot: NavPillGeometrySnapshot) => void;
  /** Optional imperative 1:1 drag frame hook (e.g. for WebGL droplet head tracking). Zero setState. */
  readonly onDragFrame?: (frame: NavPillDragFrame) => void;
  /** Optional imperative spring launch hook on tap or drag release. Zero setState. */
  readonly onFlowLaunch?: (event: NavPillFlowEvent) => void;
  /** Optional imperative per-frame motion hook fired during pill drag, spring, and settle. Zero setState. */
  readonly onMotionFrame?: (frame: NavPillMotionFrame) => void;
}

export interface UseNavPillDragResult {
  /** Animate the pill to `slotIndex` on tap and mark it as a pending route commit. */
  readonly animateToSlot: (slotIndex: number, expectRouteChange: boolean) => void;
  /** Returns true briefly after a drag finishes so the trailing click event is suppressed. */
  readonly shouldSuppressClick: () => boolean;
  /** True while the user is actively dragging the pill (reads ref, zero re-renders). */
  readonly isDraggingRef: RefObject<boolean>;
  /** Synchronize the pill 1:1 from an external continuous carousel progress (0..primaryCount-1). */
  readonly syncExternalProgress: (
    progress: number,
    velocityProgressPerSec: number,
    dragging: boolean,
    primaryCount?: number,
  ) => void;
  /** Notify the pill & WebGL Waterline that an external carousel release spring has started toward `targetSlot`. */
  readonly commitExternalSpring: (
    targetSlot: number,
    velocityProgressPerSec: number,
    isDragRelease: boolean,
    primaryCount?: number,
  ) => void;
  /** Snap pill cleanly at rest after an external carousel spring settles on `targetSlot`. */
  readonly settleExternalSlot: (targetSlot: number) => void;
}

interface VelocitySample {
  readonly x: number;
  readonly t: number;
}

interface PointerSession {
  readonly pointerId: number;
  readonly startClientX: number;
  readonly startSlot: number;
  readonly grabOffsetPx: number;
  readonly caughtInFlight: boolean;
  lastLocalX: number;
  lastTs: number;
  dragEngaged: boolean;
  hoveredSlot: number;
  samples: VelocitySample[];
}

interface PendingCommit {
  targetSlot: number;
  supersededSlots: Set<number>;
  timerId: number | null;
}

type MotionMode = "idle" | "dragging" | "release-spring" | "tap-spring";

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * GPU-only, zero-setState drag + damped-spring controller for the mobile bottom nav pill.
 * - Track phase: 1:1 finger tracking with elastic edge rubber-banding, passive pointer listeners,
 *   pointer capture, multi-touch guard, and ResizeObserver-cached tab geometry.
 * - Release phase: damped harmonic spring seeded with actual release velocity, slight bounce (0.1-0.3),
 *   and velocity-driven directional stretch & squash written directly via `transform: translate3d(...) scale3d(...)`.
 * - Dynamic `will-change: transform` is applied strictly while moving and cleared immediately at rest.
 */
export function useNavPillDrag({
  trackRef,
  pillRef,
  slotCount,
  activeSlotIndex,
  orientation = "horizontal",
  layoutKey,
  animate,
  liquidPhysics,
  onBoundaryCross,
  onHoverSlotChange,
  onReleaseCommit,
  onGeometrySync,
  onDragFrame,
  onFlowLaunch,
  onMotionFrame,
}: UseNavPillDragOptions): UseNavPillDragResult {
  const isDraggingRef = useRef(false);
  const externalDrivenRef = useRef(false);

  const tabsRef = useRef<NavTabRect[]>([]);
  const trackOriginRef = useRef(0);
  const measuredRef = useRef(false);

  const springRef = useRef<SpringState>({ x: 0, v: 0 });
  const targetXRef = useRef(0);
  const sizeSpringRef = useRef<SpringState>({ x: 0, v: 0 });
  const targetSizeRef = useRef(0);
  const baseDomSizeRef = useRef(0);
  const stretchVelStateRef = useRef<SpringState>({ x: 0, v: 0 });
  const dragVelocityRef = useRef(0);
  const modeRef = useRef<MotionMode>("idle");
  const rafIdRef = useRef(0);
  const lastFrameTsRef = useRef(0);
  const willChangeOnRef = useRef(false);

  const visualSlotRef = useRef(activeSlotIndex);
  const prevExternalSlotRef = useRef(activeSlotIndex);
  const pendingCommitRef = useRef<PendingCommit | null>(null);
  const sessionRef = useRef<PointerSession | null>(null);
  const suppressClickUntilRef = useRef(0);

  // Keep latest options accessible to passive listeners & rAF without rebinding listeners
  const optionsRef = useRef({
    slotCount,
    activeSlotIndex,
    orientation,
    animate,
    liquidPhysics,
    onBoundaryCross,
    onHoverSlotChange,
    onReleaseCommit,
    onGeometrySync,
    onDragFrame,
    onFlowLaunch,
    onMotionFrame,
  });
  useLayoutEffect(() => {
    optionsRef.current = {
      slotCount,
      activeSlotIndex,
      orientation,
      animate,
      liquidPhysics,
      onBoundaryCross,
      onHoverSlotChange,
      onReleaseCommit,
      onGeometrySync,
      onDragFrame,
      onFlowLaunch,
      onMotionFrame,
    };
  }, [
    slotCount,
    activeSlotIndex,
    orientation,
    animate,
    liquidPhysics,
    onBoundaryCross,
    onHoverSlotChange,
    onReleaseCommit,
    onGeometrySync,
    onDragFrame,
    onFlowLaunch,
    onMotionFrame,
  ]);

  const setWillChange = useCallback(
    (active: boolean) => {
      const pill = pillRef.current;
      if (!pill) return;
      if (active && !willChangeOnRef.current) {
        pill.style.willChange = "transform";
        willChangeOnRef.current = true;
      } else if (!active && willChangeOnRef.current) {
        pill.style.willChange = "";
        willChangeOnRef.current = false;
      }
    },
    [pillRef],
  );

  const stopLoop = useCallback(() => {
    if (rafIdRef.current && typeof window !== "undefined") {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = 0;
    }
    modeRef.current = "idle";
    dragVelocityRef.current = 0;
    springRef.current.v = 0;
    sizeSpringRef.current.v = 0;
    stretchVelStateRef.current.x = 0;
    stretchVelStateRef.current.v = 0;
    setWillChange(false);
  }, [setWillChange]);

  const applyPillSize = useCallback(
    (sizePx: number) => {
      const pill = pillRef.current;
      if (!pill || sizePx <= 0) return;
      baseDomSizeRef.current = sizePx;
      if (optionsRef.current.orientation === "vertical") {
        pill.style.height = `${sizePx.toFixed(2)}px`;
      } else {
        pill.style.width = `${sizePx.toFixed(2)}px`;
      }
    },
    [pillRef],
  );

  const paintPill = useCallback(
    (posPx: number, sizePx: number, stretchVelocity: number) => {
      const pill = pillRef.current;
      if (!pill) return;
      const tabs = tabsRef.current;
      const orient = optionsRef.current.orientation;
      const isVertical = orient === "vertical";
      const fallbackSize = tabs[visualSlotRef.current]?.width ?? tabs[0]?.width ?? 0;
      const effectiveSize = sizePx > 0 ? sizePx : fallbackSize;

      if (!measuredRef.current || effectiveSize <= 0) {
        pill.style.transform = isVertical
          ? `translate3d(0, ${visualSlotRef.current * 100}%, 0)`
          : `translate3d(${visualSlotRef.current * 100}%, 0, 0)`;
        return;
      }

      const stretchEnabled =
        optionsRef.current.animate && optionsRef.current.liquidPhysics && !prefersReducedMotion();

      const { scaleX, scaleY, leadOffsetPx } = computePillStretch(
        stretchVelocity,
        effectiveSize,
        stretchEnabled,
        orient,
      );

      // GPU-composited size morph around transform-origin: center center (0 layout reflow per frame).
      // Shifting translate by (effectiveSize - baseSize) * 0.5 aligns the scaled visual top/left to exact `posPx`.
      const baseSize = baseDomSizeRef.current > 0 ? baseDomSizeRef.current : effectiveSize;
      const morphScale = baseSize > 0 ? clamp(effectiveSize / baseSize, 0.25, 4) : 1;
      const centerAlignedPos = posPx + (effectiveSize - baseSize) * 0.5;
      const drawPos = centerAlignedPos + leadOffsetPx;

      const finalScaleX = isVertical ? scaleX : scaleX * morphScale;
      const finalScaleY = isVertical ? scaleY * morphScale : scaleY;

      const translate = isVertical
        ? `translate3d(0, ${drawPos.toFixed(2)}px, 0)`
        : `translate3d(${drawPos.toFixed(2)}px, 0, 0)`;

      if (Math.abs(finalScaleX - 1) < 0.001 && Math.abs(finalScaleY - 1) < 0.001) {
        pill.style.transform = translate;
      } else {
        pill.style.transform = `${translate} scale3d(${finalScaleX.toFixed(4)}, ${finalScaleY.toFixed(4)}, 1)`;
      }
    },
    [pillRef],
  );

  const emitMotionFrame = useCallback(
    (left: number, width: number, vel: number, active: boolean) => {
      const tabs = tabsRef.current;
      if (tabs.length === 0) return;
      optionsRef.current.onMotionFrame?.({
        left,
        width,
        velocityPxPerSec: vel,
        tabs,
        active,
      });
    },
    [],
  );

  const snapPillToSlot = useCallback(
    (slotIndex: number, emitMotion = true) => {
      const safeSlot = clamp(slotIndex, 0, Math.max(0, optionsRef.current.slotCount - 1));
      visualSlotRef.current = safeSlot;
      stopLoop();
      const tab = tabsRef.current[safeSlot];
      if (tab && measuredRef.current) {
        springRef.current.x = tab.left;
        targetXRef.current = tab.left;
        sizeSpringRef.current.x = tab.width;
        targetSizeRef.current = tab.width;
        applyPillSize(tab.width);
        paintPill(tab.left, tab.width, 0);
        if (emitMotion) {
          emitMotionFrame(tab.left, tab.width, 0, false);
        }
      } else {
        paintPill(0, 0, 0);
      }
    },
    [applyPillSize, emitMotionFrame, paintPill, stopLoop],
  );

  const measureGeometry = useCallback(
    (syncPosition: boolean) => {
      const track = trackRef.current;
      const pill = pillRef.current;
      if (!track || !pill) return;

      const isVertical = optionsRef.current.orientation === "vertical";
      const trackRect = track.getBoundingClientRect();
      const slottedButtons = track.querySelectorAll<HTMLButtonElement>("button[data-nav-slot]");
      const buttons =
        slottedButtons.length > 0
          ? slottedButtons
          : track.querySelectorAll<HTMLButtonElement>(":scope > button");
      const trackSpan = isVertical ? trackRect.height : trackRect.width;

      if (trackSpan <= 0 || buttons.length === 0) {
        measuredRef.current = false;
        if (syncPosition && !isDraggingRef.current) {
          const pct = `${(100 / Math.max(1, optionsRef.current.slotCount)).toFixed(4)}%`;
          if (isVertical) {
            pill.style.height = pct;
            pill.style.transform = `translate3d(0, ${visualSlotRef.current * 100}%, 0)`;
          } else {
            pill.style.width = pct;
            pill.style.transform = `translate3d(${visualSlotRef.current * 100}%, 0, 0)`;
          }
        }
        return;
      }

      const contentLeft = trackRect.left + track.clientLeft;
      const contentTop = trackRect.top + track.clientTop;
      const contentOrigin = isVertical ? contentTop : contentLeft;
      const nextTabs: NavTabRect[] = [];
      let totalBtnSpan = 0;
      for (let i = 0; i < buttons.length; i += 1) {
        const rect = buttons[i]!.getBoundingClientRect();
        const start = isVertical ? rect.top - contentOrigin : rect.left - contentOrigin;
        const size = isVertical ? rect.height : rect.width;
        totalBtnSpan += size;
        nextTabs.push({
          left: start,
          width: size,
        });
      }
      // Graceful jsdom fallback when container rect is mocked but child buttons report 0px
      if (totalBtnSpan <= 0 && trackSpan > 0) {
        const slotSpan = trackSpan / buttons.length;
        for (let i = 0; i < buttons.length; i += 1) {
          nextTabs[i] = { left: i * slotSpan, width: slotSpan };
        }
      }

      tabsRef.current = nextTabs;
      trackOriginRef.current = contentOrigin;
      measuredRef.current = true;

      const activeTab = nextTabs[clamp(visualSlotRef.current, 0, nextTabs.length - 1)];
      if (activeTab) {
        const isIdle =
          !isDraggingRef.current && !externalDrivenRef.current && modeRef.current === "idle";
        if (isIdle || baseDomSizeRef.current <= 0) {
          applyPillSize(activeTab.width);
          sizeSpringRef.current.x = activeTab.width;
          targetSizeRef.current = activeTab.width;
        }
        if (syncPosition && isIdle) {
          springRef.current.x = activeTab.left;
          targetXRef.current = activeTab.left;
          paintPill(activeTab.left, activeTab.width, 0);
        } else if (modeRef.current === "release-spring" || modeRef.current === "tap-spring") {
          targetXRef.current = activeTab.left;
          targetSizeRef.current = activeTab.width;
        }
        const pillRect = pill.getBoundingClientRect();
        optionsRef.current.onGeometrySync?.({
          trackWidth: track.clientWidth,
          trackHeight: track.clientHeight,
          pillLeft: pillRect.left - contentLeft,
          pillWidth: pillRect.width,
          pillTop: pillRect.top - contentTop,
          pillHeight: pillRect.height,
          activeTab,
        });
      }
    },
    [applyPillSize, paintPill, pillRef, trackRef],
  );

  const tickRef = useRef<(now: number) => void>(() => {});

  useLayoutEffect(() => {
    const runFrame = (now: number) => {
      rafIdRef.current = 0;
      const dt = Math.min(0.032, Math.max(0.004, (now - lastFrameTsRef.current) / 1000 || 0.016));
      lastFrameTsRef.current = now;

      const mode = modeRef.current;
      const stretchEnabled =
        optionsRef.current.animate && optionsRef.current.liquidPhysics && !prefersReducedMotion();

      if (mode === "dragging") {
        // Exponential decay of measured drag velocity when the finger holds still
        dragVelocityRef.current *= Math.exp(-dt / 0.065);
        const stretchTarget = stretchEnabled ? dragVelocityRef.current : 0;
        const stretchMoving = stepSpring(stretchVelStateRef.current, stretchTarget, 24, 0.78, dt);

        paintPill(springRef.current.x, sizeSpringRef.current.x, stretchVelStateRef.current.x);

        if (
          stretchMoving ||
          Math.abs(dragVelocityRef.current) > 4 ||
          Math.abs(stretchVelStateRef.current.x) > 4
        ) {
          rafIdRef.current = window.requestAnimationFrame(runFrame);
        }
        return;
      }

      if (mode === "release-spring" || mode === "tap-spring") {
        // Release phase uses subtle bounce (zeta 0.68 ≈ bounce 0.22);
        // tap uses crisp high damping (zeta 0.88); profesional/non-liquid uses critical damping (1.0).
        const isLiquid = optionsRef.current.liquidPhysics;
        const omega = !isLiquid ? 34 : mode === "release-spring" ? 25 : 27;
        const zeta = !isLiquid ? 1.0 : mode === "release-spring" ? 0.68 : 0.88;

        const posMoving = stepSpring(springRef.current, targetXRef.current, omega, zeta, dt);
        const sizeMoving = stepSpring(
          sizeSpringRef.current,
          targetSizeRef.current,
          omega,
          zeta,
          dt,
        );
        const stretchTarget = stretchEnabled ? springRef.current.v * 0.72 : 0;
        const stretchMoving = stepSpring(stretchVelStateRef.current, stretchTarget, 26, 0.82, dt);

        const posClose =
          !posMoving ||
          (Math.abs(springRef.current.x - targetXRef.current) < 0.25 &&
            Math.abs(springRef.current.v) < 6);
        const sizeClose =
          !sizeMoving ||
          (Math.abs(sizeSpringRef.current.x - targetSizeRef.current) < 0.25 &&
            Math.abs(sizeSpringRef.current.v) < 6);
        const stretchClose = !stretchMoving || Math.abs(stretchVelStateRef.current.x) < 6;

        if (posClose && sizeClose && stretchClose) {
          springRef.current.x = targetXRef.current;
          springRef.current.v = 0;
          sizeSpringRef.current.x = targetSizeRef.current;
          sizeSpringRef.current.v = 0;
          stretchVelStateRef.current.x = 0;
          stretchVelStateRef.current.v = 0;
          if (Math.abs(baseDomSizeRef.current - targetSizeRef.current) > 0.25) {
            applyPillSize(targetSizeRef.current);
          }
          paintPill(targetXRef.current, targetSizeRef.current, 0);
          emitMotionFrame(targetXRef.current, targetSizeRef.current, 0, false);
          modeRef.current = "idle";
          setWillChange(false);
          return;
        }

        paintPill(springRef.current.x, sizeSpringRef.current.x, stretchVelStateRef.current.x);
        emitMotionFrame(springRef.current.x, sizeSpringRef.current.x, springRef.current.v, true);
        rafIdRef.current = window.requestAnimationFrame(runFrame);
        return;
      }

      setWillChange(false);
    };

    tickRef.current = runFrame;
  }, [applyPillSize, emitMotionFrame, paintPill, setWillChange]);

  const ensureLoopRunning = useCallback(() => {
    if (rafIdRef.current || typeof window === "undefined") return;
    if (typeof window.requestAnimationFrame !== "function") {
      if (modeRef.current === "release-spring" || modeRef.current === "tap-spring") {
        springRef.current.x = targetXRef.current;
        springRef.current.v = 0;
        sizeSpringRef.current.x = targetSizeRef.current;
        sizeSpringRef.current.v = 0;
        applyPillSize(targetSizeRef.current);
        modeRef.current = "idle";
      }
      paintPill(springRef.current.x, sizeSpringRef.current.x, 0);
      emitMotionFrame(springRef.current.x, sizeSpringRef.current.x, 0, false);
      setWillChange(false);
      return;
    }
    lastFrameTsRef.current = performance.now();
    rafIdRef.current = window.requestAnimationFrame((now) => tickRef.current(now));
  }, [applyPillSize, emitMotionFrame, paintPill, setWillChange]);

  const launchSpringToSlot = useCallback(
    (slotIndex: number, springKind: "release-spring" | "tap-spring", initialVelocity?: number) => {
      const safeSlot = clamp(slotIndex, 0, Math.max(0, optionsRef.current.slotCount - 1));
      visualSlotRef.current = safeSlot;
      externalDrivenRef.current = false;

      const shouldAnimate = optionsRef.current.animate && !prefersReducedMotion();
      if (!measuredRef.current) {
        measureGeometry(false);
      }

      const tab = tabsRef.current[safeSlot];
      if (!tab || !measuredRef.current || !shouldAnimate) {
        snapPillToSlot(safeSlot);
        return;
      }

      // Preserve current visual size so GPU scale morphs smoothly without frame-0 height blink
      if (sizeSpringRef.current.x <= 0) {
        sizeSpringRef.current.x = baseDomSizeRef.current > 0 ? baseDomSizeRef.current : tab.width;
      }
      if (baseDomSizeRef.current <= 0) {
        applyPillSize(sizeSpringRef.current.x);
      }

      targetXRef.current = tab.left;
      targetSizeRef.current = tab.width;
      if (initialVelocity !== undefined) {
        springRef.current.v = clamp(initialVelocity, -2800, 2800);
      }

      if (
        Math.abs(springRef.current.x - tab.left) < 0.4 &&
        Math.abs(sizeSpringRef.current.x - tab.width) < 0.4 &&
        Math.abs(springRef.current.v) < 8 &&
        Math.abs(sizeSpringRef.current.v) < 8 &&
        Math.abs(stretchVelStateRef.current.x) < 8
      ) {
        snapPillToSlot(safeSlot);
        return;
      }

      modeRef.current = springKind;
      setWillChange(true);
      optionsRef.current.onFlowLaunch?.({
        targetTab: tab,
        initialVelocityPxPerSec: springRef.current.v,
        isDragRelease: springKind === "release-spring",
      });
      ensureLoopRunning();
    },
    [applyPillSize, ensureLoopRunning, measureGeometry, setWillChange, snapPillToSlot],
  );

  const clearPendingCommit = useCallback(() => {
    const pending = pendingCommitRef.current;
    if (
      pending?.timerId !== null &&
      pending?.timerId !== undefined &&
      typeof window !== "undefined"
    ) {
      window.clearTimeout(pending.timerId);
    }
    pendingCommitRef.current = null;
  }, []);

  const registerPendingCommit = useCallback(
    (targetSlot: number) => {
      const prevPending = pendingCommitRef.current;
      const superseded = new Set<number>(prevPending ? prevPending.supersededSlots : []);
      superseded.add(optionsRef.current.activeSlotIndex);
      if (prevPending && prevPending.targetSlot !== targetSlot) {
        superseded.add(prevPending.targetSlot);
      }
      if (
        prevPending?.timerId !== null &&
        prevPending?.timerId !== undefined &&
        typeof window !== "undefined"
      ) {
        window.clearTimeout(prevPending.timerId);
      }

      const timerId =
        typeof window !== "undefined"
          ? window.setTimeout(() => {
              const current = pendingCommitRef.current;
              if (!current || current.targetSlot !== targetSlot) return;
              pendingCommitRef.current = null;
              if (
                !isDraggingRef.current &&
                optionsRef.current.activeSlotIndex !== visualSlotRef.current
              ) {
                launchSpringToSlot(optionsRef.current.activeSlotIndex, "tap-spring");
              }
            }, PENDING_COMMIT_TIMEOUT_MS)
          : null;

      pendingCommitRef.current = {
        targetSlot,
        supersededSlots: superseded,
        timerId,
      };
    },
    [launchSpringToSlot],
  );

  const animateToSlot = useCallback(
    (slotIndex: number, expectRouteChange: boolean) => {
      const safeSlot = clamp(slotIndex, 0, Math.max(0, optionsRef.current.slotCount - 1));
      if (expectRouteChange && safeSlot !== optionsRef.current.activeSlotIndex) {
        registerPendingCommit(safeSlot);
      }
      launchSpringToSlot(safeSlot, "tap-spring");
    },
    [launchSpringToSlot, registerPendingCommit],
  );

  const clearClickSuppression = useCallback(() => {
    suppressClickUntilRef.current = 0;
  }, []);

  const armClickSuppression = useCallback(() => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    suppressClickUntilRef.current = now + GHOST_CLICK_SUPPRESS_MS;
  }, []);

  const shouldSuppressClick = useCallback(() => {
    if (suppressClickUntilRef.current <= 0) return false;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    return now < suppressClickUntilRef.current;
  }, []);

  // Measure tab geometry once via ResizeObserver + layoutKey transitions (zero move-time layout reads)
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track || typeof window === "undefined") return undefined;

    measureGeometry(true);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(() => {
        measureGeometry(true);
      });
      ro.observe(track);
    }

    const handleResize = () => measureGeometry(true);
    window.addEventListener("resize", handleResize, { passive: true });
    window.addEventListener("orientationchange", handleResize, { passive: true });

    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
    };
  }, [layoutKey, measureGeometry, trackRef]);

  const syncExternalProgress = useCallback(
    (progress: number, velocityProgressPerSec: number, dragging: boolean, primaryCount = 3) => {
      if (isDraggingRef.current) return;
      if (!measuredRef.current) {
        measureGeometry(false);
      }
      const tabs = tabsRef.current;
      if (tabs.length === 0) return;

      externalDrivenRef.current = true;
      if (rafIdRef.current && typeof window !== "undefined") {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      modeRef.current = "idle";

      const tabStep =
        tabs.length >= 2
          ? Math.max(
              1,
              tabs[1]!.left + tabs[1]!.width * 0.5 - (tabs[0]!.left + tabs[0]!.width * 0.5),
            )
          : (tabs[0]?.width ?? 90);
      const pillLeft = carouselProgressToPillLeft(progress, tabs, primaryCount);
      const clampedIdx = clamp(Math.round(progress), 0, Math.min(primaryCount, tabs.length) - 1);
      const pillSize = tabs[clampedIdx]?.width ?? tabs[0]!.width;
      const pillVel = clamp(velocityProgressPerSec * tabStep, -2800, 2800);

      springRef.current.x = pillLeft;
      springRef.current.v = pillVel;
      targetXRef.current = pillLeft;
      sizeSpringRef.current.x = pillSize;
      targetSizeRef.current = pillSize;
      if (baseDomSizeRef.current <= 0) {
        applyPillSize(pillSize);
      }

      const track = trackRef.current;
      if (track) {
        if (dragging) {
          track.dataset.dragging = "true";
        } else {
          delete track.dataset.dragging;
        }
      }
      setWillChange(true);

      const stretchEnabled =
        optionsRef.current.animate && optionsRef.current.liquidPhysics && !prefersReducedMotion();
      const targetStretch = stretchEnabled ? pillVel * 0.72 : 0;
      stretchVelStateRef.current.x = stretchVelStateRef.current.x * 0.45 + targetStretch * 0.55;
      paintPill(pillLeft, pillSize, stretchVelStateRef.current.x);

      if (dragging) {
        optionsRef.current.onDragFrame?.({
          left: pillLeft,
          width: pillSize,
          velocityPxPerSec: pillVel,
        });
      }
    },
    [applyPillSize, measureGeometry, paintPill, setWillChange, trackRef],
  );

  const commitExternalSpring = useCallback(
    (
      targetSlot: number,
      velocityProgressPerSec: number,
      isDragRelease: boolean,
      primaryCount = 3,
    ) => {
      if (isDraggingRef.current) return;
      if (!measuredRef.current) {
        measureGeometry(false);
      }
      const tabs = tabsRef.current;
      const safeSlot = clamp(targetSlot, 0, Math.max(0, Math.min(primaryCount, tabs.length) - 1));
      visualSlotRef.current = safeSlot;
      externalDrivenRef.current = true;
      if (safeSlot !== optionsRef.current.activeSlotIndex) {
        registerPendingCommit(safeSlot);
      }
      const track = trackRef.current;
      if (track) {
        delete track.dataset.dragging;
      }
      const targetTab = tabs[safeSlot];
      if (!targetTab) return;
      const tabStep =
        tabs.length >= 2
          ? Math.max(
              1,
              tabs[1]!.left + tabs[1]!.width * 0.5 - (tabs[0]!.left + tabs[0]!.width * 0.5),
            )
          : targetTab.width;
      optionsRef.current.onFlowLaunch?.({
        targetTab,
        initialVelocityPxPerSec: clamp(velocityProgressPerSec * tabStep, -2800, 2800),
        isDragRelease,
      });
    },
    [measureGeometry, registerPendingCommit, trackRef],
  );

  const settleExternalSlot = useCallback(
    (targetSlot: number) => {
      externalDrivenRef.current = false;
      const track = trackRef.current;
      if (track) {
        delete track.dataset.dragging;
      }
      if (
        pendingCommitRef.current?.targetSlot === targetSlot &&
        optionsRef.current.activeSlotIndex === targetSlot
      ) {
        clearPendingCommit();
      }
      snapPillToSlot(targetSlot, false);
    },
    [clearPendingCommit, snapPillToSlot, trackRef],
  );

  // Reconcile external route changes -> pill cleanly without ever snapping back during transitions or drag
  useEffect(() => {
    const prevSlot = prevExternalSlotRef.current;
    prevExternalSlotRef.current = activeSlotIndex;

    const pending = pendingCommitRef.current;
    if (pending && activeSlotIndex === pending.targetSlot) {
      clearPendingCommit();
    }

    if (isDraggingRef.current || externalDrivenRef.current) return;

    if (pending) {
      if (activeSlotIndex === pending.targetSlot) {
        return;
      }
      if (activeSlotIndex === prevSlot || pending.supersededSlots.has(activeSlotIndex)) {
        return;
      }
      clearPendingCommit();
      launchSpringToSlot(activeSlotIndex, "tap-spring");
      return;
    }

    if (activeSlotIndex !== visualSlotRef.current) {
      launchSpringToSlot(activeSlotIndex, "tap-spring");
    }
  }, [activeSlotIndex, clearPendingCommit, launchSpringToSlot]);

  // Immediately settle cleanly when animation is toggled off (instant mode)
  useEffect(() => {
    if (!animate && !isDraggingRef.current) {
      snapPillToSlot(visualSlotRef.current);
    }
  }, [animate, snapPillToSlot]);

  // Passive pointer gesture listeners (1:1 track, pointer capture, multi-touch guard, interruptible)
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return undefined;

    const computeReleaseVelocity = (samples: readonly VelocitySample[], now: number): number => {
      if (samples.length < 2) return 0;
      const latest = samples[samples.length - 1]!;
      // If pointer stopped moving for >75ms before release, velocity is 0 (no false flick)
      if (now - latest.t > VELOCITY_WINDOW_MS) return 0;
      let oldest = samples[0]!;
      for (let i = samples.length - 2; i >= 0; i -= 1) {
        const s = samples[i]!;
        oldest = s;
        if (latest.t - s.t >= 24) break;
      }
      const dtSec = (latest.t - oldest.t) / 1000;
      if (dtSec < 0.004) return dragVelocityRef.current;
      return clamp((latest.x - oldest.x) / dtSec, -2800, 2800);
    };

    let windowListenersAttached = false;

    const detachWindowListeners = () => {
      if (!windowListenersAttached || typeof window === "undefined") return;
      windowListenersAttached = false;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
    };

    const attachWindowListeners = () => {
      if (windowListenersAttached || typeof window === "undefined") return;
      windowListenersAttached = true;
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("pointerup", onPointerUp, { passive: true });
      window.addEventListener("pointercancel", onPointerCancel, { passive: true });
    };

    const onPointerDown = (event: PointerEvent) => {
      // Any new pointerdown starts a fresh tap/drag; clear stale post-drag click suppression immediately
      clearClickSuppression();
      // Multi-touch guard: ignore secondary pointers while one pointer is already active
      if (sessionRef.current !== null) return;
      if (event.pointerType && event.isPrimary === false) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;

      // Refresh track origin once on pointerdown (0 move-time reflows) in case safe-area/keyboard moved the bar
      if (!measuredRef.current) {
        measureGeometry(true);
      } else {
        const rect = track.getBoundingClientRect();
        const isVertical = optionsRef.current.orientation === "vertical";
        const span = isVertical ? rect.height : rect.width;
        if (span > 0) {
          trackOriginRef.current = isVertical
            ? rect.top + track.clientTop
            : rect.left + track.clientLeft;
        }
      }

      const tabs = tabsRef.current;
      if (tabs.length === 0) return;

      const now = performance.now();
      const isVertical = optionsRef.current.orientation === "vertical";
      const clientCoord = isVertical ? event.clientY : event.clientX;
      const localPos = clientCoord - trackOriginRef.current;
      const currentSlot = clamp(visualSlotRef.current, 0, tabs.length - 1);
      const pillSize =
        sizeSpringRef.current.x > 0 ? sizeSpringRef.current.x : tabs[currentSlot]!.width;
      const pillCenter = springRef.current.x + pillSize / 2;
      const startedInPill = Math.abs(localPos - pillCenter) <= pillSize * 0.65;
      const caughtInFlight =
        startedInPill && (modeRef.current === "release-spring" || modeRef.current === "tap-spring");

      externalDrivenRef.current = false;

      if (caughtInFlight) {
        // Interrupt mid-flight spring right under the finger so the user catches the glass lens
        if (rafIdRef.current && typeof window !== "undefined") {
          window.cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = 0;
        }
        modeRef.current = "idle";
        springRef.current.v = 0;
        sizeSpringRef.current.v = 0;
      }

      sessionRef.current = {
        pointerId: event.pointerId,
        startClientX: clientCoord,
        startSlot: currentSlot,
        grabOffsetPx: startedInPill ? localPos - pillCenter : 0,
        caughtInFlight,
        lastLocalX: localPos,
        lastTs: now,
        dragEngaged: false,
        hoveredSlot: currentSlot,
        samples: [{ x: localPos, t: now }],
      };
      attachWindowListeners();
    };

    const onPointerMove = (event: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;

      const tabs = tabsRef.current;
      if (tabs.length === 0) return;

      const now = performance.now();
      const isVertical = optionsRef.current.orientation === "vertical";
      const clientCoord = isVertical ? event.clientY : event.clientX;
      const localPos = clientCoord - trackOriginRef.current;

      if (!session.dragEngaged) {
        if (Math.abs(clientCoord - session.startClientX) < DRAG_SLOP_PX) return;
        session.dragEngaged = true;
        isDraggingRef.current = true;
        modeRef.current = "dragging";
        track.dataset.dragging = "true";
        setWillChange(true);
        optionsRef.current.onHoverSlotChange?.(session.hoveredSlot);
        // On touch pointers, Chromium Android WebView already grants implicit pointer capture to the
        // touched child `<button>` and bubbles pointermove/pointerup/pointercancel to `window`.
        // Skipping `setPointerCapture` on touch avoids triggering capture-transfer `lostpointercapture`
        // interrupts on Android WebView while keeping `window` tracking rock-solid even outside the bar.
        if (event.pointerType !== "touch") {
          try {
            track.setPointerCapture(event.pointerId);
          } catch {
            // Synthetic or unsupported pointer capture environments
          }
        }
      }

      const firstTab = tabs[0]!;
      const lastTab = tabs[tabs.length - 1]!;
      const firstCenter = firstTab.left + firstTab.width * 0.5;
      const lastCenter = lastTab.left + lastTab.width * 0.5;
      const rawCenter = localPos - session.grabOffsetPx;
      const clampedCenter = applyNavRubberBand(rawCenter, firstCenter, lastCenter);
      const smoothSize = interpolateNavPillSize(clampedCenter, tabs);
      const nextPos = clampedCenter - smoothSize * 0.5;

      const dtSec = Math.max(0.008, (now - session.lastTs) / 1000);
      const instVel = clamp((localPos - session.lastLocalX) / dtSec, -3000, 3000);
      dragVelocityRef.current = dragVelocityRef.current * 0.42 + instVel * 0.58;
      session.lastLocalX = localPos;
      session.lastTs = now;

      session.samples.push({ x: localPos, t: now });
      while (
        session.samples.length > 8 ||
        (session.samples.length > 2 && now - session.samples[0]!.t > VELOCITY_WINDOW_MS)
      ) {
        session.samples.shift();
      }

      // 1:1 tracking position & continuous interpolated size (zero layout reflow while pointer down)
      springRef.current.x = nextPos;
      springRef.current.v = dragVelocityRef.current;
      sizeSpringRef.current.x = smoothSize;
      targetSizeRef.current = smoothSize;

      const nextHovered = resolveNavPillSlotIndex(clampedCenter, tabs, session.hoveredSlot);
      if (nextHovered !== session.hoveredSlot) {
        session.hoveredSlot = nextHovered;
        visualSlotRef.current = nextHovered;
        optionsRef.current.onBoundaryCross?.(nextHovered);
        optionsRef.current.onHoverSlotChange?.(nextHovered);
      }

      optionsRef.current.onDragFrame?.({
        left: nextPos,
        width: smoothSize,
        velocityPxPerSec: dragVelocityRef.current,
      });
      emitMotionFrame(nextPos, smoothSize, dragVelocityRef.current, true);

      const stretchEnabled =
        optionsRef.current.animate && optionsRef.current.liquidPhysics && !prefersReducedMotion();

      paintPill(nextPos, smoothSize, stretchEnabled ? stretchVelStateRef.current.x : 0);
      if (stretchEnabled) {
        // Coalesce velocity stretch spring inside the self-stopping rAF loop
        ensureLoopRunning();
      }
    };

    const finishPointer = (event: PointerEvent, cancelled: boolean) => {
      const session = sessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      sessionRef.current = null;
      detachWindowListeners();

      try {
        if (track.hasPointerCapture(event.pointerId)) {
          track.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }

      if (!session.dragEngaged) {
        if (session.caughtInFlight) {
          launchSpringToSlot(visualSlotRef.current, "release-spring", 0);
        }
        return;
      }

      isDraggingRef.current = false;
      delete track.dataset.dragging;
      const now = performance.now();
      armClickSuppression();

      const tabs = tabsRef.current;
      const pillSize =
        sizeSpringRef.current.x > 0
          ? sizeSpringRef.current.x
          : (tabs[session.hoveredSlot]?.width ??
            tabs[session.startSlot]?.width ??
            tabs[0]?.width ??
            0);
      // Even if Android OS sends pointercancel after the user already dragged past a tab boundary,
      // settle cleanly to the tab under the current pill position (with velocity = 0, no flick)
      // rather than brutally snapping back to the previous tab.
      const releaseVel = cancelled ? 0 : computeReleaseVelocity(session.samples, now);

      const targetSlot = resolveNavPillReleaseTarget({
        pillLeft: springRef.current.x,
        pillWidth: pillSize,
        tabs,
        startIndex: session.startSlot,
        velocityPxPerSec: releaseVel,
      });

      const settledSlot = optionsRef.current.onReleaseCommit(targetSlot);

      if (settledSlot !== optionsRef.current.activeSlotIndex) {
        registerPendingCommit(settledSlot);
      } else {
        clearPendingCommit();
      }

      launchSpringToSlot(settledSlot, "release-spring", releaseVel);
    };

    const onPointerUp = (event: PointerEvent) => finishPointer(event, false);
    const onPointerCancel = (event: PointerEvent) => finishPointer(event, true);

    // Non-passive touchmove guard on the nav track prevents OEM Android WebViews from stealing
    // touch gestures for scroll/edge-overscroll/long-press callouts while the user holds & slides.
    const onTouchMove = (event: TouchEvent) => {
      if (sessionRef.current !== null && event.cancelable) {
        event.preventDefault();
      }
    };
    const onContextMenu = (event: Event) => {
      event.preventDefault();
    };
    const onDragStart = (event: Event) => {
      event.preventDefault();
    };

    track.addEventListener("pointerdown", onPointerDown, { passive: true });
    track.addEventListener("touchmove", onTouchMove, { passive: false });
    track.addEventListener("contextmenu", onContextMenu);
    track.addEventListener("dragstart", onDragStart);

    return () => {
      detachWindowListeners();
      track.removeEventListener("pointerdown", onPointerDown);
      track.removeEventListener("touchmove", onTouchMove);
      track.removeEventListener("contextmenu", onContextMenu);
      track.removeEventListener("dragstart", onDragStart);
    };
  }, [
    armClickSuppression,
    clearClickSuppression,
    clearPendingCommit,
    emitMotionFrame,
    ensureLoopRunning,
    launchSpringToSlot,
    measureGeometry,
    paintPill,
    registerPendingCommit,
    setWillChange,
    trackRef,
  ]);

  // Cleanup rAF and timers on unmount
  useEffect(() => {
    return () => {
      stopLoop();
      clearPendingCommit();
      clearClickSuppression();
    };
  }, [clearClickSuppression, clearPendingCommit, stopLoop]);

  return {
    animateToSlot,
    shouldSuppressClick,
    isDraggingRef,
    syncExternalProgress,
    commitExternalSpring,
    settleExternalSlot,
  };
}

export interface UseMobileCarouselSwipeOptions {
  readonly viewportRef: RefObject<HTMLDivElement | null>;
  readonly trackRef: RefObject<HTMLDivElement | null>;
  readonly enabled: boolean;
  readonly activeIndex: number;
  readonly paneCount: number;
  readonly animate: boolean;
  readonly liquidPhysics: boolean;
  readonly syncBusRef: RefObject<MobileCarouselSyncBus>;
  readonly onCommitIndex: (index: number) => void;
}

export interface UseMobileCarouselSwipeResult {
  readonly shouldSuppressClick: () => boolean;
}

interface CarouselVelocitySample {
  readonly p: number;
  readonly t: number;
}

interface CarouselPointerSession {
  readonly pointerId: number;
  startX: number;
  readonly startY: number;
  readonly startProgress: number;
  readonly startIndex: number;
  readonly caughtInFlight: boolean;
  lockedAxis: "x" | "y" | null;
  lastProgress: number;
  lastTs: number;
  samples: CarouselVelocitySample[];
}

type CarouselMotionMode = "idle" | "content-drag" | "content-spring" | "pill-driven";

const CAROUSEL_SLOP_PX = 8;

/**
 * GPU-composited, zero-setState 1:1 horizontal swipe + damped-spring controller for the mobile
 * 3-panel primary carousel, bidirectionally synchronized with MobileBottomNav via `syncBusRef`.
 */
export function useMobileCarouselSwipe({
  viewportRef,
  trackRef,
  enabled,
  activeIndex,
  paneCount,
  animate,
  liquidPhysics,
  syncBusRef,
  onCommitIndex,
}: UseMobileCarouselSwipeOptions): UseMobileCarouselSwipeResult {
  const viewportWidthRef = useRef(0);
  const springRef = useRef<SpringState>({ x: activeIndex, v: 0 });
  const targetRef = useRef(activeIndex);
  const modeRef = useRef<CarouselMotionMode>("idle");
  const rafIdRef = useRef(0);
  const lastFrameTsRef = useRef(0);
  const willChangeOnRef = useRef(false);
  const sessionRef = useRef<CarouselPointerSession | null>(null);
  const suppressClickUntilRef = useRef(0);

  const optionsRef = useRef({
    enabled,
    activeIndex,
    paneCount,
    animate,
    liquidPhysics,
    onCommitIndex,
  });
  useLayoutEffect(() => {
    optionsRef.current = {
      enabled,
      activeIndex,
      paneCount,
      animate,
      liquidPhysics,
      onCommitIndex,
    };
  }, [enabled, activeIndex, paneCount, animate, liquidPhysics, onCommitIndex]);

  const setWillChange = useCallback(
    (active: boolean) => {
      const track = trackRef.current;
      if (!track) return;
      if (active && !willChangeOnRef.current) {
        track.style.willChange = "transform";
        willChangeOnRef.current = true;
      } else if (!active && willChangeOnRef.current) {
        track.style.willChange = "";
        willChangeOnRef.current = false;
      }
    },
    [trackRef],
  );

  const readViewportWidth = useCallback((): number => {
    if (viewportWidthRef.current > 0) return viewportWidthRef.current;
    const vp = viewportRef.current;
    const measured =
      vp?.clientWidth ||
      vp?.getBoundingClientRect().width ||
      (typeof window !== "undefined" ? window.innerWidth : 390);
    if (measured > 0) {
      viewportWidthRef.current = measured;
    }
    return Math.max(1, measured || 390);
  }, [viewportRef]);

  const paintTrack = useCallback(
    (progress: number) => {
      const track = trackRef.current;
      if (!track) return;
      const width = readViewportWidth();
      const tx = -progress * width;
      track.style.transform = `translate3d(${tx.toFixed(2)}px, 0, 0)`;
    },
    [readViewportWidth, trackRef],
  );

  const cancelSpringLoop = useCallback(() => {
    if (rafIdRef.current && typeof window !== "undefined") {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = 0;
    }
  }, []);

  const clearClickSuppression = useCallback(() => {
    suppressClickUntilRef.current = 0;
  }, []);

  const armClickSuppression = useCallback(() => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    suppressClickUntilRef.current = now + GHOST_CLICK_SUPPRESS_MS;
  }, []);

  const shouldSuppressClick = useCallback(() => {
    if (suppressClickUntilRef.current <= 0) return false;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    return now < suppressClickUntilRef.current;
  }, []);

  const tickRef = useRef<(now: number) => void>(() => {});

  useLayoutEffect(() => {
    const runFrame = (now: number) => {
      rafIdRef.current = 0;
      if (modeRef.current !== "content-spring") {
        setWillChange(false);
        return;
      }

      const dt = Math.min(0.032, Math.max(0.004, (now - lastFrameTsRef.current) / 1000 || 0.016));
      lastFrameTsRef.current = now;

      const isLiquid = optionsRef.current.liquidPhysics;
      const omega = isLiquid ? 25 : 34;
      const zeta = isLiquid ? 0.82 : 1.0;

      const moving = stepSpring(springRef.current, targetRef.current, omega, zeta, dt);
      const settled =
        !moving ||
        (Math.abs(springRef.current.x - targetRef.current) < 0.0012 &&
          Math.abs(springRef.current.v) < 0.015);

      if (settled) {
        const finalIndex = clamp(
          Math.round(targetRef.current),
          0,
          Math.max(0, optionsRef.current.paneCount - 1),
        );
        springRef.current.x = finalIndex;
        springRef.current.v = 0;
        paintTrack(finalIndex);
        modeRef.current = "idle";
        setWillChange(false);
        syncBusRef.current.onCarouselSettle?.(finalIndex);
        return;
      }

      paintTrack(springRef.current.x);
      syncBusRef.current.onCarouselMotionFrame?.(springRef.current.x, springRef.current.v, false);
      rafIdRef.current = window.requestAnimationFrame(runFrame);
    };

    tickRef.current = runFrame;
  }, [paintTrack, setWillChange, syncBusRef]);

  const launchContentSpring = useCallback(
    (targetIndex: number, initialVelProgress: number, notifyPill: boolean) => {
      const maxIndex = Math.max(0, optionsRef.current.paneCount - 1);
      const safeTarget = clamp(Math.round(targetIndex), 0, maxIndex);
      targetRef.current = safeTarget;

      const shouldAnimate = optionsRef.current.animate && !prefersReducedMotion();
      if (
        !shouldAnimate ||
        typeof window === "undefined" ||
        typeof window.requestAnimationFrame !== "function"
      ) {
        cancelSpringLoop();
        springRef.current.x = safeTarget;
        springRef.current.v = 0;
        modeRef.current = "idle";
        paintTrack(safeTarget);
        setWillChange(false);
        if (notifyPill) {
          syncBusRef.current.onCarouselSettle?.(safeTarget);
        }
        return;
      }

      springRef.current.v = clamp(initialVelProgress, -9, 9);
      modeRef.current = "content-spring";
      setWillChange(true);
      if (notifyPill) {
        syncBusRef.current.onCarouselReleaseSpring?.(safeTarget, springRef.current.v, true);
      }
      if (!rafIdRef.current) {
        lastFrameTsRef.current = performance.now();
        rafIdRef.current = window.requestAnimationFrame((now) => tickRef.current(now));
      }
    },
    [cancelSpringLoop, paintTrack, setWillChange, syncBusRef],
  );

  // Register bottom-bar pill -> carousel imperative listener (zero setState)
  useEffect(() => {
    const bus = syncBusRef.current;
    bus.onPillMotionFrame = (progress, _velProgress, active) => {
      if (!optionsRef.current.enabled) return;
      if (modeRef.current === "content-drag") return;
      cancelSpringLoop();
      const maxIndex = Math.max(0, optionsRef.current.paneCount - 1);
      const clampedProgress = clamp(progress, -0.18, maxIndex + 0.18);
      springRef.current.x = clampedProgress;
      springRef.current.v = 0;
      targetRef.current = clampedProgress;
      modeRef.current = active ? "pill-driven" : "idle";
      setWillChange(active);
      paintTrack(clampedProgress);
    };
    return () => {
      bus.onPillMotionFrame = null;
    };
  }, [cancelSpringLoop, paintTrack, setWillChange, syncBusRef]);

  // Measure viewport width via ResizeObserver and snap cleanly when carousel mounts/resizes
  useLayoutEffect(() => {
    if (!enabled) return undefined;
    const viewport = viewportRef.current;
    if (!viewport || typeof window === "undefined") return undefined;

    const syncWidth = () => {
      const w = viewport.clientWidth || viewport.getBoundingClientRect().width;
      if (w > 0) {
        viewportWidthRef.current = w;
        paintTrack(springRef.current.x);
      }
    };

    syncWidth();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(syncWidth);
      ro.observe(viewport);
    }
    window.addEventListener("resize", syncWidth, { passive: true });
    window.addEventListener("orientationchange", syncWidth, { passive: true });

    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", syncWidth);
      window.removeEventListener("orientationchange", syncWidth);
    };
  }, [enabled, paintTrack, viewportRef]);

  // Synchronize carousel when becoming enabled or when route changes externally (never fighting an active drag/spring)
  useLayoutEffect(() => {
    if (!enabled) {
      cancelSpringLoop();
      modeRef.current = "idle";
      setWillChange(false);
      return;
    }
    const maxIndex = Math.max(0, paneCount - 1);
    const safeIndex = clamp(activeIndex, 0, maxIndex);
    if (modeRef.current === "idle") {
      springRef.current.x = safeIndex;
      springRef.current.v = 0;
      targetRef.current = safeIndex;
      paintTrack(safeIndex);
    }
  }, [activeIndex, cancelSpringLoop, enabled, paintTrack, paneCount, setWillChange]);

  // Passive content-area horizontal swipe listeners (`touch-action: pan-y` preserves vertical scroll)
  useEffect(() => {
    if (!enabled) return undefined;
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!viewport || !track) return undefined;

    const computeReleaseVelocity = (
      samples: readonly CarouselVelocitySample[],
      now: number,
    ): number => {
      if (samples.length < 2) return 0;
      const latest = samples[samples.length - 1]!;
      if (now - latest.t > VELOCITY_WINDOW_MS) return 0;
      let oldest = samples[0]!;
      for (let i = samples.length - 2; i >= 0; i -= 1) {
        const s = samples[i]!;
        oldest = s;
        if (latest.t - s.t >= 24) break;
      }
      const dtSec = (latest.t - oldest.t) / 1000;
      if (dtSec < 0.004) return springRef.current.v;
      return clamp((latest.p - oldest.p) / dtSec, -9, 9);
    };

    let windowListenersAttached = false;

    const detachWindowListeners = () => {
      if (!windowListenersAttached || typeof window === "undefined") return;
      windowListenersAttached = false;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
    };

    const attachWindowListeners = () => {
      if (windowListenersAttached || typeof window === "undefined") return;
      windowListenersAttached = true;
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("pointerup", onPointerUp, { passive: true });
      window.addEventListener("pointercancel", onPointerCancel, { passive: true });
    };

    const onPointerDown = (event: PointerEvent) => {
      clearClickSuppression();
      if (!optionsRef.current.enabled) return;
      if (sessionRef.current !== null) return;
      if (event.pointerType && event.isPrimary === false) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (
        event.target instanceof Element &&
        event.target.closest('[role="dialog"], [data-sheet-dialog="true"]')
      ) {
        return;
      }
      if (shouldIgnoreCarouselSwipeTarget(event.target, viewport)) return;

      const caughtInFlight = modeRef.current === "content-spring";
      if (caughtInFlight) {
        cancelSpringLoop();
        modeRef.current = "idle";
        springRef.current.v = 0;
      }

      const now = performance.now();
      const maxIndex = Math.max(0, optionsRef.current.paneCount - 1);
      const startProgress = clamp(springRef.current.x, 0, maxIndex);

      sessionRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startProgress,
        startIndex: clamp(Math.round(startProgress), 0, maxIndex),
        caughtInFlight,
        lockedAxis: null,
        lastProgress: startProgress,
        lastTs: now,
        samples: [{ p: startProgress, t: now }],
      };
      attachWindowListeners();
    };

    const onPointerMove = (event: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      if (session.lockedAxis === "y") return;

      const dx = event.clientX - session.startX;
      const dy = event.clientY - session.startY;

      if (session.lockedAxis === null) {
        if (Math.hypot(dx, dy) < CAROUSEL_SLOP_PX) return;
        if (Math.abs(dy) >= Math.abs(dx) * 0.9) {
          session.lockedAxis = "y";
          return;
        }
        session.lockedAxis = "x";
        session.startX += Math.sign(dx) * Math.min(Math.abs(dx), CAROUSEL_SLOP_PX);
        modeRef.current = "content-drag";
        track.dataset.carouselDragging = "true";
        setWillChange(true);
        syncBusRef.current.ensurePrimaryTabsMounted?.();
        // On touch pointers, skip `setPointerCapture` so Android WebView keeps implicit touch capture
        // without capture-transfer hiccups; `window` listeners receive all pointermove/up/cancel events.
        if (event.pointerType !== "touch") {
          try {
            viewport.setPointerCapture(event.pointerId);
          } catch {
            // Synthetic or unsupported pointer capture environments
          }
        }
      }

      const now = performance.now();
      const width = readViewportWidth();
      const maxIndex = Math.max(0, optionsRef.current.paneCount - 1);
      const rawProgress = session.startProgress - (event.clientX - session.startX) / width;
      const nextProgress = applyCarouselRubberBand(rawProgress, 0, maxIndex);

      const dtSec = Math.max(0.008, (now - session.lastTs) / 1000);
      const instVel = clamp((nextProgress - session.lastProgress) / dtSec, -10, 10);
      const smoothedVel = springRef.current.v * 0.42 + instVel * 0.58;
      session.lastProgress = nextProgress;
      session.lastTs = now;

      session.samples.push({ p: nextProgress, t: now });
      while (
        session.samples.length > 8 ||
        (session.samples.length > 2 && now - session.samples[0]!.t > VELOCITY_WINDOW_MS)
      ) {
        session.samples.shift();
      }

      springRef.current.x = nextProgress;
      springRef.current.v = smoothedVel;
      paintTrack(nextProgress);
      syncBusRef.current.onCarouselMotionFrame?.(nextProgress, smoothedVel, true);
    };

    const finishPointer = (event: PointerEvent, cancelled: boolean) => {
      const session = sessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      sessionRef.current = null;
      detachWindowListeners();

      try {
        if (viewport.hasPointerCapture(event.pointerId)) {
          viewport.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }

      if (session.lockedAxis !== "x") {
        if (session.caughtInFlight) {
          launchContentSpring(optionsRef.current.activeIndex, 0, true);
        }
        return;
      }

      delete track.dataset.carouselDragging;
      armClickSuppression();

      const now = performance.now();
      const maxIndex = Math.max(0, optionsRef.current.paneCount - 1);
      const releaseVel = cancelled ? 0 : computeReleaseVelocity(session.samples, now);
      // Even on OS pointercancel, settle smoothly based on current drag progress (velocity = 0)
      // instead of harshly reverting a completed swipe.
      const targetIndex = resolveCarouselSwipeTarget({
        currentProgress: springRef.current.x,
        startIndex: session.startIndex,
        maxIndex,
        velocityProgressPerSec: releaseVel,
      });

      if (targetIndex !== optionsRef.current.activeIndex) {
        optionsRef.current.onCommitIndex(targetIndex);
      }

      launchContentSpring(targetIndex, releaseVel, true);
    };

    const onPointerUp = (event: PointerEvent) => finishPointer(event, false);
    const onPointerCancel = (event: PointerEvent) => finishPointer(event, true);

    viewport.addEventListener("pointerdown", onPointerDown, { passive: true });

    return () => {
      detachWindowListeners();
      viewport.removeEventListener("pointerdown", onPointerDown);
    };
  }, [
    armClickSuppression,
    cancelSpringLoop,
    clearClickSuppression,
    enabled,
    launchContentSpring,
    paintTrack,
    readViewportWidth,
    setWillChange,
    syncBusRef,
    trackRef,
    viewportRef,
  ]);

  useEffect(() => {
    return () => {
      cancelSpringLoop();
      clearClickSuppression();
    };
  }, [cancelSpringLoop, clearClickSuppression]);

  return { shouldSuppressClick };
}
