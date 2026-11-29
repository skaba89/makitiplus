#!/usr/bin/env node
/**
 * MKP-006 — prove that the freshly built dist/index.html carries the exact
 * commit it was produced from, as <meta name="x-app-commit" content="...">.
 *
 * The tag is injected by the "inject-deployment-sha" vite plugin
 * (vite.config.ts). With it, production alignment becomes externally provable:
 *   curl -s https://<render-url>/ | grep -o 'x-app-commit[^>]*'
 * compared against `git rev-parse main` — see
 * docs/production/MKP006_DEPLOYMENT_ALIGNMENT.md for the full runbook.
 *
 * Run in CI right after `vite build` (GITHUB_SHA is set by GitHub Actions) or
 * locally on any build made from a git checkout.
 */
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

function resolveExpectedSha() {
  // Same priority as vite.config.ts resolveDeploymentSha() — the two must
  // agree, otherwise the gate is meaningless.
  if (process.env.RENDER_GIT_COMMIT) return process.env.RENDER_GIT_COMMIT;
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execSync("git rev-parse HEAD", { stdio: ["pipe", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
}

const expected = resolveExpectedSha();

if (!/^[0-9a-f]{40}$/i.test(expected)) {
  console.error(
    "[MKP-006] ÉCHEC : aucun SHA de build traçable (RENDER_GIT_COMMIT / GITHUB_SHA / git HEAD absents).\n" +
      "Un build sans SHA ne peut pas être prouvé aligné avec main — refusé."
  );
  process.exit(1);
}

let distIndex;
try {
  distIndex = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.html"), "utf8");
} catch {
  console.error("[MKP-006] ÉCHEC : dist/index.html introuvable — lancez d'abord `vite build`.");
  process.exit(1);
}

const match = distIndex.match(/<meta\s+name="x-app-commit"\s+content="([^"]+)"\s*\/?>/i);
if (!match) {
  console.error(
    "[MKP-006] ÉCHEC : le build ne porte pas la balise <meta name=\"x-app-commit\">.\n" +
      "Le plugin inject-deployment-sha (vite.config.ts) n'a pas tourné — vérifier la configuration vite."
  );
  process.exit(1);
}

if (match[1] !== expected) {
  console.error(
    `[MKP-006] ÉCHEC : incohérence de SHA — le build déclare ${match[1]}, attendu ${expected}.`
  );
  process.exit(1);
}

console.log(`[MKP-006] OK — le build porte le SHA de déploiement ${expected}`);
