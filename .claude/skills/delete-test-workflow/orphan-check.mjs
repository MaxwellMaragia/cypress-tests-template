// Which spec files would no remaining cell execute, if DOOMED were deleted?
//
// Usage: node orphan-check.mjs <cell> [workflowDir] [specRoot]
import { readdirSync, readFileSync } from 'node:fs';

const DOOMED = process.argv[2];
const WFDIR = process.argv[3] || '.github/workflows';
const SPECROOT = process.argv[4] || 'cypress/e2e';

// Globs the REMAINING cells pass to --spec. Skip the doomed cell, and skip
// every ephemeral failed-* rerun: those are scoped to one past failure and are
// never coverage.
const globs = [];
for (const f of readdirSync(WFDIR).filter((n) => n.endsWith('.yml'))) {
  if (f === `${DOOMED}-tests.yml` || f.startsWith('failed-')) continue;
  const src = readFileSync(`${WFDIR}/${f}`, 'utf-8');
  for (const m of src.matchAll(/--spec\s+'([^']+)'/g)) {
    globs.push(...m[1].split(',').map((g) => g.trim()).filter(Boolean));
  }
}

// Minimal minimatch: `**/` spans any number of directories, `**` spans
// anything, `*` stops at a separator. Enough for the shapes --spec is given
// here. It never has to be clever: a false "orphaned" only prompts a look,
// whereas a false "covered" would hide the very problem being checked.
const GS_SLASH = '@@GLOBSTARSLASH@@';
const GS = '@@GLOBSTAR@@';
const STAR = '@@STAR@@';
function toRe(g) {
  const marked = g
    .replace(/\*\*\//g, GS_SLASH)
    .replace(/\*\*/g, GS)
    .replace(/\*/g, STAR);
  const escaped = marked.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const body = escaped
    .split(GS_SLASH).join('(?:.*/)?')
    .split(GS).join('.*')
    .split(STAR).join('[^/]*');
  return new RegExp(`^${body}$`);
}
const res = globs.map(toRe);

function walk(d) {
  return readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(`${d}/${e.name}`)
      : /\.(cy|spec)\.(js|ts)$/.test(e.name) ? [`${d}/${e.name}`] : []);
}

const specs = walk(SPECROOT);
const orphans = specs.filter((s) => !res.some((r) => r.test(s)));

console.log(`remaining --spec globs: ${globs.length ? globs.join(' | ') : '(none)'}`);
console.log(`specs on disk: ${specs.length}`);
console.log(orphans.length
  ? `ORPHANED — no remaining cell would run these:\n  ${orphans.join('\n  ')}`
  : 'ok: every spec is still covered by a remaining cell');
