---
name: modify-test-workflow
description: Change an existing scheduled test cell (GitHub Actions workflow) in this Cypress QA repo. Lists the repo's test cells, then interviews you to change the schedule (new time, pause or remove the cron) or to add or remove specs. Edits only that cell file and validates it. Use when asked to change a workflow's schedule, move a cron, pause or disable a scheduled run, or add or remove a test from a workflow.
---

# Modify a test workflow (Cypress)

A **cell** is one scheduled test run: `<suite>-<viewport>-<tenant>`, one
workflow file `.github/workflows/<cell>-tests.yml`. This skill changes an
existing cell. To create one, use `add-test-workflow`. To delete one, use
`delete-test-workflow`.

The person running this is often a QA engineer who has never written a GitHub
Actions workflow. Never ask them to type a path, a filename, a glob or a cron
string. Everything is a selectable option or something you derive and show
them.

Scope:

- You edit **one file**: the chosen cell. The only other file you may touch is
  `MIGRATION.md`, to record a spec-list change on a migrated cell, and only if
  the user says yes.
- Never edit `scripts/`, `cypress.config.js`, `tenants.json`, specs, or any
  other workflow. Never rename the cell — renaming breaks the failed-rerun
  listener. A rename is delete + add.
- Never touch ephemeral `failed-<cell>.yml` files. The cleanup workflow
  removes them.
- Keep every existing comment unless the change makes it false; then update
  it. Comments in these files encode failures already paid for.

---

## Step 0 — Preflight

1. `git status --porcelain` should be empty. If not, warn the user that their
   uncommitted changes will be mixed into this edit, and ask whether to go on.
2. Read `.claude/skills/add-test-workflow/SKILL.md`. Steps below reuse its
   schedule procedure (Step 3) and its validation (Step 8). If the file is
   missing, say so and follow the rules written in this skill only.

## Step 1 — Pick the cell

List the test cells. Exclude the repo's support workflows and the template's
demo cells:

```sh
ls .github/workflows/*.yml | xargs -n1 basename | grep -v -x -E \
  'heartbeat\.yml|generate-failed-rerun\.yml|cleanup-failed-workflows\.yml|copilot-setup-steps\.yml|script-tests\.yml|token-expiry-check\.yml|on-demand-tests\.yml|failed-.*\.yml|smoke-bm-tests\.yml|smoke-brk-tests\.yml'
```

Keep only files that run the suite (`grep -l 'npx cypress run'`). Anything
left that is not a cell (a support workflow added later): leave it out and
mention it.

If no cells remain, say so: there is nothing to modify, offer
`add-test-workflow`, and stop.

For each cell show: name, current schedule (UTC plus the local-time comment,
or "paused" / "manual only"), and spec count. Present them with
`AskUserQuestion`. **Paging is mandatory:** at most 4 options per question.
With more than 4 cells, page them as `Cells 1-4`, `Cells 5-8`, … and never
silently show only the first 4.

## Step 2 — Pick the change

Ask what to change (`AskUserQuestion`, single select):

- **Change the schedule time**
- **Pause or remove the schedule** (manual runs only)
- **Add tests**
- **Remove tests**

The first two options depend on the cell's schedule state. Detect it first:

| State | How to recognise it | Schedule options to offer |
| --- | --- | --- |
| **Scheduled** | an active `schedule:` block with `cron:` lines | Change the schedule time · Pause or remove the schedule |
| **Paused** | a commented-out `# schedule:` block with `# - cron:` lines | Turn the schedule back on (3c) · Remove the paused schedule for good |
| **Manual only** | no `schedule:` block at all, active or commented | Add a schedule (3e) |

One change per run. If the user wants a second change, finish and validate
the first, then start again from Step 2.

---

## Step 3 — Schedule changes

### 3a — Change the time

Follow `add-test-workflow` Step 3 exactly: **ask the timezone (never infer it,
not even from the existing comment), then the local time, then convert with
the `node` command there, checking both January and July for DST.** Run the
collision check against every other workflow (`grep -n "cron:"
.github/workflows/*.yml`) — this cell's own current minute does not count as
a collision.

**Change only the time, never the cadence.** `add-test-workflow` always
writes a daily `M H * * *`, but existing cells carry other cadences —
migrated cells copy the TestLedger plan's cron verbatim, e.g. `0 1 * * 1-5`
(weekdays), `0 3 * * 5` (Fridays), `20 * * * *` (hourly). Before asking for
a time, read the current cron and say its cadence back in plain words:

- Fields 3–5 (day of month, month, day of week) are kept exactly. A weekday
  run stays a weekday run.
- Field 1 (minute) and field 2 (hour) take the new UTC time.
- **Every hour** (field 2 is exactly `*`): ask only for the minute past the
  hour; keep field 2. There is no timezone to convert for a minute, so skip
  the timezone question.
- **Compound hours** (field 2 is a list `1,13`, a range `8-17` or a step
  `*/6`): this is not hourly, and keeping field 2 would leave the old hours.
  Say back which UTC hours it fires at today (and their local times), then
  ask for each new local time explicitly and convert each one. Never carry
  the old hour expression over to a new time without asking.
