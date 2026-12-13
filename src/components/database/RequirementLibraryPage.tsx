import {
  memo,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, Plus, Search } from "lucide-react";
import { getSpeciesLabelI18n, pickLang } from "../../i18n";
import { useOptionalThemeContext } from "../../theme";
import type { AppLanguage, Basis, NutrientConstraint, Requirement } from "../../types";
import { cn } from "../../utils/cn";
import { resolveDisplayDigits } from "../../utils/locale-number";
import { isPoultrySpecies, isRuminantSpecies } from "../../utils/species";
import { Badge } from "../ui/Badge";
import { getRecyclePoolSize } from "../ui/virtualRecyclePool";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Input } from "../ui/Input";
import { SheetDialog } from "../ui/SheetDialog";
import { ThemedSelect } from "../ui/ThemedSelect";
import { formatCachedNumber } from "./formatCache";

export interface RequirementLibraryPageProps {
  readonly requirements: readonly Requirement[];
  readonly activeRequirementId: string;
  readonly language: AppLanguage;
  readonly decimalPlaces?: 0 | 1 | 2 | undefined;
  readonly simpleMode?: boolean | undefined;
  readonly onSelectAndUse: (id: string) => void;
  readonly onCreateProfile: (req: Requirement) => void;
}

type GroupFilter = "all" | "sni" | "poultry" | "ruminant";

interface IndexedRequirementEntry {
  readonly req: Requirement;
  readonly isSni: boolean;
  readonly isPoultry: boolean;
  readonly isRuminant: boolean;
  readonly cp: NutrientConstraint | undefined;
  readonly me: NutrientConstraint | undefined;
  readonly tdn: NutrientConstraint | undefined;
  readonly ca: NutrientConstraint | undefined;
  readonly p: NutrientConstraint | undefined;
  readonly speciesLabel: string;
  readonly shortSourceRaw: string;
  readonly haystack: string;
}

const reqIndexCache = new WeakMap<
  readonly Requirement[],
  Map<AppLanguage, readonly IndexedRequirementEntry[]>
>();

function formatBoundCell(
  min: number | undefined,
  max: number | undefined,
  digits: number,
  emptyCell = "-",
): string {
  if (min !== undefined && max !== undefined) {
    return `${formatCachedNumber(min, digits)}-${formatCachedNumber(max, digits)}`;
  }
  if (min !== undefined) return `≥ ${formatCachedNumber(min, digits)}`;
  if (max !== undefined) return `≤ ${formatCachedNumber(max, digits)}`;
  return emptyCell;
}

function extractShortSource(
  req: Requirement,
  sanitizeEmDash = false,
  fallbackLabel = "Standard",
): string {
  const src = req.source ?? "";
  const sniMatch = /SNI\s+[\d.-]+:\d{4}/i.exec(src);
  if (sniMatch) return sniMatch[0];
  if (/Kearl\s*\(1982\)/i.test(src)) return "Kearl (1982)";
  if (/NRC\s*\(1988\)/i.test(src)) return "NRC (1988)";
  if (/NRC.*1994/i.test(src)) return "NRC (1994)";
  if (/NRC.*2016/i.test(src)) return "NRC (2016)";
  const cleaned = sanitizeEmDash ? src.replace(/\s*-\s*/g, ", ") : src;
  return cleaned.length > 28 ? `${cleaned.slice(0, 26)}…` : cleaned || fallbackLabel;
}

