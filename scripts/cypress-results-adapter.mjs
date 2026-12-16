#!/usr/bin/env node
// Translates mochawesome output into the Playwright JSON reporter shape.
//
// WHY THIS EXISTS
// scripts/post-cell-summary.mjs and scripts/generate-failed-rerun.mjs are
// inherited byte-for-byte from the Playwright platform, and both hard-parse
// the Playwright JSON reporter: data.stats.{expected,unexpected,skipped,flaky}
// plus data.suites[].specs[].tests[].results[].status. Cypress cannot produce
// that. Rather than fork both consumers into a second dialect that has to be
// fixed twice forever, this adapter emits the shape they already understand.
//
// It writes ONLY the fields those two scripts actually read — this is not a
// general-purpose converter, and deliberately so.
//
// Inputs (env):
//   MOCHAWESOME_DIR   default "results/mochawesome" — where the reporter wrote
//   RESULTS_PATH      default "results.json"        — where to write the result
//
// Exits 0 and writes nothing when there is no mochawesome output: the
// consumers already treat a missing results.json as a degenerate case and post
// a ":grey_question:" Slack message rather than double-failing the job.

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MOCHAWESOME_DIR = process.env.MOCHAWESOME_DIR || 'results/mochawesome';
const RESULTS_PATH = process.env.RESULTS_PATH || 'results.json';

if (!existsSync(MOCHAWESOME_DIR)) {
  console.log(`${MOCHAWESOME_DIR} not found — Cypress did not reach the reporter. Nothing to adapt.`);
  process.exit(0);
}

const files = readdirSync(MOCHAWESOME_DIR).filter((f) => f.endsWith('.json'));
if (files.length === 0) {
  console.log(`No mochawesome JSON in ${MOCHAWESOME_DIR}. Nothing to adapt.`);
  process.exit(0);
}

// Cypress invokes the reporter once per spec, so there is one JSON per spec.
// Reading them all here is the whole of the "merge" — no mochawesome-merge
// dependency needed, since we immediately reshape rather than re-emit.
const reports = [];
for (const f of files) {
  const p = join(MOCHAWESOME_DIR, f);
  try {
    reports.push(JSON.parse(readFileSync(p, 'utf-8')));
  } catch (err) {
    // One malformed spec report must not lose the other 59.
    console.log(`::warning::Skipping unparseable ${p}: ${err.message}`);
  }
}

// Only the top-level result object carries a reliable spec path; nested suites
// often have empty file fields. Thread it down through the recursion.
function* walkSuites(node, specFile) {
  if (Array.isArray(node.tests) && node.tests.length > 0) {
    yield { specFile, title: node.title || '', tests: node.tests };
  }
  for (const child of node.suites ?? []) {
    yield* walkSuites(child, specFile);
  }
}

// Mochawesome marks a test pending/passed/failed via `state` plus the boolean
// pass/fail/pending flags. Prefer `state`, fall back to the flags.
function classify(test) {
  const state = test.state;
  if (state === 'passed') return 'passed';
  if (state === 'failed') return 'failed';
  if (state === 'pending' || test.pending || test.skipped) return 'skipped';
  if (test.pass) return 'passed';
  if (test.fail) return 'failed';
  return 'skipped';
}

// Retry fidelity: Playwright reports flakiness natively via stats.flaky. In
// mochawesome the attempt history is not part of the documented schema, so we
// probe for it and degrade honestly if absent — see the warning below. Where
// attempts ARE present we emit one results[] entry per attempt, which makes
// post-cell-summary.mjs's own classifier derive "flaky" with no change to it:
// a failed-then-passed test becomes [{failed},{passed}].
function attemptStatuses(test) {
  const final = classify(test);

  const attempts = Array.isArray(test.attempts) ? test.attempts : null;
  if (attempts && attempts.length > 1) {
    const statuses = attempts.map((a) => {
      const s = a.state ?? (a.fail ? 'failed' : a.pending ? 'pending' : 'passed');
      return s === 'pending' ? 'skipped' : s;
    });
    // Guarantee the last entry matches the authoritative final state.
    statuses[statuses.length - 1] = final;
    return statuses;
  }

  // currentRetry > 0 means this test needed at least one retry to reach its
  // final state. We know it retried but not the per-attempt outcomes, so
  // synthesise the minimum consistent history.
  const retries = Number(test.currentRetry ?? 0);
  if (retries > 0 && final === 'passed') {
    return [...Array(retries).fill('failed'), 'passed'];
  }

  return [final];
}

let sawAttemptData = false;
const specs = [];
let expected = 0;
let unexpected = 0;
let skipped = 0;
let flakyCount = 0;

for (const report of reports) {
  for (const result of report.results ?? []) {
    const specFile = result.fullFile || result.file || '';
    if (!specFile) {
      console.log('::warning::A mochawesome result had no fullFile/file — its tests cannot be rerun by path.');
    }

    for (const group of walkSuites(result, specFile)) {
      for (const test of group.tests) {
        if (test.isHook) continue;

        const statuses = attemptStatuses(test);
        if (statuses.length > 1) sawAttemptData = true;

        const final = statuses[statuses.length - 1];
        const everFailed = statuses.some((s) => s === 'failed');

        if (final === 'failed') unexpected += 1;
        else if (final === 'skipped') skipped += 1;
        else if (everFailed) flakyCount += 1;
        else expected += 1;

        // In the Playwright shape a "spec" IS a single test() block, and
        // spec.title is that test's title — post-cell-summary.mjs prints
        // `spec.file — spec.title` in its failure list. So emit one spec per
        // test, NOT one per file, or the Slack failure list names the
        // enclosing describe() instead of the test that actually failed.
        //
        // Cypress has no line data. Emitting line 0 makes
        // generate-failed-rerun.mjs fall through to file-level filters, which
        // is exactly the intended behaviour for `cypress run --spec`.
        const title = [group.title, test.title].filter(Boolean).join(' › ');
        specs.push({
          file: specFile,
          title,
          line: 0,
          tests: [
            {
              title,
              location: { file: specFile, line: 0 },
              results: statuses.map((status) => ({ status })),
            },
          ],
        });
      }
    }
  }
}

if (!sawAttemptData && flakyCount === 0) {
  console.log(
    '::warning::No retry-attempt data found in mochawesome output — flaky tests ' +
      'will be reported as plain passes/failures. Pass and fail counts are unaffected.',
  );
}

const out = {
  stats: { expected, unexpected, skipped, flaky: flakyCount },
  // One synthetic top-level suite holding every spec: the consumers walk
  // suites[].specs[] (and recurse into nested suites[]), so depth is irrelevant
  // to them — only the spec/test/results nesting matters.
  suites: [{ title: '', specs, suites: [] }],
};

writeFileSync(RESULTS_PATH, JSON.stringify(out, null, 2));

const total = expected + unexpected + skipped + flakyCount;
console.log(
  `Wrote ${RESULTS_PATH} from ${files.length} spec report(s): ` +
    `${total} test(s) — ${expected} passed, ${unexpected} failed, ${flakyCount} flaky, ${skipped} skipped.`,
);
