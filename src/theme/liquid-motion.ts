/**
 * Liquid Glass + 20 Micro-Interactions Spring Motion Primitives
 * - Generates true damped-spring CSS `linear()` timing functions (Atheros 20-micro-interactions)
 * - Provides zero-dependency damped spring integrator (bilalgursen/liquid-glass physics)
 * - Provides dynamic `will-change: transform` lifecycle management to prevent VRAM layer explosion
 */

export interface SpringState {
  x: number;
  v: number;
}

/**
 * Computes a real damped harmonic oscillator curve as a CSS `linear(...)` timing function.
 * Mirrors the damped-spring curve generator from Atheros 20 Micro-interactions.
 */
export function buildSpringLinearCurve(zeta: number, steps: number): string {
  const w = 6.9 / zeta;
  const wd = w * Math.sqrt(Math.max(0.0001, 1 - zeta * zeta));
  const pts: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x =
      i === steps
        ? 1
        : 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + ((zeta * w) / wd) * Math.sin(wd * t));
    pts.push(Math.round(x * 10000) / 10000);
  }
  return `linear(${pts.join(", ")})`;
}

let springCurvesInitialized = false;

/**
 * Progressive enhancement: upgrades `--ease-spring` and `--ease-spring-soft` on `:root`
 * from cubic-bezier fallbacks to true damped-spring CSS `linear()` curves when supported.
 */
export function initLiquidSpringCurves(): void {
  if (springCurvesInitialized || typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  springCurvesInitialized = true;
  try {
    if (
      typeof window.CSS !== "undefined" &&
      typeof window.CSS.supports === "function" &&
      window.CSS.supports("transition-timing-function", "linear(0, 1)")
    ) {
      const root = document.documentElement;
      root.style.setProperty("--ease-spring", buildSpringLinearCurve(0.6, 44));
      root.style.setProperty("--ease-spring-soft", buildSpringLinearCurve(0.82, 36));
    }
  } catch {
    // Retain CSS cubic-bezier fallbacks
  }
}

/**
 * Advances a damped spring one frame (`dt` in seconds).
 * Returns true while still in motion, false once settled within tolerance.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  omega: number,
  zeta: number,
  dt: number,
): boolean {
  const safeDt = Math.min(0.032, Math.max(0.001, dt));
  const displacement = state.x - target;
  const accel = -omega * omega * displacement - 2 * zeta * omega * state.v;
  state.v += accel * safeDt;
  state.x += state.v * safeDt;
  if (Math.abs(state.x - target) < 0.004 && Math.abs(state.v) < 0.01) {
    state.x = target;
    state.v = 0;
    return false;
  }
  return true;
}

const willChangeTimers = new WeakMap<HTMLElement, number>();

/**
 * Applies `will-change: transform` strictly while an element is actively moving/interacting,
 * then clears it automatically once motion settles so mobile GPU VRAM never bloats.
 */
export function engageDynamicWillChange(
  el: HTMLElement | null | undefined,
  releaseAfterMs = 360,
): void {
  if (!el || typeof window === "undefined") return;
  const existing = willChangeTimers.get(el);
  if (existing !== undefined) {
    window.clearTimeout(existing);
  }
  if (el.style.willChange !== "transform") {
    el.style.willChange = "transform";
  }
  const timerId = window.setTimeout(() => {
    willChangeTimers.delete(el);
    if (el.isConnected) {
      el.style.willChange = "";
    }
  }, releaseAfterMs);
  willChangeTimers.set(el, timerId);
}

let reducedMotionMql: MediaQueryList | null = null;
let cachedReducedMotion = false;
let reducedMotionListenerBound = false;

function getCachedReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  if (!reducedMotionListenerBound) {
    reducedMotionListenerBound = true;
    try {
      reducedMotionMql = window.matchMedia("(prefers-reduced-motion: reduce)");
      cachedReducedMotion = reducedMotionMql.matches;
      const onChange = (event: MediaQueryListEvent) => {
        cachedReducedMotion = event.matches;
      };
      if (typeof reducedMotionMql.addEventListener === "function") {
        reducedMotionMql.addEventListener("change", onChange);
      }
    } catch {
      cachedReducedMotion = false;
    }
  }
  return cachedReducedMotion;
}

/**
 * Checks whether Enhanced Mode Liquid Glass & continuous micro-interactions are currently enabled.
 * Uses a cached MediaQueryList subscription so 60-120fps rAF loops never allocate matchMedia objects.
 */
export function isLiquidMotionActive(): boolean {
  if (typeof document === "undefined") return false;
  const root = document.documentElement;
  if (root.getAttribute("data-ui-mode") !== "enhanced") return false;
  if (root.getAttribute("data-engine-mode") === "crisp") return false;
  if (root.getAttribute("data-motion-engine") === "css_native") return false;
  if (getCachedReducedMotion()) return false;
  return true;
}