function getIndexedRequirements(
  requirements: readonly Requirement[],
  language: AppLanguage,
): readonly IndexedRequirementEntry[] {
  let langMap = reqIndexCache.get(requirements);
  if (!langMap) {
    langMap = new Map();
    reqIndexCache.set(requirements, langMap);
  }
  const existing = langMap.get(language);
  if (existing) return existing;

  const fallbackLabel = pickLang(language, "Standar", "Standard");
  const entries: IndexedRequirementEntry[] = requirements.map((req) => {
    let cp: NutrientConstraint | undefined;
    let me: NutrientConstraint | undefined;
    let tdn: NutrientConstraint | undefined;
    let ca: NutrientConstraint | undefined;
    let p: NutrientConstraint | undefined;
    for (let i = 0; i < req.constraints.length; i++) {
      const c = req.constraints[i]!;
      if (c.nutrientId === "cp") cp = c;
      else if (c.nutrientId === "me_poultry") me = c;
      else if (c.nutrientId === "tdn") tdn = c;
      else if (c.nutrientId === "ca") ca = c;
      else if (c.nutrientId === "p") p = c;
    }
    const speciesLabel = getSpeciesLabelI18n(language, req.species);
    return {
      req,
      isSni: req.id.startsWith("sni-") || (req.source ?? "").includes("SNI"),
      isPoultry: isPoultrySpecies(req.species),
      isRuminant: isRuminantSpecies(req.species),
      cp,
      me,
      tdn,
      ca,
      p,
      speciesLabel,
      shortSourceRaw: extractShortSource(req, false, fallbackLabel),
      haystack:
        `${req.name} ${req.nameEn ?? ""} ${req.source ?? ""} ${req.phase ?? ""} ${speciesLabel}`.toLowerCase(),
    };
  });

  langMap.set(language, entries);
  return entries;
}

const REQ_ROW_HEIGHT_PX = 64;
const REQ_VIRTUAL_THRESHOLD = 24;
const REQ_OVERSCAN = 4;
const REQ_TABLE_MIN_WIDTH_PX = 860;

const REQ_COL_STYLES = {
  profile: { flex: "1 0 220px", minWidth: "220px" } as CSSProperties,
  source: { width: "132px", flex: "0 0 132px" } as CSSProperties,
  basis: { width: "80px", flex: "0 0 80px" } as CSSProperties,
  cp: { width: "92px", flex: "0 0 92px" } as CSSProperties,
  energy: { width: "120px", flex: "0 0 120px" } as CSSProperties,
  cap: { width: "108px", flex: "0 0 108px" } as CSSProperties,
  action: { width: "108px", flex: "0 0 108px" } as CSSProperties,
} as const;

interface RequirementRowProps {
  readonly entry: IndexedRequirementEntry;
  readonly isCurrent: boolean;
  readonly language: AppLanguage;
  readonly decimalPlaces: 0 | 1 | 2;
  readonly isAntiSlop: boolean;
  readonly emptyCell: string;
  readonly dmBasisLabel: string;
  readonly activeLabel: string;
  readonly useLabel: string;
  readonly translateY?: number | undefined;
  readonly onSelectAndUse: (id: string) => void;
}

