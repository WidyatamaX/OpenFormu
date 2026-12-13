import { useEffect, type RefObject } from "react";
import { isLiquidMotionActive } from "../theme/liquid-motion";

export interface LiquidScrollFrame {
  /** Normalized scroll progress in [0, 1] of the active scroll container. */
  readonly progress: number;
  /** Smoothed scroll velocity in px/ms (positive = scrolling down, negative = scrolling up). */
  readonly velocity: number;
  /** Damped-spring wave displacement in [-1, 1] for continuous buoyancy & glass sheen. */
  readonly wave: number;
  /** True while actively scrolling or spring-settling; false at rest (clear will-change). */
  readonly active: boolean;
}

type LiquidScrollListener = (frame: LiquidScrollFrame) => void;

const listeners = new Set<LiquidScrollListener>();

let currentProgress = 0;
let currentVelocity = 0;
let wavePos = 0;
let waveVel = 0;
let rafId = 0;
let lastFrameTs = 0;
let isAnimating = false;

function notifyAll(active: boolean): void {
  const frame: LiquidScrollFrame = {
    progress: currentProgress,
    velocity: currentVelocity,
    wave: wavePos,
    active,
  };
  for (const listener of listeners) {
    listener(frame);
  }
}

function tickSpring(now: number): void {
  if (!isLiquidMotionActive()) {
    rafId = 0;
    isAnimating = false;
    currentVelocity = 0;
    wavePos = 0;
    waveVel = 0;
    notifyAll(false);
    return;
  }

  const dt = Math.min(0.032, Math.max(0.004, (now - lastFrameTs) / 1000 || 0.016));
  lastFrameTs = now;

  // Exponential decay on measured scroll velocity (Atheros Velocity Slider physics)
  currentVelocity *= Math.exp(-dt / 0.055);

  // Target wave lean proportional to velocity, clamped to [-1, 1]
  const targetWave = Math.max(-1, Math.min(1, currentVelocity * 0.42));

  // Damped harmonic spring carries wavePos smoothly from start through crisp settle (~380-450ms)
  waveVel += ((targetWave - wavePos) * 260 - waveVel * 24) * dt;
  wavePos = Math.max(-1.15, Math.min(1.15, wavePos + waveVel * dt));

  const stillMoving =
    Math.abs(currentVelocity) > 0.02 || Math.abs(wavePos) > 0.005 || Math.abs(waveVel) > 0.015;

  if (stillMoving) {
    notifyAll(true);
    rafId = window.requestAnimationFrame(tickSpring);
  } else {
    rafId = 0;
    isAnimating = false;
    currentVelocity = 0;
    wavePos = 0;
    waveVel = 0;
    notifyAll(false);
  }
}

function pulseScrollSample(
  scrollTop: number,
  maxScroll: number,
  deltaPx: number,
  dtMs: number,
): void {
  const nextProgress = maxScroll > 4 ? Math.max(0, Math.min(1, scrollTop / maxScroll)) : 0;
  currentProgress = nextProgress;
  if (listeners.size === 0) return;

  if (!isLiquidMotionActive()) {
    if (isAnimating) {
      if (rafId && typeof window !== "undefined") {
        window.cancelAnimationFrame(rafId);
      }
      rafId = 0;
      isAnimating = false;
      currentVelocity = 0;
      wavePos = 0;
      waveVel = 0;
    }
    notifyAll(false);
    return;
  }

  const instantVel = deltaPx / Math.max(8, dtMs);
  currentVelocity = currentVelocity * 0.55 + instantVel * 0.45;

  if (
    !rafId &&
    typeof window !== "undefined" &&
    typeof window.requestAnimationFrame === "function"
  ) {
    isAnimating = true;
    lastFrameTs = performance.now();
    rafId = window.requestAnimationFrame(tickSpring);
  }
}

/**
 * Resets the scroll progress & liquid wave cleanly (e.g. when navigating between routes).
 */
export function resetLiquidScrollProgress(progress = 0): void {
  currentProgress = Math.max(0, Math.min(1, progress));
  currentVelocity = 0;
  wavePos = 0;
  waveVel = 0;
  if (rafId && typeof window !== "undefined") {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  isAnimating = false;
  notifyAll(false);
}

/**
 * Registers a passive scroll container as a continuous Liquid Glass velocity/progress source.
 * - ZERO React state updates per scroll frame
 * - ZERO getBoundingClientRect / offsetHeight / clientHeight reads inside the scroll handler
 * - Caches maxScroll asynchronously via ResizeObserver
 */
export function useLiquidScrollSource(
  scrollerRef: RefObject<HTMLElement | null>,
  enabled = true,
  contentKey?: string | number,
): void {
  useEffect(() => {
    if (!enabled) return undefined;
    const el = scrollerRef.current;
    if (!el || typeof window === "undefined") return undefined;

    let cachedMaxScroll = 0;
    let lastScrollTop = el.scrollTop;
    let lastSampleTs = performance.now();
    let syncRafId = 0;

    const syncMaxScroll = () => {
      syncRafId = 0;
      cachedMaxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    };

    const scheduleMaxScrollSync = () => {
      if (syncRafId || typeof window.requestAnimationFrame !== "function") {
        if (typeof window.requestAnimationFrame !== "function") {
          syncMaxScroll();
        }
        return;
      }
      syncRafId = window.requestAnimationFrame(syncMaxScroll);
    };

    scheduleMaxScrollSync();

    let ro: ResizeObserver | null = null;
    let mo: MutationObserver | null = null;
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(scheduleMaxScrollSync);
      ro.observe(el);
      for (const child of Array.from(el.children)) {
        ro.observe(child);
      }
      if (typeof MutationObserver === "function") {
        mo = new MutationObserver((records) => {
          for (const rec of records) {
            for (const node of Array.from(rec.addedNodes)) {
              if (node instanceof Element) {
                ro?.observe(node);
              }
            }
            for (const node of Array.from(rec.removedNodes)) {
              if (node instanceof Element) {
                ro?.unobserve(node);
              }
            }
          }
          scheduleMaxScrollSync();
        });
        mo.observe(el, { childList: true });
      }
    }

    const onScroll = () => {
      const now = performance.now();
      const nextTop = el.scrollTop;
      const delta = nextTop - lastScrollTop;
      const dt = now - lastSampleTs;
      lastScrollTop = nextTop;
      lastSampleTs = now;
      if ((cachedMaxScroll === 0 && nextTop > 0) || nextTop > cachedMaxScroll + 8) {
        scheduleMaxScrollSync();
      }
      pulseScrollSample(nextTop, cachedMaxScroll, delta, dt);
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      mo?.disconnect();
      ro?.disconnect();
      if (syncRafId && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(syncRafId);
      }
    };
  }, [scrollerRef, enabled, contentKey]);
}

/**
 * Subscribes a leaf DOM ref directly to the continuous Liquid Scroll physics bus.
 * Apply GPU-only `transform` and `opacity` inside `onFrame`; zero React re-renders occur.
 */
export function useLiquidScrollTarget(onFrame: LiquidScrollListener, enabled = true): void {
  useEffect(() => {
    if (!enabled) return undefined;
    listeners.add(onFrame);
    return () => {
      listeners.delete(onFrame);
    };
  }, [onFrame, enabled]);
}