- **Day shift — weekdays:** if the UTC conversion crosses midnight (e.g.
  01:00 SAST is 23:00 UTC the day before) and field 5 is not `*`, the
  weekdays shift by one day too. Say so, and ask whether to shift field 5
  (`1-5` → `0-4`; Sunday `0` wraps to Saturday `6`) so the run stays on the
  same local days. Never shift
  silently.
- **Day shift — calendar days:** if field 3 (day of month) or field 4
  (month) is not `*` and the conversion crosses midnight, **stop**. Moving
  the day of month back by one is wrong across months of different length
  (the 1st becomes the 31st, 30th, 29th or 28th). Tell the user, and offer a
  local time that does not cross midnight in UTC instead.
- If the user wants a different cadence (daily instead of weekdays), that is
  a separate question — ask it explicitly; never change it as a side effect.

Then replace only the cron line, keeping its comment style. A generated cell
uses `# <UTC> UTC (<local> <zone>)`; a migrated cell's comment describes the
cadence in words — rewrite it to the new time in the same style:

```yaml
    - cron: "25 2 * * 1-5"  # 02:25 UTC (04:25 SAST), Monday to Friday
```

Validate the 5-field format with the `node` one-liner from
`add-test-workflow` Step 3d before writing. Show the old and new line side by
side.

If the cell has more than one `cron:` line, list them and ask which one
changes. Never collapse several into one without asking.

### 3b — Pause or remove the schedule

Ask which, and explain the difference:

- **Pause** (recommended): comment out the `schedule:` block and its cron
  lines, and add a comment above it saying why and when it was paused. The
  time is kept, so turning it back on is one uncomment.
- **Remove**: delete the `schedule:` block and its cron lines.

Either way `workflow_dispatch:` must stay, so the cell can still be run by
hand. Never leave `on:` empty — a workflow with no trigger is invalid.

Paused form:

```yaml
on:
  # PAUSED <YYYY-MM-DD>: <reason the user gave>. Runs only when dispatched by
  # hand. To turn the schedule back on, uncomment the two `schedule` lines.
  # schedule:
  #   - cron: "25 2 * * *"  # 02:25 UTC (04:25 SAST)
  workflow_dispatch:
```

### 3c — Turn a paused schedule back on

Ask whether to keep the paused time or pick a new one. Keep: uncomment the
lines and remove the `PAUSED` comment. New time: uncomment, then do 3a.

If the cell targets production (its name, tenant or header comment says
`prod`/`production`), say so before turning it on, and ask whether it has had
one successful manual run first.

### 3e — Add a schedule to a manual-only cell

The cell has no `schedule:` block. Ask the timezone and local time with
`add-test-workflow` Step 3, including its collision check, DST check and
5-field validation. That step only builds a daily cron, so ask the days
here, as a separate question:

- **Every day** → field 5 `*`
- **Weekdays (Monday to Friday)** → field 5 `1-5`
- **Specific days** → a `multiSelect` of the seven days (page it: 4 + 3),
  written as a comma list, e.g. `1,3,5`. Sunday is `0`.

The days are **local** days. Apply the weekday day-shift rule from 3a: if
the UTC time falls on the previous day, shift field 5 back by one (`1-5` →
`0-4`) after saying so. Then insert the block directly under `on:`, above
`workflow_dispatch:`:

```yaml
on:
  schedule:
    - cron: "25 2 * * *"  # 02:25 UTC (04:25 SAST)
  workflow_dispatch:
```

Keep `workflow_dispatch:`. Offer to write the block commented out (paused,
3b form) so the user can dispatch it by hand once first; offer this by
default for a production cell.

### 3d — Heartbeat (nothing to edit)

The heartbeat picks its canary at run time (`scripts/pick-canary.mjs`): the
cell with an active schedule that should have fired most recently.
Pausing, removing or adding a schedule needs no heartbeat edit. After the change,
show what it will watch:

```sh
node scripts/pick-canary.mjs
```

Empty `workflow=` means no cell has an active schedule any more: tell the user
the weekly heartbeat will post "no active schedule" until one is turned on.

---

## Step 4 — Spec changes

### 4a — Read the current spec list

Cypress cells come in two shapes. Detect which one before changing anything:

| Shape | How to recognise it | Where the specs are |
| --- | --- | --- |
| **Generated** (by `add-test-workflow`) | `--spec '<list>'` on one line in the `Run Cypress tests` step | one quoted, comma-separated string; entries are folder globs (`cypress/e2e/<folder>/**/*.cy.js`) or single spec files |
| **Migrated** (from a TestLedger plan) | a `SPEC_LIST: \|` block, then a guard `if [ "$COUNT" -ne <N> ]` | one spec file per line in `SPEC_LIST`; never globs |

**Check for a count guard first.** Run
`grep -nE '"\$COUNT" -ne [0-9]+' "$f"` before matching the table. A cell with
a guard is treated as **Migrated**, and only if its specs are in a
`SPEC_LIST: |` block. A guard with any other spec form (e.g. a direct
`--spec` string plus a guard): stop and show it — editing the list without
the guard makes every run fail.

