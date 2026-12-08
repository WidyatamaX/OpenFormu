import { memo } from "react";
import { Calculator, FolderOpen, Menu, Wheat } from "lucide-react";
import type { AppRoute } from "../../hooks/use-prototype-store";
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

function renderMobileIcon(id: AppRoute) {
  switch (id) {
    case "formulation":
      return <Calculator className="h-[18px] w-[18px]" aria-hidden="true" />;
    case "ingredients":
      return <Wheat className="h-[18px] w-[18px]" aria-hidden="true" />;
    case "recipes":
      return <FolderOpen className="h-[18px] w-[18px]" aria-hidden="true" />;
    default:
      return <Menu className="h-[18px] w-[18px]" aria-hidden="true" />;
  }
}

/**
 * Bottom navigation for mobile viewports (< 768px) with >= 44px tap targets and safe-area insets.
 * - Mode Enhance: Floating Solid Glass capsule with composite-only GPU translate3d active pill indicator.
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
  const uiMode = useOptionalThemeContext()?.uiMode ?? "enhanced";
  const isProfesional = uiMode === "profesional";
  const isEnhanced = uiMode === "enhanced";

  const activeSlotIndex = isOverflowRoute ? 3 : Math.max(0, PRIMARY_MOBILE_ROUTES.indexOf(route));

  if (isEnhanced) {
    return (
      <nav
        aria-label="Navigasi bawah mobile"
        data-mobile-nav-style="floating-capsule"
        className="safe-area-bottom-nav pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pt-1 md:hidden"
      >
        <div className="solid-glass-chrome pointer-events-auto relative mx-auto grid max-w-md grid-cols-4 rounded-full p-1">
          {/* GPU-only sliding active indicator pill (translate3d, zero layout reflow) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(25%-0.125rem)] rounded-full bg-[var(--color-primary)] shadow-[0_2px_10px_-2px_rgba(0,0,0,0.28)] transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
            style={{
              transform: `translate3d(${activeSlotIndex * 100}%, 0, 0)`,
            }}
          />

          {PRIMARY_MOBILE_ROUTES.map((id) => {
            const item = NAV_ITEMS.find((n) => n.id === id)!;
            const active = route === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  hapticSelection();
                  onNavigate(id);
                }}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "landscape-bottom-nav-btn relative z-10 flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full px-1 text-[11px] transition-[transform,color] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
                  active
                    ? "font-bold text-[var(--text-on-primary)]"
                    : "font-semibold text-[var(--text-secondary)]",
                )}
              >
                {renderMobileIcon(id)}
                <span className="truncate">{getNavLabel(item, language, true)}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              hapticSelection();
              onOpenDrawer();
            }}
            aria-label={language === "id" ? "Menu lainnya" : "Menu options"}
            className={cn(
              "landscape-bottom-nav-btn relative z-10 flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full px-1 text-[11px] transition-[transform,color] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.95] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
              isOverflowRoute
                ? "font-bold text-[var(--text-on-primary)]"
                : "font-semibold text-[var(--text-secondary)]",
            )}
          >
            <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>Menu</span>
          </button>
        </div>
      </nav>
    );
  }

  return (
    <nav
      aria-label="Navigasi bawah mobile"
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
        return (
          <button
            key={id}
            type="button"
            onClick={() => {
              hapticSelection();
              onNavigate(id);
            }}
            aria-current={active ? "page" : undefined}
            className={cn(
              "landscape-bottom-nav-btn flex h-full min-h-11 cursor-pointer flex-col items-center justify-center gap-0.5 px-1 text-[11px] leading-tight transition-[transform,background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
              isProfesional ? "rounded-md" : "rounded-xl active:scale-[0.97]",
              active
                ? "bg-[var(--color-primary)] font-bold text-[var(--text-on-primary)]"
                : "font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-sunken)] hover:text-[var(--text-primary)]",
            )}
          >
            {renderMobileIcon(id)}
            <span className="truncate">{getNavLabel(item, language, true)}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => {
          hapticSelection();
          onOpenDrawer();
        }}
        aria-label={language === "id" ? "Menu lainnya" : "Menu options"}
        className={cn(
          "landscape-bottom-nav-btn flex h-full min-h-11 cursor-pointer flex-col items-center justify-center gap-0.5 px-1 text-[11px] leading-tight transition-[transform,background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
          isProfesional ? "rounded-md" : "rounded-xl active:scale-[0.97]",
          isOverflowRoute
            ? "bg-[var(--color-primary)] font-bold text-[var(--text-on-primary)]"
            : "font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-sunken)] hover:text-[var(--text-primary)]",
        )}
      >
        <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
        <span>Menu</span>
      </button>
    </nav>
  );
});
