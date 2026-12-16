// The delete-test-workflow skill's orphan detector is the only thing standing
// between "delete this cell" and silently retiring specs from CI. A false
// "covered" is the dangerous direction: the specs stay on disk, keep passing
// locally, and never run again, with nothing anywhere reporting it.
//
// It lives under .claude/skills/, so `script-tests.yml` must include that path
// in its triggers for these tests to guard it — see the paths: list there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..');
const DETECTOR = join(REPO, '.claude', 'skills', 'delete-test-workflow', 'orphan-check.mjs');

// Runs the detector exactly as the skill does: from the repo root, with the
// default relative workflow dir and spec root. Passing absolute paths instead
// would compare absolute spec paths against relative --spec globs and report
// everything orphaned, so the relative form is part of the contract.
function run({ cell, workflows = {}, specs = [] }) {
  const dir = mkdtempSync(join(tmpdir(), 'orphan-check-'));
  try {
    const wf = join(dir, '.github', 'workflows');
    mkdirSync(wf, { recursive: true });
    for (const [name, spec] of Object.entries(workflows)) {
      writeFileSync(join(wf, name), [
        `name: ${name.replace(/\.yml$/, '')}`,
        'jobs:',
        '  test:',
        '    steps:',
        '      - name: Run Cypress tests',
        `        run: npx cypress run --browser electron --spec '${spec}' --env tenant=bm`,
        '',
      ].join('\n'));
    }
    for (const s of specs) {
      const p = join(dir, s);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, "it('x', () => {});\n");
    }
    const res = spawnSync('node', [DETECTOR, cell], { cwd: dir, encoding: 'utf-8' });
    assert.equal(res.status, 0, `detector exited ${res.status}: ${res.stderr}`);
    return res.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const COVERED = /ok: every spec is still covered/;
const ORPHANED = /ORPHANED/;
const SPEC = 'cypress/e2e/smoke/page-title.cy.js';

test('a remaining cell covering the folder means no orphans', () => {
  const out = run({
    cell: 'smoke-mobile-bm',
    workflows: {
      'smoke-bm-tests.yml': 'cypress/e2e/smoke/**/*.cy.js',
      'smoke-mobile-bm-tests.yml': 'cypress/e2e/smoke/**/*.cy.js',
    },
    specs: [SPEC],
  });
  assert.match(out, COVERED);
});

// The whole point: the doomed cell's own glob must not count as coverage, or the
// detector would say "still covered" for every deletion.
test('the doomed cell does not count as its own coverage', () => {
  const out = run({
    cell: 'smoke-bm',
    workflows: { 'smoke-bm-tests.yml': 'cypress/e2e/smoke/**/*.cy.js' },
    specs: [SPEC],
  });
  assert.match(out, ORPHANED);
  assert.match(out, /page-title\.cy\.js/);
});

// An ephemeral rerun is scoped to one past failure. Counting it as coverage
// would mean a cell looks covered until cleanup-failed-workflows sweeps the
// rerun 24h later, at which point the coverage silently vanishes.
test('a failed-* rerun does not count as coverage', () => {
  const out = run({
    cell: 'smoke-bm',
    workflows: {
      'smoke-bm-tests.yml': 'cypress/e2e/smoke/**/*.cy.js',
      'failed-smoke-bm.yml': 'cypress/e2e/smoke/**/*.cy.js',
    },
    specs: [SPEC],
  });
  assert.match(out, ORPHANED);
});

test('no remaining cells at all reports every spec orphaned', () => {
  const out = run({ cell: 'smoke-bm', workflows: {}, specs: [SPEC] });
  assert.match(out, ORPHANED);
  assert.match(out, /remaining --spec globs: \(none\)/);
});

// `**/` has to span ZERO directories too. If it only matched one-or-more, the
// commonest glob in the repo would miss every spec sitting directly in the
// folder — reporting a false orphan on the most ordinary layout there is.
test('**/ spans zero directories as well as many', () => {
  const flat = run({
    cell: 'doomed',
    workflows: { 'keeper-tests.yml': 'cypress/e2e/smoke/**/*.cy.js' },
    specs: ['cypress/e2e/smoke/page-title.cy.js'],
  });
  assert.match(flat, COVERED);

  const nested = run({
    cell: 'doomed',
    workflows: { 'keeper-tests.yml': 'cypress/e2e/smoke/**/*.cy.js' },
    specs: ['cypress/e2e/smoke/deep/nested/page-title.cy.js'],
  });
  assert.match(nested, COVERED);
});

test('a comma-separated --spec list is split, and any member can cover', () => {
  const out = run({
    cell: 'doomed',
    workflows: {
      'keeper-tests.yml': 'cypress/e2e/seo/**/*.cy.js,cypress/e2e/smoke/**/*.cy.js',
    },
    specs: [SPEC],
  });
  assert.match(out, COVERED);
});

test('an exact-file glob covers exactly that file and not a sibling', () => {
  const hit = run({
    cell: 'doomed',
    workflows: { 'keeper-tests.yml': 'cypress/e2e/smoke/page-title.cy.js' },
    specs: [SPEC],
  });
  assert.match(hit, COVERED);

  const miss = run({
    cell: 'doomed',
    workflows: { 'keeper-tests.yml': 'cypress/e2e/smoke/page-title.cy.js' },
    specs: [SPEC, 'cypress/e2e/smoke/other.cy.js'],
  });
  assert.match(miss, ORPHANED);
  assert.match(miss, /other\.cy\.js/);
  assert.ok(!/page-title\.cy\.js/.test(miss.split('ORPHANED')[1]),
    'the covered sibling must not be listed as orphaned');
});

// `*` must stop at a separator, or a folder-scoped cell would appear to cover
// specs in sibling folders it never runs.
test('a glob for one folder does not cover another', () => {
  const out = run({
    cell: 'doomed',
    workflows: { 'keeper-tests.yml': 'cypress/e2e/seo/**/*.cy.js' },
    specs: [SPEC],
  });
  assert.match(out, ORPHANED);
});