Anything else: stop, show the run step to the user, and say the cell has a
shape this skill does not know. Do not guess.

Expand the list into real files so the user sees what actually runs:

- A folder glob `cypress/e2e/<folder>/**/*.cy.js` →
  `find cypress/e2e/<folder> -name '*.cy.js' | sort`
- A single file → check it exists. A listed file that does not exist is
  already broken: report it and offer to remove it.

### 4b — Remove tests

Show the expanded files as `multiSelect` options, paged 4 at a time, grouped
by folder. Then rewrite the list:

- **Generated cell, spec from a folder glob:** Cypress has **no reliable
  exclusion** — `--spec` is matched by Cypress with minimatch, not by the
  shell, and negation inside a `--spec` list is unreliable. Do **not** use
  `!(...)` or a `!` pattern. Replace that folder's glob with the kept files
  of that folder, listed one by one. Say this out loud: new specs added to
  that folder later will **not** run in this cell until someone adds them.
  Check every kept file against the path rule in 4c step 4 first: a
  file the glob ran safely may break that rule, and listing it explicitly
  breaks the cell. If any does, stop and tell the user it must be
  renamed before this removal.
- **Generated cell, single file entry:** drop it from the list.
- **Migrated cell:** delete the line from `SPEC_LIST`, then update **every**
  place the count appears: the guard (`-ne <N>`), the guard's error message
  ("Expected <N> spec(s)"), and the header comment ("<N> spec(s)"). A guard
  left at the old number fails every run — on purpose, that is its job.

Keep the `--spec` value a single quoted, comma-separated string with no spaces
after the commas. If the removal empties the list, **stop**: an empty
`--spec` does not fail — Cypress silently runs **every** spec. Offer
`delete-test-workflow` instead.

### 4c — Add tests

1. Present the folders (`ls -d cypress/e2e/*/`), paged, then the specs in the
   chosen folders (`find cypress/e2e/<folder> -name '*.cy.js' | sort`),
   paged. Leave out specs the cell already runs.
2. **Generated cell:** if the user wants a whole folder and it is not
   already covered, add `cypress/e2e/<folder>/**/*.cy.js`. If they pick
   single files, append them. A spec already matched by a folder glob is
   already running: say so and add nothing.
3. **Migrated cell:** append the files to `SPEC_LIST` (never a glob) and
   update the count in the guard, its error message and the header comment.
4. **Path rule — check the whole path, folders included.** Run it on the
   full repo-relative path (`cypress/e2e/<folder>/.../<file>.cy.js`), not
   just the file name:
   - `'` breaks every privileged command (`cy.task`, `cy.readFile`) in the
     spec, and also breaks the single-quoted `--spec` value.
   - `(` `)` make `--spec` treat the path as a pattern and silently drop it.
   - `,` splits the path into two entries, because `--spec` is one
     comma-separated value. Neither half exists, so the spec silently does
     not run.
   Do not list such a path. Tell the user the file or folder must be renamed
   first (the `it()` titles can keep the characters), and stop for that
   spec.

**Production cells — applies to every shape.** If the cell targets
production (its name, tenant, environment or header comment says `prod` or
`production`), warn that the folder may hold specs that create real data
(sign-ups, leads, listings, payments). Ask the user to confirm **each**
added spec is safe to run against production; drop any they do not
confirm. Adding a whole folder to a production cell: list every spec in it
and get the same confirmation — or offer single files instead.

### 4d — Migrated cells: record the change

The cell's spec list came from a TestLedger plan, so `plans.json` and the cell now
disagree. Ask whether to add a dated line to `MIGRATION.md` saying which
specs were added or removed and why. Never edit `plans.json`.

---

## Step 5 — Confirm before writing

Show the full diff of the change (old vs new lines) and a one-line summary:
"`<cell>`: <what changes>". Write only after the user says yes.

## Step 6 — Validate

Run, from the repo root, and show the output:

```sh
f=.github/workflows/<cell>-tests.yml
actionlint "$f"                    # if installed; never install it
node --test scripts/*.test.mjs
```

Then run `add-test-workflow` Step 8's invariant checks against `$f` only.
Skip the viewport-segment check for cells whose name has no viewport segment
(they predate the convention).

For a spec change, also confirm every listed spec file exists:

```sh
# generated cell: split the --spec value on commas; migrated cell: SPEC_LIST lines
for s in <each listed file that is not a glob>; do test -f "$s" || echo "MISSING: $s"; done
```

and for a migrated cell, that the number of `SPEC_LIST` lines equals the
guard's `<N>`.

A green lint does not prove the spec list is right. A cell that fails any
check does not ship: fix it first.

## Step 7 — Final message

Tell the user:

- what changed in which file, with the new schedule in UTC and their local
  time, or the new spec count
- anything left for them: heartbeat (3d), `MIGRATION.md`, specs that
  need a rename
- next step: commit on a branch and open a PR. Then run the cell once by hand
  (Actions → `<cell>-tests` → Run workflow) to confirm it works before the
  next scheduled run.

Do not commit or push unless the user asks.
