import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Calculator,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  FolderOpen,
  Layers,
  Settings,
  Wheat,
} from "lucide-react";
import appLogo from "../../assets/logo-squircle.png";
import {
  useNavPillDrag,
  type NavPillDragFrame,
  type NavPillFlowEvent,
  type NavPillGeometrySnapshot,
} from "../../hooks/use-nav-pill-drag";
import type { AppRoute } from "../../hooks/use-prototype-store";
import { pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage } from "../../types";
import { cn } from "../../utils/cn";
import { hapticSelection } from "../../utils/haptics";
import { AnimatedTextSwap } from "../ui/AnimatedText";
import { LiquidGlassWaterline, type LiquidGlassWaterlineHandle } from "../ui/LiquidGlassWaterline";
import { TrakteerSupportButton } from "../ui/TrakteerSupportButton";
import { NAV_ITEMS, getNavLabel } from "./navigation-config";

export interface DesktopSidebarProps {
  readonly route: AppRoute;
  readonly onNavigate: (route: AppRoute) => void;
  readonly language: AppLanguage;
  readonly expanded: boolean;
  readonly onToggleExpanded: () => void;
  readonly isOnline?: boolean;
}

function renderNavIcon(id: AppRoute, emphasized = false) {
  const strokeWidth = emphasized ? 2.4 : 2;
  switch (id) {
    case "formulation":
      return (
        <Calculator className="h-6 w-6 shrink-0" strokeWidth={strokeWidth} aria-hidden="true" />
      );
    case "ingredients":
      return (
        <Wheat
          className="h-[18px] w-[18px] shrink-0"
          strokeWidth={strokeWidth}
          aria-hidden="true"
        />
      );
    case "requirements":
      return (
        <ClipboardList
          className="h-[18px] w-[18px] shrink-0"
          strokeWidth={strokeWidth}
          aria-hidden="true"
        />
      );
    case "recipes":
      return (
        <FolderOpen
          className="h-[18px] w-[18px] shrink-0"
          strokeWidth={strokeWidth}
          aria-hidden="true"
        />
      );
    case "advanced":
      return (
        <Layers
          className="h-[18px] w-[18px] shrink-0"
          strokeWidth={strokeWidth}
          aria-hidden="true"
        />
      );
    case "settings":
      return (
        <Settings
          className="h-[18px] w-[18px] shrink-0"
          strokeWidth={strokeWidth}
          aria-hidden="true"
        />
      );
  }
}

/**
 * Desktop sidebar supporting:
 * - Enhance (Visual Effects ON): translucent Liquid Glass pill + vertical Nimbus Waterline WebGL droplet engine
 *   with click-to-flow and press-hold-drag live panel switching.
 * - Biasa: clean matte sliding indicator with smooth spring motion.
 * - Profesional: crisp flat indicator (0 glass/blur/glow).
 * - Visual Effects OFF / prefers-reduced-motion: instant settle.
 */
