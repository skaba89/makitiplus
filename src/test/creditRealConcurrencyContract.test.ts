/**
 * MKP-D regression contracts. The real-concurrency credit probe must stay a
 * genuine unorchestrated race between two authenticated sessions over the
 * migrated RPC, run only on the disposable replay database; these checks pin
 * that contract statically (execution happens in the replay job).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const probe = fs.readFileSync(path.join(process.cwd(), "scripts/test-credit-concurrency-real.mjs"), "utf8");
const replay = fs.readFileSync(path.join(process.cwd(), "scripts/test-postgres-replay.mjs"), "utf8");

describe("MKP-D credit sale real concurrency contract", () => {
  it("submits real unorchestrated races, not another orchestrated BEGIN/COMMIT script", () => {
    expect(probe).toContain("Promise.allSettled");
    expect(probe).toContain("SQL-RACE-1");
    expect(probe).not.toContain("await c1.query('BEGIN')");
  });
  it("runs as two authenticated sessions of the same tenant, with a lock timeout", () => {
    expect(probe).toContain("SET ROLE authenticated");
    expect(probe).toContain("set_config('request.jwt.claim.sub'");
    expect(probe).toContain("SET statement_timeout = '30s'");
  });
  it("asserts the deterministic end state: one sale, one ledger line, exact balance, no oversell", () => {
    expect(probe).toContain("{ stock: 19, balance: 100 }");
    expect(probe).toContain("{ stock: 17, balance: 300 }");
    expect(probe).toContain("{ stock: 0, balance: 400 }");
    expect(probe).toContain("Stock insuffisant");
    expect(probe).toContain("23505");
  });
  it("is wired into the replay chain and knows no remote connection", () => {
    expect(replay).toContain("test-credit-concurrency-real.mjs");
    expect(replay).toContain("await testCreditConcurrencyReal(client, openSession)");
    expect(probe).not.toMatch(/DATABASE_URL|PGHOST|new Client\(/);
  });
});
