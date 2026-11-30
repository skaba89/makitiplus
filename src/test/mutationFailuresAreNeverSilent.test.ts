/**
 * A failed write must never look like a success.
 *
 * Commits 0d26220 / 1d637ea replaced `throw error` by `return []` everywhere,
 * including inside write paths. React Query then runs onSuccess: the user read
 * "Produit créé" while nothing had been stored. This contract rejects any
 * Supabase write whose error is swallowed by an early return.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SWALLOW = /if \(!?\s*(\w*[eE]rror)\)\s*(?:\{\s*)?return\s*(?:\[\]|null|undefined|false|true)?[^;\n]*;/;
const WRITE = /\.(?:insert|update|upsert|delete)\(/;
// RPCs called from the UI that change data.
const WRITE_RPC =
  /\.rpc\(\s*["'](?:create_|delete_|admin_update_|adjust_|process_|receive_|open_|close_|approve_|reject_|super_admin_create_|set_current_)/;

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "test" ? [] : walk(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/** Inspect the statement(s) between `const { … error } = await` and its error check. */
export function swallowedWrites(source: string): number[] {
  const lines = source.split(/\r?\n/);
  const hits: number[] = [];
  lines.forEach((line, i) => {
    const m = line.match(/^\s*if \((\w*[eE]rror)\) return (?:\[\]|null|undefined)/);
    if (!m || !SWALLOW.test(line)) return;
    let start = i - 1;
    while (start >= 0 && i - start < 40 && !/\{[^}]*\berror\b[^}]*\}\s*=\s*await/.test(lines[start])) start--;
    const statement = lines.slice(Math.max(start, 0), i).join("\n");
    if (WRITE.test(statement) || WRITE_RPC.test(statement)) hits.push(i + 1);
  });
  return hits;
}

describe("write failures are never reported as success", () => {
  it("no page, hook or component swallows the error of a Supabase write", () => {
    const root = path.join(process.cwd(), "src");
    const offenders = walk(root).flatMap((file) =>
      swallowedWrites(fs.readFileSync(file, "utf8")).map((l) => `${path.relative(root, file)}:${l}`));
    expect(offenders).toEqual([]);
  });

  it("the detector catches the original defect (table write and RPC)", () => {
    expect(swallowedWrites(
      'const { error } = await supabase.from("suppliers").insert(x);\nif (error) return [];')).toEqual([2]);
    expect(swallowedWrites(
      'const { error } = await supabase\n  .rpc("delete_organization", { a });\n  if (error) return [];')).toEqual([3]);
  });

  it("the detector leaves read fallbacks and correct writes alone", () => {
    expect(swallowedWrites(
      'const { data, error } = await supabase.from("a").select("*");\nif (error) return [];')).toEqual([]);
    expect(swallowedWrites(
      'const { error } = await supabase.from("a").insert(x);\nif (error) throw error;')).toEqual([]);
  });
});
