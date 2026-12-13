import { useOrgSelector } from "@/hooks/useOrgSelector";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Database } from "@/integrations/supabase/types";
import { CategoryRpcRow } from "@/types";

type Category = Database["public"]["Tables"]["categories"]["Row"] & {
  products?: { count: number }[];
  product_count?: number;
};

/**
 * Shared categories hook — single source of truth.
 *
 * Uses the get_categories RPC which returns categories with product counts,
 * properly scoped to the user's organization. Replaces 4 duplicate queries
 * across POS, Products, Categories, and ProductForm pages.
 *
 * Fallback: if the RPC isn't deployed yet, falls back to a basic query.
 */
export function useCategories() {
  const { user } = useAuth();
  const { effectiveOrgId } = useOrgSelector();

  return useQuery<Category[]>({
    // The active organization can become available after authentication. It must
    // be part of the key so an early empty lookup cannot mask the real result.
    queryKey: ["categories", user?.id, effectiveOrgId ?? null],
    queryFn: async () => {
      if (!effectiveOrgId) return [];

      // Try RPC first (includes product_count)
      try {
        const { data, error } = await supabase.rpc("get_categories");
        if (!error && data) {
          // Map RPC result to match Category type
          return (data as CategoryRpcRow[]).map((c) => ({
            ...c,
            icon: c.icon || "Package",
            color: c.color || "#6366F1",
            description: c.description || null,
            sort_order: c.sort_order ?? null,
            is_default: c.is_default ?? false,
            products: [{ count: c.product_count || 0 }],
          })) as Category[];
        }
      } catch {
        // RPC not available — fallback below
      }

      // Fallback: basic query without product counts
      const { data, error } = await supabase
        .from("categories")
        .select("*, products(count)")
        .eq("organization_id", effectiveOrgId)
        .order("name")
        .limit(500);

      if (error) throw error;
      return (data as Category[]) || [];
    },
    enabled: !!user && !!effectiveOrgId,
    staleTime: 60_000, // 1 minute — categories rarely change
  });
}
