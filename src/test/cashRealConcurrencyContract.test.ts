/**
 * MKP-S regression contracts. The cash concurrency probe must stay a genuine
 * unorchestrated race between two authenticated sessions calling
 * create_sale_with_limit directly (the way the POS does for cash/card/mobile),
 * run only on the disposable replay database; these checks pin that contract
 * statically (execution happens in the replay job).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const probe = fs.readFileSync(path.join(process.cwd(), "scripts/test-cash-concurrency-real.mjs"), "utf8");
const replay = fs.readFileSync(path.join(process.cwd(), "scripts/test-postgres-replay.mjs"), "utf8");

describe("MKP-S cash sale real concurrency contract", () => {
  it("submits real unorchestrated races calling create_sale_with_limit directly", () => {
    expect(probe).toContain("Promise.allSettled");
    expect(probe).toContain("SQL-RACE-CASH-1");
    expect(probe).toContain("public.create_sale_with_limit($1,100,100,$2::jsonb)");
    expect(probe).not.toContain("await c1.query('BEGIN')");
  });
  it("runs as two authenticated sessions, with a lock timeout", () => {
    expect(probe).toContain("SET ROLE authenticated");
    expect(probe).toContain("set_config('request.jwt.claim.sub'");
    expect(probe).toContain("SET statement_timeout = '30s'");
  });
  it("asserts the deterministic end state with stated stock arithmetic", () => {
    expect(probe).toContain("{ stock: 19 }");
    expect(probe).toContain("{ stock: 17 }");
    expect(probe).toContain("{ stock: 0 }");
    expect(probe).toContain("Stock insuffisant");
    expect(probe).toContain("23505");
  });
  it("is wired into the replay chain after the credit probe and knows no remote connection", () => {
    expect(replay).toContain("test-cash-concurrency-real.mjs");
    expect(replay).toContain("await testCashConcurrencyReal(client, openSession)");
    const order = replay.indexOf("testCreditConcurrencyReal(client, openSession)");
    expect(replay.indexOf("testCashConcurrencyReal(client, openSession)")).toBeGreaterThan(order);
    expect(probe).not.toMatch(/DATABASE_URL|PGHOST|new Client\(/);
  });
});
