import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { Calculator, FolderOpen, Menu, Wheat } from "lucide-react";
import { useLiquidScrollTarget, type LiquidScrollFrame } from "../../hooks/use-liquid-scroll";
import { useNavPillDrag } from "../../hooks/use-nav-pill-drag";
import type { AppRoute } from "../../hooks/use-prototype-store";
import { pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage } from "../../types";
import { cn } from "../../utils/cn";
import { hapticSelection } from "../../utils/haptics";
import { NAV_ITEMS, getNavLabel } from "./navigation-config";

export interface MobileBottomNavProps {
  readonly route: AppRoute;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onOpenDrawer: () => void;
  readonly language: AppLanguage;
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
 * - Mode Enhanced: Floating translucent capsule with a real Liquid Glass pill indicator
 *   (palette-tinted translucent glass, inner top-edge specular rim, <= 10px single-surface blur,
 *   1:1 finger drag with velocity stretch/squash and velocity-seeded spring settle).
 * - Mode Biasa: Docked bottom bar with translucent matte pill and smooth spring drag/tap motion.
 * - Mode Profesional: Crisp flat hairline docked bar with flat indicator pill (no glass/glow/blur).
 * - Visual Effects OFF / prefers-reduced-motion: instant settle, zero blur, zero spring bounce.
 */
export const MobileBottomNav = memo(function MobileBottomNav({
  route,
  onNavigate,
  onOpenDrawer,
  language,
}: MobileBottomNavProps) {
  const isOverflowRoute = !PRIMARY_MOBILE_ROUTES.includes(route);
  const themeCtx = useOptionalThemeContext();
  const uiMode = themeCtx?.uiMode ?? "enhanced";
  const isProfesional = uiMode === "profesional";
  const isEnhanced = uiMode === "enhanced";
  const isVisualEffectsOff =
    themeCtx?.motionEngine === "css_native" || themeCtx?.renderingEngine === "crisp";

  const activeSlotIndex = isOverflowRoute ? 3 : Math.max(0, PRIMARY_MOBILE_ROUTES.indexOf(route));

  const trackRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const routeRef = useRef(route);
  const activeSlotRef = useRef(activeSlotIndex);

  useLayoutEffect(() => {
    routeRef.current = route;
    activeSlotRef.current = activeSlotIndex;
  }, [route, activeSlotIndex]);

  const commitRouteOnce = useCallback(
    (nextRoute: AppRoute) => {
      if (nextRoute === routeRef.current) return;
      startTransition(() => {
        onNavigate(nextRoute);
      });
    },
    [onNavigate],
  );

  const handleBoundaryCross = useCallback(() => {
    hapticSelection();
  }, []);

  const handleReleaseCommit = useCallback(
    (targetSlot: number): number => {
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
    [commitRouteOnce, onOpenDrawer],
  );

  const { animateToSlot, shouldSuppressClick, isDraggingRef } = useNavPillDrag({
    trackRef,
    pillRef,
    slotCount: MOBILE_SLOT_COUNT,
    activeSlotIndex,
    layoutKey: uiMode,
    animate: !isVisualEffectsOff,
    liquidPhysics: !isProfesional && !isVisualEffectsOff,
    onBoundaryCross: handleBoundaryCross,
    onReleaseCommit: handleReleaseCommit,
  });

  // Clear capsule inline buoyancy transform whenever Enhanced continuous motion is disabled
  useEffect(() => {
    if (isEnhanced && !isVisualEffectsOff) return undefined;
    const track = trackRef.current;
    if (track) {
      if (track.style.transform !== "") track.style.transform = "";
      if (track.style.willChange !== "") track.style.willChange = "";
    }
    return undefined;
  }, [isEnhanced, isVisualEffectsOff]);

  // Subtle GPU-only liquid buoyancy on scroll (zero CLS, zero React re-render, zero resting layer bloat)
  const handleScrollFrame = useCallback(
    (frame: LiquidScrollFrame) => {
      const track = trackRef.current;
      if (!track || isDraggingRef.current) return;
      if (frame.active) {
        if (track.style.willChange !== "transform") {
          track.style.willChange = "transform";
        }
        const offsetY = Math.max(-3, Math.min(3, frame.wave * 2.4));
        track.style.transform = `translate3d(0, ${offsetY.toFixed(2)}px, 0)`;
      } else {
        if (track.style.transform !== "") {
          track.style.transform = "";
        }
        if (track.style.willChange !== "") {
          track.style.willChange = "";
        }
      }
    },
    [isDraggingRef],
  );

  useLiquidScrollTarget(handleScrollFrame, isEnhanced && !isVisualEffectsOff);

  const handlePrimaryTap = (slotIndex: number, id: AppRoute) => {
    if (shouldSuppressClick()) return;
    hapticSelection();
    animateToSlot(slotIndex, id !== route);
    commitRouteOnce(id);
  };

  const handleDrawerTap = () => {
    if (shouldSuppressClick()) return;
    hapticSelection();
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
          ? "safe-area-bottom-nav pointer-events-none px-3 pt-1"
          : isProfesional
            ? "safe-area-bottom-nav-dock border-t border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]"
            : "safe-area-bottom-nav-dock border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shadow-[0_-2px_8px_rgba(0,0,0,0.06)]",
      )}
    >
      <div
        ref={trackRef}
        data-nav-track="true"
        onClickCapture={(event) => {
          if (!shouldSuppressClick()) return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className={cn(
          "relative grid touch-none grid-cols-4 select-none",
          isEnhanced
            ? "liquid-nav-capsule pointer-events-auto mx-auto max-w-md rounded-full p-1"
            : "h-full w-full items-stretch gap-1",
        )}
      >
        {/* GPU-only travelling Liquid Glass pill indicator (transform owned exclusively by rAF ref) */}
        <span
          ref={pillRef}
          aria-hidden="true"
          data-nav-pill="true"
          className={cn(
            "liquid-nav-lens pointer-events-none absolute left-0",
            isEnhanced
              ? "top-1 bottom-1 rounded-full"
              : isProfesional
                ? "top-0 bottom-0 rounded-md"
                : "top-0 bottom-0 rounded-xl",
          )}
        />

        {PRIMARY_MOBILE_ROUTES.map((id, slotIndex) => {
          const item = NAV_ITEMS.find((n) => n.id === id)!;
          const active = route === id;
          const shortLabel = getNavLabel(item, language, true);
          return (
            <button
              key={id}
              type="button"
              data-nav-route={id}
              onClick={() => handlePrimaryTap(slotIndex, id)}
              aria-current={active ? "page" : undefined}
              title={shortLabel}
              className={cn(
                "landscape-bottom-nav-btn relative z-10 flex min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 px-1.5 text-[11px] leading-tight transition-[transform,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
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
          type="button"
          data-nav-drawer-trigger="true"
          onClick={handleDrawerTap}
          aria-current={isOverflowRoute ? "page" : undefined}
          aria-label={menuAriaLabel}
          className={cn(
            "landscape-bottom-nav-btn relative z-10 flex min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 px-1.5 text-[11px] leading-tight transition-[transform,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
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
