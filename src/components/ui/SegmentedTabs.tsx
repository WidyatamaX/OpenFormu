import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type WheelEvent,
} from "react";
import { engageDynamicWillChange, useOptionalThemeContext } from "../../theme";
import { cn } from "../../utils/cn";
import { hapticSelection } from "../../utils/haptics";
import { AnimatedTextSwap } from "./AnimatedText";

export interface TabOption<T extends string> {
  readonly value: T;
  readonly label: string;
  /** Compact mobile label (< sm) so all tabs fit without horizontal truncation. */
  readonly mobileLabel?: string | undefined;
  readonly badge?: string | number | undefined;
  readonly panelId?: string | undefined;
}

export interface SegmentedTabsProps<T extends string> {
  readonly options: readonly TabOption<T>[];
  readonly value: T;
  readonly onChange: (next: T) => void;
  readonly ariaLabel: string;
  readonly fitMobile?: boolean | undefined;
  readonly className?: string | undefined;
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  fitMobile = false,
  className,
}: SegmentedTabsProps<T>) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const lensRef = useRef<HTMLSpanElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasMeasuredRef = useRef(false);
  const prevActiveIdxRef = useRef<number>(-1);
  const restoreTransitionRafRef = useRef<number | null>(null);

  const themeCtx = useOptionalThemeContext();
  const uiMode = themeCtx?.uiMode ?? "enhanced";
  const isAntiSlop = uiMode === "profesional";
  const isEnhanced = uiMode === "enhanced";
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  // Primitive signature so inline `options={[...]}` arrays in parents never trigger
  // spurious synchronous layout reads or will-change churn on unrelated re-renders.
  const optionsLayoutKey = options
    .map((o) => `${o.value}\u0000${o.label}\u0000${o.mobileLabel ?? ""}\u0000${o.badge ?? ""}`)
    .join("\u0001");

  // Measure active tab geometry asynchronously (mount / value / label change / resize only — NEVER on scroll)
  // and move the travelling Liquid Glass lens strictly via GPU translate3d with ZERO extra React re-renders.
  const syncLensGeometry = useCallback(
    (animate: boolean) => {
      const list = listRef.current;
      if (!isEnhanced) {
        hasMeasuredRef.current = false;
        prevActiveIdxRef.current = -1;
        if (list) delete list.dataset.lensReady;
        return;
      }
      const lens = lensRef.current;
      const activeBtn = tabRefs.current[activeIdx];
      if (!lens || !activeBtn || !list) return;

      const width = activeBtn.offsetWidth;
      const left = activeBtn.offsetLeft;
      if (width <= 0) {
        hasMeasuredRef.current = false;
        delete list.dataset.lensReady;
        lens.style.opacity = "0";
        return;
      }

      if (!animate || !hasMeasuredRef.current) {
        lens.style.transition = "none";
      } else {
        lens.style.transition = "";
        engageDynamicWillChange(lens, 420);
      }

      lens.style.width = `${width}px`;
      lens.style.transform = `translate3d(${left}px, 0, 0)`;
      lens.style.opacity = "1";
      list.dataset.lensReady = "true";

      if (!hasMeasuredRef.current) {
        hasMeasuredRef.current = true;
        if (typeof requestAnimationFrame === "function") {
          if (
            restoreTransitionRafRef.current !== null &&
            typeof cancelAnimationFrame === "function"
          ) {
            cancelAnimationFrame(restoreTransitionRafRef.current);
          }
          restoreTransitionRafRef.current = requestAnimationFrame(() => {
            restoreTransitionRafRef.current = null;
            if (lensRef.current) {
              lensRef.current.style.transition = "";
            }
          });
        }
      }
    },
    [activeIdx, isEnhanced],
  );

  useEffect(() => {
    return () => {
      if (restoreTransitionRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(restoreTransitionRafRef.current);
        restoreTransitionRafRef.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    const didTabChange = hasMeasuredRef.current && prevActiveIdxRef.current !== activeIdx;
    prevActiveIdxRef.current = activeIdx;
    syncLensGeometry(didTabChange);
  }, [activeIdx, optionsLayoutKey, syncLensGeometry]);

  useEffect(() => {
    const list = listRef.current;
    if (!isEnhanced) {
      hasMeasuredRef.current = false;
      if (list) delete list.dataset.lensReady;
      return undefined;
    }
    if (!list || typeof ResizeObserver !== "function") return undefined;

    const ro = new ResizeObserver(() => {
      syncLensGeometry(false);
    });
    ro.observe(list);
    for (const btn of tabRefs.current) {
      if (btn) ro.observe(btn);
    }
    return () => ro.disconnect();
  }, [isEnhanced, options.length, syncLensGeometry]);

  const handleWheel = useCallback((event: WheelEvent<HTMLDivElement>) => {
    const el = listRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      el.scrollLeft += event.deltaY;
    }
  }, []);

  const handleKeyDown = useCallback(
    (idx: number, event: KeyboardEvent<HTMLButtonElement>) => {
      if (options.length <= 1) return;
      let nextIdx: number | null = null;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        const delta = event.key === "ArrowRight" ? 1 : -1;
        nextIdx = (idx + delta + options.length) % options.length;
      } else if (event.key === "Home") {
        nextIdx = 0;
      } else if (event.key === "End") {
        nextIdx = options.length - 1;
      }
      if (nextIdx === null) return;

      event.preventDefault();
      const nextOpt = options[nextIdx];
      if (nextOpt) {
        onChange(nextOpt.value);
        const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        const nextBtn = buttons?.[nextIdx];
        nextBtn?.focus();
        if (typeof nextBtn?.scrollIntoView === "function") {
          nextBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
        }
      }
    },
    [onChange, options],
  );

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      onWheel={handleWheel}
      className={cn(
        "relative p-1",
        isAntiSlop
          ? "rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sunken)]"
          : "acrylic-control-capsule rounded-xl",
        fitMobile
          ? "flex w-full items-center justify-between gap-0.5 sm:inline-flex sm:w-auto sm:gap-1"
          : "custom-scrollbar inline-flex w-full overflow-x-auto",
        className,
      )}
    >
      {/* Continuous travelling Liquid Glass tab indicator (GPU translate3d + damped spring) */}
      {isEnhanced && (
        <span
          ref={lensRef}
          aria-hidden="true"
          data-liquid-tab-lens="true"
          style={{ opacity: 0 }}
          className="liquid-tab-lens pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg"
        />
      )}

      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            aria-controls={opt.panelId}
            onKeyDown={(e) => handleKeyDown(idx, e)}
            onClick={(e) => {
              hapticSelection();
              onChange(opt.value);
              const el = listRef.current;
              if (
                el &&
                el.scrollWidth > el.clientWidth &&
                typeof e.currentTarget.scrollIntoView === "function"
              ) {
                e.currentTarget.scrollIntoView({
                  behavior: "smooth",
                  inline: "center",
                  block: "nearest",
                });
              }
            }}
            className={cn(
              "elastic-size-box relative inline-flex cursor-pointer items-center justify-center transition-[transform,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] motion-reduce:transform-none",
              isAntiSlop ? "rounded-md" : "rounded-lg active:scale-[0.98]",
              fitMobile
                ? isAntiSlop
                  ? "min-h-11 min-w-0 flex-auto gap-1 px-1.5 py-1 text-center text-[11px] leading-none whitespace-nowrap sm:min-h-8 sm:flex-initial sm:gap-1.5 sm:px-2.5 sm:text-xs"
                  : "min-h-11 min-w-0 flex-auto gap-1 px-1.5 py-1 text-center text-[11px] leading-none whitespace-nowrap sm:min-h-7 sm:flex-initial sm:gap-1.5 sm:px-2.5 sm:text-xs"
                : isAntiSlop
                  ? "min-h-11 flex-1 shrink-0 gap-1.5 px-2.5 py-1 text-xs whitespace-nowrap md:min-h-8"
                  : "min-h-11 flex-1 shrink-0 gap-1.5 px-2.5 py-1 text-xs whitespace-nowrap md:min-h-7",
              active
                ? isAntiSlop
                  ? "font-bold text-[var(--text-primary)]"
                  : "font-semibold text-[var(--text-primary)]"
                : "font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
            )}
          >
            {active && (
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute inset-0",
                  isEnhanced && "liquid-tab-fallback",
                  isAntiSlop
                    ? "rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]"
                    : "acrylic-tab-pill rounded-lg",
                )}
              />
            )}

            <span className="relative z-10 inline-flex min-w-0 items-center justify-center gap-1 whitespace-nowrap">
              {opt.mobileLabel ? (
                <>
                  <span aria-hidden="true" className="truncate sm:hidden">
                    {opt.mobileLabel}
                  </span>
                  <span className="sr-only truncate sm:not-sr-only">
                    <AnimatedTextSwap text={opt.label} />
                  </span>
                </>
              ) : (
                <span className="truncate">
                  <AnimatedTextSwap text={opt.label} />
                </span>
              )}
              {opt.badge !== undefined && (
                <span
                  className={cn(
                    "px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                    isAntiSlop ? "rounded-md" : "rounded-full",
                    active
                      ? "bg-[var(--status-success-soft)] text-[var(--status-success)]"
                      : "bg-[var(--bg-surface)] text-[var(--text-secondary)]",
                  )}
                >
                  {opt.badge}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
