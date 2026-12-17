import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { ALL_ROLES, FINANCIAL_ROLES, POS_ROLES, MANAGEMENT_ROLES, ADMIN_ROLES, STORE_ROLES, PRODUCT_MANAGEMENT_ROLES, CASH_CLOSING_ACCESS_ROLES, SALE_RETURN_ROLES } from "@/types";
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  CalendarClock,
  Truck,
  Settings,
  Menu,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  BarChart3,
  Users,
  Wallet,
  FolderOpen,
  Shield,
  Store,
  GitMerge,
  Package as PackageIcon,
  RotateCcw,
  ArrowLeftRight,
  ClipboardList,
  CreditCard,
  Sparkles,
  BarChart3 as AnalyticsIcon,
  Bell,
} from "lucide-react";

interface BottomNavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: string[];
}

/**
 * Raccourcis latéraux de la barre du bas, par ordre de priorité : les trois
 * premiers autorisés pour le rôle sont affichés, autour du bouton central
 * « Vendre » (réservé aux rôles de caisse).
 */
const sideNavCandidates: BottomNavItem[] = [
  {
    name: "Accueil",
    href: "/dashboard",
    icon: LayoutDashboard,
    roles: ALL_ROLES,
  },
  {
    name: "Produits",
    href: "/dashboard/products",
    icon: Package,
    roles: PRODUCT_MANAGEMENT_ROLES,
  },
  {
    name: "Clients",
    href: "/dashboard/customers",
    icon: Users,
    roles: POS_ROLES,
  },
  {
    name: "Rapports",
    href: "/dashboard/reports",
    icon: BarChart3,
    roles: FINANCIAL_ROLES,
  },
];

const SELL_HREF = "/dashboard/pos";

/** Additional nav items shown in the "More" sheet */
const moreNavItems: BottomNavItem[] = [
  {
    name: "Produits",
    href: "/dashboard/products",
    icon: Package,
    roles: PRODUCT_MANAGEMENT_ROLES,
  },
  {
    name: "Fournisseurs",
    href: "/dashboard/suppliers",
    icon: Truck,
    roles: MANAGEMENT_ROLES,
  },
  {
    name: "Transferts",
    href: "/dashboard/transfers",
    icon: ArrowLeftRight,
    roles: MANAGEMENT_ROLES,
  },
  {
    name: "Inventaires",
    href: "/dashboard/inventory-counts",
    icon: ClipboardList,
    roles: MANAGEMENT_ROLES,
  },
  {
    name: "Catégories",
    href: "/dashboard/categories",
    icon: FolderOpen,
    roles: MANAGEMENT_ROLES,
  },
  {
    name: "Clients",
    href: "/dashboard/customers",
    icon: Users,
    roles: POS_ROLES,
  },
  {
    name: "Retours",
    href: "/dashboard/returns",
    icon: RotateCcw,
    roles: SALE_RETURN_ROLES,
  },
  {
    name: "Dépenses",
    href: "/dashboard/expenses",
    icon: Wallet,
    roles: FINANCIAL_ROLES,
  },
  {
    name: "Alertes commerciales",
    href: "/dashboard/commercial-alerts",
    icon: Bell,
    roles: FINANCIAL_ROLES,
  },
  {
    name: "Rapports",
    href: "/dashboard/reports",
    icon: BarChart3,
    roles: FINANCIAL_ROLES,
  },
  {
    name: "Comparaison boutiques",
    href: "/dashboard/store-comparison",
    icon: BarChart3,
    roles: FINANCIAL_ROLES,
  },
  {
    name: "Utilisateurs",
    href: "/dashboard/users",
    icon: Shield,
    roles: ADMIN_ROLES,
  },
  {
    name: "Activité Vendeurs",
    href: "/dashboard/seller-activity",
    icon: BarChart3,
    roles: MANAGEMENT_ROLES,
  },
  {
    name: "Magasins",
    href: "/dashboard/stores",
    icon: Store,
    roles: ADMIN_ROLES,
  },
  {
    name: "Commandes",
    href: "/dashboard/purchase-orders",
    icon: PackageIcon,
    roles: MANAGEMENT_ROLES,
  },
  {
    name: "Clôture",
    href: "/dashboard/cash-closing",
    icon: Wallet,
    roles: CASH_CLOSING_ACCESS_ROLES,
  },
  {
    name: "Abonnement",
    href: "/dashboard/billing",
    icon: CreditCard,
    roles: ADMIN_ROLES,
  },
  {
    name: "Assistant IA",
    href: "/dashboard/ai-assistant",
    icon: Sparkles,
    roles: MANAGEMENT_ROLES,
  },
  {
    name: "Analyse Multi-Magasins",
    href: "/dashboard/admin-analytics",
    icon: AnalyticsIcon,
    roles: STORE_ROLES,
  },
  {
    name: "Conflits sync",
    href: "/dashboard/sync-conflicts",
    icon: GitMerge,
    roles: ADMIN_ROLES,
  },
  {
    name: "Paramètres",
    href: "/dashboard/settings",
    icon: Settings,
    roles: MANAGEMENT_ROLES,
  },
];

