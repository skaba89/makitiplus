/**
 * Documentation reality contract.
 *
 * The documentation grew across thirteen mission cycles and now forms a
 * web: the checklist cites guards, guides cite guides, the audit cites
 * scripts. A renamed or deleted file would silently leave dangling
 * references behind — this contract catches them at CI time instead of at
 * pilot time. It walks every markdown file under docs/ and asserts:
 *   (1) every relative markdown link to a .md file resolves to an existing
 *       file (measured on the main today: zero broken links);
 *   (2) every back-quoted reference of the form `<root-dir>/.../*.md`
 *       (docs/, scripts/, e2e/, src/) resolves to an existing file, except
 *       the explicitly pinned naming templates below (intentional
 *       placeholders that document a naming convention, not files).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Intentional placeholders: these document the incident-report naming
// convention (a template, not a file). Adding one here requires a comment
// in the README that cites it.
const PINNED_TEMPLATES = [
  "docs/production/incidents/YYYY-MM-DD-incident.md",
  "docs/production/incidents/YYYY-MM-DD-PXX.md",
];

// Deliberately-not-created references: the historical readiness audit cites
// these files AND states explicitly that they were never created (the
// real-proof principle forbids inventing them). The contract verifies both
// halves: the reference stays quoted AND the citing file keeps its explicit
// "n'a pas été créé" statement — if the file is later actually created, the
// contract stops excusing it and the normal existence check applies.
const KNOWN_NOT_CREATED = [
  "docs/production/AI_ASSISTANT_REAL_ACCOUNT_VALIDATION.md",
  "docs/production/SECOND_PILOT_STORE_REPORT.md",
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name.endsWith(".md")) out.push(p);
  }
  return out;
}

describe("documentation reality contract", () => {
  it("every relative markdown link in docs resolves to an existing file", () => {
    const broken: string[] = [];
    for (const file of walk(path.join(process.cwd(), "docs"))) {
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
        const target = m[1];
        if (target.startsWith("http://") || target.startsWith("https://") || target.startsWith("mailto:")) continue;
        if (!target.endsWith(".md")) continue;
        const resolved = path.resolve(path.dirname(file), target);
        if (!fs.existsSync(resolved)) broken.push(`${path.relative(process.cwd(), file)} → ${target}`);
      }
    }
    expect(broken, JSON.stringify(broken)).toEqual([]);
  });

  it("every back-quoted root-relative .md reference exists (templates and documented absences pinned)", () => {
    const broken: string[] = [];
    const quoted = /`((?:docs|scripts|e2e|src)\/[A-Za-z0-9_/.-]+\.md)`/g;
    for (const file of walk(path.join(process.cwd(), "docs"))) {
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(quoted)) {
        if (PINNED_TEMPLATES.includes(m[1]) || KNOWN_NOT_CREATED.includes(m[1])) continue;
        if (!fs.existsSync(path.join(process.cwd(), m[1]))) broken.push(m[1]);
      }
    }
    expect(broken, JSON.stringify(broken)).toEqual([]);
  });

  it("keeps every documented absence honest (the citing file must keep its explicit not-created statement)", () => {
    for (const ref of KNOWN_NOT_CREATED) {
      expect(fs.existsSync(path.join(process.cwd(), ref)), `${ref} is excused only while it does not exist`).toBe(false);
      const citing = walk(path.join(process.cwd(), "docs")).filter((f) => fs.readFileSync(f, "utf8").includes(ref));
      expect(citing.length, `a documented absence must still be cited somewhere (${ref})`).toBeGreaterThan(0);
      const honest = citing.some((f) => fs.readFileSync(f, "utf8").includes("n'a **pas** été créé"));
      expect(honest, `the citing file must keep the explicit not-created statement for ${ref}`).toBe(true);
    }
  });

  it("keeps the pinned lists minimal and documented", () => {
    expect(PINNED_TEMPLATES.length).toBeLessThanOrEqual(3);
    expect(KNOWN_NOT_CREATED.length).toBeLessThanOrEqual(4);
    for (const t of PINNED_TEMPLATES) expect(t).toContain("YYYY-MM-DD");
    expect(fs.readFileSync(path.join(process.cwd(), "docs/audit/CURRENT_STATE.md"), "utf8")).toContain("docs/production/MIGRATION_SAFETY_MKP025.md");
  });
});
