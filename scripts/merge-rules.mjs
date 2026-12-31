// Firestore rules in gopinath-apps are shared by several apps. This fetches the LIVE rules, swaps in only the
// THAAYAM CORE and THAAYAM CLUBS blocks from ./firestore.rules (inserting them if they are not live yet), and
// writes firebase/firestore.merged.rules (+ firebase/firestore.live-backup.rules). It never deploys.
//   node scripts/merge-rules.mjs                 # live rules via the Firebase CLI's MCP server (CLI project = gopinath-apps)
//   node scripts/merge-rules.mjs --live file     # or from a saved copy of the live rules
// Deploy afterwards with `npm run rules:deploy`, which runs this first.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const BLOCKS = ['THAAYAM CORE', 'THAAYAM CLUBS'];
const begin = (n) => `    // ── ${n} (begin)`;
const end = (n) => `    // ── ${n} (end)`;
const local = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');

function block(src, n) {
  const a = src.indexOf(begin(n));
  const b = src.indexOf(end(n));
  if (a < 0 || b < 0 || b < a) return null;
  // the begin marker line may carry a description after the name; keep whole lines
  return { a, b: b + end(n).length, text: src.slice(a, b + end(n).length) };
}

let live;
const i = process.argv.indexOf('--live');
if (i > 0) live = readFileSync(process.argv[i + 1], 'utf8');
else {
  const { withFirebaseMcp } = await import('./firebase-mcp.mjs');
  live = await withFirebaseMcp((call) => call('firebase_get_security_rules', { type: 'firestore' }));
}
if (!live.includes('service cloud.firestore')) throw new Error('Could not read live rules:\n' + live.slice(0, 500));
if (!/match \/databases\/\{database\}\/documents/.test(live)) throw new Error('Live rules do not use {database}; the blocks expect it');

let merged = live;
for (const n of BLOCKS) {
  const mine = block(local, n);
  if (!mine) throw new Error(`${n} block missing in firestore.rules`);
  const there = block(merged, n);
  if (there) merged = merged.slice(0, there.a) + mine.text + merged.slice(there.b);
  else {
    // insert before a shared catch-all if there is one, else at the end of the documents match
    let anchor = merged.indexOf('    match /{document=**}');
    if (anchor < 0) {
      const close = merged.lastIndexOf('}', merged.lastIndexOf('}') - 1);
      anchor = merged.lastIndexOf('\n', close) + 1;
    }
    merged = merged.slice(0, anchor) + mine.text + '\n\n' + merged.slice(anchor);
  }
}

// our functions are prefixed dh*/dc*; refuse if another app defines the same names outside our blocks
let outside = merged;
for (const n of BLOCKS) { const b = block(outside, n); outside = outside.slice(0, b.a) + outside.slice(b.b); }
const clash = [...outside.matchAll(/function\s+(d[hc][A-Z]\w*)\s*\(/g)].map((m) => m[1]);
if (clash.length) throw new Error('Function name clash with another app: ' + clash.join(', '));
// everything outside our blocks must be byte-for-byte what is live
let liveOutside = live;
for (const n of BLOCKS) { const b = block(liveOutside, n); if (b) liveOutside = liveOutside.slice(0, b.a) + liveOutside.slice(b.b); }
if (outside.replace(/\s+/g, '') !== liveOutside.replace(/\s+/g, '')) throw new Error('Merge changed text outside the THAAYAM blocks');

mkdirSync(new URL('../firebase/', import.meta.url), { recursive: true });
writeFileSync(new URL('../firebase/firestore.merged.rules', import.meta.url), merged);
writeFileSync(new URL('../firebase/firestore.live-backup.rules', import.meta.url), live);
console.log('Wrote firebase/firestore.merged.rules (live backup: firebase/firestore.live-backup.rules)');
process.exit(0); // the Firebase MCP child can keep Node alive
