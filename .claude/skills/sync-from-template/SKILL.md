---
name: sync-from-template
description: Pull the latest changes from the cypress-tests-template template into this Cypress QA repo. Works out which template version the repo was created from, computes a three-way diff per file, applies the clean parts, walks you through conflicts, and leaves everything uncommitted for review. Use when asked to sync with the template, update from the template, get the latest template changes, or pull in a template fix.
---

# Sync this repo from the Cypress template

This repo was created from `MaxwellMaragia/cypress-tests-template` with "Use this
template" (`gh repo create --template`). That gives the repo a single
`Initial commit` with **no shared git history** with the template, so
`git merge` and `git cherry-pick` do not work. This skill does a three-way
merge per file instead:

- **base** = the template commit this repo was created from (or last synced to)
- **theirs** = the template's current `main`
- **ours** = this repo's `HEAD`

The person running this is often a QA engineer. Never ask them to write a
git command, YAML or a glob. Show them what changed and ask yes/no questions.

Hard rules:

- Work on a new branch. Never commit to `main`, never push, never open a PR
  unless the user says so after reviewing.
- Never touch specs (`cypress/e2e/**`), fixtures (`cypress/fixtures/**`),
  this repo's own support files (`cypress/support/commands.js`,
  `cypress/support/testledger_commands.js`, `cypress/support/setup-node-events.js`),
  `plans.json`, `MIGRATION.md`, `config/environments.json`, or any workflow
  file the template does not have, except generated cells updated with the
  user's explicit approval in Step 4.
- Never resolve a conflict silently. Every conflict is shown to the user.
- Never re-add a file the repo deliberately deleted (e.g. demo cells).
- Do not add project dependencies or install system tools. Use only `git`, `gh`, `node`, `npm`, and already-installed standard shell utilities.

---

## Step 0 — Preflight

1. `git status --porcelain` must be empty. If not, stop: ask the user to
   commit or stash first.
2. Confirm this is a Cypress repo: `cypress.config.js` exists at the root.
   If it does not, stop — this skill only syncs from the Cypress template.
3. Confirm the origin with
   `gh api repos/<owner>/<this-repo> --jq .template_repository.full_name`.
   Expect `MaxwellMaragia/cypress-tests-template`. If it is null, the repo was not
   made from the template (e.g. cloned and pushed): say so, and continue only
   if the user confirms.
4. Fetch the template into a private ref (no remote is added):

   ```sh
   git fetch --no-tags https://github.com/MaxwellMaragia/cypress-tests-template.git main
   git update-ref refs/template/main FETCH_HEAD
   ```

   If the fetch fails on auth, ask the user to run `! gh auth setup-git` and
   retry. Do not guess the template contents.
5. Create the work branch: `git switch -c chore/template-sync-<YYYY-MM-DD>`.

## Step 1 — Find the base

1. If `.template-sync.json` exists, read `base` from it. Verify it with
   `git cat-file -e <base>^{commit}` after the fetch. Skip to item 4.
2. Otherwise this is the first sync. Find the template commit whose tree is
   identical to this repo's root commit:

   ```sh
   ROOT_TREE=$(git rev-parse "$(git rev-list --max-parents=0 HEAD | tail -1)^{tree}")
   git log refs/template/main --format='%H %T' | awk -v t="$ROOT_TREE" '$2==t{print $1; exit}'
   ```

   GitHub's template copy keeps the tree byte-for-byte, so this normally
   finds an exact match.
3. No exact match: pick the template commit with the fewest differing paths
   against the root commit (`git diff --name-only <candidate> <root> | wc -l`)
   and tell the user it is approximate. A wrong base turns real merges into
   false conflicts, so expect more of them.
4. If `base` equals `refs/template/main`, report "already up to date" and stop
   (delete the empty branch).

Show the user: base commit + date, template head + date, and
`git log --oneline <base>..refs/template/main` (the template changes they are
about to receive).

If the template has a `CHANGELOG.md`, show the entries this repo has not
received yet, and list every **Action** line in them: those are the steps a
sync alone does not do. Repeat them in the Step 6 summary.

Do not diff the changelog against base: on a first sync the file is newer than
the base, so a diff returns the whole history, including changes the repo
already has. Filter by PR number instead. Every entry cites the template PRs
it came from, e.g. `(#30, #31)`. A PR is already in this repo when its merge
is in the base's history:

