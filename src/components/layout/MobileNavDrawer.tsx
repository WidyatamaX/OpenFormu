import { memo, useState } from "react";
import {
  Calculator,
  Check,
  ChevronDown,
  ClipboardList,
  FolderOpen,
  Languages,
  Layers,
  Moon,
  Settings,
  Sun,
  Wheat,
} from "lucide-react";
import type { AppRoute } from "../../hooks/use-prototype-store";
import { SUPPORTED_LANGUAGES, getLanguageMeta, pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, ThemeMode } from "../../types";
import { cn } from "../../utils/cn";
import { hapticSelection } from "../../utils/haptics";
import { SheetDialog } from "../ui/SheetDialog";
import { TrakteerSupportButton } from "../ui/TrakteerSupportButton";
import { NAV_ITEMS, getNavLabel } from "./navigation-config";

export interface MobileNavDrawerProps {
  readonly open: boolean;
  /**
   * When opened from the Mobile Bottom Navigation "Menu" button, show only secondary routes
   * (Livestock Profiles, Advanced Modules, Settings) to avoid duplicating primary bar routes.
   */
  readonly secondaryOnly?: boolean;
  readonly onClose: () => void;
  readonly route: AppRoute;
  readonly onNavigate: (route: AppRoute) => void;
  readonly language: AppLanguage;
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
  readonly onToggleLanguage: () => void;
  readonly onSelectLanguage?: ((language: AppLanguage) => void) | undefined;
}

const PRIMARY_BOTTOM_NAV_ROUTES = new Set<AppRoute>(["formulation", "ingredients", "recipes"]);

function renderIcon(id: AppRoute) {
  switch (id) {
    case "formulation":
      return <Calculator className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "ingredients":
      return <Wheat className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "requirements":
      return <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "recipes":
      return <FolderOpen className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "advanced":
      return <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "settings":
      return <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

export const MobileNavDrawer = memo(function MobileNavDrawer({
  open,
  secondaryOnly = true,
  onClose,
  route,
  onNavigate,
  language,
  theme,
  onToggleTheme,
  onToggleLanguage,
  onSelectLanguage,
}: MobileNavDrawerProps) {
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const visibleItems = secondaryOnly
    ? NAV_ITEMS.filter((item) => !PRIMARY_BOTTOM_NAV_ROUTES.has(item.id))
    : NAV_ITEMS;
  const activeLangMeta = getLanguageMeta(language);

  return (
    <SheetDialog
      open={open}
      onClose={onClose}
      language={language}
      title={pickLang(language, "Menu & Pengaturan", "Menu & Settings")}
      subtitle={pickLang(
        language,
        "Profil ternak, modul lanjutan, dan preferensi tampilan",
        "Livestock profiles, advanced modules, and display preferences",
      )}
      variant="responsive"
    >
      <div className="space-y-4">
        <div
          className={cn(
            "space-y-1.5 rounded-xl border",
            isAntiSlop
              ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2"
              : "border-[var(--shell-chrome-border)] bg-[var(--shell-chrome-bg)] p-2.5",
          )}
        >
          {visibleItems.map((item) => {
            const active = item.id === route;
            return (
              <button
                key={item.id}
                type="button"
                data-nav-route={item.id}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  onNavigate(item.id);
                  onClose();
                }}
                className={cn(
                  "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3.5 text-left text-sm transition-[transform,background-color,color,border-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
                  !isAntiSlop && "active:scale-[0.98]",
                  active
                    ? isAntiSlop
                      ? "border border-[var(--color-primary)] bg-[var(--primary-soft)] font-bold text-[var(--text-primary)]"
                      : "bg-[var(--bg-canvas)] font-semibold text-[var(--shell-active-fg)] shadow-[var(--shadow-neu-flat)]"
                    : isAntiSlop
                      ? "border border-transparent font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-sunken)] hover:text-[var(--text-primary)]"
                      : "font-semibold text-[var(--shell-chrome-muted)] hover:bg-[var(--shell-chrome-btn-hover)] hover:text-[var(--shell-chrome-fg)]",
                )}
              >
                {renderIcon(item.id)}
                <span className="min-w-0 truncate">{getNavLabel(item, language)}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onToggleTheme}
            className={cn(
              "flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-2 px-2.5 text-xs font-semibold text-[var(--text-primary)] sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
              isAntiSlop
                ? "rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-sunken)]"
                : "neu-pill-btn rounded-xl",
            )}
          >
            {theme === "light" ? (
              <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              {theme === "light"
                ? pickLang(language, "Mode Gelap", "Dark Mode")
                : pickLang(language, "Mode Terang", "Light Mode")}
            </span>
          </button>
          <button
            type="button"
            aria-expanded={onSelectLanguage ? langPickerOpen : undefined}
            onClick={() => {
              hapticSelection();
              if (onSelectLanguage) {
                setLangPickerOpen((prev) => !prev);
              } else {
                onToggleLanguage();
              }
            }}
            className={cn(
              "flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 px-2.5 text-xs font-bold uppercase text-[var(--text-primary)] sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
              isAntiSlop
                ? "rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-sunken)]"
                : "neu-pill-btn rounded-xl",
            )}
          >
            <Languages
              className="h-4 w-4 shrink-0 text-[var(--color-primary)]"
              aria-hidden="true"
            />
            <span className="truncate">
              {pickLang(language, "Bahasa", "Language")}: {activeLangMeta.shortCode}
            </span>
            {onSelectLanguage && (
              <ChevronDown
                data-open={langPickerOpen ? "true" : "false"}
                className="mi-accordion-chevron h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        {onSelectLanguage && (
          <div
            className="mi-accordion-body"
            data-open={langPickerOpen ? "true" : "false"}
            aria-hidden={!langPickerOpen}
            inert={!langPickerOpen}
          >
            <div>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
                {SUPPORTED_LANGUAGES.map((item) => {
                  const selected = item.code === language;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      tabIndex={langPickerOpen ? 0 : -1}
                      onClick={() => {
                        hapticSelection();
                        onSelectLanguage(item.code);
                        setLangPickerOpen(false);
                      }}
                      className={cn(
                        "flex min-h-10 min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors",
                        selected
                          ? "bg-[var(--primary-soft)] font-bold text-[var(--color-primary)]"
                          : "font-medium text-[var(--text-primary)] hover:bg-[var(--bg-sunken)]",
                      )}
                    >
                      <span className="min-w-0 truncate">{item.nativeName}</span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <TrakteerSupportButton
          variant="sidebar"
          surface="adaptive"
          compact={false}
          language={language}
        />
      </div>
    </SheetDialog>
  );
});
