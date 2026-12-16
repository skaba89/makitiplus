import { useMemo } from "react";
import type { ComponentType } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Command as CommandPrimitive } from "cmdk";
import { CornerDownLeft, Search, ShoppingCart } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export interface CommandPaletteItem {
  name: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  group: string;
}

export interface CommandPaletteGroup {
  id: string;
  label: string;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: CommandPaletteItem[];
  groups: CommandPaletteGroup[];
  canSell: boolean;
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase();

/**
 * Palette de commandes (Ctrl/⌘ K) : navigation au clavier vers les pages
 * autorisées pour le rôle courant. Purement navigationnelle — aucune action
 * métier n'est déclenchée d'ici.
 */
export default function CommandPalette({ open, onOpenChange, items, groups, canSell }: CommandPaletteProps) {
  const { t } = useTranslation("ui");
  const navigate = useNavigate();

  const grouped = useMemo(
    () =>
      groups
        .map((group) => ({ ...group, items: items.filter((item) => item.group === group.id) }))
        .filter((group) => group.items.length > 0),
    [groups, items],
  );

  const go = (href: string) => {
    onOpenChange(false);
    navigate(href);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl data-[state=open]:slide-in-from-top-4"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">{t("shell.palette.title")}</DialogTitle>
        <CommandPrimitive
          label={t("shell.palette.title")}
          filter={(value, search, keywords) => {
            const haystack = normalize([value, ...(keywords ?? [])].join(" "));
            return haystack.includes(normalize(search)) ? 1 : 0;
          }}
          className="flex flex-col bg-popover text-popover-foreground"
        >
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
            <CommandPrimitive.Input
              autoFocus
              placeholder={t("shell.palette.placeholder")}
              className="h-14 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
          </div>
          <CommandPrimitive.List className="max-h-[min(60vh,28rem)] overflow-y-auto overscroll-contain p-2">
            <CommandPrimitive.Empty className="px-3 py-8 text-center text-sm text-muted-foreground">
              {t("shell.palette.empty")}
            </CommandPrimitive.Empty>

            {canSell && (
              <CommandPrimitive.Group
                heading={t("shell.palette.actions")}
                className="pb-1 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                <PaletteItem
                  value={`action-new-sale ${t("shell.palette.newSale")}`}
                  icon={ShoppingCart}
                  label={t("shell.palette.newSale")}
                  emphasis
                  onSelect={() => go("/dashboard/pos")}
                />
              </CommandPrimitive.Group>
            )}

            {grouped.map((group) => (
              <CommandPrimitive.Group
                key={group.id}
                heading={group.label}
                className="pb-1 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {group.items.map((item) => (
                  <PaletteItem
                    key={item.href}
                    value={`${item.href} ${item.name}`}
                    keywords={[group.label]}
                    icon={item.icon}
                    label={item.name}
                    onSelect={() => go(item.href)}
                  />
                ))}
              </CommandPrimitive.Group>
            ))}
          </CommandPrimitive.List>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}

function PaletteItem({
  value,
  keywords,
  icon: Icon,
  label,
  emphasis,
  onSelect,
}: {
  value: string;
  keywords?: string[];
  icon: ComponentType<{ className?: string }>;
  label: string;
  emphasis?: boolean;
  onSelect: () => void;
}) {
  return (
    <CommandPrimitive.Item
      value={value}
      keywords={keywords}
      onSelect={onSelect}
      className="group flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm outline-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
    >
      <span
        className={
          emphasis
            ? "flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground"
            : "flex h-8 w-8 items-center justify-center rounded-md bg-muted text-muted-foreground group-data-[selected=true]:bg-background"
        }
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="flex-1 truncate font-medium">{label}</span>
      <CornerDownLeft aria-hidden="true" className="h-4 w-4 text-muted-foreground opacity-0 group-data-[selected=true]:opacity-100" />
    </CommandPrimitive.Item>
  );
}
