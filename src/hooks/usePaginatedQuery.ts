import { useOrgSelector } from "@/hooks/useOrgSelector";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { sanitizeSearchInput } from "@/lib/postgrestSanitize";
import type { DynamicSupabaseQuery } from "@/lib/supabaseDynamicQuery";

interface Filter {
  column: string;
  operator: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "is";
  value: unknown;
}

interface SearchSingle {
  column: string;
  query: string;
}

interface SearchMulti {
  columns: string[];
  query: string;
}

type SearchOption = SearchSingle | SearchMulti;

interface PaginatedQueryOptions {
  table: string;
  select?: string;
  filters?: Filter[];
  orderBy?: { column: string; ascending?: boolean };
  search?: SearchOption;
  page: number;
  pageSize: number;
  queryKey: string[];
  enabled?: boolean;
}

interface PaginatedResult<T> {
  data: T[] | null;
  totalCount: number;
  totalPages: number;
  isLoading: boolean;
  error: unknown;
  fetchStatus: string;
  refetch: () => Promise<unknown>;
}

export function usePaginatedQuery<T = unknown>(
  options: PaginatedQueryOptions
): PaginatedResult<T> {
  const {
    table,
    select = "*",
    filters = [],
    orderBy = { column: "created_at", ascending: false },
    search,
    page,
    pageSize = 20,
    queryKey,
    enabled = true,
  } = options;
  useAuth();
  const { effectiveOrgId } = useOrgSelector();

  // Stable serialisation of filters for the query key
  const filtersKey = filters.map((f) => `${f.column}${f.operator}${String(f.value)}`).join("|");
  const searchKey = search
    ? "columns" in search
      ? `${search.columns.join(",")}:${search.query}`
      : `${search.column}:${search.query}`
    : "";

  const queryClient = useQueryClient();
  const fullQueryKey = [...queryKey, page, pageSize, searchKey, filtersKey, effectiveOrgId ?? null];
  const queryFn = async () => {
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      // Use dynamic table name — cast through any to satisfy Supabase's typed .from()
      let query = (supabase
        .from(table as never)
        .select(select, { count: "exact" })
        .range(from, to) as unknown) as DynamicSupabaseQuery;

      // Defense-in-depth: always filter by organization_id
      if (effectiveOrgId) {
        query = query.eq("organization_id", effectiveOrgId);
      }

      // Apply filters
      for (const f of filters) {
        switch (f.operator) {
          case "eq":
            query = query.eq(f.column, f.value);
            break;
          case "neq":
            query = query.neq(f.column, f.value);
            break;
          case "gt":
            query = query.gt(f.column, f.value as number);
            break;
          case "gte":
            query = query.gte(f.column, f.value as number);
            break;
          case "lt":
            query = query.lt(f.column, f.value as number);
            break;
          case "lte":
            query = query.lte(f.column, f.value as number);
            break;
          case "is":
            query = query.is(f.column, f.value as boolean | null);
            break;
        }
      }

      // Apply search (sanitized against PostgREST injection)
      if (search?.query) {
        const safeQuery = sanitizeSearchInput(search.query);
        if (safeQuery) {
          if ("columns" in search) {
            // Multi-column OR search
            const orParts = search.columns
              .map((col) => `${col}.ilike.%${safeQuery}%`)
              .join(",");
            query = query.or(orParts);
          } else {
            // Single-column search
            query = query.ilike(search.column, `%${safeQuery}%`);
          }
        }
      }

      // Apply ordering
      query = query.order(orderBy.column, {
        ascending: orderBy.ascending ?? false,
      });

      const { data: rows, count, error: queryError } = await query;

      if (queryError) throw queryError;

      return {
        data: rows as T[],
        totalCount: count ?? 0,
        totalPages: Math.ceil((count ?? 0) / pageSize),
      };
  };
  const { data, isLoading, error, fetchStatus } = useQuery({
    queryKey: fullQueryKey,
    queryFn,
    enabled,
  });
  const refetch = async () => {
    // Execute the same read directly so an explicit user retry always performs I/O,
    // even if the cached query observer is idle after a failed request.
    const result = await queryFn();
    queryClient.setQueryData(fullQueryKey, result);
    return result;
  };

  return {
    data: data?.data ?? null,
    totalCount: data?.totalCount ?? 0,
    totalPages: data?.totalPages ?? 0,
    isLoading,
    error,
    fetchStatus,
    refetch,
  };
}
