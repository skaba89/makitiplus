import { useEffect, useMemo, useState } from "react";
import type { ComponentType } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DashboardMenuItem {
  name: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
}

export interface DashboardMenuGroup {
  id: string;
  label: string;
  items: DashboardMenuItem[];
}

interface DashboardNavigationProps {
  groups: DashboardMenuGroup[];
  pathname: string;
  search: string;
  onSearchChange: (value: string) => void;
  onNavigate: () => void;
  searchLabel: string;
  searchPlaceholder: string;
  emptyLabel: string;
  navLabel: string;
  clearSearchLabel: string;
  expandLabel: (group: string) => string;
  collapseLabel: (group: string) => string;
  /** Desktop rail mode (≥ lg): icons only, labels kept for assistive tech. */
  collapsed?: boolean;
}

const DEFAULT_EXPANDED = new Set(["overview", "sales", "customers", "catalogue", "purchasing", "finance", "insights", "admin"]);
const normalizeSearch = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase();

export function DashboardNavigation({
  groups,
  pathname,
  search,
  onSearchChange,
  onNavigate,
  searchLabel,
  searchPlaceholder,
  emptyLabel,
  navLabel,
  clearSearchLabel,
  expandLabel,
  collapseLabel,
  collapsed = false,
}: DashboardNavigationProps) {
  const [expandedGroups, setExpandedGroups] = useState(() => new Set(DEFAULT_EXPANDED));

  const activeGroupId = groups.find((group) => group.items.some((item) =>
    item.href === "/dashboard"
      ? pathname === item.href
      : pathname === item.href || pathname.startsWith(`${item.href}/`),
  ))?.id;

  useEffect(() => {
    if (activeGroupId) {
      setExpandedGroups((current) => new Set(current).add(activeGroupId));
    }
  }, [activeGroupId]);

  const visibleGroups = useMemo(() => {
    const query = normalizeSearch(search.trim());
    if (!query) return groups;

    return groups.flatMap((group) => {
      if (normalizeSearch(group.label).includes(query)) return [group];
      const items = group.items.filter((item) => normalizeSearch(item.name).includes(query));
      return items.length ? [{ ...group, items }] : [];
    });
  }, [groups, search]);

  return (
    <>
      <div className={cn("relative mx-3 mt-3 shrink-0", collapsed && "lg:hidden")}>
        <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sidebar-foreground/65 pointer-events-none" />
        <input
          type="search"
          aria-label={searchLabel}
          placeholder={searchPlaceholder}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          className="h-10 w-full rounded-lg border border-sidebar-border bg-sidebar-accent pl-9 pr-9 text-sm text-sidebar-accent-foreground outline-none transition-[border-color,box-shadow] placeholder:text-sidebar-accent-foreground/65 focus:border-sidebar-primary focus:ring-2 focus:ring-sidebar-primary/25"
        />
        {search && (
          <button
            type="button"
            aria-label={clearSearchLabel}
            onClick={() => onSearchChange("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-sidebar-foreground/70 hover:bg-sidebar focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav aria-label={navLabel} className={cn("flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3", collapsed && "lg:px-2")}>
        {visibleGroups.length === 0 ? (
          <p role="status" className="rounded-lg px-3 py-4 text-sm text-sidebar-foreground/75">{emptyLabel}</p>
        ) : (
          <div className="space-y-2">
            {visibleGroups.map((group, index) => {
              const isSearch = search.trim().length > 0;
              const expanded = isSearch || expandedGroups.has(group.id);
              // En mode rail, toutes les icônes restent visibles (les catégories
              // deviennent de simples séparateurs).
              const hideItems = !expanded;
              const groupId = `dashboard-menu-${group.id}`;

              return (
                <section key={group.id} aria-label={group.label}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={groupId}
                    aria-label={isSearch ? group.label : expanded ? collapseLabel(group.label) : expandLabel(group.label)}
                    disabled={isSearch}
                    onClick={() => setExpandedGroups((current) => {
                      const next = new Set(current);
                      if (next.has(group.id)) next.delete(group.id);
                      else next.add(group.id);
                      return next;
                    })}
                    className={cn("group flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-sidebar-primary transition-colors hover:bg-sidebar-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary", collapsed && "lg:hidden")}
                  >
                    <span>{group.label}</span>
                    <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none", expanded ? "rotate-0" : "-rotate-90")} />
                  </button>

                  {collapsed && index > 0 && <div aria-hidden="true" className="mx-2 my-2 hidden border-t border-sidebar-border lg:block" />}
                    <div
                      id={groupId}
                      hidden={hideItems && !collapsed}
                      className={cn(
                        "mt-1 space-y-1 border-l border-sidebar-border/80 pl-2",
                        collapsed && "lg:mt-0 lg:border-l-0 lg:pl-0",
                        collapsed && hideItems && "hidden lg:block",
                      )}
                    >
                      {group.items.map((item) => {
                        const active = item.href === "/dashboard"
                          ? pathname === item.href
                          : pathname === item.href || pathname.startsWith(`${item.href}/`);

                        return (
                          <Link
                            key={item.href}
                            to={item.href}
                            aria-current={active ? "page" : undefined}
                            title={item.name}
                            onClick={onNavigate}
                            className={cn(
                              "flex min-h-11 min-w-0 items-center gap-3 rounded-lg border-l-2 px-3 py-2 text-sm leading-snug transition-[background-color,color,border-color,box-shadow] motion-reduce:transition-none",
                              collapsed && "lg:ml-0 lg:justify-center lg:border-l-0 lg:px-0",
                              active
                                ? "-ml-[2px] border-sidebar-primary bg-sidebar-primary/10 font-semibold text-sidebar-foreground shadow-sm"
                                : "-ml-[2px] border-transparent text-sidebar-foreground hover:border-sidebar-border hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                            )}
                          >
                            <item.icon aria-hidden="true" className={cn("h-[18px] w-[18px] shrink-0 opacity-90", active && "text-sidebar-primary")} />
                            <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", collapsed && "lg:sr-only")}>{item.name}</span>
                          </Link>
                        );
                      })}
                    </div>
                </section>
              );
            })}
          </div>
        )}
      </nav>
    </>
  );
}