```sh
git log <base> --format=%s | grep -E '^Merge pull request #30 |\(#30\)$'
```

Show an entry when at least one PR it cites is not found. An entry that cites
no PR is shown only if `CHANGELOG.md` did not exist at base. `CHANGELOG.md`
itself is template-owned: take the template's version.

## Step 2 — Classify every template path

For each path in `git diff -M --name-status <base> refs/template/main`,
compare three blobs: base, theirs, ours
(`git rev-parse -q --verify <rev>:<path>`). Build one table and show it:

| Case | Condition | Action |
| --- | --- | --- |
| Template-only change | ours == base | Take theirs: `git checkout refs/template/main -- <path>` |
| New template file | not in base, not in ours | Add it: `git checkout refs/template/main -- <path>` |
| New file, already present | not in base, in ours | Treat as both-changed with an empty base (Step 3) |
| Deleted here | in base, not in ours | Skip. Report it. Do not re-add |
| Deleted in template | in base, not in theirs | If ours == base: `git rm <path>`. If edited here: ask |
| Both changed | ours != base, theirs != base | Three-way merge (Step 3) |
| Renamed in template | `R` status | Apply the rename, then treat content as above. Ask if ours was edited |

Never apply the template's own demo content to this repo. Skip:

- `cypress/e2e/**` (the demo spec is `cypress/e2e/smoke/page-title.cy.js`)
- `cypress/fixtures/**`
- the demo cells `smoke-bm-tests.yml`, `smoke-brk-tests.yml` and
  `failed-smoke-brk.yml`, when this repo does not have them
- `tenants.json` (this repo's tenants always win)

## Step 3 — Three-way merge for both-changed files

For each both-changed text file:

```sh
git show <base>:<path>              > "$TMP/base"     # empty file if new
git show refs/template/main:<path>  > "$TMP/theirs"
git merge-file -p --diff3 -L ours -L base -L template <path> "$TMP/base" "$TMP/theirs" > "$TMP/merged"
```

Check the exit code before touching `<path>`:

- `0`: clean. Copy `merged` over `<path>`.
- `1` to `127`: that many conflicts. Copy `merged` over `<path>`, then resolve
  each hunk with the user.
- `128` or higher (a fatal error shows as `255` in the shell): stop. Do not
  copy `merged`; it may be empty or invalid. Report the error for that file. Use `$TMP` from
`mktemp -d`, never a path inside the repo.

Resolving conflicts — known patterns in Cypress repos made from this
template:

- **Consumer values inside template logic.** These files mix both:
  - `.github/workflows/generate-failed-rerun.yml` — `workflows:` list
  - `.github/workflows/on-demand-tests.yml` — `environment` choices, inputs
  - `scripts/workflow-invariants.test.mjs`
  - `.claude/CLAUDE.md`, `README.md`, `.gitignore`

  Rule: keep **this repo's values** (cell names, tenant slugs, environments),
  take **the template's logic** (steps, permissions, script code, new
  inputs). When a hunk mixes both, rewrite it so both survive and show the
  result.
- **`cypress.config.js`.** The template owns the base (viewport contract,
  reporters, retries). This repo wires in its own `setupNodeEvents` tasks
  (e.g. `cy.task('isMobile')`) and often an `after:spec` hook that deletes
  videos of passing specs. Keep every hook and task this repo added. Cypress
  keeps **one handler per event**: if the template now registers an event
  this repo also registers (e.g. `after:spec`), chain both into one handler —
  never let one replace the other.
- **`cypress/support/e2e.js`.** The template's copy registers nothing; this
  repo's copy imports its project commands. Keep every import this repo has;
  add only new template lines. Dropping an import makes every spec fail on
  unknown commands.
- **`cypress.env.example.json` and `reporter-config.json`.** Keep this repo's
  keys; add new template keys with their placeholder values. Never put a
  real credential in the example file.
- **`scripts/generate-failed-rerun.mjs` and its test.** Older repos
  hand-edited the tenant half of the parent-name regex and the test fixtures
  to match their tenants. The template now builds the allowlist from
  `tenants.json` (`scripts/lib/rerun-parent.mjs`) and the tests bring their
  own tenants, so take the template's versions whole — no repo value needs
  keeping. Make sure every `tenants.json` key is a lowercase slug
  (a-z, 0-9, single hyphens) that does not start with a viewport name
  (`desktop`, `wide`, `ipad`, `mobile`); otherwise failed-run reruns stop.
