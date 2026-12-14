import { memo, useCallback, useMemo, useRef, type KeyboardEvent, type WheelEvent } from "react";
import { ChevronLeft, ChevronRight, Tag } from "lucide-react";
import { FEED_CLASSES } from "../../data/feed-classes";
import { pickLang } from "../../i18n";
import type { AppLanguage, FeedClassCode } from "../../types";
import { cn } from "../../utils/cn";

export type DatabaseClassFilter = "all" | "custom" | FeedClassCode;

export interface DatabaseClassTabsBarProps {
  readonly language: AppLanguage;
  readonly isProfesional: boolean;
  readonly classFilter: DatabaseClassFilter;
  readonly totalCount: number;
  readonly customCount: number;
  readonly classCounts: ReadonlyMap<FeedClassCode, number>;
  readonly onSelectClassFilter: (next: DatabaseClassFilter) => void;
}

export const DatabaseClassTabsBar = memo(function DatabaseClassTabsBar({
  language,
  isProfesional,
  classFilter,
  totalCount,
  customCount,
  classCounts,
  onSelectClassFilter,
}: DatabaseClassTabsBarProps) {
  const tabListRef = useRef<HTMLDivElement | null>(null);

  const allTabKeys: readonly DatabaseClassFilter[] = useMemo(
    () => ["all", "custom", ...FEED_CLASSES.map((fc) => fc.code)],
    [],
  );

  const handleTabWheel = useCallback((event: WheelEvent<HTMLDivElement>) => {
    const el = tabListRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      el.scrollLeft += event.deltaY;
    }
  }, []);

  const scrollTabsBy = useCallback((deltaPx: number) => {
    const el = tabListRef.current;
    if (!el) return;
    if (typeof el.scrollBy === "function") {
      el.scrollBy({ left: deltaPx, behavior: "smooth" });
    } else {
      el.scrollLeft += deltaPx;
    }
  }, []);

  const handleTabKeyDown = useCallback(
    (idx: number, event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const delta = event.key === "ArrowRight" ? 1 : -1;
        const nextIdx = (idx + delta + allTabKeys.length) % allTabKeys.length;
        const nextKey = allTabKeys[nextIdx];
        if (nextKey !== undefined) {
          onSelectClassFilter(nextKey);
          const buttons = tabListRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
          const nextBtn = buttons?.[nextIdx];
          nextBtn?.focus();
          if (typeof nextBtn?.scrollIntoView === "function") {
            nextBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
          }
        }
      }
    },
    [allTabKeys, onSelectClassFilter],
  );

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => scrollTabsBy(-200)}
        aria-label={pickLang(language, "Geser tab kelas ke kiri", "Scroll class tabs left")}
        title={pickLang(language, "Geser tab ke kiri", "Scroll tabs left")}
        className={cn(
          "inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:h-8 md:w-8",
          isProfesional
            ? "border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:border-[var(--color-primary)]"
            : "neu-pill-btn",
        )}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>

      <div
        ref={tabListRef}
        role="tablist"
        onWheel={handleTabWheel}
        aria-label={pickLang(
          language,
          "Filter 8 klasifikasi bahan pakan",
          "Filter 8 standard feed classes",
        )}
        className="custom-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto overflow-y-hidden overscroll-x-contain overscroll-y-auto py-0.5 pr-5 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={classFilter === "all"}
          onKeyDown={(e) => handleTabKeyDown(0, e)}
          onClick={(e) => {
            onSelectClassFilter("all");
            if (typeof e.currentTarget.scrollIntoView === "function") {
              e.currentTarget.scrollIntoView({
                behavior: "smooth",
                inline: "center",
                block: "nearest",
              });
            }
          }}
          className={cn(
            "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-[background-color,color] duration-150 md:min-h-0",
            !isProfesional &&
              "transition-[transform,background-color,color] active:scale-[0.97] motion-reduce:transform-none",
            classFilter === "all"
              ? cn(
                  "border-transparent bg-[var(--color-primary)] text-[var(--text-on-primary)]",
                  !isProfesional && "shadow-[var(--shadow-neu-flat)]",
                )
              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
          )}
        >
          <span>{pickLang(language, "Semua 8 Kelas", "All 8 Classes")}</span>
          <span
            className={cn(
              "rounded px-1.5 py-0.2 text-[10px] tabular-nums",
              classFilter === "all"
                ? "bg-black/15 text-[var(--text-on-primary)]"
                : "bg-[var(--bg-sunken)] text-[var(--text-secondary)]",
            )}
          >
            {totalCount}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={classFilter === "custom"}
          onKeyDown={(e) => handleTabKeyDown(1, e)}
          onClick={(e) => {
            onSelectClassFilter("custom");
            if (typeof e.currentTarget.scrollIntoView === "function") {
              e.currentTarget.scrollIntoView({
                behavior: "smooth",
                inline: "center",
                block: "nearest",
              });
            }
          }}
          className={cn(
            "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-[background-color,color] duration-150 md:min-h-0",
            !isProfesional &&
              "transition-[transform,background-color,color] active:scale-[0.97] motion-reduce:transform-none",
            classFilter === "custom"
              ? "border-amber-500/70 bg-amber-400/90 text-amber-950 shadow-sm dark:bg-amber-400 dark:text-amber-950"
              : "border-amber-400/60 bg-amber-50/90 text-amber-900 hover:bg-amber-100/90 dark:border-amber-400/35 dark:bg-amber-950/35 dark:text-amber-200 dark:hover:bg-amber-950/55",
          )}
        >
          <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{pickLang(language, "Bahan Custom", "Custom Feeds")}</span>
          <span
            className={cn(
              "rounded px-1.5 py-0.2 text-[10px] tabular-nums",
              classFilter === "custom"
                ? "bg-amber-950/15 text-amber-950"
                : "bg-amber-400/25 text-amber-900 dark:text-amber-100",
            )}
          >
            {customCount}
          </span>
        </button>

        {FEED_CLASSES.map((fc, idx) => {
          const active = classFilter === fc.code;
          const count = classCounts.get(fc.code) ?? 0;
          return (
            <button
              key={fc.code}
              type="button"
              role="tab"
              aria-selected={active}
              onKeyDown={(e) => handleTabKeyDown(idx + 2, e)}
              onClick={(e) => {
                onSelectClassFilter(fc.code);
                if (typeof e.currentTarget.scrollIntoView === "function") {
                  e.currentTarget.scrollIntoView({
                    behavior: "smooth",
                    inline: "center",
                    block: "nearest",
                  });
                }
              }}
              className={cn(
                "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-[background-color,color] duration-150 md:min-h-0",
                !isProfesional &&
                  "transition-[transform,background-color,color] active:scale-[0.97] motion-reduce:transform-none",
                active
                  ? cn(
                      "border-transparent bg-[var(--color-primary)] text-[var(--text-on-primary)]",
                      !isProfesional && "shadow-[var(--shadow-neu-flat)]",
                    )
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
              )}
            >
              <span>
                {fc.code}. {pickLang(language, fc.shortId, fc.shortEn)}
              </span>
              <span
                className={cn(
                  "rounded px-1.5 py-0.2 text-[10px] tabular-nums",
                  active
                    ? "bg-black/15 text-[var(--text-on-primary)]"
                    : "bg-[var(--bg-sunken)] text-[var(--text-secondary)]",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => scrollTabsBy(200)}
        aria-label={pickLang(language, "Geser tab kelas ke kanan", "Scroll class tabs right")}
        title={pickLang(language, "Geser tab ke kanan", "Scroll tabs right")}
        className={cn(
          "inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:h-8 md:w-8",
          isProfesional
            ? "border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:border-[var(--color-primary)]"
            : "neu-pill-btn",
        )}
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
});
