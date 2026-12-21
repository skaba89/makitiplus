/**
 * MKP-019 — export complet des données d'une organisation.
 *
 * Le client Supabase est remplacé par un double qui applique les filtres reçus
 * (organisation, curseur, ordre, limite) sur des tables en mémoire : on vérifie le
 * cloisonnement, la pagination sur 100 000 ventes, la journalisation et le contenu
 * réel de l'archive (décompressée).
 */
import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import {
  DataExportError,
  EXPORT_TABLES,
  PAGE_SIZE,
  csvCell,
  exportOrganizationData,
  fetchOrganizationRows,
  type ExportClient,
  type ExportQuery,
} from "@/lib/dataExport";

type Row = Record<string, unknown>;
const ORG_A = "aaaaaaaa-0000-4000-8000-000000000001";
const ORG_B = "bbbbbbbb-0000-4000-8000-000000000002";

const id = (n: number) => `${n.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;

class FakeClient implements ExportClient {
  queries: { table: string; filters: [string, string, unknown][] }[] = [];
  audit: { action: string; details: Record<string, unknown> }[] = [];
  auditErrors: (string | null)[] = [];
  /** Simule une base qui ignorerait le filtre d'organisation (RLS cassée). */
  ignoreOrgFilter = false;

  constructor(private tables: Record<string, Row[]>) {}

  from(table: string) {
    const record = { table, filters: [] as [string, string, unknown][] };
    this.queries.push(record);
    const rows = this.tables[table] ?? [];
    const ignore = this.ignoreOrgFilter;
    const query: ExportQuery = {
      eq(column, value) {
        record.filters.push(["eq", column, value]);
        return query;
      },
      gt(column, value) {
        record.filters.push(["gt", column, value]);
        return query;
      },
      order() {
        return query;
      },
      limit(count) {
        let out = rows.filter((row) =>
          record.filters.every(([op, column, value]) => {
            if (op === "eq") return ignore && column === "organization_id" ? true : row[column] === value;
            return String(row[column]) > String(value);
          }),
        );
        out = [...out].sort((a, b) => String(a.id).localeCompare(String(b.id))).slice(0, count);
        return Promise.resolve({ data: out, error: null });
      },
    };
    return { select: () => query };
  }

  insertAudit(entry: { action: string; details: Record<string, unknown> }) {
    this.audit.push(entry);
    const message = this.auditErrors.shift() ?? null;
    return Promise.resolve({ error: message ? { message } : null });
  }
}

function sampleTables(): Record<string, Row[]> {
  return {
    products: [
      { id: id(1), organization_id: ORG_A, name: "Riz parfumé 5 kg", price: 85000 },
      { id: id(2), organization_id: ORG_B, name: "Produit secret de B", price: 1 },
    ],
    customers: [
      { id: id(3), organization_id: ORG_A, name: "Mamadou, \"le grossiste\"", phone: "+224 620 00 00 00" },
      { id: id(4), organization_id: ORG_B, name: "Client de B", phone: "+224 999" },
    ],
    sales: [{ id: id(5), organization_id: ORG_A, sale_number: "V-1", total_amount: 170000 }],
  };
}

function unzip(archive: Uint8Array): Record<string, string> {
  const files = unzipSync(archive);
  return Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strFromU8(data)]));
}

describe("MKP-019 export des données d'une organisation", () => {
  it("n'exporte que l'organisation demandée et filtre chaque requête sur elle", async () => {
    const client = new FakeClient(sampleTables());
    const result = await exportOrganizationData(client, { id: ORG_A, name: "Diallo & Frères" });

    const files = unzip(result.archive);
    expect(Object.keys(files).sort()).toEqual(
      [...EXPORT_TABLES.map((t) => `${t.file}.csv`), "LISEZMOI.txt"].sort(),
    );
    expect(files["produits.csv"]).toContain("Riz parfumé 5 kg");
    expect(files["clients.csv"]).toContain('"Mamadou, ""le grossiste"""');
    const everything = Object.values(files).join("\n");
    expect(everything).not.toContain("Produit secret de B");
    expect(everything).not.toContain("Client de B");
    expect(everything).not.toContain(ORG_B);
    // Chaque requête porte le filtre d'organisation explicite (en plus de la RLS).
    expect(client.queries.length).toBe(EXPORT_TABLES.length);
    for (const query of client.queries) {
      expect(query.filters).toContainEqual(["eq", "organization_id", ORG_A]);
    }
    expect(result.counts).toMatchObject({ produits: 1, clients: 1, ventes: 1, depenses: 0 });
    expect(files["LISEZMOI.txt"]).toContain("Diallo & Frères");
    expect(files["LISEZMOI.txt"]).toContain("produits.csv : Produits (1 lignes)");
  });

  it("annule tout si la base renvoie une ligne d'une autre organisation", async () => {
    const client = new FakeClient(sampleTables());
    client.ignoreOrgFilter = true;
    await expect(exportOrganizationData(client, { id: ORG_A, name: "A" })).rejects.toThrow(
      /hors organisation/,
    );
  });

  it("lit 100 000 ventes par pages de 1 000 avec un curseur, sans perte ni doublon", async () => {
    const sales: Row[] = [];
    for (let n = 1; n <= 100_000; n += 1) {
      sales.push({ id: id(n), organization_id: ORG_A, sale_number: `V-${n}`, total_amount: n });
    }
    const client = new FakeClient({ sales });
    const pages: number[] = [];
    const rows = await fetchOrganizationRows(client, "sales", ORG_A, (n) => pages.push(n));

    expect(rows).toHaveLength(100_000);
    expect(new Set(rows.map((r) => r.id)).size).toBe(100_000);
    // 100 pages pleines puis une page vide qui confirme la fin.
    expect(client.queries).toHaveLength(100_000 / PAGE_SIZE + 1);
    expect(client.queries[1].filters).toContainEqual(["gt", "id", id(PAGE_SIZE)]);
    expect(pages.at(-1)).toBe(100_000);
  }, 60_000);

  it("ne lit rien si le début de l'export ne peut pas être journalisé", async () => {
    const client = new FakeClient(sampleTables());
    client.auditErrors = ["new row violates row-level security policy"];
    await expect(exportOrganizationData(client, { id: ORG_A, name: "A" })).rejects.toBeInstanceOf(
      DataExportError,
    );
    expect(client.queries).toHaveLength(0);
  });

  it("journalise le début et la fin avec le nombre de lignes", async () => {
    const client = new FakeClient(sampleTables());
    const result = await exportOrganizationData(client, { id: ORG_A, name: "A" });
    expect(client.audit.map((a) => a.action)).toEqual(["data_export_started", "data_export_completed"]);
    expect(client.audit[1].details).toMatchObject({ org_id: ORG_A, counts: { produits: 1, clients: 1 } });
    expect(result.completionLogged).toBe(true);
  });

  it("signale une fin d'export non journalisée sans perdre l'archive", async () => {
    const client = new FakeClient(sampleTables());
    client.auditErrors = [null, "réseau coupé"];
    const result = await exportOrganizationData(client, { id: ORG_A, name: "A" });
    expect(result.completionLogged).toBe(false);
    expect(unzip(result.archive)["produits.csv"]).toContain("Riz parfumé 5 kg");
  });
});

describe("MKP-019 cellules CSV", () => {
  it("neutralise les formules de tableur mais garde les nombres négatifs", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("@SOMME(A1)")).toBe("'@SOMME(A1)");
    expect(csvCell("+224 620 00 00 00")).toBe("'+224 620 00 00 00");
    expect(csvCell("-1500")).toBe("-1500");
    expect(csvCell(-1500)).toBe("-1500");
  });

  it("met entre guillemets les séparateurs et sérialise les objets", () => {
    expect(csvCell("a;b")).toBe('"a;b"');
    expect(csvCell("ligne\nsuivante")).toBe('"ligne\nsuivante"');
    expect(csvCell(null)).toBe("");
    expect(csvCell({ zone: "Kaloum" })).toBe('"{""zone"":""Kaloum""}"');
    expect(csvCell(true)).toBe("true");
  });
});
