import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Calculator, FolderOpen, Menu, Wheat } from "lucide-react";
import {
  pillLeftToCarouselProgress,
  useNavPillDrag,
  type MobileCarouselSyncBus,
  type NavPillDragFrame,
  type NavPillFlowEvent,
  type NavPillGeometrySnapshot,
  type NavPillMotionFrame,
} from "../../hooks/use-nav-pill-drag";
import type { AppRoute } from "../../hooks/use-prototype-store";
import { pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage } from "../../types";
import { cn } from "../../utils/cn";
import { hapticSelection } from "../../utils/haptics";
import { LiquidGlassWaterline, type LiquidGlassWaterlineHandle } from "../ui/LiquidGlassWaterline";
import { NAV_ITEMS, getNavLabel } from "./navigation-config";

export interface MobileBottomNavProps {
  readonly route: AppRoute;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onOpenDrawer: () => void;
  readonly language: AppLanguage;
  /** Optional zero-setState sync bus shared with the mobile 3-panel content carousel. */
  readonly carouselSyncRef?: RefObject<MobileCarouselSyncBus> | undefined;
}

const PRIMARY_MOBILE_ROUTES: readonly AppRoute[] = ["formulation", "ingredients", "recipes"];
const MOBILE_SLOT_COUNT = 4;

function renderMobileIcon(id: AppRoute, active: boolean) {
  const iconClass = cn(
    "h-[18px] w-[18px] shrink-0 transition-colors duration-150",
    active && "liquid-nav-active-icon",
  );
  switch (id) {
    case "formulation":
      return <Calculator className={iconClass} aria-hidden="true" />;
    case "ingredients":
      return <Wheat className={iconClass} aria-hidden="true" />;
    case "recipes":
      return <FolderOpen className={iconClass} aria-hidden="true" />;
    default:
      return <Menu className={iconClass} aria-hidden="true" />;
  }
}

/**
 * Bottom navigation for mobile viewports (< 768px) with >= 44px tap targets and safe-area insets.
 * - Mode Enhanced: Floating translucent capsule with a real Liquid Glass pill indicator powered by
 *   a single self-stopping Nimbus Waterline WebGL droplet canvas (0% idle GPU) layered cleanly over
 *   the <= 10px backdrop-blur CSS glass lens (automatic CSS fallback if WebGL is unavailable).
 * - Mode Biasa: Docked bottom bar with translucent matte pill and smooth spring drag/tap motion.
 * - Mode Profesional: Crisp flat hairline docked bar with flat indicator pill (no glass/glow/blur).
 * - Visual Effects OFF / prefers-reduced-motion: instant settle, zero blur, zero spring bounce.
 */
