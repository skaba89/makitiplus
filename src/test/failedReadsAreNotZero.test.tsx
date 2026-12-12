import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { DataErrorNotice } from "@/components/shared/DataErrorNotice";

const page = (name: string) =>
  fs.readFileSync(path.join(process.cwd(), "src/pages", `${name}.tsx`), "utf8").replace(/\r\n/g, "\n");

describe("a failed read never looks like a zero", () => {
  it("the notice is announced and offers a retry", () => {
    const onRetry = vi.fn();
    render(<DataErrorNotice onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/incomplets/);
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it.each(["Dashboard", "SellerActivity"])("%s lets read errors reach React Query", (name) => {
    expect(page(name)).not.toMatch(/if \(error(?: \|\| !data)?\) return (?:\[\]|0|null)/);
  });

  it("the dashboard shows the notice and scopes every cached read to the organization", () => {
    const source = page("Dashboard");
    expect(source).toContain("{hasLoadError && <DataErrorNotice");
    expect(source).toContain(
      '["dashboard-operating-statement", user?.id, effectiveOrgId, monthStart, monthEnd, expenseStart, expenseEnd, currency.code, isSuperAdmin]',
    );
    for (const key of ["products", "suppliers-count", "recent-sales"]) {
      expect(source).toContain(`["dashboard-${key}", user?.id, effectiveOrgId]`);
    }
  });

  it("pages holding different rows never share a cache entry", () => {
    const keys = ["Suppliers", "PurchaseOrders"].flatMap((name) =>
      [...page(name).matchAll(/useQuery\(\{\n\s*queryKey: (\[[^\]]*\])/g)].map((m) => m[1]));
    expect(keys.length).toBeGreaterThan(3);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain('["products", user?.id, effectiveOrgId]');
  });
});