const RequirementRow = memo(function RequirementRow({
  entry,
  isCurrent,
  language,
  decimalPlaces,
  isAntiSlop,
  emptyCell,
  dmBasisLabel,
  activeLabel,
  useLabel,
  translateY,
  onSelectAndUse,
}: RequirementRowProps) {
  const { req, cp, me, tdn, ca, p, speciesLabel, shortSourceRaw } = entry;
  const cpDigits = resolveDisplayDigits("%", "cp", decimalPlaces, cp?.min ?? cp?.max);
  const tdnDigits = resolveDisplayDigits("%", "tdn", decimalPlaces, tdn?.min ?? tdn?.max);
  const caDigits = resolveDisplayDigits("%", "ca", decimalPlaces, ca?.min ?? ca?.max);
  const pDigits = resolveDisplayDigits("%", "p", decimalPlaces, p?.min ?? p?.max);

  const energyLabel = me
    ? `${formatBoundCell(me.min, me.max, 0, emptyCell)} kcal`
    : tdn
      ? `${formatBoundCell(tdn.min, tdn.max, tdnDigits, emptyCell)}% TDN`
      : emptyCell;

  const sourceText = isAntiSlop ? shortSourceRaw.replace(/\s*-\s*/g, ", ") : shortSourceRaw;
  const rowStyle: CSSProperties =
    translateY !== undefined
      ? {
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: `${REQ_ROW_HEIGHT_PX}px`,
          transform: `translate3d(0, ${translateY}px, 0)`,
          contain: "strict",
        }
      : {
          height: `${REQ_ROW_HEIGHT_PX}px`,
          contain: "strict",
        };

  return (
    <tr
      role="row"
      style={rowStyle}
      className={cn(
        "flex w-full items-center border-b border-[var(--border-subtle)] transition-colors hover:bg-[var(--bg-sunken)]",
        isCurrent && "bg-[var(--status-success-soft)]",
      )}
    >
      <td
        role="cell"
        style={REQ_COL_STYLES.profile}
        className="min-w-0 overflow-hidden px-3 py-1.5"
      >
        <div className="truncate font-semibold text-[var(--text-primary)]">
          {language === "id" ? req.name : (req.nameEn ?? req.name)}
        </div>
        <div className="truncate text-[10px] text-[var(--text-muted)]">
          {speciesLabel}
          {req.phase ? ` · ${req.phase}` : ""}
        </div>
      </td>
      <td
        role="cell"
        style={REQ_COL_STYLES.source}
        className="overflow-hidden px-2.5 py-1.5 whitespace-nowrap"
      >
        <Badge tone={req.id.startsWith("sni-") ? "emerald" : "neutral"}>{sourceText}</Badge>
      </td>
      <td
        role="cell"
        style={REQ_COL_STYLES.basis}
        className="flex justify-center px-2 py-1.5 text-center"
      >
        <Badge tone={req.basis === "as_fed" ? "sky" : "emerald"}>
          {req.basis === "as_fed" ? "As-Fed" : dmBasisLabel}
        </Badge>
      </td>
      <td
        role="cell"
        style={REQ_COL_STYLES.cp}
        className="overflow-hidden px-2.5 py-1.5 text-right font-semibold whitespace-nowrap tabular-nums text-[var(--text-primary)]"
      >
        {cp ? formatBoundCell(cp.min, cp.max, cpDigits, emptyCell) : emptyCell}
      </td>
      <td
        role="cell"
        style={REQ_COL_STYLES.energy}
        className="overflow-hidden px-2.5 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
      >
        {energyLabel}
      </td>
      <td
        role="cell"
        style={REQ_COL_STYLES.cap}
        className="overflow-hidden px-2.5 py-1.5 text-right whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
      >
        {ca ? formatBoundCell(ca.min, ca.max, caDigits, emptyCell) : emptyCell} /{" "}
        {p ? formatBoundCell(p.min, p.max, pDigits, emptyCell) : emptyCell}
      </td>
      <td
        role="cell"
        style={REQ_COL_STYLES.action}
        className="flex justify-end px-3 py-1.5 text-right"
      >
        <Button
          variant={isCurrent ? "secondary" : "primary"}
          size="sm"
          onClick={() => onSelectAndUse(req.id)}
          className="min-h-11 min-w-11 px-3 text-[11px] md:min-h-7 md:min-w-0 md:px-2.5"
        >
          {isCurrent && (
            <Check className="h-3 w-3 text-[var(--status-success)]" aria-hidden="true" />
          )}
          <span>{isCurrent ? activeLabel : useLabel}</span>
        </Button>
      </td>
    </tr>
  );
});

