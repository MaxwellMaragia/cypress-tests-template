# QA Repo Secrets — Admin Setup

For **@it-support**. Requests arrive in **#pe-devs**.

A QA test repo needs two secrets before its first run. The QA engineer creates
one of them and sends you the two asks below.

| Secret | Lives on | What it does |
|---|---|---|
| `WORKFLOW_GEN_TOKEN` | the repo | lets the repo commit and delete its own rerun workflow files — QA creates it, you approve it |
| `GROWTHDAY_QA_SLACK_BOT_TOKEN` | the RingierIMU org | posts test results to Slack |

---

## 1. `WORKFLOW_GEN_TOKEN` — approve the request

The QA engineer creates this token themselves and saves it in their own repo.
**You never see or need the value.** Your job is to approve the request and to
check it is not asking for too much.

### Approve it

1. Go to `https://github.com/organizations/RingierIMU/settings/personal-access-tokens/pending_requests`
2. Find the request **by the name in their message**. That is normally
   `qa-workflow-gen-<repo-name>`, but the name is theirs to choose, so trust
   the message over the convention. Their own name is in the message too.
3. Check it before approving:

   | Should say | |
   |---|---|
   | Repository access | **one repository**, the one they named |
   | Metadata | Read — added automatically, cannot be removed |
   | Contents, shown as `code` | Read and write |
   | Workflows | Read and write |
   | Anything else, **Actions** included | No access |

   The whole request should summarise as *Read access to metadata, Read and
   Write access to code and workflows*. Nothing here needs **Actions** — the one
   Actions API call in these repos uses the built-in `GITHUB_TOKEN`, not this
   token.

4. Click **Approve**.

Ask them to narrow anything requesting more than one repo, or any permission
beyond those two. `Workflows: Read and write` lets the holder commit a workflow file, and a
workflow file runs code with access to that repo's secrets — so the narrower the
repo list, the smaller the problem if the token ever leaks.

**An empty queue does not mean there is nothing to do.** It can equally mean
the request was already approved or denied, or that the token was created under
the wrong **resource owner** — if they picked their own account instead of
`RingierIMU`, no request is ever raised and the token can never reach the repo.
Ask them to confirm the resource owner on the token's own page, then run the
check below. Conclude that this org does not require approval only once that
check passes.

### Check it

Repo → **Actions** → **cleanup-failed-workflows** → **Run workflow**. **The
whole run has to go green, not just the first step.** *Verify
WORKFLOW_GEN_TOKEN is configured* only checks that the secret is not empty — a
token that is unapproved, expired, or owned by the wrong account passes it and
then fails the next step, *Checkout main with PAT for push*.

**That is an approval and authentication test, not a permission test.** Checkout
only reads. With no leftover `failed-*.yml` in the repo the sweep exits before
it pushes, so a read-only token can still produce a fully green run. The
permission table in step 3 above is the only place the two write permissions get
checked, which is why it is worth reading properly. They are first exercised for
real when a cell fails and a rerun workflow gets committed.

### When it expires

The QA engineer regenerates it and saves the new value themselves. If the org
asks for approval again, approve it again — same checks as above.

---

## 2. `GROWTHDAY_QA_SLACK_BOT_TOKEN`

One token, shared by every QA repo, stored once on the org.

Symptom when a repo is not on the access list: the last step of the run fails
with `Cannot post to Slack: No Slack destination configured.`

### Add a repo to the access list

This is what a new repo needs. You do not need the token value for it.

1. Go to `https://github.com/organizations/RingierIMU/settings/secrets/actions`
2. Click the pencil icon next to `GROWTHDAY_QA_SLACK_BOT_TOKEN`.
3. Find **Repository access**, showing **Selected repositories**.
4. Click the gear or **Manage** button next to it.
5. Search for the repo, tick it, click **Apply**.
6. Click **Update secret**.

### Change the token value

Get the new value from Slack:

1. Go to `https://api.slack.com/apps` and open the shared QA app.
2. Click **OAuth & Permissions**.
3. Copy the **Bot User OAuth Token**. It starts with `xoxb-`.

The bot needs four scopes and no more: `chat:write`, `chat:write.public`,
`channels:read`, `channels:join`.

Save it on GitHub:

1. Go to `https://github.com/organizations/RingierIMU/settings/secrets/actions`
2. Click the pencil icon next to `GROWTHDAY_QA_SLACK_BOT_TOKEN`.
3. Paste into **Value**.
4. Click **Update secret**.

Every QA repo picks up the new value on its next run. No repo needs a change.

### Check it

Re-run the job that failed. The step *Post run summary to Slack* should pass,
and a message should appear in the repo's Slack channel.

### Optional — cover new repos automatically

On the same screen, change **Repository access** from **Selected repositories**
to **Private repositories**. New private repos are then covered from day one and
section 2.1 stops being needed for each repo.

Scope note so you can decide: any workflow in any private RingierIMU repo could
then use the token. It is post-only — it cannot read Slack messages, files or
private channels — and the value is replaced with section 2.2. This is your
call, not the QA team's.

---

## Who does what

| Task | Who |
|---|---|
| Create `WORKFLOW_GEN_TOKEN` and save it on the repo | QA engineer |
| Approve the `WORKFLOW_GEN_TOKEN` request | @it-support |
| Add a repo to the Slack secret's access list | @it-support |
| Change the Slack token value | @it-support |
| Set `SLACK_CHANNEL` and the Yuvee variables | QA engineer |
| Ask for any of the above | QA engineer, in **#pe-devs** |

Still stuck? Paste the failing step's log in **#pe-devs** and tag
**@it-support**.
