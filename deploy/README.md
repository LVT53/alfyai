# Advanced Deployment Notes

The primary public deployment path for AlfyAI is documented in the root [README.md](../README.md) and centered on `./scripts/deploy.sh`.

This file exists for operators who want to adapt AlfyAI to a more customized Linux setup, such as:

- systemd-managed application processes
- Apache reverse proxying
- custom host-level service management

## Primary Recommended Flow

For most deployments, use the root workflow:

```bash
cp .env.example .env
# edit .env
./scripts/deploy.sh
```

That script builds each deploy into its own immutable release directory and cuts the live service
over with a single atomic symlink flip (see "Release layout" below). In order:

1. Fetch the target branch (`git fetch origin main`) and resolve its short SHA.
2. Materialize a clean, `.git`-less snapshot into `releases/<sha>/` via `git archive | tar -x`.
3. `npm ci || npm install` inside `releases/<sha>/` (`npm ci` is tried first; the repo falls back to
   `npm install` if the committed lockfile has drifted).
4. Symlink `shared/.env` and `shared/data` into `releases/<sha>/`.
5. `npm run build` inside `releases/<sha>/`.
6. `npm run check:migrations`, then **back up the database** (see "Database backups" below), then
   `npm run db:prepare` — after the build, immediately before cutover.
7. Atomically flip the `current` symlink to `releases/<sha>/` (`ln -sfn` + `mv -Tf`).
8. Restart the systemd service and poll `/api/health`; on failure, roll back to the previous
   release and exit non-zero.
9. Prune `releases/` to the last 3.

The script restarts the systemd service itself; it does not need a separate PM2/Docker restart
step, and it never mutates the previously-live release while the app is serving traffic.

The `db:prepare` step in the flow above (step 6) is also what the standard runtime entrypoint runs:
`npm start` is `npm run check:migrations && npm run db:prepare && node build`, so a host-managed
`adapter-node` start applies pending Drizzle migrations before serving the built app. SvelteKit
adapter-node reads `HOST` and `PORT` for the listen address, so container-reachable host setups should
use `HOST=0.0.0.0` instead of `127.0.0.1`.

### Deploy-script environment variables

These variables tune `scripts/deploy.sh` / `scripts/deploy-dev.sh` themselves. They are **script-only**
and are not read by the app (app runtime variables are in
[docs/configuration.md](../docs/configuration.md)).