export const RequirementLibraryPage = memo(function RequirementLibraryPage({
  requirements,
  activeRequirementId,
  language,
  decimalPlaces = 0,
  simpleMode = true,
  onSelectAndUse,
  onCreateProfile,
}: RequirementLibraryPageProps) {
  const isAntiSlop = useOptionalThemeContext()?.uiMode === "profesional";
  const emptyCell = "-";
  const fieldId = useId();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [openCreate, setOpenCreate] = useState(false);
  const [name, setName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [species, setSpecies] = useState("broiler");
  const [basis, setBasis] = useState<Basis>("as_fed");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [groupFilter, setGroupFilter] = useState<GroupFilter>("all");

  const indexedEntries = useMemo(
    () => getIndexedRequirements(requirements, language),
    [requirements, language],
  );

  const filteredEntries = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q && groupFilter === "all") return indexedEntries;
    const out: IndexedRequirementEntry[] = [];
    for (let i = 0; i < indexedEntries.length; i++) {
      const entry = indexedEntries[i]!;
      if (groupFilter === "sni" && !entry.isSni) continue;
      if (groupFilter === "poultry" && !entry.isPoultry) continue;
      if (groupFilter === "ruminant" && !entry.isRuminant) continue;
      if (q && !entry.haystack.includes(q)) continue;
      out.push(entry);
    }
    return out;
  }, [indexedEntries, deferredQuery, groupFilter]);

  const observeElementOffset = useCallback(
    (
      instance: { scrollElement: HTMLElement | null },
      cb: (offset: number, isScrolling: boolean) => void,
    ) => {
      const el = instance.scrollElement;
      if (!el) return undefined;
      let lastOffset = el.scrollTop;
      let lastCommitTs = 0;
      let rafId: number | null = null;
      let endTimer: ReturnType<typeof setTimeout> | null = null;

      const emit = (isScrolling: boolean, force = false) => {
        const nextTop = el.scrollTop;
        const delta = Math.abs(nextTop - lastOffset);
        if (!force && isScrolling) {
          if (delta < 160) return;
          // Time-gate every in-flight commit (flings included); the 65ms scroll-end
          // timer always commits the exact resting offset.
          const now = performance.now();
          if (now - lastCommitTs < 80) return;
          lastCommitTs = now;
        }
        lastOffset = nextTop;
        if (isScrolling && !force) {
          startTransition(() => cb(nextTop, true));
        } else {
          cb(nextTop, isScrolling);
        }
      };

      emit(false, true);

      const onScroll = () => {
        if (rafId === null) {
          rafId = requestAnimationFrame(() => {
            rafId = null;
            emit(true, false);
          });
        }
        if (endTimer !== null) clearTimeout(endTimer);
        endTimer = setTimeout(() => {
          endTimer = null;
          emit(false, true);
        }, 65);
      };

      el.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        el.removeEventListener("scroll", onScroll);
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (endTimer !== null) clearTimeout(endTimer);
      };
    },
    [],
  );

  const useVirtual = filteredEntries.length > REQ_VIRTUAL_THRESHOLD;
  const rowVirtualizer = useVirtualizer({
    count: useVirtual ? filteredEntries.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => REQ_ROW_HEIGHT_PX,
    overscan: REQ_OVERSCAN,
    initialRect: { width: 960, height: 600 },
    observeElementOffset,
  });

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [groupFilter, deferredQuery]);

  const virtualRows = useVirtual ? rowVirtualizer.getVirtualItems() : [];
  const reqPoolSize = getRecyclePoolSize(
    rowVirtualizer.scrollRect?.height ?? 600,
    REQ_ROW_HEIGHT_PX,
    REQ_OVERSCAN,
    virtualRows.length,
  );
  const totalVirtualSize = useVirtual ? rowVirtualizer.getTotalSize() : 0;
  const usePositionedVirtual = useVirtual && virtualRows.length > 0;

  const dmBasisLabel = pickLang(language, "BK", "DM");
  const activeLabel = pickLang(language, "Aktif", "Active");
  const useLabel = pickLang(language, "Gunakan", "Use");

  const submittingCreateRef = useRef(false);

  const handleCloseCreate = useCallback(() => {
    submittingCreateRef.current = false;
    setCreateError(null);
    setOpenCreate(false);
  }, []);

  const handleCreate = useCallback(() => {
    if (submittingCreateRef.current) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setCreateError(
        pickLang(
          language,
          "Nama profil kebutuhan wajib diisi.",
          "Requirement profile name is required.",
        ),
      );
      return;
    }
    const normalizedTarget = trimmed.toLowerCase();
    const isDuplicate = requirements.some(
      (r) =>
        r.name.trim().toLowerCase() === normalizedTarget ||
        (r.nameEn !== undefined && r.nameEn.trim().toLowerCase() === normalizedTarget),
    );
    if (isDuplicate) {
      setCreateError(
        pickLang(
          language,
          `Profil kebutuhan "${trimmed}" sudah ada. Gunakan nama lain.`,
          `Requirement profile "${trimmed}" already exists. Please use a different name.`,
        ),
      );
      return;
    }
    submittingCreateRef.current = true;
    onCreateProfile({
      id: `custom-req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      species,
      basis,
      constraints: [
        { nutrientId: "cp", min: 18, enabled: true },
        { nutrientId: "ca", min: 0.8, max: 1.2, enabled: true },
        { nutrientId: "p", min: 0.45, enabled: true },
      ],
      source: "Profil Kustom Pengguna",
    });
    setName("");
    setCreateError(null);
    setOpenCreate(false);
  }, [basis, language, name, onCreateProfile, requirements, species]);

  const filterTabs: ReadonlyArray<{ readonly key: GroupFilter; readonly label: string }> = useMemo(
    () => [
      { key: "all", label: pickLang(language, "Semua Standar", "All Standards") },
      { key: "sni", label: pickLang(language, "Standar SNI", "SNI Standards") },
      { key: "poultry", label: pickLang(language, "Unggas", "Poultry") },
      { key: "ruminant", label: pickLang(language, "Sapi & Ruminansia", "Ruminants") },
    ],
    [language],
  );

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-[-0.025em] text-[var(--text-primary)]">
            {pickLang(language, "Profil Kebutuhan Pakan Ternak", "Livestock Requirement Profiles")}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {pickLang(
              language,
              "Pilih standar nutrisi SNI, Kearl (1982), atau NRC (1988) untuk langsung dipakai pada formulasi.",
              "Select SNI, Kearl (1982), or NRC (1988) standards to apply directly in formulation.",
            )}
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            submittingCreateRef.current = false;
            setCreateError(null);
            setOpenCreate(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{pickLang(language, "Buat Profil Baru", "Create New Profile")}</span>
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          className="custom-scrollbar flex max-w-full gap-1.5 overflow-x-auto overflow-y-hidden overscroll-x-contain overscroll-y-auto pb-0.5"
          role="tablist"
          aria-label={pickLang(language, "Filter standar ternak", "Filter livestock standards")}
          onWheel={(e) => {
            if (
              e.currentTarget.scrollWidth > e.currentTarget.clientWidth &&
              Math.abs(e.deltaY) > Math.abs(e.deltaX)
            ) {
              e.currentTarget.scrollLeft += e.deltaY;
            }
          }}
        >
          {filterTabs.map((tab, idx) => {
            const active = groupFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                    e.preventDefault();
                    const delta = e.key === "ArrowRight" ? 1 : -1;
                    const nextIdx = (idx + delta + filterTabs.length) % filterTabs.length;
                    const nextTab = filterTabs[nextIdx];
                    if (nextTab) {
                      startTransition(() => setGroupFilter(nextTab.key));
                      const buttons =
                        e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                          '[role="tab"]',
                        );
                      const nextBtn = buttons?.[nextIdx];
                      nextBtn?.focus();
                      if (typeof nextBtn?.scrollIntoView === "function") {
                        nextBtn.scrollIntoView({
                          behavior: "smooth",
                          inline: "center",
                          block: "nearest",
                        });
                      }
                    }
                  }
                }}
                onClick={(e) => {
                  startTransition(() => setGroupFilter(tab.key));
                  if (typeof e.currentTarget.scrollIntoView === "function") {
                    e.currentTarget.scrollIntoView({
                      behavior: "smooth",
                      inline: "center",
                      block: "nearest",
                    });
                  }
                }}
                className={cn(
                  "min-h-11 shrink-0 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-[transform,background-color,color] duration-150 md:min-h-0 motion-reduce:transform-none",
                  !isAntiSlop && "active:scale-[0.97]",
                  active
                    ? isAntiSlop
                      ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--text-on-primary)]"
                      : "border-transparent bg-[var(--color-primary)] text-[var(--text-on-primary)] shadow-[var(--shadow-neu-flat)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative min-w-60 flex-1 sm:max-w-80">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={pickLang(
              language,
              "Cari broiler, layer, sapi, SNI 8173…",
              "Search broiler, layer, cattle, SNI…",
            )}
            aria-label={pickLang(
              language,
              "Cari standar kebutuhan ternak",
              "Search livestock requirement standards",
            )}
            className="pl-9 text-xs"
          />
        </div>
      </div>

      <Card interactive={false} className="contain-panel selectable-panel overflow-hidden">
        <div
          ref={scrollRef}
          style={{ touchAction: "pan-x pan-y" }}
          className="custom-scrollbar max-h-[68vh] overflow-auto overscroll-x-contain overscroll-y-auto"
        >
          <table
            role="table"
            style={{ minWidth: `${REQ_TABLE_MIN_WIDTH_PX}px` }}
            className="block w-full border-collapse text-left text-xs"
          >
            <thead
              role="rowgroup"
              className="sticky top-0 z-10 block w-full bg-[var(--bg-sunken)] text-[11px] font-bold text-[var(--text-secondary)]"
            >
              <tr
                role="row"
                className="flex w-full items-center border-b border-[var(--border-subtle)]"
              >
                <th role="columnheader" style={REQ_COL_STYLES.profile} className="px-3 py-2.5">
                  {pickLang(language, "Profil & Fase Ternak", "Livestock Profile & Phase")}
                </th>
                <th role="columnheader" style={REQ_COL_STYLES.source} className="px-2.5 py-2.5">
                  {pickLang(language, "Standar / Tahun", "Standard / Year")}
                </th>
                <th
                  role="columnheader"
                  style={REQ_COL_STYLES.basis}
                  className="px-2 py-2.5 text-center"
                >
                  {pickLang(language, "Basis", "Basis")}
                </th>
                <th
                  role="columnheader"
                  style={REQ_COL_STYLES.cp}
                  className="px-2.5 py-2.5 text-right"
                >
                  {simpleMode
                    ? pickLang(language, "PK (%)", "CP (%)")
                    : pickLang(language, "Protein Kasar (%)", "Crude Protein (%)")}
                </th>
                <th
                  role="columnheader"
                  style={REQ_COL_STYLES.energy}
                  className="px-2.5 py-2.5 text-right"
                >
                  {simpleMode
                    ? pickLang(language, "EM / TDN", "ME / TDN")
                    : pickLang(language, "Energi Metabolis / TDN", "Metabolizable Energy / TDN")}
                </th>
                <th
                  role="columnheader"
                  style={REQ_COL_STYLES.cap}
                  className="px-2.5 py-2.5 text-right"
                >
                  {simpleMode
                    ? "Ca / P (%)"
                    : pickLang(language, "Kalsium / Fosfor (%)", "Calcium / Phosphorus (%)")}
                </th>
                <th
                  role="columnheader"
                  style={REQ_COL_STYLES.action}
                  className="px-3 py-2.5 text-right"
                >
                  {pickLang(language, "Aksi", "Action")}
                </th>
              </tr>
            </thead>
            <tbody
              role="rowgroup"
              style={
                usePositionedVirtual
                  ? {
                      display: "block",
                      position: "relative",
                      width: "100%",
                      height: `${totalVirtualSize}px`,
                      contain: "strict",
                    }
                  : { display: "block", width: "100%" }
              }
            >
              {filteredEntries.length === 0 ? (
                <tr role="row" className="block w-full">
                  <td role="cell" className="block w-full px-4 py-8 text-center">
                    <p className="text-xs font-medium text-[var(--text-secondary)]">
                      {requirements.length === 0
                        ? pickLang(
                            language,
                            "Belum ada profil kebutuhan ternak. Buat profil baru untuk mulai menyusun standar.",
                            "No livestock requirement profiles yet. Create a new profile to start.",
                          )
                        : pickLang(
                            language,
                            "Tidak ada standar kebutuhan ternak yang cocok dengan filter atau pencarian saat ini.",
                            "No livestock requirement standards match the current filter or search.",
                          )}
                    </p>
                    <div className="mt-3 flex justify-center gap-2">
                      {(query.trim() !== "" || groupFilter !== "all") && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setQuery("");
                            setGroupFilter("all");
                          }}
                        >
                          {pickLang(language, "Reset Filter", "Reset Filter")}
                        </Button>
                      )}
                      {requirements.length === 0 && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setCreateError(null);
                            setOpenCreate(true);
                          }}
                        >
                          {pickLang(language, "Buat Profil Baru", "Create New Profile")}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : usePositionedVirtual ? (
                virtualRows.map((vr) => {
                  const entry = filteredEntries[vr.index];
                  if (!entry) return null;
                  return (
                    <RequirementRow
                      key={`req-slot-${vr.index % reqPoolSize}`}
                      entry={entry}
                      isCurrent={entry.req.id === activeRequirementId}
                      language={language}
                      decimalPlaces={decimalPlaces}
                      isAntiSlop={isAntiSlop}
                      emptyCell={emptyCell}
                      dmBasisLabel={dmBasisLabel}
                      activeLabel={activeLabel}
                      useLabel={useLabel}
                      translateY={vr.start}
                      onSelectAndUse={onSelectAndUse}
                    />
                  );
                })
              ) : (
                (useVirtual
                  ? filteredEntries.slice(0, REQ_VIRTUAL_THRESHOLD)
                  : filteredEntries
                ).map((entry) => (
                  <RequirementRow
                    key={entry.req.id}
                    entry={entry}
                    isCurrent={entry.req.id === activeRequirementId}
                    language={language}
                    decimalPlaces={decimalPlaces}
                    isAntiSlop={isAntiSlop}
                    emptyCell={emptyCell}
                    dmBasisLabel={dmBasisLabel}
                    activeLabel={activeLabel}
                    useLabel={useLabel}
                    onSelectAndUse={onSelectAndUse}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {openCreate && (
        <SheetDialog
          open={openCreate}
          onClose={handleCloseCreate}
          title={pickLang(
            language,
            "Buat Profil Kebutuhan Ternak Baru",
            "Create New Livestock Requirement Profile",
          )}
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={handleCloseCreate}>
                {pickLang(language, "Batal", "Cancel")}
              </Button>
              <Button variant="primary" onClick={handleCreate}>
                {pickLang(language, "Buat & Pakai", "Create & Apply")}
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-xs">
            {createError && (
              <p
                role="alert"
                className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-soft)] p-3 font-medium text-[var(--status-danger)]"
              >
                {createError}
              </p>
            )}
            <div>
              <label
                htmlFor={`${fieldId}-name`}
                className="mb-1 block font-medium text-[var(--text-primary)]"
              >
                {pickLang(language, "Nama Profil / Fase", "Profile / Phase Name")}
              </label>
              <Input
                id={`${fieldId}-name`}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (createError) setCreateError(null);
                }}
                placeholder={pickLang(
                  language,
                  "Mis. Itik Petelur Fase Layer…",
                  "e.g. Laying Duck Layer Phase…",
                )}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`${fieldId}-species`}
                  className="mb-1 block font-medium text-[var(--text-primary)]"
                >
                  {pickLang(language, "Komoditas / Spesies", "Species")}
                </label>
                <ThemedSelect
                  id={`${fieldId}-species`}
                  ariaLabel={pickLang(language, "Komoditas / Spesies", "Species")}
                  modalTitle={pickLang(language, "Pilih Komoditas / Spesies", "Select Species")}
                  value={species}
                  language={language}
                  popoverMinWidthPx={220}
                  onChange={setSpecies}
                  options={[
                    { value: "broiler", label: getSpeciesLabelI18n(language, "broiler") },
                    { value: "layer", label: getSpeciesLabelI18n(language, "layer") },
                    { value: "buras", label: getSpeciesLabelI18n(language, "buras") },
                    { value: "duck", label: getSpeciesLabelI18n(language, "duck") },
                    { value: "cattle_beef", label: getSpeciesLabelI18n(language, "cattle_beef") },
                    { value: "cattle_dairy", label: getSpeciesLabelI18n(language, "cattle_dairy") },
                    { value: "goat_sheep", label: getSpeciesLabelI18n(language, "goat_sheep") },
                  ]}
                />
              </div>
              <div>
                <label
                  htmlFor={`${fieldId}-basis`}
                  className="mb-1 block font-medium text-[var(--text-primary)]"
                >
                  {pickLang(language, "Basis Standar", "Standard Basis")}
                </label>
                <ThemedSelect
                  id={`${fieldId}-basis`}
                  ariaLabel={pickLang(language, "Basis Standar", "Standard Basis")}
                  modalTitle={pickLang(language, "Pilih Basis Standar", "Select Standard Basis")}
                  value={basis}
                  language={language}
                  popoverMinWidthPx={190}
                  onChange={(val) => setBasis(val as Basis)}
                  options={[
                    { value: "as_fed", label: "As-Fed" },
                    {
                      value: "dry_matter",
                      label: pickLang(language, "Bahan Kering (BK)", "Dry Matter (DM)"),
                    },
                  ]}
                />
              </div>
            </div>
          </div>
        </SheetDialog>
      )}
    </div>
  );
});
