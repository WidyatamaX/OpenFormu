import { memo, useCallback, useEffect, useRef, type PointerEvent } from "react";
import { Calculator, FolderOpen, Menu, Wheat } from "lucide-react";
import { useLiquidScrollTarget, type LiquidScrollFrame } from "../../hooks/use-liquid-scroll";
import type { AppRoute } from "../../hooks/use-prototype-store";
import { pickLang } from "../../i18n";
import { engageDynamicWillChange, useOptionalThemeContext } from "../../theme";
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

function renderMobileIcon(id: AppRoute) {
  switch (id) {
    case "formulation":
      return <Calculator className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />;
    case "ingredients":
      return <Wheat className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />;
    case "recipes":
      return <FolderOpen className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />;
    default:
      return <Menu className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />;
  }
}

/**
 * Bottom navigation for mobile viewports (< 768px) with >= 44px tap targets and safe-area insets.
 * - Mode Enhance: Floating Liquid Glass capsule with 1:1 finger scrubbing, velocity stretch,
 *   damped-spring settling, and subtle GPU scroll buoyancy (zero React re-renders).
 * - Mode Biasa: Clean solid docked bottom bar.
 * - Mode Profesional: Crisp flat hairline technical navigation bar.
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
  const isInstantMode = themeCtx?.motionEngine === "css_native";

  const activeSlotIndex = isOverflowRoute ? 3 : Math.max(0, PRIMARY_MOBILE_ROUTES.indexOf(route));

  const capsuleRef = useRef<HTMLDivElement | null>(null);
  const lensRef = useRef<HTMLSpanElement | null>(null);
  const suppressNextClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const scrubRef = useRef<{
    pointerId: number | null;
    startX: number;
    lastX: number;
    lastTs: number;
    innerLeft: number;
    slotWidth: number;
    scrubbing: boolean;
    hoveredSlot: number;
  }>({
    pointerId: null,
    startX: 0,
    lastX: 0,
    lastTs: 0,
    innerLeft: 0,
    slotWidth: 80,
    scrubbing: false,
    hoveredSlot: activeSlotIndex,
  });

  // Sync lens to active slot cleanly whenever route or instant-mode changes outside a scrub gesture
  useEffect(() => {
    const lens = lensRef.current;
    if (!lens || scrubRef.current.scrubbing) return;
    if (!isInstantMode) {
      engageDynamicWillChange(lens, 400);
    } else if (lens.style.willChange !== "") {
      lens.style.willChange = "";
    }
    lens.style.transform = `translate3d(${activeSlotIndex * 100}%, 0, 0)`;
  }, [activeSlotIndex, isInstantMode]);

  // Clear capsule inline buoyancy transform whenever Enhanced continuous motion is disabled
  useEffect(() => {
    if (isEnhanced && !isInstantMode) return undefined;
    const capsule = capsuleRef.current;
    if (capsule) {
      if (capsule.style.transform !== "") capsule.style.transform = "";
      if (capsule.style.willChange !== "") capsule.style.willChange = "";
      delete capsule.dataset.scrubbing;
    }
    return undefined;
  }, [isEnhanced, isInstantMode]);

  useEffect(() => {
    return () => {
      if (suppressTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = null;
      }
    };
  }, []);

  // Subtle GPU-only liquid buoyancy on scroll (zero CLS, zero React re-render, zero resting layer bloat)
  const handleScrollFrame = useCallback((frame: LiquidScrollFrame) => {
    const capsule = capsuleRef.current;
    if (!capsule || scrubRef.current.scrubbing) return;
    if (frame.active) {
      if (capsule.style.willChange !== "transform") {
        capsule.style.willChange = "transform";
      }
      const offsetY = Math.max(-3, Math.min(3, frame.wave * 2.4));
      capsule.style.transform = `translate3d(0, ${offsetY.toFixed(2)}px, 0)`;
    } else {
      if (capsule.style.transform !== "") {
        capsule.style.transform = "";
      }
      if (capsule.style.willChange !== "") {
        capsule.style.willChange = "";
      }
    }
  }, []);

  useLiquidScrollTarget(handleScrollFrame, isEnhanced && !isInstantMode);

  const handleCapsulePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!isEnhanced || isInstantMode) return;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const capsule = capsuleRef.current;
    if (!capsule) return;
    const rect = capsule.getBoundingClientRect();
    const innerPad = 4;
    const usableWidth = Math.max(1, rect.width - innerPad * 2);
    scrubRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      lastX: event.clientX,
      lastTs: performance.now(),
      innerLeft: rect.left + innerPad,
      slotWidth: usableWidth / 4,
      scrubbing: false,
      hoveredSlot: activeSlotIndex,
    };
  };

  const handleCapsulePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const st = scrubRef.current;
    if (st.pointerId !== event.pointerId) return;
    const capsule = capsuleRef.current;
    const lens = lensRef.current;
    if (!capsule || !lens) return;

    const dx = event.clientX - st.startX;
    if (!st.scrubbing) {
      if (Math.abs(dx) < 8) return;
      st.scrubbing = true;
      capsule.dataset.scrubbing = "true";
      engageDynamicWillChange(lens, 800);
      try {
        capsule.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or unsupported pointer capture environments
      }
    }

    const now = performance.now();
    const dt = Math.max(8, now - st.lastTs);
    const vx = (event.clientX - st.lastX) / dt;
    st.lastX = event.clientX;
    st.lastTs = now;

    // Raw continuous slot coordinate with elastic edge rubber-band resistance
    const rawSlot = (event.clientX - st.innerLeft) / st.slotWidth - 0.5;
    let clampedSlot = rawSlot;
    if (rawSlot < 0) clampedSlot = rawSlot * 0.25;
    else if (rawSlot > 3) clampedSlot = 3 + (rawSlot - 3) * 0.25;

    // Velocity-proportional organic glass stretch (Atheros + bilalgursen Liquid Glass)
    const stretchX = 1 + Math.min(0.14, Math.abs(vx) * 0.08);
    const squeezeY = 1 / Math.sqrt(stretchX);

    lens.style.transform = `translate3d(${(clampedSlot * 100).toFixed(2)}%, 0, 0) scale3d(${stretchX.toFixed(3)}, ${squeezeY.toFixed(3)}, 1)`;

    const nextSlot = Math.max(0, Math.min(3, Math.round(rawSlot)));
    if (nextSlot !== st.hoveredSlot) {
      st.hoveredSlot = nextSlot;
      hapticSelection();
    }
  };

  const finishScrub = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const st = scrubRef.current;
    if (st.pointerId !== event.pointerId) return;
    st.pointerId = null;

    if (!st.scrubbing) return;
    st.scrubbing = false;

    const capsule = capsuleRef.current;
    const lens = lensRef.current;
    if (capsule) {
      delete capsule.dataset.scrubbing;
      try {
        if (capsule.hasPointerCapture(event.pointerId)) {
          capsule.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }
    }

    const rawSlot = (event.clientX - st.innerLeft) / st.slotWidth - 0.5;
    const targetSlot = cancelled ? activeSlotIndex : Math.max(0, Math.min(3, Math.round(rawSlot)));
    const nextRoute = targetSlot < 3 ? PRIMARY_MOBILE_ROUTES[targetSlot] : undefined;
    // Opening the "Menu" drawer (slot 3) does not immediately change `route`, so spring the lens
    // cleanly back to `activeSlotIndex`; if the user selects an overflow route inside the drawer,
    // `activeSlotIndex` transitions to 3 and smoothly animates the lens into place.
    const settledSlot =
      cancelled || targetSlot === 3 || !nextRoute || nextRoute === route
        ? activeSlotIndex
        : targetSlot;

    if (lens) {
      engageDynamicWillChange(lens, 420);
      lens.style.transform = `translate3d(${settledSlot * 100}%, 0, 0) scale3d(1, 1, 1)`;
    }

    if (!cancelled) {
      suppressNextClickRef.current = true;
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
      suppressTimerRef.current = window.setTimeout(() => {
        suppressTimerRef.current = null;
        suppressNextClickRef.current = false;
      }, 280);
      if (targetSlot === 3) {
        onOpenDrawer();
      } else if (nextRoute && nextRoute !== route) {
        onNavigate(nextRoute);
      }
    }
  };

  const menuShortLabel = pickLang(language, "Menu", "Menu");
  const menuAriaLabel = pickLang(language, "Menu lainnya", "Menu options");
  const navAriaLabel = pickLang(language, "Navigasi bawah mobile", "Bottom mobile navigation");

  if (isEnhanced) {
    return (
      <nav
        aria-label={navAriaLabel}
        data-mobile-nav-style="floating-capsule"
        className="safe-area-bottom-nav pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pt-1 md:hidden"
      >
        <div
          ref={capsuleRef}
          onPointerDown={handleCapsulePointerDown}
          onPointerMove={handleCapsulePointerMove}
          onPointerUp={(e) => finishScrub(e, false)}
          onPointerCancel={(e) => finishScrub(e, true)}
          onClickCapture={(e) => {
            if (!suppressNextClickRef.current) return;
            suppressNextClickRef.current = false;
            if (suppressTimerRef.current !== null) {
              window.clearTimeout(suppressTimerRef.current);
              suppressTimerRef.current = null;
            }
            e.preventDefault();
            e.stopPropagation();
          }}
          className="solid-glass-chrome pointer-events-auto relative mx-auto grid max-w-md touch-none grid-cols-4 rounded-full p-1 select-none"
        >
          {/* GPU-only sliding & scrubbing Liquid Glass lens indicator */}
          <span
            ref={lensRef}
            aria-hidden="true"
            className="liquid-nav-lens pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(25%-0.125rem)] rounded-full bg-[var(--color-primary)] motion-reduce:transition-none"
            style={{
              transform: `translate3d(${activeSlotIndex * 100}%, 0, 0)`,
            }}
          />

          {PRIMARY_MOBILE_ROUTES.map((id) => {
            const item = NAV_ITEMS.find((n) => n.id === id)!;
            const active = route === id;
            const shortLabel = getNavLabel(item, language, true);
            return (
              <button
                key={id}
                type="button"
                data-nav-route={id}
                onClick={() => {
                  if (suppressNextClickRef.current) return;
                  hapticSelection();
                  onNavigate(id);
                }}
                aria-current={active ? "page" : undefined}
                title={shortLabel}
                className={cn(
                  "landscape-bottom-nav-btn relative z-10 flex min-h-12 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full px-1.5 text-[11px] transition-[transform,color] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
                  active
                    ? "font-bold text-[var(--text-on-primary)]"
                    : "font-semibold text-[var(--text-secondary)]",
                )}
              >
                {renderMobileIcon(id)}
                <span className="max-w-full truncate">{shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            data-nav-drawer-trigger="true"
            onClick={() => {
              if (suppressNextClickRef.current) return;
              hapticSelection();
              onOpenDrawer();
            }}
            aria-label={menuAriaLabel}
            className={cn(
              "landscape-bottom-nav-btn relative z-10 flex min-h-12 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full px-1.5 text-[11px] transition-[transform,color] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
              isOverflowRoute
                ? "font-bold text-[var(--text-on-primary)]"
                : "font-semibold text-[var(--text-secondary)]",
            )}
          >
            <Menu className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span className="max-w-full truncate">{menuShortLabel}</span>
          </button>
        </div>
      </nav>
    );
  }

  return (
    <nav
      aria-label={navAriaLabel}
      data-mobile-nav-style={isProfesional ? "profesional-dock" : "biasa-dock"}
      className={cn(
        "safe-area-bottom-nav-dock fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 items-stretch gap-1 md:hidden",
        isProfesional
          ? "border-t border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]"
          : "border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shadow-[0_-2px_8px_rgba(0,0,0,0.06)]",
      )}
    >
      {PRIMARY_MOBILE_ROUTES.map((id) => {
        const item = NAV_ITEMS.find((n) => n.id === id)!;
        const active = route === id;
        const shortLabel = getNavLabel(item, language, true);
        return (
          <button
            key={id}
            type="button"
            data-nav-route={id}
            onClick={() => {
              hapticSelection();
              onNavigate(id);
            }}
            aria-current={active ? "page" : undefined}
            title={shortLabel}
            className={cn(
              "landscape-bottom-nav-btn flex h-full min-h-11 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 px-1.5 text-[11px] leading-tight transition-[transform,background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
              isProfesional ? "rounded-md" : "rounded-xl active:scale-[0.97]",
              active
                ? "bg-[var(--color-primary)] font-bold text-[var(--text-on-primary)]"
                : "font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-sunken)] hover:text-[var(--text-primary)]",
            )}
          >
            {renderMobileIcon(id)}
            <span className="max-w-full truncate">{shortLabel}</span>
          </button>
        );
      })}
      <button
        type="button"
        data-nav-drawer-trigger="true"
        onClick={() => {
          hapticSelection();
          onOpenDrawer();
        }}
        aria-label={menuAriaLabel}
        className={cn(
          "landscape-bottom-nav-btn flex h-full min-h-11 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 px-1.5 text-[11px] leading-tight transition-[transform,background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
          isProfesional ? "rounded-md" : "rounded-xl active:scale-[0.97]",
          isOverflowRoute
            ? "bg-[var(--color-primary)] font-bold text-[var(--text-on-primary)]"
            : "font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-sunken)] hover:text-[var(--text-primary)]",
        )}
      >
        <Menu className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        <span className="max-w-full truncate">{menuShortLabel}</span>
      </button>
    </nav>
  );
});