| Variable | Default | What it does |
|---|---:|---|
| `APP_DIR` | current working directory | App root (containing `shared/`, `releases/`, `current`) to deploy into. Set it when the script is invoked from outside the app directory. |
| `DEPLOY_BRANCH` | `main` (`dev` in `deploy-dev.sh`) | Branch fetched and archived into the new release. Rarely overridden outside the two canonical scripts. |
| `SERVICE_NAME` | `langflow-chat.service` (`langflow-chat-dev.service` in `deploy-dev.sh`) | systemd unit restarted after cutover and polled for rollback. |
| `HEALTH_PORT` | `3001` (`3002` in `deploy-dev.sh`) | Port polled at `/api/health` after cutover to decide rollback. Set it if the app listens on a non-default port. |
| `RELEASES_TO_KEEP` | `3` | How many `releases/<sha>/` directories are retained after a successful deploy. Older releases are deleted, not archived. |
| `DB_BACKUP_KEEP` | `7` | How many database backups are retained in `shared/backups/`. The backup taken by the current deploy is never pruned, whatever the ordering says. |
| `DB_BACKUP_REQUIRED` | `1` | When `1`, a failed database backup **aborts the deploy before any migration runs**. Set to `0` to deploy anyway with an unprotected database. |
| `DB_BACKUP_TIMEOUT` | `600` | Wall-clock ceiling (seconds) for the backup copy and for the integrity check, so a stalled filesystem cannot hang a deploy. |
| `DRAIN_TIMEOUT_SECONDS` | `180` | How long step 7b waits for running replies to finish before the cutover restarts the server (`0` does not wait; anything that is not a number is `180`). A reply still running when it ends is cut by the restart. A message waiting for the update gives up after 8 minutes, a time sized for this 180-second default (the drain, a stop of up to 2 minutes, the health wait and some slack), so do not raise this without raising that too (`AWAIT_UPDATE_MAX_MS` in `src/lib/client/normal-chat-client-turn-runtime.ts`, the shell's watch and the draft save that is sent again share it). See [Health Check](#health-check). |

### Database backups

`db:prepare` runs the full Drizzle migration set against the live SQLite file (`shared/data/chat.db`,
WAL mode, ~140 MB in production). There are 110 migrations, 9 of them destructive. Every deploy now
takes a verified copy first, in step 6, before the cutover.

**How the backup is taken**, in order of preference — each step is a fallback for a host that cannot
do the previous one:

1. `sqlite3 "$DB" ".backup '$DEST'"` — SQLite's online backup API. The only strategy that is
   guaranteed consistent while the currently-live release is still writing to the database.
2. better-sqlite3's `.backup()` from the release's own `node_modules`. Same API, no `sqlite3` package
   needed. This is what a minimal Debian host without the `sqlite3` CLI will use.
3. A plain `cp` of the database plus its `-wal` and `-shm` sidecars. **Not** an atomic snapshot — it
   prints a loud warning telling you to install the `sqlite3` package.

Every backup is then verified (`PRAGMA integrity_check` where the CLI is available, otherwise a
non-empty-file check) and deleted again if it does not pass.

**Where they go:** `shared/backups/chat-<UTC timestamp>-<release sha>.db`, directory mode `700`, file
mode `600`. These files contain every conversation and every encrypted credential in the product —
treat them exactly like the database itself. The newest `DB_BACKUP_KEEP` (default 7) are retained.

**If the backup fails, the deploy stops.** This is the only step allowed to do that, and the only
point in the flow where it is safe: nothing has been migrated and the `current` symlink has not been
flipped, so the running service carries on serving the previous release against an untouched
database. Fix the cause (disk space, permissions on `shared/backups`) and re-run. To deploy anyway,
knowingly unprotected:

```bash
DB_BACKUP_REQUIRED=0 ./scripts/deploy.sh
```

On a first install, where the database does not exist yet, the step is skipped quietly.

#### Restoring

The deploy prints the exact restore command in its success line. The shape is:

```bash
# 1. Stop the app so nothing is writing to the database.
sudo systemctl stop langflow-chat.service

# 2. Put the backup in place and drop the stale WAL sidecars, which belong to
#    the database you are replacing, not to the backup.
cp -p /path/to/app/shared/backups/chat-<timestamp>-<sha>.db /path/to/app/shared/data/chat.db
rm -f /path/to/app/shared/data/chat.db-wal /path/to/app/shared/data/chat.db-shm

# 3. Confirm the restored file is sound before starting anything.
sqlite3 /path/to/app/shared/data/chat.db "PRAGMA integrity_check;"   # expect: ok

# 4. Start again.
sudo systemctl start langflow-chat.service
```

If the restore is a rollback from a bad migration, re-point `current` at the previous release
(see "Release layout") **before** starting the service — an old database under new code is exactly
the state the backup exists to avoid being stuck in.

### Obtaining the deploy script itself

Because releases are `git archive` snapshots and the app root is no longer a live working checkout,
the app root's copy of `scripts/deploy.sh` is not automatically updated by a deploy. Refresh it from
the target ref **before** running it, so a deploy always runs the latest flow:

```bash
cd <app root>                 # the dir containing .git, shared/, releases/, current
git fetch origin main
git checkout origin/main -- scripts/deploy.sh scripts/deploy-dev.sh
./scripts/deploy.sh
```

The app root keeps its `.git` precisely so it can (a) hand the deploy script the ref to archive and
(b) supply the latest script via the `git checkout` above. On staging, use `origin/dev` and
`scripts/deploy-dev.sh`.

### Release layout

```
<app root>/
├── shared/
│   ├── .env                   # config/secrets — durable, never per-release
│   ├── data/                  # the SQLite DB + uploaded files — durable, never per-release
│   └── backups/               # pre-migration DB backups, mode 700/600 (see "Database backups")
├── releases/
│   ├── <sha-N-1>/              # immutable; data & .env are symlinks into ../../shared
│   └── <sha-N>/
└── current -> releases/<sha-N>   # the only path a cutover ever moves
```

`scripts/deploy.sh` (and `scripts/deploy-dev.sh`) assume this layout **already exists** — they
refuse to run with a clear error if `shared/` is missing rather than attempting to build it. The
one-time conversion from a flat checkout to this layout is a separate, service-stopped runbook (see
[docs/adr/0054-atomic-release-cutover.md](../docs/adr/0054-atomic-release-cutover.md)), run once per
environment before the first release-based deploy.

### The sandbox's Python packages, and root-owned release leftovers

`produce_file`'s Python program mode runs in a `python:3.11-slim` container that bind-mounts
`<release>/sandbox-python-env/lib/python3.11/site-packages` read-only at
`/workspace/python-packages`. The deploy fills that directory by asking any host pip to resolve
**wheels for the container's interpreter**, not the host's:

```
pip install --target <release>/sandbox-python-env/lib/python3.11/site-packages \
  --python-version 3.11 --implementation cp --only-binary=:all: \
  --platform manylinux2014_x86_64 --platform manylinux_2_17_x86_64 --platform manylinux_2_28_x86_64 \
  openpyxl xlsxwriter python-docx python-pptx
```

The Python minor version is declared once in `scripts/sandbox-python-version.sh` and once in
`src/lib/server/sandbox/python-version.ts`; a unit test fails if the two disagree, or if the path
the deploy writes to stops matching the path the container mounts. If a host pip is unavailable the
deploy falls back to running the same install inside the sandbox image, as the deploying user and
honouring `DOCKER_HOST` — which is why the step runs *after* the `.env` load.

Afterwards the deploy runs `scripts/verify-sandbox-packages.sh`, which imports `openpyxl`,
`xlsxwriter`, `docx` and `pptx` inside a `python:3.11-slim` container using the real mount, falling
back to a file-presence check when Docker is unreachable. A failure never aborts the deploy — the
chat app still ships — but it prints in red and is repeated in the final summary. Run it by hand on
a box that is producing `ModuleNotFoundError`:

```bash
set -a; source shared/.env; set +a      # DOCKER_HOST
bash current/scripts/verify-sandbox-packages.sh current
```

**Why this had to be fixed (2026-09-17).** The deploy used to build a venv with the *host* python.
The box's `python3` is 3.12, so the packages landed in `.../lib/python3.12/site-packages` while the
container mounted `.../lib/python3.11/site-packages`. Docker creates a missing bind-mount source
automatically — as an **empty, root-owned** directory — so every Python program-mode job failed with
`ModuleNotFoundError: No module named 'openpyxl'`, and that root-owned directory then made every
later `rm -rf` of the release fail with `Permission denied`, ending each deploy non-zero.

**One-off operator cleanup.** The prune step now warns, lists what it could not remove, and
continues instead of failing the deploy. To actually reclaim the space, from an account with sudo
(`alfyroot`):

```bash
# delete the specific leftovers the deploy listed
sudo rm -rf <app root>/releases/<old-sha> [...]

# or hand the whole releases tree back to the deploy user so pruning
# succeeds on its own from now on
sudo chown -R alfydesign:alfydesign <app root>/releases
```

**Exit-code semantics.** The deploy exits `0` when the app is live and healthy, whatever the sandbox
package step and the prune step had to say. Both are best-effort and neither can abort the deploy,
block the restart, or delay the cutover — they run *before* the symlink flip, so they add to the
deploy's wall-clock time but never to the downtime window, and every external command in them is
bounded by `timeout` so a wedged `DOCKER_HOST` or a stalled package index cannot hang a deploy.
A non-zero exit still means what it always meant: the release did not go live (or went live, failed
its health check, and was rolled back). Failures in the best-effort steps surface as `⚠⚠⚠` lines
during the run and are repeated verbatim under `=== N deploy warning(s) ===` after the success
banner, so a green deploy with warnings is still worth reading to the bottom.

**The Memory worker check (step 10b).** After the health check the deploy waits up to 60 seconds until
the new process has taken up every account's Memory lane, and says how many are back. A worker that is
switched off is a plain notice. Accounts still missing are named by id in the very last lines of the
output. It never changes the exit code, restarts or rolls back anything: chat is healthy by then and
Memory jobs wait safely. It asks `GET /api/admin/memory-workers` with `ALFYAI_API_SIGNING_KEY` and is
skipped, with a line saying so, without that key or on a release that has no such route.

What to do when it warns:

| The last lines say | Do |
| --- | --- |
| The worker has NOT come back for some accounts, or has not started | Look for `[MEMORY]` lines in `journalctl -u <service>`, and open Administration, Memory: an account the worker has not been seen on is marked there. A worker that is only late shows up by itself within a minute or two. If it does not, restart the app once no reply is running |
| The app answering is another release | The service did not restart into this release. Check it as after any deploy |
| The app refused the signing key, or did not answer | The check could not be made, which says nothing about Memory. Look at Administration, Memory instead |
| Paused, so not checked | An administrator paused those accounts. Resume them in Administration when the reason is gone |

**Nothing to attach again.** With the app's own worker on (`HINDSIGHT_WORKER_ENABLED=true`), the worker is
the app: a deploy, a rollback or a crash restart brings it back for every account, new ones included, and
no release has to be pinned anywhere. **Production does not run this way yet.** Until its workers are moved
over (step P5 of `docs/superpowers/plans/2026-12-27-memory-native-only-plan.md`) the app's worker is
switched off there, so the check prints its plain notice, and each account has a service unit of its own,
installed on the server and pinned to one release. Those units stop at every deploy and have to be pinned
to the new release by hand, as before. Never run them beside the app's worker after the move.

**Switching the worker off in a hurry.** Use Administration ("Hindsight background processing"): it takes
effect at once, and only new jobs are held, so a running one finishes. Clear that override afterwards.
It beats the environment's value and would outlast the next deploy. For one account, use Pause instead.

**Rolling back to a release from before Memory Release 1** (one without Administration, Memory). That
release knows no pauses: with the worker on it starts every account at once, paused ones too, and new
accounts get no Hindsight Memory unless the environment says `HINDSIGHT_NEW_ACCOUNTS_ENABLED=true`. So
switch "Hindsight background processing" off in Administration **before** the rollback; that release
obeys the same override. A deploy that fails its health check rolls back by itself, so switch it off
before a deploy too, for as long as the previous release is such a one. A self-repair still queued fails
there without touching Hindsight and is planned again after going forward. Clear the override then.

**Which copy of the script actually runs.** The deploy never checks out into the app-root working
tree — it only does `git fetch` plus `git archive` — so the two environments pick up a change to the
deploy scripts at different moments:

| | script that runs | how a script change reaches it |
| --- | --- | --- |
| production | `$APP_DIR/scripts/deploy.sh` (app-root checkout) | never automatically — an operator must update that checkout |
| staging | `./current/scripts/deploy-dev.sh` (previous release) | one deploy later: the deploy that ships the change still runs the old script |

So after merging a change to `scripts/deploy*.sh`, on production run once, by hand:

```bash
cd /home/alfydesign/apps/langflow-chat
git fetch origin main && git checkout -B main origin/main   # refresh the app-root checkout only
./scripts/deploy.sh
```

On staging nothing extra is needed — deploy twice, or accept that the first deploy after the change
still runs the previous script. Both scripts therefore tolerate a *mismatch* between the script and
the release tree: the shared helper is sourced from the release when it is there, from the script's
own `scripts/` directory when the release predates it (rolling back by deploying an old sha), and
falls back to stand-ins that skip the optional steps if neither exists. An unguarded `source` would
have aborted a rollback deploy outright under `set -e`.

**Rollback** is re-pointing `current` at the previous release directory and restarting the service
(`ln -sfn releases/<previous-sha> current` + `mv -Tf` + restart) — the same atomic flip used for a
normal deploy, just aimed backward. `scripts/deploy.sh` does this automatically when the
post-cutover health check fails. The last 3 releases are always retained so a manual rollback target
is always available.

**A rollback that crosses the MinerU 4.1 release needs a 4.0.12 server again, and has a mandatory
order.** The release before it (`ed57ce793`), and any older one, has no guard against a 4.1 server
and fails every document it sends there, each needing a manual Retry. There is no 4.0.12 server on
the box any more, so one has to be rebuilt first, then `MINERU_API_URL` set back to it, and only then
`current` re-pointed at that release (the steps, and the reason, are in
[Cutting over to 4.1 and rolling back](#cutting-over-to-41-and-rolling-back), step 4). In practice:
fix forward on 4.1. `deploy.sh`'s own automatic rollback, after a failed health check, goes back to
the release that was running, which from the 4.1 release on is a 4.1 release, so it is safe.

**Migration ordering — expand/contract.** `db:prepare` runs against the shared database *before*
the symlink flip, so for the interval between migrating and restarting, the still-running old code
sees the new schema, and a rollback runs the old code against the already-migrated database. Both
are only safe when migrations are additive (new nullable columns, new tables that old code ignores).
A migration that **drops or renames** a column in the same release as the code change that stops
using it breaks the old process during the flip window and breaks rollback — this is rejected in
review. Destructive changes ship in a *later* release, once no deployed code references the old
column.

## Staging is a required stop before production

There is a live staging environment that mirrors production, and **every change must be
deployed and verified there before it reaches production**:

| | staging | production |
|---|---|---|
| Deploy script | `scripts/deploy-dev.sh` | `scripts/deploy.sh` |
| Branch pulled | `dev` | `main` |
| systemd service | `langflow-chat-dev.service` | `langflow-chat.service` |
| Port | 3002 | 3001 |
| Public host | `ai.dev.alfydesign.com` | the live site |
| Database | its own, **disposable** | real user data |

`scripts/deploy-dev.sh` is kept **structurally identical** to `scripts/deploy.sh` — they differ
only in the branch pulled and the systemd service restarted — so the two flows cannot drift.
Change one, change both, in the same commit. Steps longer than a few lines live once in
`scripts/deploy-lib.sh`, which both scripts source out of the release they just materialized;
`scripts/deploy.test.ts` compares the two script bodies and fails on drift.

Deploy order for any change:

1. Merge the change onto `dev`, run `scripts/deploy-dev.sh` on staging.
2. Verify staging: `curl -s http://localhost:3002/api/health` returns HTTP 200 with `status: "OK"`
   (see [Health check](#health-check)), and one real chat turn completes end to end at
   `https://ai.dev.alfydesign.com`.
3. Only then merge to `main` and run `scripts/deploy.sh` on production.
4. Verify production the same way on port 3001.

A staging failure is expected and cheap — fix it and redeploy staging (its database is
disposable). A production post-deploy failure means rolling back immediately.

**Restart privileges differ between the two environments.** The application account has a
passwordless sudoers rule to restart the *production* service but **not** the staging service, so
`scripts/deploy-dev.sh` attempts a non-interactive restart and, if it is denied, prints the exact
privileged command to run instead (it does not fail the build). Add a NOPASSWD sudoers rule for
`langflow-chat-dev.service` if you want fully unattended staging restarts.

## Creating a release campaign from a deck

`scripts/create-release-campaign.ts` builds an in-app release campaign (or, with `--type
onboarding`, the first-run onboarding, see [below](#a-first-run-onboarding)) out of a prepared deck
directory, so the whole four-slide announcement does not have to be typed and re-uploaded through
Administration → Campaigns by hand.

It is not a SQL script. It calls `announcement-campaigns.ts` and `campaign-assets.ts` — the same
functions `/api/admin/campaigns*` calls — so the draft it writes is the draft the admin UI would
have written: the same identity key and revision arithmetic, the same source+crop asset pair per
image, the same files under `data/campaign-assets/`, and with `--publish` the same publish
validation the Publish button runs.

### The deck

A directory holding `slides.json` and the artwork it references:

| key | required | notes |
|---|---|---|
| `titleEn` / `titleHu` | yes | |
| `bodyEn` / `bodyHu` | yes | |
| `altTextEn` / `altTextHu` | yes | every slide here ships images, and publishing requires localized alt text whenever a slide has one |
| `desktopFile` / `mobileFile` | yes | deck-relative paths; 16:10 and 9:16, at least 1600x1000 and 1080x1920 |
| `actionLabelEn` / `actionLabelHu` / `actionDestination` | optional | all three together; the destination must be on the allowlist in `src/lib/campaign-action-destinations.ts` |

At least four slides. The whole deck is validated before anything is written, and every problem is
reported at once rather than one per run.

**SVG goes in as SVG.** `campaign-assets.ts` accepts `image/svg+xml`, nothing re-encodes or crops
server-side, and `/api/campaign-assets/[id]/content` serves SVG with a CSP
(`img-src data:`) that exists precisely so artwork carrying embedded base64 screenshots renders.
So the vector artwork is stored as-is and stays sharp at any density. Pass `--png-dir <dir>` to
upload pre-rendered PNGs of the same slides instead — the script looks for each `desktopFile` /
`mobileFile` basename with a `.png` extension in that directory. No rasterizer is added to the repo
either way. (For contrast: the admin UI's crop modal always rasterizes to `image/webp` at exactly
1600x1000 / 1080x1920, because a human cropping a phone screenshot needs it to. A deck already at
the target geometry needs no crop, so the script saves the full frame at 1:1.)

### A first-run onboarding

`--type onboarding` makes the first-run welcome instead of a release update. The command line differs
in one way: there is no `--version` (the system names it `first_run_onboarding:v1:r<n>`, and the
script refuses a `--version` rather than ignore it). The deck differs in three optional keys, which
a release deck may not carry:

| key | notes |
|---|---|
| `layoutType` | `standard` (the default) or `setup`. Exactly one slide is `setup`: the slide with the preference controls. |
| `setupControls` | On the setup slide only, and at least one of `ui_language`, `theme`, `model_default`, `ai_style`. |
| `semanticRole` | `feature` (the default) or `data_disclosure`. At least one standard slide is the data disclosure. |

Those are the two things the service's publish validation asks of a first-run onboarding, so a deck
that lacks them is refused before anything is written. Two things are different about an onboarding
once it is published, and the script says so when it publishes one:

- A welcome is for **new accounts**: `getEligibleCampaignForUser` shows the newest published one
  only to an account that has never finished or skipped any welcome, of any revision. A new
  revision, or the old one archived, does not reach an account that has been through one, so you
  can replace the welcome without every account seeing it again. It shows before any release card.
- A release card is for every account that was here before it was published and has not seen it,
  whether or not that account finished a welcome. An account made after the release was published is
  not handed it (the welcome was its introduction).
- The sidebar badge replays the newest published **release update**, and the onboarding only while
  no release is published, whichever was published last: the order of the two Publish clicks no
  longer matters.

An onboarding that is already published is not touched: the new one is the next revision, and the
newest published one is what a user is shown. Archive the old one in Administration → Campaigns
when it is no longer wanted in the list.

### Running it on a server

Run it **from the release directory**. The database comes from `DATABASE_PATH` exactly as the
server resolves it, and the asset files are written to `<cwd>/data/campaign-assets` exactly as the
server writes them — both relative to the working directory, where `data` is the symlink to
`shared/data` (see [Release layout](#release-layout)). The script compares the two and refuses to
run if they are not the same deployment's data directory, rather than writing rows that point at
files the server will never find.

Staging first, as always:

```bash
cd /home/alfydesign/apps/langflow-chat-dev/current
set -a; . .env; set +a
npx tsx scripts/create-release-campaign.ts \
  --deck /home/alfydesign/decks/alfyai-release-campaign-2 \
  --name "AlfyAI 2.0" --version 2.0.0 \
  --admin-email you@example.com --dry-run
```

Drop `--dry-run` to create the draft, then review it at `/settings` → Administration → Campaigns
(the pane has no deep link; the sub-tab is local state). Publish from that screen, or re-run with
`--publish` to run the same validation from the command line.

Production, once staging looks right:

```bash
cd /home/alfydesign/apps/langflow-chat/current
set -a; . .env; set +a
npx tsx scripts/create-release-campaign.ts \
  --deck /home/alfydesign/decks/alfyai-release-campaign-2 \
  --name "AlfyAI 2.0" --version 2.0.0 \
  --admin-email you@example.com
```

Exit codes: `0` success, `1` refused (bad deck, non-admin author, duplicate campaign, failed
publish validation), `2` bad command line.

### What it will and will not do

- **Draft by default.** `--publish` additionally publishes, which is what makes the campaign
  auto-show to users, so it is deliberately a second, explicit flag.
- **Idempotent.** A second run with the same `--name` and `--version` is refused. `--replace-draft`
  deletes and recreates, but only ever a **draft** — a published or archived campaign is immutable
  and the script will not touch it (neither will `deleteCampaignDraft` underneath it). To correct a
  published campaign, publish a new version or revision, as
  [ADR 0012](../docs/adr/0012-announcement-campaigns-and-first-run-onboarding.md) requires.
- **`--dry-run` writes nothing** — no rows, no files — and prints what it would do, including
  whether it would replace an existing draft.
- **The author must be an admin.** `--admin-email` is resolved against `users`; a missing user or a
  non-admin role is refused with the reason, before anything is written.

### No restart needed

Campaign reads are per-request SQLite reads on both sides — `/api/admin/campaigns` for the editor,
`/api/campaigns/eligible` for the app shell — and neither the services nor the client hold a
campaign cache. A running server picks up a draft or a publish made out-of-process immediately.

Two caveats:

- Asset content is served `Cache-Control: private, max-age=300`, so a browser that already fetched
  an asset id can show the old bytes for up to five minutes if that id's file is replaced. A hard
  reload clears it; a restart does not help.
- The sidebar version badge shows the higher of the package version and the newest **published**
  release campaign — unless `APP_VERSION_OVERRIDE` is set in admin config, which is read from a
  per-process cache the server only refreshes at startup or on an admin-config save. `--publish`
  warns when such a row exists; save any setting in Administration → System (or restart the
  service) to clear it.

### Before running it against production

- Take the campaign to staging first. Staging's database is disposable; production's is not.
- There is no undo for `--publish`. A published campaign can only be **archived**, and archiving is
  an admin-UI action. Create the draft, look at it at both breakpoints in the preview, then publish.
- `--replace-draft` deletes a draft and everything on it. Run it without the flag first and read
  which campaign id it names. The replaced draft's images are **not** deleted — nothing in the app
  reaps unreferenced `campaign_assets` rows or their files, whether they are orphaned from here or
  by removing a slide image in the admin UI — so each replacement adds roughly the deck's own size
  (~2.4 MB for the 2.0 deck) under `shared/data/campaign-assets/`. Harmless, but it does not shrink
  on its own.
- The assets are written by whoever runs the script. On a box where the service runs as a different
  account, check that the new files under `shared/data/campaign-assets/` are readable by the service
  user — an unreadable crop is a 404 the campaign modal papers over with its fallback artwork.

## Optional Advanced Linux Setup

The files in this directory can still be used as examples for a more manual host-managed deployment:

- `deploy/langflow-chat.service`
- `deploy/apache-site.conf`
- `deploy/apache-modules.md`

`deploy/apache-site.conf` sets `ProxyTimeout 660` in its `<VirtualHost *:443>` block. The plain chat
route (`/api/chat/send`, served through the catch-all `ProxyPass /`) answers only when the turn has
ended, so Apache waits for the whole of it: the app's request limit (`REQUEST_TIMEOUT_MS`, 600
seconds on the live sites) plus the 30-second finalization window, plus 30 seconds of margin. On any
host keep `ProxyTimeout` above `REQUEST_TIMEOUT_MS` plus 30 seconds, or Apache answers 504 while the
app still finishes and saves the reply. The streaming routes send a keep-alive every 15 seconds and
never sit silent that long.

`deploy/langflow-chat.service` matches the real production unit: `WorkingDirectory`,
`EnvironmentFile`, and `ExecStart` all point at the `current` symlink (never a specific
`releases/<sha>/` directory), so a cutover only ever re-points the symlink — the unit file itself
never needs editing or a `daemon-reload` for a normal deploy. The checked-in unit filename is
retained for compatibility with existing operator notes; the service account and path use AlfyAI
naming and do not imply a Langflow runtime.

For a host-managed setup where another local process or container must reach the app over the host bridge network, set `HOST=0.0.0.0` and `PORT=3001` in the environment file that systemd loads rather than hardcoding those values into the unit file itself.

That keeps Apache reverse proxying to `127.0.0.1:3001` on the host while also allowing containers to reach the host at `http://172.17.0.1:3001` when the Docker bridge uses the default subnet.

## Runtime Expectations

- Node.js 22.x (see `package.json` engines and `.nvmrc`)
- npm
- a writable `data/` directory
- reachable OpenAI-compatible model provider endpoint(s) from the app server
- a configured `.env`

## Health Check

The app exposes:

```bash
curl -s http://localhost:3001/api/health
```

Expected response:

```json
{"status":"OK","draining":false,"activeStreams":0}
```

`scripts/deploy.sh` uses this endpoint two ways: it polls it after cutover to decide whether to roll
back, and — when `ALFYAI_API_SIGNING_KEY` is set — it posts to `/api/admin/drain` and then watches
`activeStreams` fall to zero before restarting, so in-flight chat streams are not cut mid-response.
Without the signing key it skips the drain and relies on graceful shutdown alone.

While the server drains, a new message is refused with a 503 whose `reason` is `draining` (the
code stays `CAPACITY_EXCEEDED`), and an open page shows the message "AlfyAI is being updated" and
waits for the update instead of failing. The drain waits for the running replies for up to
`DRAIN_TIMEOUT_SECONDS` (default `180`; `0` does not wait), printing a progress line every 30
seconds with how many replies are still running. Waiting here keeps the site up for everyone; a
reply that is still running when the wait ends is cut by the restart (the page then says so and
offers Retry). Keep it short: a page's message waits for the update for 8 minutes at most, a time
sized for the 180-second default, so the drain is not raised without raising that too.

The drain is a flag on the running process. If the deploy stops after step 7b set it and before the
restart made a new process (a step that fails, `^C`, a closed session), an exit trap undoes it
(`POST /api/admin/drain` with `{"draining":false}`), so the site is not left turning new messages
away; step 10 clears the trap once the new process answers. Step 10 passes only on a health answer
that says `"draining":false`: the old process answers `"draining":true` until the restart takes it
down (and for good if the restart did not happen), and a new process starts undrained.

## Web Research Deployment

Web work runs through the app-owned `research_web` AI SDK tool (and `fetch_url`), which are only
registered when Parallel is configured. Deploy it this way:

1. Deploy the app code. `scripts/deploy.sh` fetches and archives `origin main`, so merge `dev` to
   `main` first, or use staging (`scripts/deploy-dev.sh`) when testing from `dev`.
2. Set `PARALLEL_API_KEY` for web search, page extraction, Fast image search and Atlas. Without it, `research_web`/`fetch_url` are omitted from the tool surface and
   Atlas reports as unavailable.
3. Configure the primary Normal Chat model with `MODEL_1_BASEURL`, `MODEL_1_API_KEY`, and
   `MODEL_1_NAME`, or through `Settings > Administration > System`. The endpoint must expose an
   OpenAI-compatible chat-completions surface.
4. Keep `TEI_RERANKER_URL` configured if you want source and evidence reranking. Search still works
   without it, but diagnostics will show `sourceReranked: false` when reranking is unavailable or not
   confident.
5. Restart the AlfyAI process after changing environment variables.

Post-deploy checks:

- Ask for an exact page-backed value, for example a current price from a product URL.
- Ask for a PDF report with headings, a table, and a bar chart. It should create a successful
  file-production card; `unsupported_document_block` means the running app or document-source contract
  has drifted.
- In the `research_web` tool result diagnostics, expect `selectedSourceCount > 0` and
  `evidenceCandidateCount > 0`.
- For healthy pages, local Readability extraction should produce quality Markdown evidence.
- For prices, dates, availability, specs, and similar exact values, `exactEvidenceCandidateCount`
  should usually be greater than `0`.
- When TEI reranking is configured and confident, `sourceReranked` and `reranked` should usually be
  `true`.

## Read aloud

Read aloud puts a speaker on every finished reply. AlfyAI's server asks a speech service for the
voice, and nothing else reaches that service. Why it is built this way is
[ADR-0070](../docs/adr/0070-read-aloud-runs-beside-the-model.md); the service's contract, install
steps, measurements and rollback are in [speech-service/README.md](./speech-service/README.md).

### What runs where

| What | Where |
|---|---|
| The reading, preview and voice routes | each site's own AlfyAI process (production `:3001`, staging `:3002`) |
| The speech service | the GPU box: `speech-service.service`, run as `alfyws`, on `127.0.0.1:1920` only |
| The voice (Zonos) | the same box: `zonos3.service`, on `127.0.0.1:1919` |
| Word timing (FuseAlign) | a native command the speech service starts, on the CPU |

Both sites run on that box, so both use `TTS_URL=http://127.0.0.1:1920`. When Zonos stalls on a
sentence (a long silence in it, or a clip far longer than its words need: short sentences, mostly),
the service makes the sentence again under another seed, up to `SPEECH_STEADY_ATTEMPTS` (4) clips.
Each reading's end line in `journalctl -u speech-service` says how many it made again. The service listens on
loopback and has no sign-in of its own, so never add a bind or a proxy rule that reaches past the
box. `vllm-flashnext` and `zonos3` are never restarted or reconfigured for read aloud. Stopping
`speech-service` is safe for everything else: readings then fail calmly ("Couldn't start reading")
and the chat is untouched.

### The two keys

`TTS_ENABLED` (default `false`) and `TTS_URL`. Read aloud is on only when the switch is `true` and the
address is not empty. Otherwise there is no speaker and no Read aloud card in Settings, and nothing
else changes. (The Feature Guide still lists it, and its Show me rings nothing.)

- **Live:** Settings → Administration → System → Integrations & keys ("Read aloud" and "Speech
  service"), or `PUT /api/admin/config`. A change applies on the next request, with no restart.
- **In `shared/.env`:** read at startup, so a change needs a restart (a deploy's own restart does
  it). A value saved in the System pane wins over `.env`.

To turn it on, set both. To turn it off, the System pane's Read aloud switch is the quickest way and
needs no restart. Without an admin session, set `TTS_ENABLED=false` in the site's `shared/.env`,
drain the site (`/api/admin/drain`, see [Health Check](#health-check)) and restart it.

### The Apache routes

Two routes stream and need unbuffered proxying: `GET /api/read-aloud/sessions/{id}/audio` (the MP3,
sent as it is made) and `GET /api/read-aloud/sessions/{id}/events` (the timeline).
`deploy/apache-site.conf` has the pattern, the same one the chat's streaming routes use:

- a `ProxyPassMatch … flushpackets=on` line for them, before the catch-all `ProxyPass /` (the first
  rule that matches wins);
- one more alternative in the streaming `LocationMatch`, which sets `no-gzip` and the headers
  `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`.

The live vhosts are Virtualmin's, so the same two lines go into each site's block by hand: back up
`/etc/httpd/conf/httpd.conf`, write the change to a new file with a script that stops unless each
anchor matches exactly once, run `httpd -t -f` on it, `diff` it against the live file (only those
two lines may differ), move it into place, then `apachectl configtest` and `systemctl reload httpd`.
The deploy scripts never touch Apache. Every other read-aloud route (starting a reading, its
position, the preview, the voices and the settings) is a plain request and needs nothing.

Check a site without signing in; the refusal carries the headers:

```bash
curl -sI https://<site>/api/read-aloud/sessions/x/audio
curl -sI https://<site>/api/read-aloud/sessions/x/events
```

Each answers `401` with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`. A site
that lacks them can hold the stream back, so readings start late or stall.

### Scripts on the box

`deploy/speech-service/scripts/` holds three checks that are run by hand, as `alfyws`, with the
service's own Python. Each writes only into the `--out` folder it is given (outside the repository),
and none has reply text anywhere. Their commands are in the speech service's README.

| Script | What it does | What it costs |
|---|---|---|
| `live_check.py` | The end-to-end check after an install or an update: six checks of a real reading. | seconds |
| `measure_knobs.py` | Measures each voice-editor knob's safe range on the box's own Zonos. | about 15 minutes of Zonos |
| `measure_rates.py` | Measures each voice's speaking rate, which the estimate of a reading's length uses. | about a minute of Zonos |

They restart nothing. While Zonos works, vLLM decodes about 10% slower, whether for a script or for
a reading (the README's "Known, accepted cost").

### Rollback

From the smallest step to the largest. The full list is in Plan 4's **Rollback**
([docs/superpowers/plans/2026-11-17-read-aloud-4-guide-and-rollout.md](../docs/superpowers/plans/2026-11-17-read-aloud-4-guide-and-rollout.md)).

1. **Read aloud misbehaves and the rest of the app is fine:** switch it off, as above.
2. **Readings stall or start late behind Apache:** copy the backup of `httpd.conf` back, run
   `apachectl configtest` and `systemctl reload httpd`, and check both sites' health.
3. **The speech service hurts the box:** `systemctl stop speech-service` as root, and switch read
   aloud off too, so nobody meets a speaker that cannot start. The service's own rollback is in its
   README.
4. **The release is bad beyond read aloud:** roll back the code as in "Release layout". The
   migration only added a table and three columns, which the previous release ignores, so leave the
   database alone. Restoring a database backup loses every write since the deploy, and is the
   owner's call.

## Document extraction service (MinerU)

Uploaded documents are parsed by a MinerU service that the app reaches through `MINERU_API_URL`, a
live admin setting (Settings → System → Integrations & keys, or `PUT /api/admin/config`; it applies
on the next extraction, no restart). A row written straight into `admin_config` is not live: the app
reads its config at startup and after an admin save, so a row written by SQL needs a drain and a
restart before it counts (step 3 below did exactly that). The app needs **MinerU 4.1 or newer**. How
it talks to the service (the protocol, tiers, restarts, the old-server rule) is in
[docs/uploads.md](../docs/uploads.md); this section is the box.

**MinerU 4.4.1 (`mineru441.service`) serves `127.0.0.1:8005` with long-page pagination enabled.**
The app must support the page map before this service is enabled. The rollback units are
`mineru43.service` and `mineru43-watchdog.timer` on the same port. The 4.1 and 4.2 details below
record earlier deployments. The VLM container, key file and telemetry rules still apply.

### The services

| Service | Runs | Listens on | Role |
|---|---|---|---|
| `mineru441.service` | MinerU 4.4.1 | `127.0.0.1:8005` | both apps call it through `MINERU_API_URL` |
| `mineru441-watchdog.timer` | `/usr/local/sbin/mineru-watchdog` | | restarts `mineru441` when its hang guard leaves it refusing work ([deploy/mineru/README.md](mineru/README.md)) |
| `mineru-openai-server` | the vision-language model | `127.0.0.1:30001` | a **Docker container, not a systemd unit** (`systemctl` does not know it); MinerU calls it for the Standard tier (`--vlm-server-url`) |

Two more units ran here until 2026-11-09 and are gone: `mineru4.service` (MinerU 4.0.12,
`127.0.0.1:8002`), the server both apps called before the cutover, and `mineru4-dev.service`
(MinerU 4.0.6, basic tier, CPU only, `127.0.0.1:8003`, "MinerU 4.x DEV API server"), which neither
app called. They were stopped and disabled at about 22:40 UTC that day, a week earlier than planned
and on the owner's word, after checking that nothing had called them since the flip, and deleted
with their installs at about 22:55 UTC, again on the owner's word (step 5 below). No MinerU server
listens on `:8002` or `:8003` now and `systemctl` knows neither unit, so a health check or a note
that still names `:8002` is out of date: the address is `:8004`.

`mineru41.service` is a systemd unit in `/etc/systemd/system/`. The VLM server is the container
`mineru-openai-server`: image `mineru:latest`, built locally from `mineru-docker/Dockerfile`; compose
project `alfyai` in `/home/alfyws/opt/alfyai` (`docker-compose.yml`); restart policy `always`; published as
`127.0.0.1:30001` for the container's 30000/tcp. Its health check is
`curl -s http://127.0.0.1:30001/v1/models` (200), and it restarts with
`docker restart mineru-openai-server`. **Never remove the `mineru:latest` image or its Dockerfile:**
the VLM server is built from them.

**`mineru41` passes `--api-key` on its command line** (4.1.7 has no environment fallback for it), so
what `systemctl status` and `ps` print for it holds the key: **never run either unfiltered on it.**
The safe checks: `systemctl is-active mineru41`, `curl -s http://127.0.0.1:8004/v1/health` (health is
public) and `journalctl -u mineru41 -n 50`. The journal of `mineru41` was checked and holds no key.

`mineru41.service` is `/etc/systemd/system/mineru41.service`, enabled. It was copied from
`mineru4.service`, which is gone. Its header comment holds the steps to remove it and still
mentions "beside 4.0.12": it was written before the retirement and has not been edited since. What
it sets:

- The venv `/home/alfydesign/apps/mineru4/.venv-4.1.7` (`mineru[torch]==4.1.7`, Python 3.12.15; 4.1
  needs Python 3.11 to 3.14), `MINERU_HOME=/home/alfydesign/m41p` and the upload directory
  `/home/alfydesign/apps/mineru4/uploads-41`. Two servers must not share an upload directory (it
  holds a lock): a second unit, such as one installed beside this one for an upgrade, needs its own.
- `ExecStart` is `mineru-kit api-server --host 127.0.0.1 --port 8004 --tier standard --concurrency 4
  --vlm-server-url http://127.0.0.1:30001/v1 --api-key ${MINERU4_API_KEY}` plus `--upload-dir`; the
  unit runs on GPU 1 (`CUDA_VISIBLE_DEVICES=1`) with `MemoryMax=32G`. `--tier standard` makes
  `/v1/tiers` report flash, basic and standard, and no `advanced`.
- `EnvironmentFile=/home/alfydesign/apps/mineru4/mineru4.env` holds `MINERU4_API_KEY`, the key
  both apps already send as `MINERU_API_KEY`; the unit expands it into `--api-key` (see the
  warning above). The file kept the old unit's name: `mineru4.service` read it too until it was
  retired.
- Telemetry is off three ways. A fresh 4.1 install defaults to enabled, in `doclib.db` under
  `MINERU_HOME`; that file was seeded with `telemetry_state=disabled`, `state_source=user` before the
  first start, and the unit sets `MINERU_TELEMETRY_DISABLED=1`, `DO_NOT_TRACK=1` and
  `HF_HUB_DISABLE_TELEMETRY=1`. The api-server never starts the telemetry service, so this is belt
  and braces; keep all three for any future use of the `mineru` CLI or the Doclib.
  ([spike report](../docs/plans/mineru-4-1/spike-report.md) §2)
- Models came from `mineru-kit models download --tier standard --small-backend torch --source auto`,
  run as the service user under the service environment (about 15 s, 2 GB). The command also fetches
  the 1.2 GB GGUF vision-language weights, which the service never reads because the VLM is remote;
  they were removed from `m41p/models/`.

Cost and timings ([spike report](../docs/plans/mineru-4-1/spike-report.md) §5): about 6 GiB of RAM
and 1.1 to 2.6 GiB of VRAM once warm; health answers 4 to 7 s after a start; the first Standard
document after every start pays about 8 s of model load (the smoke parse on the box took 10.9 s
from cold), the first Basic one about 10 s on top of that.

### Cutting over to 4.1 and rolling back

The cutover was done on 2026-11-09, ai.dev first and production right after, and the 4.0 side was
retired and deleted the same evening, a week earlier than planned. Steps 1 to 3 are the dated record
of what was done, step 4 is the rollback that is possible now, and step 5 is the record of the
clean-up ([plan](../docs/plans/mineru-4-1/client-spec.md) §6; the numbers of the checks are in the
[build log](../docs/plans/mineru-4-1/build-log.md#shipped-and-retired-2026-11-09)). For the next MinerU
upgrade, use "Upgrading MinerU", below.

1. `mineru41.service` was brought up on :8004, health 200, and one synthetic parse was run through it
   with curl. On 2026-11-09 it reported 4.1.7 with tiers flash, basic and standard, and parsed the
   spike's synthetic paper PDF in 10.9 s from cold (create, PUT, poll, download of the one ZIP).
2. ai.dev, 2026-11-09: the release candidate `02a2ebbaf` was deployed and its `MINERU_API_URL` set
   to `http://127.0.0.1:8004`, then the live checks of
   [Verifying a deployment](../docs/uploads.md#verifying-a-deployment) ran: the sweep's cases and,
   outside the sweep, a cancel, a re-extract and `systemctl restart mineru41` in the middle of a job
   (the job recovered by creating the task again, as designed). 28 of 30 passed; the two misses were the
   sweep's own wrong expectation for csv and tsv, since fixed. The final release `e5a4db61a` was
   deployed next (the URL stayed) and a second round passed 9 of 9, a HEIC photo of a page among
   them (its text was read). Uploads from a script need the `Origin` header. The app's journal held
   nothing unexpected.
3. Production, 2026-11-09: the release gate was green on the exact commit (`e5a4db61a`); that SHA was
   pushed to `main`, `scripts/deploy.sh` deployed it (about 22:32 UTC), and production's
   `MINERU_API_URL` was set to `http://127.0.0.1:8004` straight away (about 22:36 UTC). Jobs that
   started in the seconds between the two steps would have met the old server and waited, bounded by
   the outage window (30 minutes by default, `DOCUMENT_EXTRACTION_OUTAGE_WINDOW_MS`); none did. The
   release link, the service and health were checked, and the owner uploaded a PDF and a HEIC photo:
   both came back right.
   - How the URL was flipped, on both sites: a SQL `UPDATE` of the `admin_config` row (run as
     `alfydesign`, `updated_by` `mineru41-cutover`) and a restart of the app, not a change on the
     admin screen. `PUT /api/admin/config` needs an admin session, and the app reads its config at
     startup. Production was drained first (`POST /api/admin/drain` with the signing key, 0 replies
     running, then `systemctl restart langflow-chat`; health was OK 3 s later); ai.dev's
     `langflow-chat-dev` was restarted directly.
4. **Rollback today, in this order only.** There is no 4.0 server any more. Rolling the app back to
   `ed57ce793`, the release before the 4.1 one, starts with building one again: a new venv with
   `mineru[torch]==4.0.12`, its models, the 4.0 telemetry pre-seed and a unit on `127.0.0.1:8002`
   that reads the key in `mineru4.env`. Then set `MINERU_API_URL` back to `http://127.0.0.1:8002`,
   and only then deploy the previous release. **The order is mandatory.** With the URL back on :8002
   first, the 4.1 release waits out 4.0.12 like any outage (jobs in between wait in the same way,
   under the same 30-minute bound). The previous release has no guard against 4.1: pointed at :8004
   it reads 4.1's FastAPI 404 (`{"detail":"Not Found"}` for `POST /v1/uploads`) as a permanent error
   (`protocol`, not retryable) and fails every document it sends there, each needing a manual Retry.
   So never re-point `current` to a release older than the 4.1 one while `MINERU_API_URL` still names
   :8004. `scripts/deploy.sh`'s own automatic rollback, which runs when the health check after a
   deploy fails, goes back to the release that was running, a 4.1 release from now on, so it is safe.
   In practice: fix forward on 4.1. The app keeps its handling of an old server (an error body that
   carries `error.type` reads as one: unavailable, retried), which is harmless without one.
5. **The 4.0 side was retired and deleted the same evening**, a week earlier than the plan, each
   step on the owner's word. **Every path was typed in full, never a glob such as `.venv*` or
   `m4*`:** `.venv`, `.venv-4.0.12` and `.venv-4.1.7` share one directory, and `m4`, `m4p12`,
   `m4prod`, `m41s` and `m41p` look alike. The deletion ran with both units inactive and after
   checking that no path to delete is, or contains, a path that stays. Keep that rule for any later
   clean-up.
   - About 22:40 UTC, once the owner's PDF and HEIC photo had come back right on production, the 4.0
     units were stopped and disabled. Checks first: both apps' `admin_config` named :8004, neither
     app's `shared/.env` set `MINERU_API_URL`, no connection to :8002 or :8003 was open, nothing had called
     `mineru4` since the production flip and nothing had called `mineru4-dev` in two hours. Then
     `systemctl disable --now mineru4.service mineru4-dev.service`: both inactive and disabled, no
     listener on :8002 or :8003, `mineru41` health 200, both apps healthy.
   - About 22:55 UTC, deleted (about 17.4 GB), then `systemctl daemon-reload` and `reset-failed`:
     - the spike leftovers: `/root/mineru41-spike`, `/home/alfydesign/apps/mineru4/uploads-4.1.7`,
       `/home/alfydesign/m41s` and `/home/alfydesign/apps/mineru4/mineru41-spike.env`;
     - 4.0.6: the dev server (`/home/alfydesign/apps/mineru4-dev`, its home `/home/alfydesign/m4`
       and its unit file `/etc/systemd/system/mineru4-dev.service`) and production's earlier install
       (`/home/alfydesign/apps/mineru4/.venv` and `/home/alfydesign/m4prod`);
     - 4.0.12: `/home/alfydesign/apps/mineru4/.venv-4.0.12`, `/home/alfydesign/m4p12`,
       `/home/alfydesign/apps/mineru4/uploads`, `/etc/systemd/system/mineru4.service` and
       `/root/mineru-upgrade`.
   - **Never remove** what belongs to the live `mineru41` unit, all of which was present after the
     clean-up: `/home/alfydesign/apps/mineru4/.venv-4.1.7`, `/home/alfydesign/m41p`,
     `/home/alfydesign/apps/mineru4/uploads-41` and `/home/alfydesign/apps/mineru4/mineru4.env` (the
     key file, which kept the old unit's name), and the directory `/home/alfydesign/apps/mineru4`
     that holds them. Nor the `mineru:latest` image and the `mineru-openai-server` container
     (above): the clean-up did not touch them.
   - The spike report's "Removal later (not done): `rm -rf` of those four paths"
     ([spike report](../docs/plans/mineru-4-1/spike-report.md) §1: the venv, the spike's
     `MINERU_HOME`, its env file and its working folder) is out of date. Three of the four went
     with the leftovers above, and the fourth, the venv `/home/alfydesign/apps/mineru4/.venv-4.1.7`,
     is `mineru41.service`'s: do not follow that line.
   - `scripts/images/measure.ts` always probes `mineru41` and probes `mineru4` only while that unit
     is active, so it needed no change when 4.0.12 went.

### Upgrading MinerU

MinerU changed its whole wire protocol between 4.0 and 4.1, so an upgrade is checked, not assumed.
Before an app is pointed at a new release:

1. Read the release notes of everything between the two versions. The last upgrade's spike
   ([plan](../docs/plans/mineru-4-1/spike-report.md)) has the install recipe and the capture tools
   (`docs/plans/mineru-4-1/fixtures/tools/`).
2. Install it as a unit of its own on a new port, with its own venv, `MINERU_HOME` and upload
   directory; seed the telemetry state off before the first start.
3. Capture its answers again and compare them with `fixtures/mineru-v41/protocol/`. **Confirm that
   the error bodies still carry no `error.type`.** The app tells a 4.0.x server from a 4.1 one by
   that field (a body with `type` means "the old server": unavailable, retried), so a release that
   brings it back would make every error read as the old server until the outage window ends.
   **Confirm that no API call answers with a redirect.** The app refuses every 3xx on its JSON calls
   (`protocol_untrusted_redirect`, not retried), so a release that moved a route to a trailing slash
   would fail every document.
4. Re-check the accepted extensions (`mineru/filetypes.py` in the installed package) against the
   file-type registry's MinerU routes. The guard test "the registry against what MinerU 4.1.7
   accepts" (`src/lib/server/services/extraction/extractors/mineru4.test.ts`) holds a copy of that
   list and fails when a routed type is not on it, except the known exceptions it lists (none today:
   `heic` and `heif` are not on MinerU's list either, but the app gives MinerU a PNG of such a photo,
   so the name MinerU receives is `document.png`). Update the list and the registry together.
5. Re-check that `/v1/tiers`, an omitted `tier`, `parse.tier` for a native document, the result
   ZIP's layout and the block types still behave as docs/uploads.md says, then run the live sweep:
   `extractionUnknownBlockTypes` has to stay empty.

## Operational Caveats

- If you bypass `scripts/deploy.sh`, run `npm run db:prepare` before starting the production server
  (`npm start` already runs it).
- Workspace Search's full-text indexes (`messages_fts`, `artifacts_fts`) are built and filled by
  migration `1777140000145` inside `db:prepare`, in the one transaction that holds the write lock (about
  a second for production's 15 MB of text; the old release's writers wait for it). Triggers then keep
  them in step, under the old release too, so a rollback needs nothing. The backup's
  `PRAGMA integrity_check` checks them as well (SQLite 3.44 and later; the box's CLI is 3.46.1).
  Every `db:prepare` counts them against their tables by row id and refills a table that is out of
  step, logging `[prepare-db] The Workspace Search index was out of step ...`; `npm run search:index`
  runs the same check by hand, and `-- --rebuild` refills both.
- Persist the `data/` directory across deploys so chats, drafts, uploads, and SQLite data survive
  restarts. Under `scripts/deploy.sh`'s release layout this lives at `shared/data/` and is symlinked
  into every `releases/<sha>/`, so no deploy rebuilds or removes it (see
  [Release layout](#release-layout)).
- Office/image normalization is a requirement of **MinerU's own host**, not of this app:
  `MINERU_API_URL` can point at a MinerU instance running anywhere (4.1 or newer, see
  [Document extraction service](#document-extraction-service-mineru)), and the Node app never shells
  out to `libreoffice`, `ImageMagick`, `ghostscript` or `poppler-utils` itself. HEIC and HEIF photos
  ask nothing of that host: the app decodes them itself and gives MinerU a PNG. If you build or
  operate that host, see
  [docs/uploads.md](../docs/uploads.md#mineru-operations-host-requirements-for-a-custom-image) for
  the AlmaLinux/RHEL delegate setup and the accepted-format list.
- MinerU handles OCR natively in all backends; no separate OCR service is required.
- A sandboxed file-production run that does not actually write a file to `/output` returns an explicit
  error instead of a silent empty success.
- `produce_file` Python program mode depends on packages the deploy installs per release. If jobs fail
  with `ModuleNotFoundError`, or a deploy warns that old releases could not be pruned, see
  [The sandbox's Python packages, and root-owned release leftovers](#the-sandboxs-python-packages-and-root-owned-release-leftovers).
- Auxiliary services such as title generation and summarization can fail independently without
  necessarily blocking core chat.
- Admin configuration can override selected runtime values after boot; the environment remains the base
  layer, not always the final one.

## Upload Body Size

Production builds patch adapter-node so the default `BODY_SIZE_LIMIT` becomes `100M`.

You can still override it explicitly:

- `BODY_SIZE_LIMIT=100M` to match the current default
- a higher value if your deployment needs more headroom

Keep it at or above the application’s current 100MB upload cap so multipart requests are not rejected at the transport layer first.

## Routing coverage + sandbox infrastructure

Two extra host services back the `map_route` tool and the file-production sandbox. They are
installed once, as root, from a checkout of this repo:

```bash
sudo bash deploy/install-routing-infra.sh
```

- `alfyai-docker-proxy.service` — a filtered Docker API (tecnativa docker-socket-proxy) on
  `127.0.0.1:2375`. The app talks to it via `DOCKER_HOST=tcp://127.0.0.1:2375`, so the app user
  never needs docker-group (root-equivalent) access. Only containers/images/exec/start/stop/delete
  are allowed; volumes, networks, swarm, system and build are denied.
- `nominatim.service` — a self-hosted Nominatim geocoder on `127.0.0.1:8089`. The first start
  imports the Hungary extract (20–60 minutes); the routing regions directory is mounted at
  `/regions` so on-demand regions are added to the same database.

After the script finishes, add to `shared/.env` and deploy (or restart the app):

```
DOCKER_HOST=tcp://127.0.0.1:2375
GEOCODER_BASE_URL=http://127.0.0.1:8089
ROUTING_ON_DEMAND_ENABLED=true
ROUTING_REGIONS_DIR=/home/services/routing-regions
ROUTING_GEOCODER_IMPORT_CONTAINER=nominatim
ROUTING_LEGACY_REGION_ID=hungary
```

On-demand regions are managed from Settings → Administration → Routing coverage, or via
`/api/admin/routing-regions`. Each region runs in its own `alfyai-ors-<region>` container
(published on `127.0.0.1:8300-8399`), is stopped after `ROUTING_REGION_IDLE_MINUTES` without use
and restarted on demand.
