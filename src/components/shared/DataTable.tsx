import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Rows3, Rows4 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { FilterBar } from "./FilterBar";
import { EmptyState } from "./EmptyState";

export interface DataTableColumn<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Valeur de tri ; si absente la colonne n'est pas triable */
  sortValue?: (row: T) => string | number | null | undefined;
  /** `end` pour les montants et quantités (chiffres alignés à droite) */
  align?: "start" | "end" | "center";
  /** Masquée sous 768 px quand la vue cartes n'est pas utilisée */
  hideOnMobile?: boolean;
  className?: string;
  headerClassName?: string;
}

export interface DataTableMobileCard<T> {
  title: (row: T) => ReactNode;
  subtitle?: (row: T) => ReactNode;
  /** Valeur mise en avant à droite (montant, statut) */
  trailing?: (row: T) => ReactNode;
  /** Ligne de méta-informations sous le titre */
  meta?: (row: T) => ReactNode;
}

export interface DataTablePagination {
  page: number; // base 1
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  loading?: boolean;
  /** Recherche locale : texte indexé pour chaque ligne */
  searchText?: (row: T) => string;
  /** Recherche contrôlée (serveur) — désactive le filtrage local */
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchTestId?: string;
  /** Filtres additionnels affichés dans la FilterBar */
  filters?: ReactNode;
  filterActiveCount?: number;
  onResetFilters?: () => void;
  toolbarActions?: ReactNode;
  /** Pagination serveur ; sinon pagination locale avec `pageSize` */
  pagination?: DataTablePagination;
  pageSize?: number;
  defaultSort?: { id: string; desc?: boolean };
  /** Vue cartes sous 768 px (recommandé pour les listes métier) */
  mobileCard?: DataTableMobileCard<T>;
  onRowClick?: (row: T) => void;
  rowActions?: (row: T) => ReactNode;
  empty?: ReactNode;
  defaultDensity?: "comfortable" | "compact";
  caption?: string;
  className?: string;
  "data-testid"?: string;
}

type SortState = { id: string; desc: boolean } | null;

function compare(a: unknown, b: unknown) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "fr", { numeric: true, sensitivity: "base" });
}

const ALIGN = { start: "text-left", end: "text-right", center: "text-center" } as const;