export const MobileBottomNav = memo(function MobileBottomNav({
  route,
  onNavigate,
  onOpenDrawer,
  language,
  carouselSyncRef,
}: MobileBottomNavProps) {
  const isOverflowRoute = !PRIMARY_MOBILE_ROUTES.includes(route);
  const themeCtx = useOptionalThemeContext();
  const uiMode = themeCtx?.uiMode ?? "enhanced";
  const isProfesional = uiMode === "profesional";
  const isEnhanced = uiMode === "enhanced";
  const isVisualEffectsOff =
    themeCtx?.motionEngine === "css_native" || themeCtx?.renderingEngine === "crisp";

  const [prefersReduced, setPrefersReduced] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  // Gate WebGL canvas mount strictly to mobile viewport (<768px) so desktop never mounts a hidden mobile context
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? !window.matchMedia("(min-width: 768px)").matches
      : true,
  );
  const [waterlineReady, setWaterlineReady] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const reducedMql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const desktopMql = window.matchMedia("(min-width: 768px)");
    const onReducedChange = (event: MediaQueryListEvent) => setPrefersReduced(event.matches);
    const onDesktopChange = (event: MediaQueryListEvent) => setIsMobileViewport(!event.matches);
    if (typeof reducedMql.addEventListener === "function") {
      reducedMql.addEventListener("change", onReducedChange);
    }
    if (typeof desktopMql.addEventListener === "function") {
      desktopMql.addEventListener("change", onDesktopChange);
    }
    return () => {
      if (typeof reducedMql.removeEventListener === "function") {
        reducedMql.removeEventListener("change", onReducedChange);
      }
      if (typeof desktopMql.removeEventListener === "function") {
        desktopMql.removeEventListener("change", onDesktopChange);
      }
    };
  }, []);

  const mountWaterline = isMobileViewport && isEnhanced && !isVisualEffectsOff && !prefersReduced;
  const activeSlotIndex = isOverflowRoute ? 3 : Math.max(0, PRIMARY_MOBILE_ROUTES.indexOf(route));

  const trackRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const slotBtnRefs = useRef<Array<HTMLButtonElement | null>>([null, null, null, null]);
  const waterlineRef = useRef<LiquidGlassWaterlineHandle | null>(null);
  const geomRef = useRef({
    trackWidth: 0,
    trackHeight: 0,
    pillTop: 4,
    pillHeight: 44,
    activeLeft: 4,
    activeWidth: 88,
  });
  const routeRef = useRef(route);
  const activeSlotRef = useRef(activeSlotIndex);

  useLayoutEffect(() => {
    routeRef.current = route;
    activeSlotRef.current = activeSlotIndex;
  }, [route, activeSlotIndex]);

  const handleWaterlineReady = useCallback((ready: boolean) => {
    setWaterlineReady(ready);
    if (ready) {
      const g = geomRef.current;
      if (g.trackWidth > 0 && g.activeWidth > 0) {
        const h = Math.max(24, g.pillHeight);
        waterlineRef.current?.syncLayout(g.trackWidth, g.trackHeight, g.trackHeight * 0.5, {
          cx: g.activeLeft + g.activeWidth * 0.5,
          cy: g.pillTop + h * 0.5,
          w: g.activeWidth,
          h,
          r: h * 0.5,
        });
      }
    }
  }, []);

  const handleGeometrySync = useCallback((snap: NavPillGeometrySnapshot) => {
    geomRef.current = {
      trackWidth: snap.trackWidth,
      trackHeight: snap.trackHeight,
      pillTop: snap.pillTop,
      pillHeight: snap.pillHeight,
      activeLeft: snap.activeTab.left,
      activeWidth: snap.activeTab.width,
    };
    const h = Math.max(24, snap.pillHeight - 2);
    waterlineRef.current?.syncLayout(snap.trackWidth, snap.trackHeight, snap.trackHeight * 0.5, {
      cx: snap.activeTab.left + snap.activeTab.width * 0.5,
      cy: snap.pillTop + snap.pillHeight * 0.5,
      w: Math.max(24, snap.activeTab.width - 2),
      h,
      r: h * 0.5,
    });
  }, []);

  const handleDragFrame = useCallback((frame: NavPillDragFrame) => {
    const g = geomRef.current;
    const h = Math.max(24, g.pillHeight - 2);
    waterlineRef.current?.setHeadImmediate(
      {
        cx: frame.left + frame.width * 0.5,
        cy: g.pillTop + g.pillHeight * 0.5,
        w: Math.max(24, frame.width - 2),
        h,
        r: h * 0.5,
      },
      frame.velocityPxPerSec,
    );
  }, []);

  const handleFlowLaunch = useCallback((event: NavPillFlowEvent) => {
    const g = geomRef.current;
    const h = Math.max(24, g.pillHeight - 2);
    waterlineRef.current?.flowTo(
      {
        cx: event.targetTab.left + event.targetTab.width * 0.5,
        cy: g.pillTop + g.pillHeight * 0.5,
        w: Math.max(24, event.targetTab.width - 2),
        h,
        r: h * 0.5,
      },
      {
        initialVx: event.initialVelocityPxPerSec,
        isDragRelease: event.isDragRelease,
      },
    );
  }, []);

  const commitRouteOnce = useCallback(
    (nextRoute: AppRoute) => {
      if (nextRoute === routeRef.current) return;
      startTransition(() => {
        onNavigate(nextRoute);
      });
    },
    [onNavigate],
  );

  const setDragHoverSlot = useCallback((slotIndex: number | null) => {
    for (let i = 0; i < MOBILE_SLOT_COUNT; i += 1) {
      const btn = slotBtnRefs.current[i];
      if (!btn) continue;
      if (slotIndex === i) {
        btn.dataset.dragHover = "true";
      } else {
        delete btn.dataset.dragHover;
      }
    }
  }, []);

  const handleHoverSlotChange = useCallback(
    (slotIndex: number) => {
      hapticSelection();
      setDragHoverSlot(slotIndex);
      // Zero React re-render mid-drag: the 3-panel carousel already glides 1:1 via GPU translate3d
      // while the finger slides, and route commits cleanly once on release (preventing Android ARM
      // mid-drag stalls and activeSlotIndex race conditions).
    },
    [setDragHoverSlot],
  );

  const handleReleaseCommit = useCallback(
    (targetSlot: number): number => {
      setDragHoverSlot(null);
      if (targetSlot === 3) {
        onOpenDrawer();
        // Opening the drawer does not change route immediately; settle back onto active tab
        // unless an overflow route (slot 3) is already active.
        return activeSlotRef.current === 3 ? 3 : activeSlotRef.current;
      }
      const nextRoute = PRIMARY_MOBILE_ROUTES[targetSlot];
      if (!nextRoute) {
        return activeSlotRef.current;
      }
      if (nextRoute !== routeRef.current) {
        commitRouteOnce(nextRoute);
      }
      return targetSlot;
    },
    [commitRouteOnce, onOpenDrawer, setDragHoverSlot],
  );

  const handleMotionFrame = useCallback(
    (frame: NavPillMotionFrame) => {
      const bus = carouselSyncRef?.current;
      if (!bus?.onPillMotionFrame) return;
      const progress = pillLeftToCarouselProgress(
        frame.left,
        frame.width,
        frame.tabs,
        PRIMARY_MOBILE_ROUTES.length,
      );
      const tabStep =
        frame.tabs.length >= 2
          ? Math.max(
              1,
              frame.tabs[1]!.left +
                frame.tabs[1]!.width * 0.5 -
                (frame.tabs[0]!.left + frame.tabs[0]!.width * 0.5),
            )
          : Math.max(1, frame.width);
      bus.onPillMotionFrame(progress, frame.velocityPxPerSec / tabStep, frame.active);
    },
    [carouselSyncRef],
  );

  const {
    animateToSlot,
    shouldSuppressClick,
    syncExternalProgress,
    commitExternalSpring,
    settleExternalSlot,
  } = useNavPillDrag({
    trackRef,
    pillRef,
    slotCount: MOBILE_SLOT_COUNT,
    activeSlotIndex,
    orientation: "horizontal",
    layoutKey: uiMode,
    animate: !isVisualEffectsOff,
    liquidPhysics: !isProfesional && !isVisualEffectsOff,
    onHoverSlotChange: handleHoverSlotChange,
    onReleaseCommit: handleReleaseCommit,
    onGeometrySync: handleGeometrySync,
    onDragFrame: handleDragFrame,
    onFlowLaunch: handleFlowLaunch,
    onMotionFrame: handleMotionFrame,
  });

  useEffect(() => {
    const bus = carouselSyncRef?.current;
    if (!bus) return undefined;
    bus.onCarouselMotionFrame = (progress, velProgress, dragging) => {
      syncExternalProgress(progress, velProgress, dragging, PRIMARY_MOBILE_ROUTES.length);
    };
    bus.onCarouselReleaseSpring = (targetSlot, velProgress, isDragRelease) => {
      commitExternalSpring(targetSlot, velProgress, isDragRelease, PRIMARY_MOBILE_ROUTES.length);
    };
    bus.onCarouselSettle = (targetSlot) => {
      settleExternalSlot(targetSlot);
    };
    return () => {
      bus.onCarouselMotionFrame = null;
      bus.onCarouselReleaseSpring = null;
      bus.onCarouselSettle = null;
    };
  }, [carouselSyncRef, commitExternalSpring, settleExternalSlot, syncExternalProgress]);

  const handlePrimaryTap = (slotIndex: number, id: AppRoute) => {
    if (shouldSuppressClick()) return;
    hapticSelection();
    carouselSyncRef?.current?.ensurePrimaryTabsMounted?.();
    if (id === route) {
      const g = geomRef.current;
      if (g.activeWidth > 0) {
        waterlineRef.current?.rippleAt(
          g.activeLeft + g.activeWidth * 0.5,
          g.pillTop + Math.max(24, g.pillHeight) * 0.5,
          0.45,
        );
      }
      return;
    }
    animateToSlot(slotIndex, true);
    commitRouteOnce(id);
  };

  const handleDrawerTap = () => {
    if (shouldSuppressClick()) return;
    hapticSelection();
    const g = geomRef.current;
    if (g.trackWidth > 0) {
      waterlineRef.current?.rippleAt(
        g.trackWidth * 0.875,
        g.pillTop + Math.max(24, g.pillHeight) * 0.5,
        0.48,
      );
    }
    onOpenDrawer();
  };

  const menuShortLabel = pickLang(language, "Menu", "Menu");
  const menuAriaLabel = pickLang(language, "Menu lainnya", "Menu options");
  const navAriaLabel = pickLang(language, "Navigasi bawah mobile", "Bottom mobile navigation");

  const navStyleAttr = isEnhanced
    ? "floating-capsule"
    : isProfesional
      ? "profesional-dock"
      : "biasa-dock";

  return (
    <nav
      aria-label={navAriaLabel}
      data-mobile-nav-style={navStyleAttr}
      className={cn(
        "liquid-nav-root fixed inset-x-0 bottom-0 z-40 md:hidden",
        isEnhanced
          ? "safe-area-bottom-nav pointer-events-none px-3 pt-2 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:h-full before:bg-gradient-to-t before:from-[var(--bg-canvas)] before:via-[var(--bg-canvas)]/90 before:to-transparent"
          : isProfesional
            ? "safe-area-bottom-nav-dock border-t border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]"
            : "safe-area-bottom-nav-dock border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shadow-[0_-2px_8px_rgba(0,0,0,0.06)]",
      )}
    >
      <div
        ref={trackRef}
        data-nav-track="true"
        data-waterline-active={mountWaterline && waterlineReady ? "true" : undefined}
        onPointerDownCapture={() => {
          carouselSyncRef?.current?.ensurePrimaryTabsMounted?.();
        }}
        onClickCapture={(event) => {
          if (!shouldSuppressClick()) return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className={cn(
          "relative z-[1] grid touch-none grid-cols-4 select-none",
          isEnhanced
            ? "liquid-nav-capsule pointer-events-auto mx-auto max-w-md overflow-hidden rounded-full p-1"
            : "h-full w-full items-stretch gap-1",
        )}
      >
        {/* GPU-only travelling Liquid Glass pill indicator (transform owned exclusively by rAF ref;
            provides <=10px optical backdrop blur & automatic CSS glass fallback when WebGL is inactive) */}
        <span
          ref={pillRef}
          aria-hidden="true"
          data-nav-pill="true"
          className={cn(
            "liquid-nav-lens pointer-events-none absolute left-0",
            isEnhanced
              ? "top-1.5 bottom-1.5 rounded-full"
              : isProfesional
                ? "top-0 bottom-0 rounded-md"
                : "top-0 bottom-0 rounded-xl",
          )}
        />

        {/* Single lightweight self-stopping WebGL Nimbus Waterline droplet shader (Enhanced + Effects ON only) */}
        {mountWaterline && (
          <LiquidGlassWaterline
            ref={waterlineRef}
            onWebGLReady={handleWaterlineReady}
            className="pointer-events-none absolute inset-0 z-[2] h-full w-full rounded-full"
          />
        )}

        {PRIMARY_MOBILE_ROUTES.map((id, slotIndex) => {
          const item = NAV_ITEMS.find((n) => n.id === id)!;
          const active = route === id;
          const shortLabel = getNavLabel(item, language, true);
          return (
            <button
              key={id}
              ref={(el) => {
                slotBtnRefs.current[slotIndex] = el;
              }}
              type="button"
              draggable={false}
              data-nav-slot={slotIndex}
              data-nav-route={id}
              onClick={() => handlePrimaryTap(slotIndex, id)}
              aria-current={active ? "page" : undefined}
              title={shortLabel}
              className={cn(
                "landscape-bottom-nav-btn relative z-10 flex min-w-0 cursor-pointer touch-none flex-col items-center justify-center gap-0.5 px-1.5 text-[11px] leading-tight select-none transition-[transform,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
                isEnhanced
                  ? "min-h-12 rounded-full active:scale-[0.95]"
                  : isProfesional
                    ? "h-full min-h-11 rounded-md"
                    : "h-full min-h-11 rounded-xl active:scale-[0.97]",
                active
                  ? "font-bold text-[var(--text-primary)]"
                  : "font-semibold text-[var(--text-secondary)]",
              )}
            >
              {renderMobileIcon(id, active)}
              <span className="max-w-full truncate">{shortLabel}</span>
            </button>
          );
        })}

        <button
          ref={(el) => {
            slotBtnRefs.current[3] = el;
          }}
          type="button"
          draggable={false}
          data-nav-slot={3}
          data-nav-drawer-trigger="true"
          onClick={handleDrawerTap}
          aria-current={isOverflowRoute ? "page" : undefined}
          aria-label={menuAriaLabel}
          className={cn(
            "landscape-bottom-nav-btn relative z-10 flex min-w-0 cursor-pointer touch-none flex-col items-center justify-center gap-0.5 px-1.5 text-[11px] leading-tight select-none transition-[transform,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
            isEnhanced
              ? "min-h-12 rounded-full active:scale-[0.95]"
              : isProfesional
                ? "h-full min-h-11 rounded-md"
                : "h-full min-h-11 rounded-xl active:scale-[0.97]",
            isOverflowRoute
              ? "font-bold text-[var(--text-primary)]"
              : "font-semibold text-[var(--text-secondary)]",
          )}
        >
          {renderMobileIcon("settings", isOverflowRoute)}
          <span className="max-w-full truncate">{menuShortLabel}</span>
        </button>
      </div>
    </nav>
  );
});