- **`.github/workflows/heartbeat.yml`.** Older repos hardcode the canary as a
  `--workflow=` target, edited per repo. The template now picks the canary at
  run time (`scripts/pick-canary.mjs`), so take the template's version whole
  and drop the hardcoded target — no repo value needs keeping.
- **`package.json`**: merge as JSON, not as text. Keep every dependency this
  repo added (the export's harness deps such as `cypress-real-events`,
  `cypress-xpath`). Take the template's new or bumped dependencies and
  scripts. The template version wins on a shared dependency unless this repo
  pinned it on purpose (ask). Never downgrade `cypress`, never set
  `legacy-peer-deps`. Then regenerate the lockfile with
  `npx npm@10.9.8 install --package-lock-only` and validate with
  `npx npm@10.9.8 ci`. npm 11 prunes nested deps and breaks `npm ci`.
  Never three-way merge `package-lock.json` as text.
- **`.claude/CLAUDE.md` and `README.md`**: prose. Take new template sections
  whole; keep this repo's project-specific sections; when the same section
  changed on both sides, show both and let the user pick or combine.
- **Binary files**: never merge. Ask which side to keep.

## Step 4 — Check what the merge cannot see

1. **Generated cells.** This repo's own cells were generated from an older
   `add-test-workflow` skill and are not in the template, so no merge touches
   them. If the template changed `scripts/templates/`,
   `.github/workflows/smoke-bm-tests.yml` (the reference cell) or
   `.claude/skills/add-test-workflow/SKILL.md` since base, show
   `git diff <base> refs/template/main -- <those paths>` and list which of
   this repo's cells probably need the same change (for example a new
   publisher input, a changed JUnit merge step, or a new env line). Propose
   the edit per cell; apply only on yes.
2. **New workflows that need setup.** For every newly added workflow, list
   the secrets and variables it reads (`grep -oE '(secrets|vars)\.[A-Z_][A-Z0-9_]*'`)
   and tell the user which ones the repo does not have yet
   (`gh secret list`, `gh variable list`). Org-level secrets do not show in
   `gh secret list`; say so instead of claiming they are missing.
3. **Tenant-coupled files.** The script tests check that the on-demand
   `environment` choices match `tenants.json` and that every key is a valid
   slug. Also confirm every cell in `.github/workflows/` passes the rerun
   allowlist (see `add-test-workflow` Step 9b).

## Step 5 — Verify

Run, in order, and show the output:

```sh
npx npm@10.9.8 ci
node --test scripts/*.test.mjs
VIEWPORT=desktop node -e "require('./cypress.config.js')"
git diff --check
```

The script tests include `workflow-invariants.test.mjs` and
`viewport-contract.test.mjs`. They catch a missing `VIEWPORT`, a leftover
`MOBILE_VIEWPORT`, missing `persist-credentials: false`, `PUSHERS` and
permission violations. Loading `cypress.config.js` catches a broken merge in
the config. A failure is a merge mistake to fix now, not something to skip.
If `actionlint` is already installed, run it too; do not install it.

Do not run the Cypress suite as part of the sync. Offer one read-only smoke
spec (`npx cypress run --browser electron --spec <spec>`) only if the user
asks.

## Step 6 — Record and hand over

1. Write `.template-sync.json` at the repo root:

   ```json
   {
     "template": "MaxwellMaragia/cypress-tests-template",
     "base": "<full sha of refs/template/main>",
     "synced": "<YYYY-MM-DD>"
   }
   ```

   The next run starts from this commit, so only new template changes come in.
2. `git update-ref -d refs/template/main`.
3. Stage everything (`git add -A`), show `git diff --cached --stat`, and
   write a summary: template commits received, files taken, files merged,
   conflicts and how each was resolved, files skipped (deleted here),
   cells that may need a manual follow-up, missing secrets, and the
   changelog **Action** lines still to do.
4. Suggest a commit message
   (`chore: sync from template <short-sha>`) and stop. Commit, push and PR
   happen only when the user says so.

## If something goes wrong

Everything is on the work branch and uncommitted until the user commits.
To abandon: `git restore --staged --worktree .`, then
`git switch - && git branch -D chore/template-sync-<date>`. Confirm with the
user first, because this discards the merge work.
