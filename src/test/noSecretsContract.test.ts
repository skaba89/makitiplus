/**
 * Zero-secrets contract.
 *
 * No credential may ever live in the repository: a leaked key is an
 * incident the release gate cannot catch after the fact, so this contract
 * scans the working tree (scripts, e2e, src, supabase functions) for the
 * credential shapes this project actually uses — Stripe live keys, GitHub
 * tokens, Supabase/PostgreSQL connection strings carrying a password,
 * two-segment JWTs, and hard-coded passwords — and fails CI with the exact
 * file and line when one appears.
 *
 * Known placeholders stay legal (and are pinned as placeholders): the
 * deployment guides quote `sk_live_VOTRE_CLE_SECRETE`, `postgresql://
 * postgres:[PASSWORD]@...` — French placeholders whose underscore-free
 * prefix never matches the real-key shapes below. The disposable harness
 * fixture (`password: 'postgres'` against 127.0.0.1) is pinned as the one
 * legitimate hard-coded password: a throwaway local container, a public
 * fixture by design.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOTS = ["scripts", "e2e", "src", "supabase/functions"];
const EXTS = new Set([".ts", ".tsx", ".js", ".mjs", ".sh", ".sql", ".json"]);

type Hit = { file: string; line: number; text: string };

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (EXTS.has(path.extname(entry.name))) out.push(p);
  }
  return out;
}

// Read every scanned file once: rescanning the tree per test took > 5 s under
// a loaded full run and timed out (seen on Windows).
let corpus: { rel: string; lines: string[] }[] | null = null;
function loadCorpus() {
  if (corpus) return corpus;
  corpus = [];
  for (const root of ROOTS) {
    const abs = path.join(process.cwd(), root);
    if (!fs.existsSync(abs)) continue;
    for (const file of walk(abs)) {
      // POSIX separators so the allow-lists match on Windows too.
      const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
      corpus.push({ rel, lines: fs.readFileSync(file, "utf8").split("\n") });
    }
  }
  return corpus;
}

function scan(pattern: RegExp, allowed: (line: string, file: string) => boolean): Hit[] {
  const hits: Hit[] = [];
  for (const { rel, lines } of loadCorpus()) {
    lines.forEach((line, i) => {
      if (pattern.test(line) && !allowed(line, rel))
        hits.push({ file: rel, line: i + 1, text: line.trim().slice(0, 90) });
    });
  }
  return hits;
}

const isPlaceholder = (line: string) =>
  /\[PASSWORD\]|VOTRE|Votre projet|votre_|<VOTRE|\{\{|example|EXAMPLE|xxxxx/i.test(line);
const isLocalHarness = (line: string) => /127\.0\.0\.1/.test(line);

describe("zero-secrets contract", () => {
  it("no Stripe live key anywhere (the guide keeps its French placeholder)", () => {
    const hits = scan(/sk_live_[A-Za-z0-9]{16,}/, isPlaceholder);
    expect(hits, JSON.stringify(hits)).toEqual([]);
    // The placeholder itself must remain a placeholder, not a real key.
    const guide = fs.readFileSync(path.join(process.cwd(), "scripts/STRIPE_DEPLOYMENT_GUIDE.sh"), "utf8");
    expect(guide).toContain("STRIPE_SECRET_KEY=sk_live_VOTRE_CLE_SECRETE");
  });

  it("no GitHub token shape anywhere", () => {
    const hits = scan(/ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,}/, isPlaceholder);
    expect(hits, JSON.stringify(hits)).toEqual([]);
  });

  it("no two-segment JWT anywhere (fixtures quote no real token)", () => {
    const hits = scan(/eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}/, isPlaceholder);
    expect(hits, JSON.stringify(hits)).toEqual([]);
  });

  it("no PostgreSQL connection string carrying a real password", () => {
    const hits = scan(/postgres(ql)?:\/\/[^\s'"]+:[^\s'"@]+@/, isPlaceholder);
    expect(hits, JSON.stringify(hits)).toEqual([]);
  });

  it("no hard-coded password — except the pinned fixtures", () => {
    // Unit-test fixtures (src/test/*) carry fake passwords by design — no
    // real secret lives there, and the other shapes (keys, JWTs, URLs)
    // still scan those files. The replay harness fixture is pinned too.
    const hits = scan(/password\s*[:=]\s*['"][^'"]{6,}['"]/i, (line, file) =>
      isPlaceholder(line) || isLocalHarness(line) || file.startsWith("src/test/"));
    const replayHits = hits.filter((h) => h.file === "scripts/test-postgres-replay.mjs");
    expect(hits.filter((h) => !h.file.startsWith("scripts/test-postgres-replay.mjs")), JSON.stringify(hits)).toEqual([]);
    expect(replayHits.length).toBeLessThanOrEqual(2);
    for (const h of replayHits) expect(h.text).toContain("'postgres'");
  });
});
