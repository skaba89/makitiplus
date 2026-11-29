// Vérifie localement la porte du job Native Snapshot (l.973 + l.1168 + l.1180
// de test-supabase-native-snapshot.mjs) sans stack Supabase :
//  1. readdirSync(supabase/migrations) filtré/trié == prefix + noms de l'inventaire ;
//  2. sha256 du contenu de CHAQUE migration == empreinte enregistrée.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const dir = new URL('../supabase/migrations/', import.meta.url);
const script = readFileSync(new URL('./test-supabase-native-snapshot.mjs', import.meta.url), 'utf8');

const numbered = readdirSync(dir).filter(n => /^\d{14}_.+\.sql$/.test(n)).sort();

// prefix (2 noms, sans hash) extrait des lignes de la déclaration `prefix`
const prefixBlock = script.slice(script.indexOf('const prefix=['), script.indexOf('];', script.indexOf('const prefix=[')));
const prefix = [...prefixBlock.matchAll(/'(\d{14}_[^']+\.sql)'/g)].map(m => m[1]);

// inventaire `next` : toutes les paires (name, sha256) du fichier
const pairs = [...script.matchAll(/'(\d{14}_[^']+\.sql)','([0-9a-f]{64})'/g)].map(m => [m[1], m[2]]);
const expected = [...prefix, ...pairs.map(([name]) => name)];

assertEq(numbered.length, expected.length, `nombre de migrations (disque ${numbered.length} vs inventaire ${expected.length})`);
assertEq(JSON.stringify(numbered), JSON.stringify(expected), 'liste des migrations (ordre et contenu)');

let checked = 0;
for (const [name, hash] of pairs) {
  const content = readFileSync(new URL(name, dir), 'utf8');
  const actual = createHash('sha256').update(content).digest('hex');
  assertEq(actual, hash, `sha256 de ${name}`);
  checked++;
}
console.log(`PORTE OK : ${numbered.length} migrations sur disque == inventaire (prefix ${prefix.length} + ${pairs.length} entrées), ${checked} empreintes sha256 vérifiées.`);

function assertEq(actual, expectedWhat, what) {
  if (actual !== expectedWhat) {
    console.error(`ÉCHEC — ${what}`);
    if (Array.isArray(expectedWhat)) {
      const a = JSON.parse(actual), b = expectedWhat;
      const onlyA = a.filter(x => !b.includes(x)), onlyB = b.filter(x => !a.includes(x));
      if (onlyA.length) console.error('  sur disque mais absent de l\'inventaire:', onlyA);
      if (onlyB.length) console.error('  dans l\'inventaire mais absent du disque:', onlyB);
    } else { console.error(`  attendu: ${String(expectedWhat).slice(0, 80)}\n  réel:    ${String(actual).slice(0, 80)}`); }
    process.exit(1);
  }
}
