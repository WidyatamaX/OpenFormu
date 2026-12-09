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
  /** Minimum release speed in px/s to trigger a directional flick to the adjacent tab. */
  readonly flickVelocityThreshold?: number;
  /** Minimum fraction of tab width moved in flick direction to count as an intentional flick. */
  readonly minFlickDisplacementRatio?: number;
}

export interface PillStretchFrame {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly leadOffsetPx: number;
}

const DEFAULT_FLICK_VELOCITY_PX_S = 380;
const DEFAULT_MIN_FLICK_DISPLACEMENT_RATIO = 0.12;
const DRAG_SLOP_PX = 4.5;
const RUBBER_BAND_ELASTICITY = 0.22;
const RUBBER_BAND_MAX_OVER_PX = 18;
const VELOCITY_WINDOW_MS = 75;
const GHOST_CLICK_SUPPRESS_MS = 80;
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
 * Pure release-target resolver for the bottom navigation pill.
 * - Primary rule: lands on the tab under the pill center (i.e. passed >50% of tab width).
 * - Velocity flick rule: if still over the starting tab on release, a deliberate flick
 *   exceeding `flickVelocityThreshold` advances one tab in the flick direction.
 * - Never overshoots past an explicit destination tab when dragging across multiple tabs.
 */
export function resolveNavPillReleaseTarget({
  pillLeft,
  pillWidth,
  tabs,
  startIndex,
  velocityPxPerSec,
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
  const minDisp = Math.max(8, startTab.width * minFlickDisplacementRatio);

  if (
    Math.abs(velocityPxPerSec) >= flickVelocityThreshold &&
    displacement * Math.sign(velocityPxPerSec) >= minDisp
  ) {
    return clamp(safeStart + Math.sign(velocityPxPerSec), 0, tabs.length - 1);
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
}

export interface UseNavPillDragResult {
  /** Animate the pill to `slotIndex` on tap and mark it as a pending route commit. */
  readonly animateToSlot: (slotIndex: number, expectRouteChange: boolean) => void;
  /** Returns true briefly after a drag finishes so the trailing click event is suppressed. */
  readonly shouldSuppressClick: () => boolean;
  /** True while the user is actively dragging the pill (reads ref, zero re-renders). */
  readonly isDraggingRef: RefObject<boolean>;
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
}: UseNavPillDragOptions): UseNavPillDragResult {
  const isDraggingRef = useRef(false);

  const tabsRef = useRef<NavTabRect[]>([]);
  const trackOriginRef = useRef(0);
  const measuredRef = useRef(false);

  const springRef = useRef<SpringState>({ x: 0, v: 0 });
  const targetXRef = useRef(0);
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
  const suppressNextClickRef = useRef(false);
  const suppressClickTimerRef = useRef<number | null>(null);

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
    stretchVelStateRef.current.x = 0;
    stretchVelStateRef.current.v = 0;
    setWillChange(false);
  }, [setWillChange]);

  const paintPill = useCallback(
    (posPx: number, stretchVelocity: number) => {
      const pill = pillRef.current;
      if (!pill) return;
      const tabs = tabsRef.current;
      const orient = optionsRef.current.orientation;
      const isVertical = orient === "vertical";
      const slotSize = tabs[visualSlotRef.current]?.width ?? tabs[0]?.width ?? 0;

      if (!measuredRef.current || slotSize <= 0) {
        pill.style.transform = isVertical
          ? `translate3d(0, ${visualSlotRef.current * 100}%, 0)`
          : `translate3d(${visualSlotRef.current * 100}%, 0, 0)`;
        return;
      }

      const stretchEnabled =
        optionsRef.current.animate && optionsRef.current.liquidPhysics && !prefersReducedMotion();

      const { scaleX, scaleY, leadOffsetPx } = computePillStretch(
        stretchVelocity,
        slotSize,
        stretchEnabled,
        orient,
      );
      const drawPos = posPx + leadOffsetPx;
      const translate = isVertical
        ? `translate3d(0, ${drawPos.toFixed(2)}px, 0)`
        : `translate3d(${drawPos.toFixed(2)}px, 0, 0)`;

      if (Math.abs(scaleX - 1) < 0.001 && Math.abs(scaleY - 1) < 0.001) {
        pill.style.transform = translate;
      } else {
        pill.style.transform = `${translate} scale3d(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)}, 1)`;
      }
    },
    [pillRef],
  );

  const applyPillSize = useCallback(
    (sizePx: number) => {
      const pill = pillRef.current;
      if (!pill) return;
      if (optionsRef.current.orientation === "vertical") {
        pill.style.height = `${sizePx.toFixed(2)}px`;
      } else {
        pill.style.width = `${sizePx.toFixed(2)}px`;
      }
    },
    [pillRef],
  );

  const snapPillToSlot = useCallback(
    (slotIndex: number) => {
      const safeSlot = clamp(slotIndex, 0, Math.max(0, optionsRef.current.slotCount - 1));
      visualSlotRef.current = safeSlot;
      stopLoop();
      const tab = tabsRef.current[safeSlot];
      if (tab && measuredRef.current) {
        springRef.current.x = tab.left;
        targetXRef.current = tab.left;
        applyPillSize(tab.width);
        paintPill(tab.left, 0);
      } else {
        paintPill(0, 0);
      }
    },
    [applyPillSize, paintPill, stopLoop],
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
        applyPillSize(activeTab.width);
        if (syncPosition && !isDraggingRef.current && modeRef.current === "idle") {
          springRef.current.x = activeTab.left;
          targetXRef.current = activeTab.left;
          paintPill(activeTab.left, 0);
        } else if (modeRef.current === "release-spring" || modeRef.current === "tap-spring") {
          targetXRef.current = activeTab.left;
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

        paintPill(springRef.current.x, stretchVelStateRef.current.x);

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
        const stretchTarget = stretchEnabled ? springRef.current.v * 0.72 : 0;
        const stretchMoving = stepSpring(stretchVelStateRef.current, stretchTarget, 26, 0.82, dt);

        const posClose =
          !posMoving ||
          (Math.abs(springRef.current.x - targetXRef.current) < 0.25 &&
            Math.abs(springRef.current.v) < 6);
        const stretchClose = !stretchMoving || Math.abs(stretchVelStateRef.current.x) < 6;

        if (posClose && stretchClose) {
          springRef.current.x = targetXRef.current;
          springRef.current.v = 0;
          stretchVelStateRef.current.x = 0;
          stretchVelStateRef.current.v = 0;
          paintPill(targetXRef.current, 0);
          modeRef.current = "idle";
          setWillChange(false);
          return;
        }

        paintPill(springRef.current.x, stretchVelStateRef.current.x);
        rafIdRef.current = window.requestAnimationFrame(runFrame);
        return;
      }

      setWillChange(false);
    };

    tickRef.current = runFrame;
  }, [paintPill, setWillChange]);

  const ensureLoopRunning = useCallback(() => {
    if (rafIdRef.current || typeof window === "undefined") return;
    if (typeof window.requestAnimationFrame !== "function") {
      if (modeRef.current === "release-spring" || modeRef.current === "tap-spring") {
        springRef.current.x = targetXRef.current;
        springRef.current.v = 0;
        modeRef.current = "idle";
      }
      paintPill(springRef.current.x, 0);
      setWillChange(false);
      return;
    }
    lastFrameTsRef.current = performance.now();
    rafIdRef.current = window.requestAnimationFrame((now) => tickRef.current(now));
  }, [paintPill, setWillChange]);

  const launchSpringToSlot = useCallback(
    (slotIndex: number, springKind: "release-spring" | "tap-spring", initialVelocity?: number) => {
      const safeSlot = clamp(slotIndex, 0, Math.max(0, optionsRef.current.slotCount - 1));
      visualSlotRef.current = safeSlot;

      const shouldAnimate = optionsRef.current.animate && !prefersReducedMotion();
      if (!measuredRef.current) {
        measureGeometry(false);
      }

      const tab = tabsRef.current[safeSlot];
      if (!tab || !measuredRef.current || !shouldAnimate) {
        snapPillToSlot(safeSlot);
        return;
      }

      applyPillSize(tab.width);

      targetXRef.current = tab.left;
      if (initialVelocity !== undefined) {
        springRef.current.v = clamp(initialVelocity, -2800, 2800);
      }

      if (
        Math.abs(springRef.current.x - tab.left) < 0.4 &&
        Math.abs(springRef.current.v) < 8 &&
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
    suppressNextClickRef.current = false;
    if (suppressClickTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
  }, []);

  const armClickSuppression = useCallback(() => {
    clearClickSuppression();
    suppressNextClickRef.current = true;
    if (typeof window !== "undefined") {
      suppressClickTimerRef.current = window.setTimeout(() => {
        suppressClickTimerRef.current = null;
        suppressNextClickRef.current = false;
      }, GHOST_CLICK_SUPPRESS_MS);
    }
  }, [clearClickSuppression]);

  const shouldSuppressClick = useCallback(() => {
    if (!suppressNextClickRef.current) return false;
    clearClickSuppression();
    return true;
  }, [clearClickSuppression]);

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

  // Reconcile external route changes -> pill cleanly without ever snapping back during transitions or drag
  useEffect(() => {
    const prevSlot = prevExternalSlotRef.current;
    prevExternalSlotRef.current = activeSlotIndex;

    if (isDraggingRef.current) return;

    const pending = pendingCommitRef.current;
    if (pending) {
      if (activeSlotIndex === pending.targetSlot) {
        clearPendingCommit();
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

    const onPointerDown = (event: PointerEvent) => {
      // Any new pointerdown starts a fresh tap/drag; clear stale post-drag click suppression immediately
      clearClickSuppression();
      // Multi-touch guard: ignore secondary pointers while one pointer is already active
      if (sessionRef.current !== null) return;
      if (event.pointerType && event.isPrimary === false) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;

      if (!measuredRef.current) {
        measureGeometry(true);
      }

      const tabs = tabsRef.current;
      if (tabs.length === 0) return;

      const now = performance.now();
      const isVertical = optionsRef.current.orientation === "vertical";
      const clientCoord = isVertical ? event.clientY : event.clientX;
      const localPos = clientCoord - trackOriginRef.current;
      const currentSlot = clamp(visualSlotRef.current, 0, tabs.length - 1);
      const pillSize = tabs[currentSlot]!.width;
      const pillCenter = springRef.current.x + pillSize / 2;
      const startedInPill = Math.abs(localPos - pillCenter) <= pillSize * 0.65;
      const caughtInFlight =
        startedInPill && (modeRef.current === "release-spring" || modeRef.current === "tap-spring");

      if (caughtInFlight) {
        // Interrupt mid-flight spring right under the finger so the user catches the glass lens
        if (rafIdRef.current && typeof window !== "undefined") {
          window.cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = 0;
        }
        modeRef.current = "idle";
        springRef.current.v = 0;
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
        try {
          track.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic or unsupported pointer capture environments
        }
      }

      const firstTab = tabs[0]!;
      const lastTab = tabs[tabs.length - 1]!;
      const pillSize =
        tabs[session.hoveredSlot]?.width ?? tabs[session.startSlot]?.width ?? firstTab.width;
      const rawPos = localPos - session.grabOffsetPx - pillSize / 2;
      const maxPos = lastTab.left + Math.max(0, lastTab.width - pillSize);
      const nextPos = applyNavRubberBand(rawPos, firstTab.left, maxPos);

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

      // 1:1 tracking position (zero easing while pointer down)
      springRef.current.x = nextPos;
      springRef.current.v = dragVelocityRef.current;

      const nextHovered = resolveNavPillSlotIndex(
        nextPos + pillSize / 2,
        tabs,
        session.hoveredSlot,
      );
      if (nextHovered !== session.hoveredSlot) {
        session.hoveredSlot = nextHovered;
        visualSlotRef.current = nextHovered;
        const hoveredSize = tabs[nextHovered]?.width;
        if (hoveredSize !== undefined && Math.abs(hoveredSize - pillSize) > 0.5) {
          applyPillSize(hoveredSize);
        }
        optionsRef.current.onBoundaryCross?.(nextHovered);
        optionsRef.current.onHoverSlotChange?.(nextHovered);
      }

      const activePillSize = tabs[session.hoveredSlot]?.width ?? pillSize;
      optionsRef.current.onDragFrame?.({
        left: nextPos,
        width: activePillSize,
        velocityPxPerSec: dragVelocityRef.current,
      });

      const stretchEnabled =
        optionsRef.current.animate && optionsRef.current.liquidPhysics && !prefersReducedMotion();

      if (stretchEnabled) {
        // Coalesce transform + stretch spring inside the self-stopping rAF loop
        ensureLoopRunning();
      } else {
        paintPill(nextPos, 0);
      }
    };

    const finishPointer = (event: PointerEvent, cancelled: boolean) => {
      const session = sessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      sessionRef.current = null;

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
        tabs[session.hoveredSlot]?.width ?? tabs[session.startSlot]?.width ?? tabs[0]?.width ?? 0;
      const releaseVel = cancelled ? 0 : computeReleaseVelocity(session.samples, now);

      const targetSlot = cancelled
        ? optionsRef.current.activeSlotIndex
        : resolveNavPillReleaseTarget({
            pillLeft: springRef.current.x,
            pillWidth: pillSize,
            tabs,
            startIndex: session.startSlot,
            velocityPxPerSec: releaseVel,
          });

      const settledSlot = cancelled
        ? optionsRef.current.activeSlotIndex
        : optionsRef.current.onReleaseCommit(targetSlot);

      if (!cancelled && settledSlot !== optionsRef.current.activeSlotIndex) {
        registerPendingCommit(settledSlot);
      } else {
        clearPendingCommit();
      }

      launchSpringToSlot(settledSlot, "release-spring", releaseVel);
    };

    const onPointerUp = (event: PointerEvent) => finishPointer(event, false);
    const onPointerCancel = (event: PointerEvent) => finishPointer(event, true);
    const onLostPointerCapture = (event: PointerEvent) => {
      if (sessionRef.current?.pointerId === event.pointerId && sessionRef.current.dragEngaged) {
        finishPointer(event, true);
      }
    };

    track.addEventListener("pointerdown", onPointerDown, { passive: true });
    track.addEventListener("pointermove", onPointerMove, { passive: true });
    track.addEventListener("pointerup", onPointerUp, { passive: true });
    track.addEventListener("pointercancel", onPointerCancel, { passive: true });
    track.addEventListener("lostpointercapture", onLostPointerCapture, { passive: true });

    return () => {
      track.removeEventListener("pointerdown", onPointerDown);
      track.removeEventListener("pointermove", onPointerMove);
      track.removeEventListener("pointerup", onPointerUp);
      track.removeEventListener("pointercancel", onPointerCancel);
      track.removeEventListener("lostpointercapture", onLostPointerCapture);
    };
  }, [
    applyPillSize,
    armClickSuppression,
    clearClickSuppression,
    clearPendingCommit,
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
  };
}
