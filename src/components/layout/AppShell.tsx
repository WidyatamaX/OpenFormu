import type { ReactNode, RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Languages, Menu, Moon, Palette, RefreshCw, Sun } from "lucide-react";
import { MotionConfig } from "motion/react";
import appLogo from "../../assets/logo-squircle.png";
import {
  resetLiquidScrollProgress,
  useLiquidScrollSource,
  useLiquidScrollTarget,
  type LiquidScrollFrame,
} from "../../hooks/use-liquid-scroll";
import type { MobileCarouselSyncBus } from "../../hooks/use-nav-pill-drag";
import type { AppRoute } from "../../hooks/use-prototype-store";
import { SUPPORTED_LANGUAGES, getLanguageMeta, pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, ThemeMode } from "../../types";
import { cn } from "../../utils/cn";
import { hapticSelection } from "../../utils/haptics";
import { AnimatedTextSwap } from "../ui/AnimatedText";
import { DesktopSidebar } from "./DesktopSidebar";
import { MobileBottomNav } from "./MobileBottomNav";
import { MobileNavDrawer } from "./MobileNavDrawer";

export interface AppShellProps {
  readonly route: AppRoute;
  readonly onNavigate: (route: AppRoute) => void;
  readonly language: AppLanguage;
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
  readonly onToggleLanguage: () => void;
  readonly onSelectLanguage?: ((language: AppLanguage) => void) | undefined;
  readonly isOnline?: boolean;
  readonly offlineReady?: boolean;
  readonly needRefresh?: boolean;
  readonly canInstall?: boolean;
  readonly isInstalled?: boolean;
  readonly onApplyUpdate?: () => void;
  readonly onInstallApp?: () => void;
  /** Optional zero-setState sync bus shared between the mobile 3-panel carousel and MobileBottomNav. */
  readonly carouselSyncRef?: RefObject<MobileCarouselSyncBus> | undefined;
  /** True when mobile (<768px) primary routes are rendered inside the independent-scroll sliding carousel. */
  readonly mobileCarouselActive?: boolean | undefined;
  readonly children: ReactNode;
}

function resolveDefaultSidebarExpanded(): boolean {
  if (typeof import.meta !== "undefined" && import.meta.env?.MODE === "test") {
    return false;
  }
  return true;
}

