import type { ReactNode, TouchEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { pickLang } from "../../i18n";
import { engageDynamicWillChange, useOptionalThemeContext } from "../../theme";
import type { AppLanguage } from "../../types";
import { cn } from "../../utils/cn";
import { hapticLight } from "../../utils/haptics";

export interface SheetDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly variant?: "bottom-sheet" | "dialog" | "responsive";
  readonly language?: AppLanguage | undefined;
}

const VALID_DOC_LANGS: ReadonlySet<string> = new Set([
  "id",
  "en",
  "es",
  "fr",
  "de",
  "zh-CN",
  "ja",
  "ko",
]);

function resolveDialogLanguage(propLang?: AppLanguage): AppLanguage {
  if (propLang) return propLang;
  if (typeof document !== "undefined") {
    const docLang = document.documentElement.lang;
    if (VALID_DOC_LANGS.has(docLang)) {
      return docLang as AppLanguage;
    }
  }
  return "id";
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const openDialogStack: string[] = [];

function captureActiveElement(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

function hasActiveExternalOverlay(): boolean {
  if (typeof document === "undefined") return false;
  if (document.querySelector('[data-themed-select-overlay="true"]') !== null) return true;
  return (
    document.querySelector('[role="dialog"][aria-modal="true"]:not([data-sheet-dialog="true"])') !==
    null
  );
}

function getDialogFocusables(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.closest('[hidden], [aria-hidden="true"]'),
  );
}

const EXIT_DURATION_MS = 165;

function shouldAnimateSheetExit(isAntiSlop: boolean, isInstantMode: boolean): boolean {
  if (isAntiSlop || isInstantMode) return false;
  if (typeof window === "undefined") return false;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  return true;
}

/** Adaptive modal/sheet dialog with Escape close, Tab focus trap, smooth slide exit, and trigger focus restoration. */
export function SheetDialog(props: SheetDialogProps) {
  const themeCtx = useOptionalThemeContext();
  const isAntiSlop = (themeCtx?.uiMode ?? "enhanced") === "profesional";
  const isInstantMode = themeCtx?.motionEngine === "css_native";
  const canAnimateExit = shouldAnimateSheetExit(isAntiSlop, isInstantMode);
  const [prevOpen, setPrevOpen] = useState(props.open);
  const [holdingExit, setHoldingExit] = useState(false);

  if (props.open !== prevOpen) {
    setPrevOpen(props.open);
    setHoldingExit(!props.open && canAnimateExit);
  }

  useEffect(() => {
    if (!holdingExit) return undefined;
    const timer = window.setTimeout(() => {
      setHoldingExit(false);
    }, EXIT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [holdingExit]);

  if (!props.open && (!holdingExit || !canAnimateExit)) return null;
  return <SheetDialogImpl {...props} isExiting={!props.open} />;
}

function SheetDialogImpl({
  onClose,
  title,
  subtitle,
  children,
  footer,
  variant = "responsive",
  language,
  isExiting = false,
}: SheetDialogProps & { readonly isExiting?: boolean }) {
  const themeCtx = useOptionalThemeContext();
  const uiMode = themeCtx?.uiMode ?? "enhanced";
  const isAntiSlop = uiMode === "profesional";
  const isInstantMode = themeCtx?.motionEngine === "css_native";
  const resolvedLang = resolveDialogLanguage(language);
  const dialogId = useId();
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const snapTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{
    startY: number;
    lastY: number;
    lastTs: number;
    velocityY: number;
    dragging: boolean;
  }>({
    startY: 0,
    lastY: 0,
    lastTs: 0,
    velocityY: 0,
    dragging: false,
  });
  // Capture trigger pre-commit so autoFocus children do not overwrite the return target.
  const [returnTarget] = useState<HTMLElement | null>(captureActiveElement);
  const onCloseRef = useRef(onClose);

  const supportsSheetDrag = variant === "bottom-sheet" || variant === "responsive";

  const handleHeaderTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (!supportsSheetDrag) return;
    if (variant === "responsive" && typeof window !== "undefined" && window.innerWidth >= 768) {
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    if (snapTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
    const now = performance.now();
    dragRef.current = {
      startY: touch.clientY,
      lastY: touch.clientY,
      lastTs: now,
      velocityY: 0,
      dragging: true,
    };
    const panel = panelRef.current;
    if (panel) {
      panel.style.transition = "none";
      if (!isInstantMode) {
        engageDynamicWillChange(panel, 600);
      }
    }
  };

  const handleHeaderTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    if (!dragRef.current.dragging) return;
    const touch = event.touches[0];
    const panel = panelRef.current;
    if (!touch || !panel) return;
    const now = performance.now();
    const dt = Math.max(4, now - dragRef.current.lastTs);
    const instantVy = (touch.clientY - dragRef.current.lastY) / dt;
    dragRef.current.velocityY = dragRef.current.velocityY * 0.4 + instantVy * 0.6;
    dragRef.current.lastY = touch.clientY;
    dragRef.current.lastTs = now;
    const dy = touch.clientY - dragRef.current.startY;

    if (dy >= 0) {
      panel.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
      if (backdropRef.current) {
        backdropRef.current.style.opacity = String(Math.max(0.25, 1 - dy / 360));
      }
    } else {
      // Elastic rubber-band resistance when pulling upward past rest
      const damped = -Math.pow(Math.abs(dy), 0.72) * 0.35;
      panel.style.transform = `translate3d(0, ${damped.toFixed(1)}px, 0)`;
    }
  };

  const finishHeaderTouch = (event: TouchEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!dragRef.current.dragging) return;
    dragRef.current.dragging = false;
    const panel = panelRef.current;
    const endY = event.changedTouches[0]?.clientY ?? dragRef.current.lastY;
    const dy = endY - dragRef.current.startY;
    const staleMs = performance.now() - dragRef.current.lastTs;
    const effectiveVelocity = staleMs > 120 ? 0 : dragRef.current.velocityY;

    if (!cancelled && (dy > 105 || (dy > 32 && effectiveVelocity > 0.5))) {
      if (panel) {
        panel.style.transition = "";
        panel.style.transform = "";
      }
      if (backdropRef.current) {
        backdropRef.current.style.opacity = "";
      }
      onCloseRef.current();
      return;
    }

    if (panel) {
      if (isInstantMode) {
        panel.style.transition = "";
        panel.style.transform = "";
      } else {
        engageDynamicWillChange(panel, 380);
        panel.style.transition =
          "transform var(--duration-spring, 340ms) var(--ease-spring-soft, cubic-bezier(0.22, 1, 0.36, 1))";
        panel.style.transform = "translate3d(0, 0, 0)";
        if (snapTimerRef.current !== null) {
          window.clearTimeout(snapTimerRef.current);
        }
        snapTimerRef.current = window.setTimeout(() => {
          snapTimerRef.current = null;
          if (panel.isConnected) {
            panel.style.transition = "";
            panel.style.transform = "";
          }
        }, 360);
      }
    }
    if (backdropRef.current) {
      backdropRef.current.style.opacity = "";
    }
  };

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    openDialogStack.push(dialogId);
    hapticLight();

    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      const focusables = getDialogFocusables(panel);
      // Gunakan preventScroll: true pada elemen fokus awal agar browser mobile
      // tidak menggeser/memotong header saat animasi slide-up bottom-sheet berjalan.
      (focusables[0] ?? panel).focus({ preventScroll: true });
    }

    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (openDialogStack[openDialogStack.length - 1] !== dialogId) return;

      if (event.key === "Escape") {
        if (hasActiveExternalOverlay()) return;
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;

      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (
        document.querySelector('[data-themed-select-overlay="true"][role="dialog"]') !== null ||
        active?.closest('[data-themed-select-overlay="true"]') != null
      ) {
        return;
      }

      const focusables = getDialogFocusables(panelRef.current);
      if (focusables.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;

      if (event.shiftKey) {
        if (!active || active === first || !panelRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !panelRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKey);
    return () => {
      if (snapTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
      window.removeEventListener("keydown", handleKey);
      const idx = openDialogStack.lastIndexOf(dialogId);
      if (idx !== -1) openDialogStack.splice(idx, 1);
      // Skip focus return during StrictMode simulated cleanup while the panel stays mounted.
      if (!panel?.isConnected && returnTarget && returnTarget.isConnected) {
        returnTarget.focus();
      }
    };
  }, [dialogId, returnTarget]);

  const containerMode =
    variant === "bottom-sheet"
      ? "items-end justify-center p-0"
      : variant === "dialog"
        ? "items-center justify-center p-4"
        : "items-end justify-center p-0 md:items-center md:p-4";

  const panelRadius = isAntiSlop
    ? variant === "bottom-sheet"
      ? "rounded-t-xl max-h-[90dvh]"
      : variant === "dialog"
        ? "rounded-xl max-w-2xl max-h-[85dvh]"
        : "rounded-t-xl max-h-[90dvh] md:max-w-2xl md:rounded-xl md:max-h-[85dvh]"
    : variant === "bottom-sheet"
      ? "rounded-t-2xl max-h-[90dvh]"
      : variant === "dialog"
        ? "rounded-2xl max-w-2xl max-h-[85dvh]"
        : "rounded-t-2xl max-h-[90dvh] md:max-w-2xl md:rounded-2xl md:max-h-[85dvh]";

  const panelMotionClass =
    variant === "bottom-sheet"
      ? isExiting
        ? "sheet-bottom-panel-exit"
        : "sheet-bottom-panel-enter"
      : variant === "dialog"
        ? isExiting
          ? "sheet-panel-exit"
          : "sheet-panel-enter"
        : isExiting
          ? "sheet-responsive-panel-exit"
          : "sheet-responsive-panel-enter";

  const dialogNode = (
    <div
      ref={backdropRef}
      data-sheet-dialog="true"
      className={cn(
        "safe-area-dialog-backdrop fixed inset-0 z-[90] flex bg-black/50",
        isExiting ? "sheet-backdrop-exit pointer-events-none" : "sheet-backdrop-enter",
        containerMode,
      )}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(event) => {
        event.stopPropagation();
        if (!isExiting) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          "landscape-dialog-panel flex w-full flex-col overflow-hidden overscroll-contain border bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] focus:outline-none",
          panelMotionClass,
          isAntiSlop
            ? "border-[var(--border-strong)] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.28)]"
            : "border-[var(--border-subtle)] shadow-[0_24px_54px_-14px_rgba(0,0,0,0.34),0_4px_16px_-4px_rgba(0,0,0,0.14)]",
          panelRadius,
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={(e) => finishHeaderTouch(e, false)}
          onTouchCancel={(e) => finishHeaderTouch(e, true)}
          className={cn(
            "landscape-dialog-head relative z-[1] flex shrink-0 flex-col border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-5 pb-3.5",
            supportsSheetDrag ? "touch-none pt-2 md:touch-auto md:pt-3.5" : "pt-3.5",
          )}
        >
          {supportsSheetDrag && (
            <div
              aria-hidden="true"
              className="mx-auto mb-2 h-1 w-10 rounded-full bg-[var(--border-strong)] opacity-75 md:hidden"
            />
          )}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold tracking-tight text-[var(--text-primary)]">
                {title}
              </h2>
              {subtitle !== undefined && (
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={pickLang(resolvedLang, "Tutup panel", "Close panel")}
              className={cn(
                "inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
                isAntiSlop
                  ? "rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-sunken)]"
                  : "neu-pill-btn rounded-full text-[var(--text-secondary)] md:min-h-8 md:min-w-8",
              )}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="custom-scrollbar mobile-drawer-scroll landscape-dialog-body flex-1 overflow-y-auto overscroll-contain bg-[var(--bg-canvas)] p-5">
          {children}
        </div>

        {footer !== undefined && (
          <div className="landscape-dialog-foot border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(dialogNode, document.body);
  }
  return dialogNode;
}
