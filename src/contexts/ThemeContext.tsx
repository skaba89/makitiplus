import { isCustomThemeColor, readableThemeForeground, sidebarAccentFor } from "@/lib/themeContrast";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { createContext, useContext, useLayoutEffect, useRef, useState, ReactNode, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useStoreId } from "./StoreContext";
import { useAuth } from "@/contexts/AuthContext";
import { reportError } from "@/lib/sentry";

export interface StoreSettings {
  id: string;
  organization_id: string;
  store_name: string | null;
  logo_url: string | null;
  favicon_url: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  accent_color: string | null;
  success_color: string | null;
  template: string | null;
  sidebar_style: string | null;
  card_style: string | null;
  receipt_footer: string | null;
  receipt_show_logo: boolean | null;
  receipt_show_tax: boolean | null;
  extra_settings: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export type TemplateName = "default" | "modern" | "minimal" | "african" | "luxury";
export type SidebarStyle = "default" | "compact" | "expanded";
export type CardStyle = "elevated" | "flat" | "outlined";

interface ThemeContextType {
  settings: StoreSettings | null;
  isLoading: boolean;
  isUpdating: boolean;
  updateSettings: (data: Partial<StoreSettings>) => Promise<void>;
  applyTheme: () => void;
  resetTheme: () => void;
}

const DEFAULT_COLORS = {
  primary: "161 94% 24%",
  secondary: "152 39% 90%",
  accent: "40 49% 84%",
  success: "153 65% 25%",
};

// Template-specific color presets
export const TEMPLATE_PRESETS: Record<TemplateName, { label: string; description: string; primary: string; secondary: string; accent: string }> = {
  default: {
    label: "Terracotta Premium",
    description: "Terracotta chaleureux — identité africaine authentique",
    primary: "16 70% 40%",
    secondary: "36 48% 91%",
    accent: "38 65% 87%",
  },
  modern: {
    label: "Bleu saphir",
    description: "Bleu saphir et gris perle — professionnel",
    primary: "216 65% 40%",
    secondary: "220 14% 96%",
    accent: "210 40% 90%",
  },
  minimal: {
    label: "Graphite",
    description: "Gris élégant — sobre et épuré",
    primary: "160 12% 30%",
    secondary: "210 14% 96%",
    accent: "210 10% 93%",
  },
  african: {
    label: "Émeraude Prestige",
    description: "Vert émeraude et or — richesse et nature",
    primary: "161 94% 24%",
    secondary: "152 39% 90%",
    accent: "40 49% 84%",
  },
  luxury: {
    label: "Or impérial",
    description: "Or profond et champagne — premium et sophistiqué",
    primary: "38 52% 34%",
    secondary: "40 25% 92%",
    accent: "43 60% 85%",
  },
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const useThemeSettings = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useThemeSettings must be used within a ThemeProvider");
  }
  return context;
};

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const { user, profile } = useAuth();
  const storeId = useStoreId();
  const restoreHead = useRef<(() => void) | null>(null);
  const { effectiveOrgId } = useOrgSelector();
  const queryClient = useQueryClient();
  const [isUpdating, setIsUpdating] = useState(false);

  // Fetch store settings
  const { data: settings, isLoading } = useQuery({
    queryKey: ["storeSettings", effectiveOrgId, user?.id, storeId],
    queryFn: async () => {
      if (!effectiveOrgId) return null;

      const { data, error } = await supabase
        .from("store_settings")
        .select("*")
        .eq("organization_id", effectiveOrgId)
        .maybeSingle();

      if (error) {
        // Gracefully handle missing table (404) or other errors
        const isMissingTable = error.code === '42P01' || error.message?.includes('does not exist') || (error as unknown as { status?: number }).status === 404;
        if (isMissingTable) {
          // store_settings table non disponible — silencieux, non critique
        } else {
          reportError(new Error('Error fetching store settings: ' + error.message));
        }
        return null;
      }

      // If no settings exist yet, create them
      if (!data) {
        const { data: newSettings, error: insertError } = await supabase
          .from("store_settings")
          .insert({
            organization_id: effectiveOrgId,
            store_name: profile?.business_name,
          })
          .select()
          .single();

        if (insertError) {
          // Don't crash if table doesn't exist
          const isMissingTable = insertError.code === '42P01' || insertError.message?.includes('does not exist') || (insertError as unknown as { status?: number }).status === 404;
          if (!isMissingTable) {
            reportError(new Error('Error creating store settings: ' + insertError.message));
          }
          return null;
        }
        return newSettings as StoreSettings;
      }

      return data as StoreSettings;
    },
    enabled: !!user?.id && !!effectiveOrgId,
    staleTime: 5 * 60 * 1000,
  });

  // Apply CSS variables from settings
  const applyTheme = useCallback(() => {
    const root = document.documentElement;

    if (!settings) return;

    // Seules les couleurs réellement personnalisées sont posées en inline :
    // les valeurs par défaut laissent les tokens Sahel Pro gérer clair/sombre/plein soleil.
    const custom = {
      primary: isCustomThemeColor("primary", settings.primary_color) ? settings.primary_color : null,
      secondary: isCustomThemeColor("secondary", settings.secondary_color) ? settings.secondary_color : null,
      accent: isCustomThemeColor("accent", settings.accent_color) ? settings.accent_color : null,
      success: isCustomThemeColor("success", settings.success_color) ? settings.success_color : null,
    };
    const setPair = (name: string, value: string | null) => {
      if (value) {
        root.style.setProperty(`--${name}`, value);
        root.style.setProperty(`--${name}-foreground`, readableThemeForeground(value));
      } else {
        root.style.removeProperty(`--${name}`);
        root.style.removeProperty(`--${name}-foreground`);
      }
    };
    setPair("primary", custom.primary);
    setPair("secondary", custom.secondary);
    setPair("accent", custom.accent);
    setPair("success", custom.success);
    if (custom.primary) {
      const sidebarPrimary = sidebarAccentFor(custom.primary);
      root.style.setProperty("--ring", custom.primary);
      root.style.setProperty("--sidebar-primary", sidebarPrimary);
      root.style.setProperty("--sidebar-primary-foreground", readableThemeForeground(sidebarPrimary));
    } else {
      root.style.removeProperty("--ring");
      root.style.removeProperty("--sidebar-primary");
      root.style.removeProperty("--sidebar-primary-foreground");
    }
    const primary = custom.primary || DEFAULT_COLORS.primary;
    const secondary = custom.secondary || DEFAULT_COLORS.secondary;

    // Update gradients (uniquement pour une couleur de marque personnalisée)
    if (custom.primary) {
      root.style.setProperty(
        "--gradient-hero",
        `linear-gradient(135deg, hsl(${primary}) 0%, hsl(${secondary}) 100%)`
      );
      root.style.setProperty(
        "--shadow-glow",
        `0 0 0 4px hsl(${primary} / 0.15)`
      );
    } else {
      root.style.removeProperty("--gradient-hero");
      root.style.removeProperty("--shadow-glow");
    }

    restoreHead.current?.();
    const previousTitle = document.title;
    const previousIcon = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    const previousHref = previousIcon?.getAttribute("href");
    restoreHead.current = () => {
      if (settings.store_name && document.title === `${settings.store_name} — MakitiPlus`) {
        document.title = previousTitle;
      }
      if (!settings.favicon_url) return;
      if (!previousIcon) document.querySelector("link[rel~='icon']")?.remove();
      else if (previousHref == null) previousIcon.removeAttribute("href");
      else previousIcon.setAttribute("href", previousHref);
    };

    // Apply logo as favicon if available
    if (settings.favicon_url) {
      let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.appendChild(link);
      }
      link.href = settings.favicon_url;
    }

    // Apply store name as document title
    if (settings.store_name) {
      document.title = `${settings.store_name} — MakitiPlus`;
    }
  }, [settings]);

  // Reset to default theme
  const resetTheme = useCallback(() => {
    restoreHead.current?.();
    restoreHead.current = null;
    const root = document.documentElement;
    root.style.removeProperty("--primary");
    root.style.removeProperty("--primary-foreground");
    root.style.removeProperty("--secondary");
    root.style.removeProperty("--secondary-foreground");
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-foreground");
    root.style.removeProperty("--success");
    root.style.removeProperty("--success-foreground");
    root.style.removeProperty("--ring");
    root.style.removeProperty("--sidebar-primary");
    root.style.removeProperty("--sidebar-primary-foreground");
    root.style.removeProperty("--gradient-hero");
    root.style.removeProperty("--shadow-glow");
  }, []);

  // Apply theme whenever settings change
  useLayoutEffect(() => {
    if (!settings) return;
    applyTheme();
    return resetTheme;
  }, [settings, applyTheme, resetTheme]);

  // Update settings mutation
  const updateSettings = useCallback(
    async (data: Partial<StoreSettings>) => {
      if (!settings) return;
      setIsUpdating(true);
      try {
        const { error } = await supabase
          .from("store_settings")
          .update(data as Record<string, unknown>)
          .eq("id", settings.id);

        if (error) throw error;

        queryClient.invalidateQueries({ queryKey: ["storeSettings"] });
      } finally {
        setIsUpdating(false);
      }
    },
    [settings, queryClient]
  );

  return (
    <ThemeContext.Provider
      value={{
        settings: settings ?? null,
        isLoading,
        isUpdating,
        updateSettings,
        applyTheme,
        resetTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};