/** Application shell coordinating desktop sidebar, header utility bar, skip link, and mobile navigation. */
export function AppShell({
  route,
  onNavigate,
  language,
  theme,
  onToggleTheme,
  onToggleLanguage,
  onSelectLanguage,
  isOnline = true,
  needRefresh = false,
  onApplyUpdate,
  carouselSyncRef,
  mobileCarouselActive = false,
  children,
}: AppShellProps) {
  const [drawerMode, setDrawerMode] = useState<"closed" | "mobile-secondary" | "tablet-all">(
    "closed",
  );
  const [sidebarExpanded, setSidebarExpanded] = useState<boolean>(resolveDefaultSidebarExpanded);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [prefersReduced, setPrefersReduced] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const scrollBarRef = useRef<HTMLDivElement | null>(null);
  const langMenuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) => setPrefersReduced(event.matches);
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    if (!langMenuOpen) return undefined;
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && langMenuContainerRef.current?.contains(target)) return;
      setLangMenuOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [langMenuOpen]);

  const themeCtx = useOptionalThemeContext();
  const uiMode = themeCtx?.uiMode ?? (themeCtx?.uiEnhancer === false ? "biasa" : "enhanced");
  const isEnhanced = uiMode === "enhanced";
  const isProfesional = uiMode === "profesional";
  const isInstantMode = themeCtx?.motionEngine === "css_native";
  const reducedMotionMode = prefersReduced || isInstantMode ? "always" : ("user" as const);
  const activeLangMeta = getLanguageMeta(language);

  useLiquidScrollSource(
    mainScrollRef,
    isEnhanced && !isInstantMode && !mobileCarouselActive && route !== "formulation",
    route,
  );

  useEffect(() => {
    resetLiquidScrollProgress(0);
  }, [route]);

  const handleLiquidScrollFrame = useCallback((frame: LiquidScrollFrame) => {
    const bar = scrollBarRef.current;
    if (!bar) return;
    if (frame.active) {
      if (bar.style.willChange !== "transform") {
        bar.style.willChange = "transform";
      }
    } else if (bar.style.willChange !== "") {
      bar.style.willChange = "";
    }
    const clamped = Math.max(0, Math.min(1, frame.progress));
    bar.style.transform = `scale3d(${clamped.toFixed(4)}, 1, 1)`;
    bar.style.opacity = clamped > 0.004 ? "1" : "0";
  }, []);

  useLiquidScrollTarget(handleLiquidScrollFrame, isEnhanced && !isInstantMode);

  useEffect(() => {
    if (isEnhanced && !isInstantMode) return;
    const bar = scrollBarRef.current;
    if (bar) {
      bar.style.transform = "scale3d(0, 1, 1)";
      bar.style.opacity = "0";
      bar.style.willChange = "";
    }
  }, [isEnhanced, isInstantMode]);

  const handleOpenMobileDrawer = useCallback(() => {
    setDrawerMode("mobile-secondary");
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setDrawerMode("closed");
  }, []);

  const handleToggleSidebar = useCallback(() => {
    setSidebarExpanded((prev) => !prev);
  }, []);

  const handleLanguageTriggerClick = () => {
    hapticSelection();
    if (onSelectLanguage) {
      setLangMenuOpen((prev) => !prev);
    } else {
      onToggleLanguage();
    }
  };

  return (
    <MotionConfig reducedMotion={reducedMotionMode}>
      <div className="relative flex h-dvh w-full overflow-hidden overscroll-none bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <a href="#main-content" className="skip-link">
          {pickLang(language, "Lompati ke konten utama", "Skip to main content")}
        </a>
        <div className="shell-frame flex h-full w-full min-w-0 overflow-hidden overscroll-none">
          <DesktopSidebar
            route={route}
            onNavigate={onNavigate}
            language={language}
            expanded={sidebarExpanded}
            onToggleExpanded={handleToggleSidebar}
            isOnline={isOnline}
          />

          <div className="workspace-canvas relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden overscroll-none">
            <header
              data-app-header="true"
              className={cn(
                "safe-area-header landscape-compact-header relative z-20 flex min-h-[54px] shrink-0 items-center justify-between gap-2 sm:gap-3 lg:h-[64px] lg:min-h-[64px]",
                isEnhanced
                  ? "border-b border-[var(--glass-border-tint,var(--border-subtle))] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] shadow-[inset_0_-1px_0_var(--glass-rim-top,transparent)]"
                  : isProfesional
                    ? "border-b border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]"
                    : "border-b border-[var(--shell-chrome-border)] bg-[var(--shell-chrome-bg)] text-[var(--shell-chrome-fg)]",
              )}
            >
              <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                <button
                  type="button"
                  data-tablet-nav-trigger="true"
                  onClick={() => setDrawerMode("tablet-all")}
                  aria-label={
                    isProfesional
                      ? pickLang(language, "Menu navigasi", "Navigation menu")
                      : pickLang(language, "Buka menu navigasi", "Open navigation menu")
                  }
                  className={cn(
                    "hidden cursor-pointer items-center justify-center border transition-[transform,background-color,border-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] md:inline-flex lg:hidden",
                    isEnhanced
                      ? "acrylic-control-capsule min-h-11 min-w-11 rounded-xl text-[var(--text-primary)] active:scale-95"
                      : isProfesional
                        ? "min-h-11 min-w-11 gap-1.5 rounded-md border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-sunken)]"
                        : "min-h-11 min-w-11 rounded-lg border-[var(--shell-chrome-border)] bg-[var(--shell-chrome-btn-bg)] text-[var(--shell-chrome-fg)] hover:bg-[var(--shell-chrome-btn-hover)] active:scale-95",
                  )}
                >
                  <Menu className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {isProfesional && <span>{pickLang(language, "Menu", "Menu")}</span>}
                </button>

                {/* Keep brand node in header DOM across breakpoints; visually hidden on expanded desktop so sidebar holds the brand anchor */}
                <button
                  type="button"
                  onClick={() => onNavigate("formulation")}
                  className={cn(
                    "flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-1 text-left transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] md:min-h-9 lg:gap-2.5",
                    !isProfesional && "active:scale-[0.98] motion-reduce:transform-none",
                    sidebarExpanded && "lg:hidden",
                  )}
                >
                  <img
                    src={appLogo}
                    alt="Logo OpenFormu"
                    width={32}
                    height={32}
                    className="h-8 w-8 shrink-0 rounded-[10px] object-cover lg:hidden"
                  />
                  <p className="inline-flex items-baseline gap-0 truncate text-[18px] font-extrabold tracking-tight lg:text-[20px]">
                    <span
                      className={
                        isEnhanced || isProfesional
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--shell-chrome-fg)]"
                      }
                    >
                      Open
                    </span>
                    <span
                      className={
                        isEnhanced
                          ? "text-[var(--status-success)]"
                          : isProfesional
                            ? "text-[var(--color-primary)]"
                            : "text-[var(--shell-chrome-accent)]"
                      }
                    >
                      Formu
                    </span>
                  </p>
                </button>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {needRefresh && onApplyUpdate && (
                  <button
                    type="button"
                    onClick={onApplyUpdate}
                    className={cn(
                      "hidden min-h-11 cursor-pointer items-center gap-1 border border-[var(--status-warning-border)] bg-[var(--status-warning-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--status-warning)] transition-colors hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] sm:inline-flex md:min-h-8",
                      isProfesional ? "rounded-md" : "rounded-full active:scale-95",
                    )}
                  >
                    <RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">
                      {pickLang(language, "Update Tersedia", "Update Ready")}
                    </span>
                  </button>
                )}

                <div
                  data-header-utility-capsule={
                    isEnhanced ? "acrylic" : isProfesional ? "profesional" : "chrome"
                  }
                  className={cn(
                    "relative flex items-center gap-1 p-0.5 md:gap-1.5 md:p-1",
                    isEnhanced
                      ? "acrylic-control-capsule rounded-full"
                      : isProfesional
                        ? "rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                        : "rounded-full border border-[var(--shell-chrome-border)] bg-[var(--shell-chrome-btn-bg)]",
                  )}
                >
                  <div ref={langMenuContainerRef} className="relative">
                    <button
                      type="button"
                      onClick={handleLanguageTriggerClick}
                      data-header-control="language"
                      aria-haspopup={onSelectLanguage ? "menu" : undefined}
                      aria-expanded={onSelectLanguage ? langMenuOpen : undefined}
                      aria-label={pickLang(language, "Pilih bahasa", "Select language")}
                      title={`${pickLang(language, "Bahasa", "Language")}: ${activeLangMeta.nativeName}`}
                      className={cn(
                        "elastic-size-box inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 px-2 text-[11px] font-bold uppercase transition-[transform,background-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] md:h-7 md:min-h-7 md:min-w-8 motion-reduce:transform-none",
                        isEnhanced
                          ? "rounded-full text-[var(--text-primary)] hover:bg-black/5 active:scale-95 dark:hover:bg-white/10"
                          : isProfesional
                            ? "rounded-md px-2.5 text-[var(--text-primary)] hover:bg-[var(--bg-sunken)] md:min-h-8 md:min-w-9"
                            : "rounded-full text-[var(--shell-chrome-fg)] hover:bg-[var(--shell-chrome-btn-hover)] active:scale-95",
                      )}
                    >
                      <Languages
                        aria-hidden="true"
                        className={cn(
                          "h-3.5 w-3.5 shrink-0",
                          isEnhanced
                            ? "text-[var(--status-success)]"
                            : isProfesional
                              ? "text-[var(--color-primary)]"
                              : "text-[var(--shell-chrome-accent)]",
                        )}
                      />
                      <span className="hidden sm:inline">
                        <AnimatedTextSwap text={activeLangMeta.shortCode} />
                      </span>
                    </button>

                    {langMenuOpen && onSelectLanguage && (
                      <div
                        role="menu"
                        aria-label={pickLang(
                          language,
                          "Pilih Bahasa Antarmuka",
                          "Select Interface Language",
                        )}
                        data-language-menu="true"
                        className={cn(
                          "absolute top-full right-0 z-50 mt-2 w-52 overflow-hidden p-1.5 text-[var(--text-primary)]",
                          isEnhanced
                            ? "liquid-glass-popover rounded-2xl"
                            : isProfesional
                              ? "rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] shadow-lg"
                              : "rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] shadow-xl",
                        )}
                      >
                        {SUPPORTED_LANGUAGES.map((item) => {
                          const selected = item.code === language;
                          return (
                            <button
                              key={item.code}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              data-lang-option={item.code}
                              onClick={() => {
                                hapticSelection();
                                onSelectLanguage(item.code);
                                setLangMenuOpen(false);
                              }}
                              className={cn(
                                "flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors md:min-h-8",
                                isProfesional ? "rounded-md" : "rounded-lg",
                                selected
                                  ? "bg-[var(--primary-soft)] font-bold text-[var(--color-primary)]"
                                  : "font-medium text-[var(--text-primary)] hover:bg-[var(--bg-sunken)]",
                              )}
                            >
                              <span className="min-w-0 truncate">{item.nativeName}</span>
                              <span className="flex shrink-0 items-center gap-1.5">
                                <span className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                  {item.shortCode}
                                </span>
                                {selected && (
                                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={onToggleTheme}
                    aria-label={
                      theme === "light"
                        ? pickLang(language, "Mode gelap", "Dark mode")
                        : pickLang(language, "Mode terang", "Light mode")
                    }
                    title={
                      theme === "light"
                        ? pickLang(language, "Aktifkan mode gelap", "Enable dark mode")
                        : pickLang(language, "Aktifkan mode terang", "Enable light mode")
                    }
                    className={cn(
                      "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center transition-[transform,background-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] md:h-7 md:min-h-7 md:w-7 md:min-w-7 motion-reduce:transform-none",
                      isEnhanced
                        ? "rounded-full text-[var(--text-primary)] hover:bg-black/5 active:scale-95 dark:hover:bg-white/10"
                        : isProfesional
                          ? "rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-sunken)] md:min-h-8 md:min-w-8"
                          : "rounded-full text-[var(--shell-chrome-fg)] hover:bg-[var(--shell-chrome-btn-hover)] active:scale-95",
                    )}
                  >
                    {theme === "light" ? (
                      <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Sun
                        className="h-3.5 w-3.5 text-[var(--status-warning)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate("settings")}
                    aria-label={pickLang(language, "Tema & UI Enhancer", "Theme & UI Enhancer")}
                    title={pickLang(
                      language,
                      "Buka Pengaturan Tema & Tampilan",
                      "Open Theme & Display Settings",
                    )}
                    className={cn(
                      "hidden min-h-11 min-w-11 cursor-pointer items-center justify-center transition-[transform,background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] sm:inline-flex md:h-7 md:min-h-7 md:w-7 md:min-w-7",
                      isEnhanced
                        ? "rounded-full text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)] active:scale-95 dark:hover:bg-white/10"
                        : isProfesional
                          ? "rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-sunken)] md:min-h-8 md:min-w-8"
                          : "rounded-full text-[var(--shell-chrome-fg)]/85 hover:bg-[var(--shell-chrome-btn-hover)] hover:text-[var(--shell-chrome-fg)] active:scale-95",
                    )}
                  >
                    <Palette className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {isEnhanced && (
                <div aria-hidden="true" className="liquid-scroll-track">
                  <div ref={scrollBarRef} className="liquid-scroll-bar" />
                </div>
              )}
            </header>

            <main
              ref={mainScrollRef}
              id="main-content"
              tabIndex={-1}
              className={cn(
                "safe-area-main-x min-h-0 min-w-0 flex-1 overflow-x-hidden overscroll-contain focus:outline-none",
                mobileCarouselActive
                  ? "flex flex-col overflow-hidden"
                  : route === "formulation"
                    ? "overflow-hidden"
                    : "workspace-main-scrollbar touch-pan-y overflow-y-auto pb-[calc(5.5rem+var(--safe-area-bottom))] md:pb-4 lg:pb-0",
              )}
            >
              {children}
            </main>
          </div>
        </div>

        <MobileBottomNav
          route={route}
          onNavigate={onNavigate}
          onOpenDrawer={handleOpenMobileDrawer}
          language={language}
          carouselSyncRef={carouselSyncRef}
        />

        <MobileNavDrawer
          open={drawerMode !== "closed"}
          secondaryOnly={drawerMode === "mobile-secondary"}
          onClose={handleCloseDrawer}
          route={route}
          onNavigate={onNavigate}
          language={language}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onToggleLanguage={onToggleLanguage}
          onSelectLanguage={onSelectLanguage}
        />
      </div>
    </MotionConfig>
  );
}