export const DesktopSidebar = memo(function DesktopSidebar({
  route,
  onNavigate,
  language,
  expanded,
  onToggleExpanded,
}: DesktopSidebarProps) {
  const themeCtx = useOptionalThemeContext();
  const uiMode = themeCtx?.uiMode ?? (themeCtx?.uiEnhancer === false ? "biasa" : "enhanced");
  const isEnhanced = uiMode === "enhanced";
  const isAntiSlop = uiMode === "profesional";
  const isVisualEffectsOff =
    themeCtx?.motionEngine === "css_native" || themeCtx?.renderingEngine === "crisp";

  const [prefersReduced, setPrefersReduced] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  // Gate WebGL canvas mount strictly to desktop sidebar viewport (>=1024px) so mobile never mounts a hidden desktop context
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(min-width: 1024px)").matches
      : false,
  );
  const [waterlineReady, setWaterlineReady] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const reducedMql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const desktopMql = window.matchMedia("(min-width: 1024px)");
    const onReducedChange = (event: MediaQueryListEvent) => setPrefersReduced(event.matches);
    const onDesktopChange = (event: MediaQueryListEvent) => setIsDesktopViewport(event.matches);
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

  const mountWaterline = isDesktopViewport && isEnhanced && !isVisualEffectsOff && !prefersReduced;
  const activeSlotIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((item) => item.id === route),
  );

  const trackRef = useRef<HTMLElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const waterlineRef = useRef<LiquidGlassWaterlineHandle | null>(null);
  const geomRef = useRef({
    trackWidth: 0,
    trackHeight: 0,
    pillLeft: 8,
    pillWidth: 228,
    activeTop: 0,
    activeHeight: 60,
  });
  const routeRef = useRef(route);

  useLayoutEffect(() => {
    routeRef.current = route;
  }, [route]);

  const computePillRadius = (height: number) => Math.min(16, height * 0.34);

  const handleWaterlineReady = useCallback((ready: boolean) => {
    setWaterlineReady(ready);
    if (ready) {
      const g = geomRef.current;
      if (g.trackWidth > 0 && g.trackHeight > 0 && g.pillWidth > 0) {
        const h = Math.max(28, g.activeHeight);
        waterlineRef.current?.syncLayout(g.trackWidth, g.trackHeight, 16, {
          cx: g.pillLeft + g.pillWidth * 0.5,
          cy: g.activeTop + h * 0.5,
          w: g.pillWidth,
          h,
          r: computePillRadius(h),
        });
      }
    }
  }, []);

  const handleGeometrySync = useCallback((snap: NavPillGeometrySnapshot) => {
    geomRef.current = {
      trackWidth: snap.trackWidth,
      trackHeight: snap.trackHeight,
      pillLeft: snap.pillLeft,
      pillWidth: snap.pillWidth,
      activeTop: snap.activeTab.left,
      activeHeight: snap.activeTab.width,
    };
    const h = Math.max(28, snap.activeTab.width);
    waterlineRef.current?.syncLayout(snap.trackWidth, snap.trackHeight, 16, {
      cx: snap.pillLeft + snap.pillWidth * 0.5,
      cy: snap.activeTab.left + h * 0.5,
      w: snap.pillWidth,
      h,
      r: computePillRadius(h),
    });
  }, []);

  const handleDragFrame = useCallback((frame: NavPillDragFrame) => {
    const g = geomRef.current;
    const h = Math.max(28, frame.width);
    waterlineRef.current?.setHeadImmediate(
      {
        cx: g.pillLeft + g.pillWidth * 0.5,
        cy: frame.left + h * 0.5,
        w: g.pillWidth,
        h,
        r: computePillRadius(h),
      },
      frame.velocityPxPerSec,
    );
  }, []);

  const handleFlowLaunch = useCallback((event: NavPillFlowEvent) => {
    const g = geomRef.current;
    const h = Math.max(28, event.targetTab.width);
    waterlineRef.current?.flowTo(
      {
        cx: g.pillLeft + g.pillWidth * 0.5,
        cy: event.targetTab.left + h * 0.5,
        w: g.pillWidth,
        h,
        r: computePillRadius(h),
      },
      {
        initialVy: event.initialVelocityPxPerSec,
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

  const handleHoverSlotChange = useCallback(
    (slotIndex: number) => {
      hapticSelection();
      const targetItem = NAV_ITEMS[slotIndex];
      if (targetItem) {
        commitRouteOnce(targetItem.id);
      }
    },
    [commitRouteOnce],
  );

  const handleReleaseCommit = useCallback(
    (targetSlot: number): number => {
      const targetItem = NAV_ITEMS[targetSlot];
      if (!targetItem) return activeSlotIndex;
      if (targetItem.id !== routeRef.current) {
        commitRouteOnce(targetItem.id);
      }
      return targetSlot;
    },
    [activeSlotIndex, commitRouteOnce],
  );

  const { animateToSlot, shouldSuppressClick } = useNavPillDrag({
    trackRef,
    pillRef,
    slotCount: NAV_ITEMS.length,
    activeSlotIndex,
    orientation: "vertical",
    layoutKey: `${uiMode}-${expanded ? "expanded" : "collapsed"}`,
    animate: !isVisualEffectsOff,
    liquidPhysics: !isAntiSlop && !isVisualEffectsOff,
    onHoverSlotChange: handleHoverSlotChange,
    onReleaseCommit: handleReleaseCommit,
    onGeometrySync: handleGeometrySync,
    onDragFrame: handleDragFrame,
    onFlowLaunch: handleFlowLaunch,
  });

  const handleNavClick = (slotIndex: number, id: AppRoute) => {
    if (shouldSuppressClick()) return;
    hapticSelection();
    if (id === route) {
      const g = geomRef.current;
      if (g.pillWidth > 0) {
        waterlineRef.current?.rippleAt(
          g.pillLeft + g.pillWidth * 0.5,
          g.activeTop + Math.max(28, g.activeHeight) * 0.5,
          0.45,
        );
      }
      return;
    }
    animateToSlot(slotIndex, true);
    commitRouteOnce(id);
  };

  return (
    <aside
      aria-label={pickLang(language, "Navigasi utama desktop", "Desktop main navigation")}
      className={cn(
        "relative z-30 hidden shrink-0 flex-col justify-between pb-3 lg:flex",
        isEnhanced
          ? "sidebar-acrylic-shell border-r border-white/10 text-[var(--shell-chrome-fg)]"
          : isAntiSlop
            ? "border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
            : "bg-[var(--shell-chrome-bg)] text-[var(--shell-chrome-fg)]",
        expanded ? "w-[244px] min-w-[244px] max-w-[244px]" : "w-[72px] min-w-[72px] max-w-[72px]",
      )}
    >
      <div className="flex flex-col items-center">
        <div
          className={cn(
            "flex h-[64px] w-full shrink-0 items-center border-b",
            isAntiSlop ? "border-[var(--border-subtle)]" : "border-white/10",
            expanded ? "justify-between px-4" : "justify-center",
          )}
        >
          <button
            type="button"
            onClick={() => onNavigate("formulation")}
            aria-label={pickLang(
              language,
              "OpenFormu: Beranda Formulasi",
              "OpenFormu: Formulation Home",
            )}
            title="OpenFormu"
            className={cn(
              "inline-flex cursor-pointer items-center gap-2.5 rounded-xl transition-transform duration-150 hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
              !isAntiSlop && "active:scale-95",
              isAntiSlop && "min-h-11 px-1",
            )}
          >
            <span
              className={cn(
                "relative inline-flex shrink-0 rounded-[11px]",
                isEnhanced && "shadow-[0_0_16px_var(--sidebar-orb-glow,rgba(16,185,129,0.28))]",
              )}
            >
              <img
                src={appLogo}
                alt="Logo OpenFormu"
                width={36}
                height={36}
                className="h-9 w-9 shrink-0 rounded-[11px] object-cover"
              />
            </span>
            {expanded && (
              <span className="inline-flex items-baseline gap-0 text-[19px] font-extrabold tracking-tight leading-none">
                <span className={isAntiSlop ? "text-[var(--text-primary)]" : "text-white"}>
                  Open
                </span>
                <span
                  className={
                    isAntiSlop ? "text-[var(--color-primary)]" : "text-[var(--shell-chrome-accent)]"
                  }
                >
                  Formu
                </span>
              </span>
            )}
          </button>
        </div>

        <nav
          ref={trackRef}
          data-sidebar-nav-track="true"
          data-waterline-active={mountWaterline && waterlineReady ? "true" : undefined}
          onClickCapture={(event) => {
            if (!shouldSuppressClick()) return;
            event.preventDefault();
            event.stopPropagation();
          }}
          className={cn(
            "relative mt-3 flex w-full touch-none flex-col gap-1 select-none",
            isEnhanced ? "px-2" : isAntiSlop ? "px-2.5" : "px-2",
          )}
          aria-label={pickLang(language, "Menu modul", "Module menu")}
        >
          {/* Travelling Liquid Glass / Matte / Flat sliding indicator pill */}
          <span
            ref={pillRef}
            aria-hidden="true"
            data-sidebar-nav-pill="true"
            className={cn(
              "liquid-sidebar-lens pointer-events-none absolute top-0 z-[1]",
              isEnhanced
                ? "glowing-nav-pill inset-x-2 rounded-2xl"
                : isAntiSlop
                  ? "inset-x-2.5 rounded-lg"
                  : "nav-liquid-cutout inset-x-2 rounded-xl",
            )}
          />

          {/* Single self-stopping vertical Nimbus Waterline WebGL droplet canvas (Desktop >=1024px Enhanced + Effects ON) */}
          {mountWaterline && (
            <LiquidGlassWaterline
              ref={waterlineRef}
              orientation="vertical"
              forceDarkSurface
              onWebGLReady={handleWaterlineReady}
              className="pointer-events-none absolute inset-0 z-[2] h-full w-full rounded-2xl"
            />
          )}

          {NAV_ITEMS.map((item, slotIndex) => {
            const active = item.id === route;
            const isPrimaryHub = item.id === "formulation";
            const fullLabel = getNavLabel(item, language);

            return (
              <div key={item.id} className="w-full">
                {isAntiSlop &&
                  item.id === "advanced" &&
                  (expanded ? (
                    <p className="px-2.5 pt-2.5 pb-1 text-[11px] font-semibold text-[var(--text-muted)]">
                      {pickLang(language, "Sistem", "System")}
                    </p>
                  ) : (
                    <div
                      aria-hidden="true"
                      className="mx-2 my-1.5 border-b border-[var(--border-subtle)]"
                    />
                  ))}
                <button
                  type="button"
                  data-nav-slot={slotIndex}
                  onClick={() => handleNavClick(slotIndex, item.id)}
                  aria-label={fullLabel}
                  aria-current={active ? "page" : undefined}
                  title={fullLabel}
                  data-nav-route={item.id}
                  data-primary-hub={isPrimaryHub ? "true" : undefined}
                  className={cn(
                    "group relative z-10 flex w-full cursor-pointer items-center transition-[transform,color,background-color,border-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
                    !isAntiSlop && "active:scale-[0.98]",
                    isEnhanced
                      ? isPrimaryHub
                        ? "h-[60px] rounded-2xl"
                        : "h-10 rounded-xl"
                      : isAntiSlop
                        ? isPrimaryHub
                          ? "h-[60px] rounded-lg"
                          : "min-h-11 rounded-lg"
                        : isPrimaryHub
                          ? "h-[60px] rounded-xl"
                          : "h-10 rounded-xl",
                    expanded
                      ? isPrimaryHub
                        ? "justify-start gap-3 px-3.5 text-left"
                        : "justify-start gap-2.5 px-3 text-left"
                      : "justify-center px-0",
                    active
                      ? isAntiSlop
                        ? "border border-[var(--color-primary)] font-bold text-[var(--text-primary)]"
                        : "text-white"
                      : isAntiSlop
                        ? "border border-transparent font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-sunken)]/70 hover:text-[var(--text-primary)]"
                        : "text-white/75 hover:bg-white/8 hover:text-white",
                  )}
                >
                  <span
                    className={cn(
                      "relative z-10 flex items-center justify-center",
                      !isAntiSlop &&
                        "transition-transform duration-150 group-hover:scale-105 motion-reduce:transform-none",
                      isPrimaryHub &&
                        (isAntiSlop
                          ? "h-9 w-9 shrink-0 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-[var(--color-primary)]"
                          : "h-9 w-9 shrink-0 rounded-xl border border-white/20 bg-white/12 shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]"),
                      active && isEnhanced && "drop-shadow-[0_0_8px_rgba(255,255,255,0.45)]",
                      active && isAntiSlop && !isPrimaryHub && "text-[var(--color-primary)]",
                    )}
                  >
                    {renderNavIcon(item.id, isAntiSlop && active)}
                  </span>

                  {expanded && (
                    <span
                      className={cn(
                        "relative z-10 min-w-0 flex-1",
                        isPrimaryHub
                          ? "line-clamp-2 text-[14px] leading-tight font-extrabold tracking-tight"
                          : isAntiSlop && active
                            ? "truncate text-xs font-bold"
                            : "truncate text-xs font-semibold",
                      )}
                    >
                      <AnimatedTextSwap text={fullLabel} multiline={isPrimaryHub} />
                    </span>
                  )}

                  {!expanded && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none absolute left-full z-50 ml-3 translate-x-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap opacity-0 transition-[opacity,transform] duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100",
                        isAntiSlop
                          ? "border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] shadow-md"
                          : "border-white/15 bg-[var(--sidebar-deep-end,var(--bg-surface-elevated))] text-white shadow-xl",
                      )}
                    >
                      {fullLabel}
                    </span>
                  )}
                </button>
                {isPrimaryHub && (
                  <>
                    <div
                      aria-hidden="true"
                      className={cn(
                        "border-b",
                        isAntiSlop
                          ? "mx-2 my-2 border-[var(--border-subtle)]"
                          : isEnhanced
                            ? "mx-2 my-2 border-white/12 opacity-80"
                            : "my-3 mr-5 ml-3 border-white/12 opacity-80",
                      )}
                    />
                    {isAntiSlop && expanded && (
                      <p className="px-2.5 pt-1 pb-1 text-[11px] font-semibold text-[var(--text-muted)]">
                        {pickLang(language, "Pustaka & Resep", "Library & Recipes")}
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      <div className={cn("flex w-full flex-col gap-2 px-2.5", !expanded && "items-center px-2")}>
        <TrakteerSupportButton variant="sidebar" compact={!expanded} language={language} />

        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          aria-label={
            expanded
              ? pickLang(language, "Perkecil sidebar navigasi", "Collapse navigation sidebar")
              : pickLang(language, "Perbesar sidebar navigasi", "Expand navigation sidebar")
          }
          title={
            expanded
              ? pickLang(language, "Perkecil sidebar", "Collapse sidebar")
              : pickLang(language, "Perbesar sidebar", "Expand sidebar")
          }
          className={cn(
            "elastic-size-box inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-[transform,background-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
            isAntiSlop
              ? cn(
                  "min-h-11 border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-sunken)]",
                  expanded ? "w-full px-3" : "w-11",
                )
              : cn(
                  "h-8 border-white/15 bg-white/10 text-white/90 hover:bg-white/18 active:scale-95",
                  expanded ? "w-full px-3" : "w-9",
                ),
          )}
        >
          {expanded ? (
            <>
              <ChevronsLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                <AnimatedTextSwap text={pickLang(language, "Perkecil Menu", "Collapse")} />
              </span>
            </>
          ) : (
            <ChevronsRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>
    </aside>
  );
});