/**
 * Barre de navigation mobile (< lg).
 * Trois raccourcis selon le rôle, un bouton central « Vendre » mis en avant
 * et « Plus » qui ouvre tous les autres modules autorisés.
 * Cibles tactiles ≥ 48 px.
 */
export const MobileBottomNav = () => {
  const location = useLocation();
  const { userRole } = useAuth();
  const { t } = useTranslation("reminders");
  const { t: tUi } = useTranslation("ui");

  const allowed = (item: BottomNavItem) => Boolean(userRole && item.roles.includes(userRole));
  const canSell = Boolean(userRole && POS_ROLES.includes(userRole));

  const sideItems = sideNavCandidates.filter(allowed).slice(0, 3);
  const sideHrefs = new Set(sideItems.map((item) => item.href));

  const filteredMore = [...moreNavItems, {
    name: t("nav"),
    href: "/dashboard/reminders",
    icon: CalendarClock,
    roles: FINANCIAL_ROLES,
  }].filter((item) => allowed(item) && !sideHrefs.has(item.href));

  // Determine if a nav item is active (exact match or starts with href for sub-routes)
  const isActive = (href: string) => {
    if (href === "/dashboard") return location.pathname === "/dashboard";
    return location.pathname.startsWith(href);
  };

  const isMoreItemActive = filteredMore.some((item) => isActive(item.href));
  const sellActive = isActive(SELL_HREF);

  const renderSideItem = (item: BottomNavItem) => {
    const active = isActive(item.href);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        to={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-12 flex-1 flex-col items-center justify-center gap-1 h-full touch-button",
          "transition-colors duration-fast",
          active ? "text-primary" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Icon className={cn("h-5 w-5", active && "stroke-[2.5px]")} />
        <span className={cn("text-micro font-medium", active && "font-semibold")}>{item.name}</span>
      </Link>
    );
  };

  return (
    <nav
      aria-label={tUi("shell.mobileNav")}
      data-mobile-bottom-nav=""
      className="fixed bottom-0 left-0 right-0 z-50 lg:hidden bg-card/95 backdrop-blur border-t border-border safe-bottom"
    >
      <div className="flex items-stretch justify-around h-16 px-1">
        {sideItems.slice(0, 2).map(renderSideItem)}

        {canSell && (
          <Link
            to={SELL_HREF}
            aria-current={sellActive ? "page" : undefined}
            className={cn(
              "group flex flex-1 flex-col items-center justify-end gap-1 pb-1.5 touch-button",
              sellActive ? "text-primary" : "text-foreground",
            )}
          >
            <span
              className={cn(
                "-mt-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25 ring-4 ring-card",
                "transition-transform duration-fast group-active:scale-95 motion-reduce:transition-none",
              )}
            >
              <ShoppingCart className="h-6 w-6" aria-hidden="true" />
            </span>
            <span className="text-micro font-semibold">
              {tUi("shell.sell")}
            </span>
          </Link>
        )}

        {sideItems.slice(2).map(renderSideItem)}

        {/* "Plus" — ouvre une feuille avec les autres modules autorisés */}
        {filteredMore.length > 0 && (
          <Sheet>
            <SheetTrigger asChild>
              <button
                type="button"
                className={cn(
                  "flex min-h-12 flex-1 flex-col items-center justify-center gap-1 h-full touch-button",
                  "transition-colors duration-fast",
                  isMoreItemActive ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Menu className={cn("h-5 w-5", isMoreItemActive && "stroke-[2.5px]")} />
                <span className={cn("text-micro font-medium", isMoreItemActive && "font-semibold")}>
                  {tUi("shell.more")}
                </span>
              </button>
            </SheetTrigger>
            <SheetContent side="bottom" className="h-auto max-h-[75vh] overflow-y-auto rounded-t-2xl">
              <SheetHeader className="pb-3 text-left">
                <SheetTitle>{tUi("shell.moreTitle")}</SheetTitle>
              </SheetHeader>
              <div className="grid grid-cols-3 gap-2 pb-6 sm:grid-cols-4">
                {filteredMore.map((item) => {
                  const active = isActive(item.href);
                  const Icon = item.icon;

                  return (
                    <Link
                      key={item.href}
                      to={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-[5.5rem] flex-col items-center justify-center gap-2 rounded-xl border p-3 text-center transition-colors",
                        active
                          ? "border-primary/30 bg-primary/10 text-primary"
                          : "border-border bg-card text-foreground hover:bg-muted",
                      )}
                    >
                      <Icon className={cn("h-6 w-6", !active && "text-muted-foreground")} />
                      <span className="text-xs font-medium leading-tight">{item.name}</span>
                    </Link>
                  );
                })}
              </div>
            </SheetContent>
          </Sheet>
        )}
      </div>
    </nav>
  );
};