export function DataTable<T>({
  data, columns, getRowId, loading, searchText, search: controlledSearch, onSearchChange, searchPlaceholder, searchTestId,
  filters, filterActiveCount, onResetFilters, toolbarActions, pagination, pageSize = 20, defaultSort, mobileCard,
  onRowClick, rowActions, empty, defaultDensity = "comfortable", caption, className, "data-testid": testId,
}: DataTableProps<T>) {
  const { t } = useTranslation("ui");
  const [localSearch, setLocalSearch] = useState("");
  const [sort, setSort] = useState<SortState>(defaultSort ? { id: defaultSort.id, desc: !!defaultSort.desc } : null);
  const [localPage, setLocalPage] = useState(1);
  const [density, setDensity] = useState(defaultDensity);

  const isControlledSearch = onSearchChange !== undefined;
  const search = isControlledSearch ? controlledSearch ?? "" : localSearch;

  const rows = useMemo(() => {
    let out = data;
    if (!isControlledSearch && searchText && localSearch.trim()) {
      const q = localSearch.trim().toLocaleLowerCase("fr");
      out = out.filter((r) => searchText(r).toLocaleLowerCase("fr").includes(q));
    }
    const col = sort && columns.find((c) => c.id === sort.id);
    if (sort && col?.sortValue) {
      const get = col.sortValue;
      out = [...out].sort((a, b) => (sort.desc ? -1 : 1) * compare(get(a), get(b)));
    }
    return out;
  }, [data, isControlledSearch, searchText, localSearch, sort, columns]);

  useEffect(() => { setLocalPage(1); }, [localSearch, sort]);

  const serverPaged = !!pagination;
  const total = serverPaged ? pagination.total : rows.length;
  const size = serverPaged ? pagination.pageSize : pageSize;
  const page = serverPaged ? pagination.page : localPage;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const visible = serverPaged ? rows : rows.slice((page - 1) * size, page * size);
  const goTo = (p: number) => {
    const next = Math.min(Math.max(1, p), pageCount);
    if (serverPaged) pagination.onPageChange(next);
    else setLocalPage(next);
  };

  const toggleSort = (id: string) =>
    setSort((s) => (!s || s.id !== id ? { id, desc: false } : !s.desc ? { id, desc: true } : null));

  const cellPad = density === "compact" ? "py-2" : "py-3";
  const showToolbar = searchText || isControlledSearch || filters || toolbarActions;
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(page * size, total);

  const emptyNode = empty ?? <EmptyState size="sm" title={t("table.noResults")} description={t("table.noResultsHint")} />;

  return (
    <div className={cn("flex flex-col gap-3", className)} data-testid={testId}>
      {showToolbar && (
        <FilterBar
          search={search}
          onSearchChange={searchText || isControlledSearch ? (v) => (isControlledSearch ? onSearchChange?.(v) : setLocalSearch(v)) : undefined}
          searchPlaceholder={searchPlaceholder}
          searchTestId={searchTestId}
          activeCount={filterActiveCount}
          onReset={onResetFilters}
          actions={
            <>
              {toolbarActions}
              <Button
                type="button" variant="ghost" size="icon"
                className="hidden h-10 w-10 md:inline-flex"
                aria-label={`${t("table.density")} : ${density === "compact" ? t("table.compact") : t("table.comfortable")}`}
                aria-pressed={density === "compact"}
                onClick={() => setDensity((d) => (d === "compact" ? "comfortable" : "compact"))}
              >
                {density === "compact" ? <Rows4 aria-hidden="true" /> : <Rows3 aria-hidden="true" />}
              </Button>
            </>
          }
        >
          {filters}
        </FilterBar>
      )}

      <div className={cn("overflow-hidden rounded-lg border border-border bg-card", mobileCard && "hidden md:block")}>
        <div className="overflow-x-auto">
          <Table>
            {caption && <caption className="sr-only">{caption}</caption>}
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                {columns.map((col) => {
                  const active = sort?.id === col.id;
                  const ariaSort = active ? (sort.desc ? "descending" : "ascending") : col.sortValue ? "none" : undefined;
                  return (
                    <TableHead
                      key={col.id}
                      aria-sort={ariaSort}
                      className={cn("h-10 whitespace-nowrap text-xs font-semibold text-muted-foreground", ALIGN[col.align ?? "start"],
                        col.hideOnMobile && !mobileCard && "hidden md:table-cell", col.headerClassName)}
                    >
                      {col.sortValue ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.id)}
                          className={cn("-mx-1 inline-flex items-center gap-1 rounded px-1 hover:text-foreground", col.align === "end" && "flex-row-reverse")}
                          aria-label={`${typeof col.header === "string" ? col.header : col.id} — ${active && !sort.desc ? t("table.sortDesc") : t("table.sortAsc")}`}
                        >
                          {col.header}
                          {active ? (sort.desc ? <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />)
                            : <ChevronsUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />}
                        </button>
                      ) : col.header}
                    </TableHead>
                  );
                })}
                {rowActions && <TableHead className="w-px" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading
                ? Array.from({ length: Math.min(size, 6) }, (_, i) => (
                    <TableRow key={`sk-${i}`}>
                      {columns.map((col) => (
                        <TableCell key={col.id} className={cn(cellPad, col.hideOnMobile && !mobileCard && "hidden md:table-cell")}>
                          <Skeleton className={cn("h-4", col.align === "end" ? "ml-auto w-20" : "w-3/4")} />
                        </TableCell>
                      ))}
                      {rowActions && <TableCell className={cellPad} />}
                    </TableRow>
                  ))
                : visible.length === 0
                  ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={columns.length + (rowActions ? 1 : 0)} className="p-0">{emptyNode}</TableCell>
                    </TableRow>
                  )
                  : visible.map((row) => (
                    <TableRow
                      key={getRowId(row)}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      className={cn(onRowClick && "cursor-pointer")}
                    >
                      {columns.map((col) => (
                        <TableCell
                          key={col.id}
                          className={cn(cellPad, ALIGN[col.align ?? "start"], col.align === "end" && "tabular-nums",
                            col.hideOnMobile && !mobileCard && "hidden md:table-cell", col.className)}
                        >
                          {col.cell(row)}
                        </TableCell>
                      ))}
                      {rowActions && (
                        <TableCell className={cn(cellPad, "text-right")} onClick={(e) => e.stopPropagation()}>
                          {rowActions(row)}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {mobileCard && (
        <ul className="flex flex-col gap-2 md:hidden" aria-busy={loading || undefined}>
          {loading
            ? Array.from({ length: 4 }, (_, i) => (
                <li key={`msk-${i}`} className="rounded-lg border border-border bg-card p-4"><Skeleton className="h-4 w-2/3" /><Skeleton className="mt-2 h-3 w-1/3" /></li>
              ))
            : visible.length === 0
              ? <li className="rounded-lg border border-border bg-card">{emptyNode}</li>
              : visible.map((row) => {
                  const body = (
                    <>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[15px] font-semibold text-foreground">{mobileCard.title(row)}</div>
                        {mobileCard.subtitle && <div className="truncate text-sm text-muted-foreground">{mobileCard.subtitle(row)}</div>}
                        {mobileCard.meta && <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">{mobileCard.meta(row)}</div>}
                      </div>
                      {mobileCard.trailing && <div className="shrink-0 text-right tabular-nums">{mobileCard.trailing(row)}</div>}
                    </>
                  );
                  return (
                    <li key={getRowId(row)} className="flex items-stretch rounded-lg border border-border bg-card">
                      {onRowClick ? (
                        <button type="button" onClick={() => onRowClick(row)} className="flex min-h-[64px] min-w-0 flex-1 items-center gap-3 rounded-lg p-4 text-left">{body}</button>
                      ) : (
                        <div className="flex min-h-[64px] min-w-0 flex-1 items-center gap-3 p-4">{body}</div>
                      )}
                      {rowActions && <div className="flex items-center pr-2">{rowActions(row)}</div>}
                    </li>
                  );
                })}
        </ul>
      )}

      {total > size && (
        <nav className="flex items-center justify-between gap-3 text-sm text-muted-foreground" aria-label={t("table.pageOf", { page, total: pageCount })}>
          <span className="tabular-nums">{t("table.range", { from, to, total })}</span>
          <div className="flex items-center gap-1">
            <Button type="button" variant="outline" size="icon" className="h-10 w-10" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label={t("table.previous")}>
              <ChevronLeft aria-hidden="true" />
            </Button>
            <span className="min-w-[4.5rem] text-center tabular-nums">{page} / {pageCount}</span>
            <Button type="button" variant="outline" size="icon" className="h-10 w-10" onClick={() => goTo(page + 1)} disabled={page >= pageCount} aria-label={t("table.next")}>
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}
