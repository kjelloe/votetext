# VoteText — Plan to Production

_Last updated: 2026-12-24 (coverage and UX pass: API group AL, 20 more browser tests, accessibility fixes, Q34 decisions; 2026-12-22 user-scenario review; V.7 voice studio page for a voice actor committed 38ff968 on 2026-12-22; Phase L.1–L.5 Norwegian interface done; UC-34 line links, UC-35 visitors with name masking, Phase W meeting readiness, lockdown and offsite backup pull on 2026-12-19; short guide video, TUTORIAL_HIDE and Show N lines around on 2026-12-16; UC-29–UC-32 on 2026-12-15; earlier: Phase K complete incl. K.4; Phase V.1–V.3 built for English plus the Oslo scenario; Phase 4 design pass and Phase D dark mode done; videos shipped with the app; header below is the 2026-10-03 review context)_

A full review on 2026-10-02 found access, correctness and security gaps, spec features
with no UI, and a tutorial script describing behaviour the app does not have. Phases 1,
2 and 3 were implemented, committed and deployed on 2026-10-20/22; the header line above
and the test status below describe the current state.

Test status on 2026-12-24: **439 node tests** (356 API + 45 unit + 20 frontend contract + 9 migration + 9 deploy contract) and **160 Playwright e2e tests** in 35 files green (three projects: Firefox desktop, Chromium phone, Chromium with a fake microphone for the voice studio). The e2e suite was reviewed story by story on 2026-12-22: four stories are walked fully through the UI, the rest partly (URL jumps, API set-up); the five highest-risk gaps got tests (`auth.spec.js`, non-owner voter, supervisor moderation seen by a voter, the supervisor's toolbar click path with thresholds, the FAILED banner and the overlap refusal), the remaining step gaps are listed under *Known limitations* in `specs/test-plan.md`.

**2026-12-16 (first member suggestion, via UC-32):** a short guide video (`npm run tutorial -- howto`, chapter 6 alone, listed first), `TUTORIAL_HIDE` for the generic English tutorial, and *Show N lines around* + *Go to document* on the proposal page (`PROPOSAL_CONTEXT_LINES`, Opus-verified page walk). **2026-12-18:** Phase L.1 — Norwegian interface for the proposing flow (`public/i18n.js`, `t()`, header NO/EN toggle, `DEFAULT_LANG`), plan and glossary in `specs/localization-plan.md`; L.2 the same day (whole client). **2026-12-19:** L.3 (server messages translated on the client, patterns for numbers and names, Norwegian login email), the tutorial chapters made label-free (id/class/href; export/print buttons got ids) after the first Norwegian-interface render failed on an English word, the full Oslo Norwegian video and the short guide re-rendered over the Norwegian interface; L.5 (`DEFAULT_LANG=no` on production) done by the owner the same evening. **2026-12-19 (later):** UC-34 link to a line (`#/documents/:id/line/:n`, line-number click copies it, `?line=N` on the lines route, mark until the reader acts, return-after-login for cold links); Opus scale review of the activity path for a 300-member meeting, then Phase W built the same evening. **2026-12-19 (second member suggestion):** UC-35 — visitors get no Export menu and a *Propose a change* button that leads to the login card with a hint and back; a signed-in reader without a record now falls back to `viewer` on an `allow_anonymous_view` document (found by the e2e test: the visitor who logged in was denied); after the Opus review the fallback is marked (`req.visitorView`) so that reader gets exactly the visitor payload and no activity feed or resolved text, and the login hint is cleared when the router leaves `#/login`. Open for the owner: show the button only when `default_access` allows proposing (needs the value in the visitor payload). The same evening a Sonnet review of `specs/user-stories.md` against the live labels fixed six stale steps (auto-submitting code, Skip for now, ← Back to document, Share modal Copy and the full checkbox label, closed-document note), rewrote the roles section (site roles, seven document levels, visitor) and added US-16–US-20 for flows the specs already covered (close/reopen, moderation, manage access, create a document, variant of a proposal) with a spec-file column in the coverage map. **2026-12-19 (third member request):** visitors see proposer, commenter and relation names masked on the server (`maskAuthors`, first letter + five asterisks, organisation dropped, owner name kept, tooltip «Log in to see who proposed this»); decisions: fixed-length mask, anonymous only (signed-in readers without access see names), the shared proposal link masked too, organisation hidden. **2026-12-19 (operations):** `scripts/backup-pull.sh` (`npm run backup:pull`: fresh VACUUM INTO on the server, rsync of the backup directory to `~/votetext-backups`, integrity check) and `scripts/lockdown.sh` (`npm run lockdown -- on|off|status`: MAINTENANCE file in the data directory → 503 + bilingual notice for everyone, /healthz exempt, client reloads into it); the first pull must be run by the owner — the deploy key has a passphrase, asked once per run since `deploy.sh`, `backup-pull.sh` and `lockdown.sh` multiplex their SSH calls over one master connection (ControlMaster, EXIT trap).

**2026-12-15 (owner's requests while reviewing the Norwegian video):** UC-29 **Edit text** on a draft without proposals (`PUT /documents/:id/text`, re-split like creation, paged markdown for auto-paged documents) so line numbers can be made to match the printed source; `skip_empty_pages` document setting (on by default: the reader opens on `first_text_page` instead of an empty cover page, checkbox in Settings). API group AH (6), two more lifecycle e2e tests. UC-30 basic markdown look in the reader (headings `#`–`####`, bold, italic; markers kept and dimmed so offsets, diffs and the resolved text are untouched; `resolveSelectionOffset` made robust to child nodes; `<br>` in a line = a break under one number, written as a trailing `\` continuation in the paged markdown, import/export round trip exact), `markdown.spec.js`. UC-31 **Export** menu in the document header: proposals as CSV in the Oslo Høyre submission-form columns (all / mine), text as markdown for admins; `_csvCell` moved to app.js as the shared `csvText`/`downloadFile`; `export.spec.js`. Documents with a `default_access` level are now listed for every signed-in member (`VISIBLE_DOCUMENT_IDS_SQL`), reversing the 2026-10-02 link-only decision now that members sign up themselves; AH7, access.spec.js. Proposal page: *Show N lines around* (PROPOSAL_CONTEXT_LINES, default 3) + *Go to document* built 2026-12-16 on the owner's request (a single-word deletion was hard to place). First suggestion received 2026-12-16 (a member needed the whole tutorial to learn how to select text): `npm run tutorial -- howto` releases chapter 6 alone as the short guide, listed first; `TUTORIAL_HIDE` keeps the generic English tutorial off the list for now. He also asked for Norwegian labels in the proposing dialogs: sized at ~48 strings for that flow alone, ~330 for the whole app plus ~90 server messages; the owner chose the whole app on 2026-12-16; plan in `specs/localization-plan.md` (Phase L). UC-32 improvement suggestions (floating button, `POST/GET /api/suggestions`, Feedback page for superadmins with markdown download; **new table `suggestions` in schema.sql — the first schema change since 2026-10; `scripts/deploy.sh` runs the migration itself, locally run `npm run migrate` once**); group AI, `feedback.spec.js`. **Later (owner, 2026-12-15): a group setting or a pre-approved email list per document, so that not every default-access document is visible to everyone who signs in — only when there are more documents.** Today the only limit is `default_access` left unset (invite only) on documents that should stay private.
At the time of the 2026-10-03 review: 329 node (273 API + 30 unit + 12 frontend contract + 8 migration + 6 deploy contract) and 65 e2e.

Effort labels are rough estimates: **S** under an hour, **M** about half a day,
**L** a day or more.

---

## Decisions (all made 2026-10-02)

| Topic | Decision |
|---|---|
| Deploy layout | In place under `/opt/votetext`, no server change. Rollback = redeploy an older commit (code only; the database is not migrated backwards). |
| Deploy template | `cloud-init-example.yaml` brought in line with the new script. |
| Overlapping winners | Refuse to resolve when two overlapping proposals both pass. |
| Activity log schema | Approved: new action types for the unlogged mutations. |
| Q1 Profile modal | Show it when the name is empty or still equals the email prefix. |
| Q2 Activity metadata | Redact previous comment text and invitee emails below supervisor. |
| Q3 Draft text editing | Correct the wording now; build the feature later. |
| Q4 Default-access documents | Stay link-only; say so in UC-5 and the tutorial. |
| Q5 "Propose change" button | Correct US-4 and the script; do not build it. |
| Q6 Open registration | Env switch: `SIGNUP_MODE=invited` plus `SIGNUP_ALLOWLIST`. |
| Q7 Untallied proposals | Block resolve until each has a tally or is marked not voting. |
| Q8 Author comment deletes | Add `comment_deleted` with the other new actions. |
| Q9 Deploy script home | Commit a sanitised `scripts/deploy.sh` reading the host from a gitignored `deploy.env`; private files go in `votetext-ops`. |

| Q10 Outcome label | Neutral **RESOLVED** when no overall document vote was recorded (the non-blocking half of the recommendation). |
| Q11 Tallies visible | Leave — the count happens in the room. |
| Q12 Author delete | Refused while a moderator has the comment hidden. |
| Q13 Proposal numbers | Assigned by the server by creation order across all proposals, gaps allowed. |

---

## Done 2026-10-02

### Phase 1 — backend fixes

| ID | Fix | Test |
|---|---|---|
| A1 | Draft rule on `/variants/:id/comments`, `/votes`, `/relations` — every sub-route loads the document through one `getDoc()` | AA2 |
| A2 | Activity feed and document list share one visibility rule; drafts and deleted documents no longer surface | AA3 |
| A3 | Final-voting preview applies the proposals whose tallies currently pass | AA10, unit |
| A4 + Q7 | Resolve gate: 422 and nothing written when passing proposals overlap or a voteable proposal has no tally | AA11, unit |
| A5 | Proposer withdraw only while the document is `draft` or `open`; Edit/Withdraw hidden afterwards | AA8, AA12, e2e |
| A6 | A root with active children cannot become a child; `vote_order` and `parent_variant_id` are type-checked | AA9, AA18 |
| A7 | Page cap returns 400; `lines_per_page` must be a positive integer | AA7 |
| A8, A9 | Vote retract needs voter access and logs only a real retraction; relations need proposer access | AA5, AA6 |
| B1 | Codes from `crypto.randomInt`; code invalidated after `OTP_MAX_ATTEMPTS` wrong tries; a new code does not reset the count; 20 wrong codes and `RATE_LIMIT_MAX` requests per client address; input length checks; expired OTPs and sessions purged daily | AA13, AA21–AA23 |
| B2 | `previous_text` and invitee `email` stripped from activity metadata below supervisor | AA4 |
| B3, B5 | Invite email escaped and rate-limited; all mail through `lib/mail.js`; app loads without a key, production refuses to boot without one | unit, by hand |
| B6, B7 | JSON 404 for unknown `/api/*`; `GET /healthz`; `SIGNUP_MODE=invited` | AA15, AA14 |
| C2, C3 | Multi-step mutations in transactions; comment delete uses `resolveAccessLevel` | existing |

### Phase 2 — schema and migration

| ID | Change | Test |
|---|---|---|
| T3 | `tests/migrate.test.js` with three historical schema snapshots in `tests/fixtures/`. **It showed the old `scripts/migrate.js` crashed on a database created from the first schema** ("table variants_new has 21 columns but 23 values were supplied") and left it half-migrated | 8 tests |
| — | `scripts/migrate.js` rewritten: reads `schema.sql`, creates missing tables and indexes, rebuilds any table whose definition differs (rows copied by column name, sequences kept), all in one transaction; leaves a table alone when the database is newer than the code. `schema.sql` is now the only file to edit for a schema change | same |
| C1 + Q8 | Seven new actions in the `activity_log` CHECK and logged in the routes: `document_deleted`, `document_data_copied`, `user_access_changed`, `user_access_removed`, `variant_share_changed`, `variant_relation_added`, `comment_deleted`; icons for all fourteen newer actions | AB1–AB7 |

### Second review round — fixed

Found by two independent read-only reviews (backend diff, whole frontend). Each fix
below was confirmed before and has a test.

| Finding | Fix | Test |
|---|---|---|
| **Stored XSS**: `POST /documents/:id/variants` accepted non-numeric `char_start`/`char_end`, and the proposal page put `char_start` into the page unescaped | Offsets must be integers; the diff fallback is escaped | AA16 |
| **Wrong document changed**: click handlers stayed on the persistent modal node, so "Change status" (and "Remove access") also acted on a document whose modal had been opened earlier | Every modal gets a fresh content node; backdrop close no longer breaks after the first click | e2e regression (fails without the fix) |
| **Reply and Edit stopped working** after the comment thread re-rendered (handlers attached again on each refresh) | Thread is wired once | e2e regression (fails without the fix) |
| **Insert proposals deleted the selected text** at resolve, while the proposal page showed it kept | An insert is a point at `char_start` in the merge and the overlap check | unit ×2 |
| **Dead end**: a document without overlapping proposals could not reach final voting from the browser | "Ready for final voting" shown in the no-conflict state; status modal offers `final_voting → voting / resolved` | e2e regression |
| Children of a proposal that left the vote vanished from every view but still blocked resolve | Children are released when the parent is rejected, withdrawn or hidden | AA17 |
| Hidden proposals still readable through `/comments`, `/votes`, relations of siblings and both activity feeds | 404 below supervisor everywhere; feeds filtered | AA19 |
| Blocked proposer could still edit and share their proposal | Access check on both | AA20 |
| Wrong-code counter was reset by requesting a new code (65 guesses per 15 min instead of 25); one address could lock any email out indefinitely; rate-limit maps grew without bound | See B1 above | AA21–AA23 |
| Selecting text inside a highlighted line navigated to the existing proposal | Click ignored while text is selected | e2e regression |
| "Send code" stayed disabled after "Use different email" (needed after the new 429) | Form reset on back | e2e regression |
| "Author's" comment filter never matched | Uses `proposed_by` | — |
| CSV export: no protection against spreadsheet formulas in titles and text | Cells starting with `= + - @` are prefixed with `'` | — |
| Invited mode leaked account existence by response time; a failed login email surfaced the mail provider's error text | Mail not awaited in invited mode; generic 502 message | — |

### Phase 3 — UI gaps and review findings (2026-10-03)

| ID | Done |
|---|---|
| U0 | `openAccessModal` moved to `review.js` (app.js 1931 → 1856 lines) |
| U1, R1 | Every write control gated with `hasLevel(doc, level)` on `doc.my_access_level`, both ways: supervisors get Change status (voting-cycle transitions) and Mark as Resolved; viewers lose Propose, the comment form, Fork and get disabled vote buttons with a note; review/conflict/final-voting pages refuse below supervisor |
| U2 | Status modal offers `final_voting → voting / resolved` |
| U3 | Profile modal shows when the name is empty or still the email prefix; `profile.spec.js` no longer edits the database |
| U4 | Access modal: level dropdown and Block/Unblock per row (admin) |
| U5, U6, U7 | "based on #N" / "forked as #M" on proposals; Delete document in the settings modal; tooltip on highlighted lines |
| U8 | Walkthrough banner listing overlapping winners and missing tallies, updated on every save |
| R2, R3 | 401 → sign-out and login page; `startSession()` after an in-tab login |
| R4 | Proposal page fetches every page it spans before cutting the original text |
| R5 | Children sorted by order; badges by position; group line range from all items; progress counts skipped children; threshold change refreshes the parent/child state; unassigned proposals drawn once; inserts show "Inserted at … nothing removed" |
| R6 | Q10, Q12, Q13 as decided (`proposal_num` from the server) |
| R7 | Selection captured on `selectionchange` (touch, release outside the panel); element-anchored selections resolve to line edges; trailing newline trimmed |
| R8 | Phone: nav wraps under the logo at ≤480px; review layout stacks at ≤768px |
| R9 | Proposal cards focusable (Enter opens); conflict ordering with + root / ↑ ↓ / child of… controls |
| R10 | Toast double-escape, own actions in the badge, countdown reload loop (polls the server instead), textarea leading newline, review page jump clamp, re-renders through the router, dead `?page=` code, access-modal document listener |
| B4 | CSP, nosniff, DENY framing, referrer policy, HSTS in production, no `X-Powered-By`; the one inline handler converted; unused Google Fonts preconnect removed |
| T2 | 13 new browser tests: `supervisor.spec.js`, `moderation.spec.js`, `access.spec.js`, `document.spec.js`, `fork.spec.js` |

### Third review round (2026-10-03) — fixed

An independent read-only review of the phase 3 diff found: a voting countdown could be
scheduled on a non-open document (`final_voting → voting` through the countdown form),
leaving a schedule nothing could fire or cancel — now 400 on the server and the form only
appears for open documents (AA26); Reply shown to viewers; the 401 sign-out left a modal
open; the access modal had no error path and restored the wrong Block/Unblock label;
closing the profile modal with × stranded the user on the login view; a drag that ended
outside the text panel lost the selection; the stacked review layout kept a sticky text
panel over the proposals; the wrapped phone header kept its fixed height; "+ root" could
create duplicate orders; `viewResolvedText` re-rendered outside the router (the likely
flake); two e2e assertions passed before the page rendered. All fixed; the supervisor
resolve test is now self-contained and asserts the status response.

Noted, not changed: Delete, Copy and Withdraw are owner-only in the UI although the API
also allows superadmin / any document admin.

### Deploy tooling round (2026-10-03)

- `scripts/deploy.sh` tracked (Q9), settings in gitignored `deploy.env` with a tracked
  `deploy.env.example`; `ssh-deploy.sh` is a one-line wrapper. `--check` hardening audit.
  Service-user support for the hardened layout.
- `cloud-init-hardened-example.yaml` next to the simple template.
- `tests/deploy.test.js` (6 contract tests in `npm test` then, 9 now): every `sudo` in the script is
  allowed by the hardened sudoers, embedded scripts parse, placeholders documented,
  unit hardening lines present, `deploy.env.example` complete.
- `npm run test:deploy`: the local stand-in harness, now in the repo
  (`tests/deploy/run-local.sh`, eight scenarios, all passing).
- `.github/workflows/ci.yml` (B.3): `npm test`, then Playwright.
- Omission found and fixed: `data/` is gitignored, so on a fresh checkout (CI) the test
  suites could not open their databases — tests now create the directory and
  `data/.gitkeep` is tracked.

### Deploy and docs

- `scripts/deploy.sh`: committed files only, tests first, refuses a dirty tree, backup,
  migrate, `/healthz` check, automatic restore; deploying a commit older than the live
  one skips the migration; `--no-migrate` flag. Exercised end to end against a local
  stand-in server; **never run against the live server**.
- `cloud-init-example.yaml`, `.env.example`, README, ARCHITECTURE, CLAUDE.md,
  `specs/` (use cases incl. new UC-21, user stories, test plan groups AA and AB,
  manual validation, both tutorial scripts), the three `.claude/commands` skills and
  `howot-host-service.md` updated.

---

## Before launch

Everything that must happen between now and declaring the public server open, in
order. "You" = things only the owner can do; the rest can be prepared by Claude.

### A. Ship phases 1–3 (you)

**Done 2026-10-20:** `efc032c` (main) deployed with `./scripts/deploy.sh --env`; fresh database
(no earlier production data); certificate obtained; `client_max_body_size` set; `--check`:
all public checks OK. Open from the audit: no backup cron on the VM (add
`/etc/cron.d/votetext-backup` from the template and take one backup by hand), pending
reboot, and the known simple-layout warnings (B.1, B.2). Browser smoke test (A.6) still to do.
Server-side gotcha met: `~/.npm` was root-owned from old sudo installs — `chown` fixed it.
Second gotcha: sqlite3 3.46.1's `.backup` dot-command fails with "cannot open" under
`/home/kjelloe` (root-owned home, `/tmp` works); `VACUUM INTO` works. Deploy script, both
templates and docs now use `VACUUM INTO` (2026-10-20) — the live cron line must be replaced
to match, and the first manual backup was taken with it.


1. Phases 1–3 are committed (f0e80c5, f4f7b5d). Still untracked and needed (2026-10-20):
   `.env.example`, `scripts/deploy.sh`, `.github/workflows/ci.yml`, `data/.gitkeep` —
   `git add` them with the staged changes; `tests/deploy.test.js` and CI fail without
   `scripts/deploy.sh`. Also commit `src/server.js` (loopback bind). `npm audit fix` is done (0 vulnerabilities). Readiness check
   2026-10-20: 329 node tests, 8 harness scenarios, 65 e2e all green (local Node is now 22 —
   `npm rebuild better-sqlite3` was needed once). Deploy from `main` after merging `dev`
   so the SHA in `.deployed-version` is on the main branch.
2. `./scripts/deploy.sh --dry-run`, then `./scripts/deploy.sh --env`. The first deploy rebuilds several
   tables on the live database to match `schema.sql`; the script backs the database up
   to `~/backups/votetext-predeploy-*.db` first and restores it if the health check fails.
   There is no production data to preserve (owner, 2026-10-20): whatever database is on
   the server is migrated or, if none, created with `init-db.js` — either way nothing to
   rehearse.
3. Remove the files the script lists as left over from earlier rsync deploys in
   `/opt/votetext` (`.git`, `archive/` with its key files, the zip, tests).
4. **After `~/first-deploy.sh`, on the server** (only if the VM predates the current template —
   both templates now ship the line): add `client_max_body_size 2m;` inside the `server {}`
   block of `/etc/nginx/sites-available/votetext` (certbot has split it into an HTTPS and a
   redirect block by then — put it in the HTTPS one), then `sudo nginx -t && sudo systemctl
   reload nginx`. Without it nginx rejects uploads above 1 MB with 413 before the app sees
   them. `./scripts/deploy.sh --check` reports `nginx client_max_body_size set` once done.
5. `.env.prod` — done 2026-10-20: unread keys removed, header points at
   `./scripts/deploy.sh --env`, `SIGNUP_MODE=open` (C.3 decided), `RATE_LIMIT_MAX=100` /
   `RATE_LIMIT_WINDOW_MS=60000` kept. The first deploy must therefore use `--env`.
   Optional, both default sensibly: `VOTING_COUNTDOWN_DEFAULT_MINUTES`, `TOAST_DISMISS_SECONDS`.
   Also done 2026-10-20: the app binds to 127.0.0.1 in production (`src/server.js`), so the
   audit's loopback line is OK without relying on ufw; `game-ops/.gitignore` now keeps
   `votetext-ops/server/deploy.env`.
6. Smoke test on the live domain: request a code, receive the email, sign in, open a
   document, `https://votetext.kjell.solutions/healthz` → `{"ok":true}`.

### B. Hardening that should not wait for the design pass

| # | Item | Who | Effort | Why before launch |
|---|---|---|---|---|
| B.1 | **Offsite backup.** Nightly `rsync` of the backups to a Hetzner Storage Box; one restore rehearsed end to end. Step-by-step guide written 2026-10-22: `ops/notes/harden-live-vm.md` Part 4 *Manual offsite copy built 2026-12-19: `npm run backup:pull` pulls every backup to the owner's machine; the nightly Storage Box cron is still open.* | you | S–M | Both backups live on the VM today |
| B.2 | **Dedicated service user.** Prepared 2026-10-03: `cloud-init-hardened-example.yaml` + `scripts/deploy.sh` support. Decision 2026-10-22: convert the live VM in place (two-day-old box, tiny DB, no DNS/cert churn) — step-by-step guide in `ops/notes/harden-live-vm.md` Parts 1–3 (admin account first, then service user + locked unit + limited sudoers, then drop the deploy user's full sudo). Security review 2026-11-18: T2.1–T2.3 land through this item; the guide's unit and sudoers blocks carry the patched rules | you | M | The app runs as a passwordless-sudo user today |
| B.3 | **CI.** Done 2026-10-03: `.github/workflows/ci.yml` runs `npm test`, the deploy harness, then Playwright (Firefox desktop + Chromium phone project since 2026-10-29) with the report uploaded on failure. Check the first run on GitHub after pushing | you (push, watch) | S | Tests only run when someone remembers |
| B.4 | **Tracked deploy script** (Q9). Done 2026-10-03: `scripts/deploy.sh` is tracked, settings in the gitignored `deploy.env` (`deploy.env.example` tracked), `ssh-deploy.sh` is a one-line wrapper. Private files (`cloud-init.yaml`, `.env.prod`, `deploy.env`, `ssh-connect.sh`, `dev-prompts.md`) now live in the private `game-ops` repo under `votetext-ops/`, symlinked back via `ops/` (gitignored). Open: `game-ops/.gitignore` has `*.env`, which would drop `deploy.env` — add `!votetext-ops/server/deploy.env` | you | S | Private ops files have no history or backup |
| B.5 | **Private `cloud-init.yaml`**: re-derive it from the hardened template (fill the placeholders) rather than patching the old copy | you | S | A rebuild would otherwise diverge |
| B.6 | **Run `./scripts/deploy.sh --check`** after the first live deploy and after B.1–B.5; every line should be OK | you | S | The audit is the control that the above actually happened |

### C. Operational checks (you, on the live VM)

- [ ] C.1 `sudo certbot renew --dry-run` succeeds; `systemctl list-timers` shows the certbot timer
- [ ] C.2 `ls ~/backups` shows a file from last night (the 03:00 cron)
- [x] C.3 `SIGNUP_MODE` decided 2026-10-20: `open` (anyone can sign up); switch to `invited`
      + `SIGNUP_ALLOWLIST` later if the group should be closed
- [ ] C.4 Unattended security upgrades on (`unattended-upgrades` package, `apt` auto-reboot
      window outside meeting hours)
- [ ] C.5 `journalctl -u votetext` shows no `[otp] Email send failed` lines after the smoke test
- [ ] C.6 `.env.prod` is backed up somewhere other than the VM (it holds `SESSION_SECRET`)

### D. Product gates

- [ ] D.1 Visual design pass done and the full e2e suite green afterwards (phase 4)
- [ ] D.2 Manual validation signed off — every row of `specs/manual-validation.md` (phase 5)
- [ ] D.3 Tutorial recorded, or decided it is not a launch blocker (phase 6)
- [ ] D.4 `npm run seed-demo` data removed from the production database if it was ever used
      there (check `SELECT email FROM users WHERE email LIKE '%@demo.votetext'`)

A and B can run in parallel with the design pass; C after the first live deploy; D last.

---

## Security review 2026-10-21 (live efc032c; three independent read-only reviews, every finding verified in code)

No way was found for a user without a login, or without access to a document, to read a
document's text or to change or delete anyone else's data. The core (`resolveAccessLevel`,
sessions, CSRF posture, soft delete, mass assignment, headers) is clean. What remains is
abuse of open sign-up, a few routes that skip a companion check, and missing size caps.

### S1 — Fix before wider use (abuse by any self-registered account)

| # | Finding | Where | Fix |
|---|---|---|---|
| S1.1 | **No size caps**: `title`, `description`, variant `new_text`/`rationale`, comment `text`, `display_name`/`organization` and the `settings` blob accept anything up to the 2 MB body limit; `POST /documents` has no cooldown; `POST /variants/:id/fork` has **no cooldown** (only direct proposals do) | documents.js POST/PATCH, variants.js fork + comments, auth.js profile | One `limits` helper: title 200, description 2 000, new_text 50 000, rationale 5 000, comment 5 000, name/org 100, settings keys whitelisted; apply the variant cooldown to fork; 10 documents/hour per user |
| S1.2 | **copy-data onto itself** doubles a document's variants per call (14→28→56…), no throttle | documents.js copy-data | Reject `target_doc_id == id`; treat as a mutation with the variant cooldown |
| S1.3 | **Sign-in email flood**: 100 code requests/min per IP, 5 per address, no global budget; no nginx `limit_req` on the live VM | auth.js `ipLimit`; cloud-init (simple) | Per-IP limit for `request-otp` alone (5/min), a process-wide send budget (e.g. 300/h), and the hardened template's nginx `limit_req` on the live site |
| S1.4 | **Invites as a spam channel**: any account creates a document and invites any address; a new address gets a user row and an email whose plain-text body embeds the attacker's unbounded `display_name` and title; 20/h per account, accounts are free. In `invited` mode this also bypasses the allowlist | documents.js POST /access | Fixed plain-text template (no user text), name cap (S1.1), invite limit per IP as well as per user; in `invited` mode only allowlisted addresses get a user row |
| S1.5 | **User directory dump**: `GET /api/auth/search?q=` needs only a login and returns `email` for any 3-character substring, 10 per query | auth.js search | Exact-email match only, or restrict to users sharing a document with the caller; drop `email` from the result |

### S2 — Access gaps (moderation and draft rules bypassed by one route each)

| # | Finding | Where | Fix |
|---|---|---|---|
| S2.1 | **Fork reveals a moderator-hidden proposal**: `POST /variants/:id/fork` never calls `hiddenFrom`, copies `new_text`/title/range and returns them (ids are sequential) | variants.js fork | `hiddenFrom` → 404; also refuse withdrawn/rejected/not_applicable/merged originals |
| S2.2 | **Settings unvalidated on create**: `POST /documents` stores `default_access:'admin'` (PATCH caps it at voter) → every logged-in user becomes admin of that document; bad `majority_threshold` later blocks PATCH | documents.js POST | Share the PATCH validation |
| S2.3 | **Share link survives `open → draft`** and ignores blocks: `allow_anonymous_share` short-circuits the document check | variants.js GET | Require `doc.status !== 'draft'` even when shared, or clear the flag on the transition to draft |
| S2.4 | **Blocked users keep editing/deleting their comments** for the edit window: comment PATCH/DELETE check authorship only | comments.js | Author path also needs `hasDocLevel(req, variant.document_id, 'commenter')` |
| S2.5 | **Hidden-comment placeholder leaks `user_id`/`hidden_by`** below supervisor | variants.js comments list | Null those fields too |
| S2.6 | **Author can withdraw a hidden variant** (DELETE lacks `hiddenFrom`; `/share` answers 403 where GET answers 404) | variants.js DELETE, share | `hiddenFrom` → 404 in both |

### S3 — Hygiene

| # | Finding | Fix |
|---|---|---|
| S3.1 | 500 responses echo `err.message` (e.g. SQLite constraint text) | `status === 500 ? 'Internal server error' : message` in errors.js |
| S3.2 | Profile fields untyped: `null` → 500, numbers stored as text | `typeof === 'string'` + cap (S1.1) |
| S3.3 | Earlier sign-in codes stay valid until expiry (up to 5 live codes) | Mark older codes used on each new request |
| S3.4 | Invite link falls back to the `Host` header when `VOTETEXT_URL` is unset (set in `.env.prod`, so not live today) | Add `VOTETEXT_URL` to the production boot check |
| S3.5 | Anonymous readers of `allow_anonymous_view` documents get `d.*` (settings blob, `resolved_text`, owner organisation) and per-voter identities from `/votes` | Whitelist fields in `GET /documents/:id`; decide whether ballots are open (today: yes, by design?) |
| S3.6 | `/relations` answers 422 vs 404 before the access check — existence oracle on other documents' variant ids | Reorder checks |
| S3.7 | Voting on withdrawn/rejected variants is accepted (tallies polluted, resolution unaffected) | Reject unless `status IN ('pending','conflict')` |

Effort: S1 ≈ M (one limits helper + rate-limit helper + nginx line), S2 ≈ S (six one-to-three-line changes), S3 ≈ S. Each fix gets an API test in a new group AC.

---

## Phase M — Proposing and browsing on phones (designed 2026-10-23; Q19–Q25 decided as recommended; M.1 committed dbdbeb2, M.2 + M.3 done 2026-10-30, committed 1220fd9 on 2026-11-13)

**Trigger:** a user test with the Oslo Høyre programme (23 pages, 840 lines) on a phone. Reading works;
proposing does not: the only **Propose** button sits in the sidebar, which on phones stacks *below* the
whole text panel, so after selecting a sentence the user has to scroll away from it. Variants of an
existing proposal can only be started from the proposal page. After submitting, the app leaves the
document for the proposal page, so "scroll on and propose as you go" means Back after every proposal.

### What exists today (facts the design builds on)

- Selection capture already works on touch (`selectionchange`, phase 3) and stores `pendingSelection`
  with exact character offsets; the sidebar button just reads it.
- The modal is a centred box (`#modal-overlay`/`#modal-box`, max-height 90 vh); phones get the same box.
- Fork = `POST /variants/:id/fork` creates a `based_on` child with the parent's range; allowed on
  `pending`/`conflict` proposals (same rule the proposal page uses for its Fork button).
- Proposal list: server returns document order with `line_start/line_end/page_start/page_end`,
  `comment_count`, vote tallies — no `my_vote`. Sidebar filters: All / On-page / Top N % (by vote count).
- Proposal page has Back-to-document (restores page + line) and comment sorting, no next/previous proposal.
- `public/app.js` is at 1 900 lines; the 2 000 cap means new frontend code goes into a new file
  (`public/selection.js`) and the editor-only views move to `review.js` first (the split planned in memory).
- Playwright runs Firefox only; Firefox cannot emulate touch or mobile. Layout can be tested by viewport
  size; real touch selection needs a Chromium project (no new npm dependency, one more browser download in CI).

### Design

**M.1 Selection toolbar.** When a proposer+ on a document that accepts proposals selects text inside the
page, a small floating bar appears anchored to the selection rectangle: **Propose**, and **Variant** when
the selection overlaps a forkable proposal (one → "Variant of #N"; several → a chooser). Mouse: bar above
the selection (editor convention). Touch: bar *below* the selection, because iOS and Android draw their own
callout above it; flips when there is no room. Shown after the finger lifts (`pointerup`/`touchend` plus a
short debounce while handles are dragged), repositioned on scroll, hidden when the selection collapses.
The sidebar **Propose** stays as the keyboard/desktop path and keeps the e2e hooks.

**M.2 Inline sheet and stay-in-place.** The modal gets a sheet mode: on ≤768 px it anchors to the bottom
(rounded top, 85 vh max, scroll inside, safe-area padding, follows the keyboard via `visualViewport`);
desktop keeps the centred box. While the sheet is open the selected lines keep a temporary highlight, since
focusing the textarea collapses the native selection. The Variant sheet shows the parent proposal (number,
title, its text) above the fork form, text prefilled. After submit the sheet closes, the current page and
sidebar re-render with the new highlight, scroll position is kept, and a toast "Proposal #N added · Open"
offers the proposal page. Same behaviour on desktop for consistency (Q19).

**M.3 Browsing proposals in an order of your choice.** The sidebar's three buttons become *filter* (All ·
This page) plus *sort* (Document order · Most discussed · Most voted · Newest), compact `<select>`s on
phones, segments on desktop, remembered per device. "Top N %" folds into *Most voted*. On phones a sticky
bottom bar "N proposals · Propose" opens the proposal list as a sheet with the same controls, so the list is
reachable from any scroll position; tapping a card opens the proposal page as today, whose Back already
returns to page + line. The proposal page gains **‹ Previous / Next ›** following the chosen order, so a
voter can walk the whole set on either device. Optional (Q23): a *Not yet voted by me* filter, which needs
`my_vote` added to the list query.

**M.1 done 2026-10-29:** `public/selection.js` (202 lines) — `wireSelectionToolbar` called from `viewDocument` under the `#propose-btn` rule; bar shown on pointer/finger lift or 350 ms after the last `selectionchange`, above for mouse, below for touch, flipped and clamped to the viewport, repositioned on scroll/resize, `data-placement` for tests; **Variant of #N** / **Variant…** chooser under the proposal page's `canFork` rule; `openForkModal` moved out of `viewVariant` (app.js 1 514 lines). Playwright gained a Chromium `mobile` project (375 px, touch) scoped to `mobile.spec.js`; CI installs chromium too. Tests: 359 node, 79 e2e (`selection.spec.js` 6, `mobile.spec.js` 2). Omission pass 2026-10-30: the flip respects the sticky header, pointer state is tracked on the document (a drag may start outside the text panel), Escape hides the bar, tutorial cues now show the floating bar. Submit still navigates to the proposal page — that changes in M.2.

**M.2 + M.3 done 2026-10-30:** sheet mode by CSS below 768 px (`#modal-overlay` end-aligned, rounded 85 vh box with grab handle and safe-area padding), `wireSheetSupport()` in `selection.js` follows `visualViewport` and clears the `.line-selected` marks on close; `markSelectedLines()` keeps the captured lines blue while the propose/fork sheet is open; fork sheet shows the parent block; `openProposeModal`/`openForkModal` take `onCreated` → `viewDocument.onProposalCreated` re-fetches the list, rebuilds overlaps, re-renders lines + list in place and toasts "Proposal #N added · Open" (`showToast` accepts `{ href, label }`); the proposal page's Fork still navigates. M.3: `proposalPrefs()`/`sortProposals()`/`isUnvoted()` in `app.js`, two selects (filter All · This page · Not yet voted by me; order Document · Most discussed · Most voted · Newest) rendered into every `.proposal-controls-holder`, stored in `localStorage.vt_proposal_prefs`; `my_vote` added to `GET /documents/:id/variants` (group AE); phone `#doc-bottom-bar` ("N proposals" opens the list as a sheet, **Propose** under the `#propose-btn` rule); Prev/Next on the proposal page follow the stored order and skip voted ones under the voter filter. Retired: *Top N %* and `PROPOSALS_TOP_PERCENT` (server no longer returns `top_percent`). Decision taken on the way: selects on desktop as well as phones instead of segmented buttons — one control, keyboard-friendly, and the design pass restyles it. Noticed items from M.1 handled: a new selection outside the text panel now drops the captured range (sidebar button says "No text selected"); reduced-motion disables the bar/toast animation. app.js 1 584 lines, selection.js 255. Tests: 362 node, 84 e2e (`browse.spec.js` 3, `mobile.spec.js` 4). Still manual: keyboard/visualViewport behaviour and safe-area on real phones.

**Omission passes after M.3 (2026-10-30 and 2026-11-06):** the viewport meta gained `viewport-fit=cover` (without it every `env(safe-area-inset-*)` is 0 on iPhones) and the bar/sheet got side insets; a print rule hides the fixed overlays; a contract test ties both down. `votingOpen(doc)` in `app.js` is now the one client rule for "this user can still vote here" (signed-in voter+, document draft/open/voting — the server's rule on `POST /variants/:id/vote`): it gates the vote buttons, the *Not yet voted by me* option and the Prev/Next skip, which were previously offered on final-voting and resolved documents too. Changing a selector no longer drops keyboard focus (the controls are re-rendered; focus is handed back). The skills count tests from the runners instead of grep. app.js 1 592 lines. Tests: 362 node, 85 e2e (`browse.spec.js` 4).

**Q25 done 2026-10-23:** `openCreateDocModal`, `openDocSettingsModal`, `openStatusModal` moved to `review.js` unchanged (app.js 1 900 → 1 541 lines); its own commit; suites green.

**M.4 Ship — done 2026-10-30, as listed:** new `public/selection.js` (toolbar, sheet positioning, toast), `review.js` takes the
editor-only views out of `app.js` first, CSS for bar/sheet/sticky bar, API `my_vote` if Q23 says yes.
Tests: e2e for the toolbar with programmatic selection (as `proposal.spec.js` does) at desktop and
375 px viewports, the sheet flow end to end, sort/filter, Prev/Next; a Chromium mobile project for touch
if Q22 says yes. Docs: UC-24, user story US-4 amended, test-plan rows, manual rows for real-phone checks
with the programme. Order: M.1 → M.2 → M.3, each behind the full suite; the visual design pass (phase 4)
then restyles the new DOM rather than the old one. Left to the owner: commit, deploy Phase P + M together, then the real-phone rows in `specs/manual-validation.md`.

### Decisions (Q19–Q25, all as recommended on 2026-10-23)

| # | Question | Recommendation |
|---|---|---|
| Q19 | After submitting from the sheet: stay on the document with a toast, or go to the proposal page as today? On desktop too? | Stay, both devices; the toast's *Open* link keeps the old path one tap away |
| Q20 | **Variant** means a fork: the child keeps the *parent's* range even if the user selected a slightly different stretch. A different range is a new competing proposal (**Propose**). Agree? | Yes — that is what `based_on` means today; the toolbar explains it in the chooser ("Variant of #12 — same lines, different wording") |
| Q21 | Phone proposal list as a sticky bottom bar + sheet, or keep the stacked sidebar under the text? | Bottom bar + sheet |
| Q22 | Add a Chromium "mobile" Playwright project (touch, 375 px) for the toolbar and sheet tests? Adds a browser download to CI, no npm change | Yes, scoped to the new specs |
| Q23 | Add a *Not yet voted by me* filter (needs `my_vote` in the list)? | Yes — it is the voter's "where was I" |
| Q24 | Which statuses accept the toolbar? Today the sidebar button shows for proposer+ unless resolved/archived; the server decides the rest | Keep the same rule; the bar simply mirrors `#propose-btn` |
| Q25 | Do the `app.js` split (editor views → `review.js`) as the first step of this phase, or as its own commit before it? | Own commit first — pure move, full suite green, then M.1 |

## Phase P — Automatic page detection on import (2026-10-23, committed 1220fd9)

After a user test with the Oslo Høyre programme (variable numbered lines per page: title and
contents pages, 21 lines on page 3, 40 on page 4 …) the fixed `lines_per_page` import produced
wrong pages and line numbers. Decisions (as recommended): skip unnumbered lines by default with a
checkbox to keep them; store the source page number so VoteText pages match the printed document
(empty cover/contents pages included); keep `#`/`##` heading markers verbatim for a later view
option; superadmin only at first, opened to creators the same day. Done: `importPagedText`/`exportPagedText` in `src/lib/text.js`,
`lines_per_page: "auto"` on `POST /documents`, `GET /text?format=paged` for
**Copy**, `PATCH` refuses `lines_per_page` changes (422) for every document, proposals carry
`page_start`/`page_end` and the reader no longer derives pages from a line count, empty-page note,
*Auto* option + keep-checkbox + counts in the modal. `pdf2md.py` (doctools) `HEADING_L2_HEIGHT`
11.0 → 11.5: body text is 11 pt, so 789 of 836 lines had been tagged `##`. Tests: 357 node (unit
paged cases + group AD), 71 e2e (`paged.spec.js`). **Open for you:** commit, deploy, import the
programme and check page 3 starts at line 1 and page 4 at line 22.

## Phase S — Security hardening (designed and implemented 2026-10-21, deployed 2026-10-22 as 4485389)

**Done 2026-10-21 (Q14–Q18 as recommended):** S.A role `creator` (schema, `tests/fixtures/schema-2026-10-03.sql`,
`requireRole` on create + copy-data, `PATCH /api/users/:id/role`, `scripts/grant-role.js`, role dropdown
in `#/admin/users`, notice + hidden button for plain users, seeds/tests grant creator), S.B caps and quotas
(`src/lib/limits.js`, `src/lib/cooldown.js`, fork cooldown, 10 docs/h, 5 copies/h, self-copy refused, invite
limit per IP, fixed plain-text invite), S.C sign-in (10 code requests/IP/15 min, one live code per address,
300 mails/h budget → 503), S.D companions (fork/withdraw/share hidden → 404, settings validated on create,
draft/blocked share, blocked commenters, placeholder ids, relations 404, vote on closed → 422), S.E hygiene
(generic 500, `VOTETEXT_URL` required in production + audited, anonymous document trimmed, `/votes`
identities voter+ only), S.F docs/specs/skills. Tests: 346 node (group AC = 16), 67 e2e (`roles.spec.js`).
Review round (independent agent) fixed: Copy / Fork-as-new-document buttons now hidden for non-creators, fork and
vote buttons match the server's status rules, quotas no longer burn a slot on a refused request, invites refuse
with 503 before writing when the mail budget is gone, `seed.js` re-runs grant alice `creator`.
**Shipped 2026-10-22:** G2–G4 done — commit 4485389 deployed, `users` migrated with pre-deploy backup, superadmin
granted, C3 nginx rate limit added by hand, `--check` clean apart from the simple-layout and offsite-backup
warnings. Those are B.1/B.2 — guide in `ops/notes/harden-live-vm.md`. Same day: audit allow-lists `.ssh` under
the app dir (the template's offsite key lives there), the deploy harness env gained `VOTETEXT_URL` (it had been
failing since Phase S — CI never ran it; a `deploy-harness` CI job now does), and `roles.spec.js` gained the superadmin
Users-page flow (e2e accounts `root@e2e.test` superadmin and `carol@e2e.test`): 68 e2e.


Goal: a fresh sign-up can only *take part* in documents it is invited to (or that open
themselves via `default_access`); creating documents is a granted site role; the abuse
paths S1–S3 are closed with caps and companion checks. No new npm dependency, no new
tables; one `schema.sql` change (role list + two activity actions), which needs the
owner's approval.

### Decisions needed (Q14–Q18)

| # | Question | Options | Recommendation |
|---|---|---|---|
| Q14 | How to gate document creation | (a) new site role `creator` in `users.role` (replaces the unused `admin` value: `user` / `creator` / `superadmin`); (b) reuse the existing `admin` value as "may create"; (c) `CREATOR_ALLOWLIST` env var, no schema change | **(a)**: clear name, manageable in the UI, migration is a plain table rebuild; (b) overloads "admin" with the document-level admin; (c) cannot be managed without a deploy |
| Q15 | Where the new limits live | (a) constants in code like `INVITE_EMAILS_PER_HOUR`; (b) new `.env` variables | **(a)**; only `SIGNUP_MODE` stays configurable. Fewer knobs, nothing to get wrong on the server |
| Q16 | Who sees individual ballots (`/votes`) | (a) anyone with read access incl. anonymous (today); (b) signed-in voter+ only, anonymous and viewers get tallies; (c) supervisor+ only | **(b)**: participants can still audit each other, outsiders see counts only |
| Q17 | `SIGNUP_MODE` after the creator role | (a) stay `open`; (b) `invited` | **(a)**: a new account can no longer create anything or invite anyone, so open sign-up only lets people reach documents they were pointed to |
| Q18 | Who may use user search (for invites) | (a) any account (today); (b) `creator`/`superadmin`, or supervisor+ on the document the modal is opened for | **(b)** with `?document_id=`; exact e-mail still works for everyone with invite rights |

### S.A — Site role `creator` (Q14a)

| Step | Change | Who |
|---|---|---|
| A1 | `schema.sql`: `role IN ('user','creator','superadmin')`; activity actions `user_role_changed`, `document_create_denied` is **not** logged (no spam) — only `user_role_changed { target_user_id, role }` | Claude, after approval |
| A2 | `tests/fixtures/schema-2026-10-03.sql` = copy of today's schema, so `migrate.test.js` proves the rebuild of `users` (FK targets: sessions, documents, votes, comments, access, activity) keeps every row | Claude |
| A3 | `POST /documents` and `POST /documents/:id/copy-data` require `requireRole('creator','superadmin')`; `superadmin` always implies creator | Claude |
| A4 | `PATCH /api/users/:id/role { role }` (superadmin; cannot change own role; logs `user_role_changed`); `#/admin/users` gets a role selector next to Protect | Claude |
| A5 | `scripts/grant-role.js <email> <role>` for bootstrapping the first superadmin on the server (today a manual SQL) — ships with `scripts/`, documented in README | Claude |
| A6 | Frontend: `+ New document` only for creator/superadmin; `user` sees a one-line notice on the list ("You can take part in documents you are invited to. Ask the site administrator for permission to create documents.") and a 403 toast if they hit the API anyway | Claude |
| A7 | Seeds, API tests, e2e global-setup grant `creator` to the accounts that create documents (`UPDATE users SET role`), invited accounts stay `user`; new API group **AC** (role gating, grant/revoke, self-change refused, user cannot create/copy) and one e2e assertion (button hidden for a `user`) | Claude |
| A8 | After deploy, on the server: `node scripts/grant-role.js kjell@kjell.solutions superadmin`, then grant `creator` to the people who should start documents via `#/admin/users` | **You** |

### S.B — Abuse caps (S1.1, S1.2, S1.4, S3.2)

| Step | Change | Who |
|---|---|---|
| B1 | `src/lib/limits.js`: `LIMITS = { title: 200, description: 2000, new_text: 50000, rationale: 5000, comment: 5000, name: 100, organization: 100, settings_keys: [...] }` + `checkText(value, max, label)` → 400 message; applied in documents POST/PATCH/import, variants POST/PATCH/fork, comments POST/PATCH, profile PATCH; `settings` reduced to the whitelisted keys before storing | Claude |
| B2 | Fork shares the variant cooldown (move the cooldown into a helper used by both routes) | Claude |
| B3 | Document creation: 10 per user per hour (in-memory map like invites) | Claude |
| B4 | `copy-data`: refuse `target_doc_id === id`; 5 per user per hour | Claude |
| B5 | Invite e-mail: fixed plain-text template (no inviter name or title in the text part; the HTML part stays escaped); invite limit also per IP (20/h); in `invited` mode a new address only gets a user row if it matches `SIGNUP_ALLOWLIST` | Claude |
| B6 | Tests in group AC for every cap (413-style 400s, cooldown on fork, self-copy refused, invite template) | Claude |

### S.C — Sign-in flood (S1.3, S3.3)

| Step | Change | Who |
|---|---|---|
| C1 | `request-otp`: own per-IP window — 10 code requests per IP per 15 min (existing `ipLimit` stays for `verify-otp`); process-wide send budget 300 mails/hour across OTP + invites (`src/lib/mail.js` counts, returns a 503 "Try again later" when exhausted, logs once) | Claude |
| C2 | New code request marks that address's earlier unused codes as used (one live code per address) | Claude |
| C3 | nginx on the live VM: `limit_req_zone … votetext_auth … 30r/m` + `limit_req` on `/api/auth/` — **done 2026-10-22**, audit OK | **You** |

### S.D — Access companions (S2.1–S2.6, S3.6, S3.7)

| Step | Change | Who |
|---|---|---|
| D1 | Fork: `hiddenFrom` → 404; refuse originals not in `pending`/`conflict` | Claude |
| D2 | `POST /documents` validates `settings` with the same helper as PATCH (`validateSettings()`) | Claude |
| D3 | Shared variant: also requires `doc.status !== 'draft'`; blocked users refused | Claude |
| D4 | Comment PATCH/DELETE: author path also needs `hasDocLevel(req, document_id, 'commenter')` | Claude |
| D5 | Hidden-comment placeholder nulls `user_id`, `hidden_by`, `edited_at` for non-moderators | Claude |
| D6 | Variant DELETE and `/share`: `hiddenFrom` → 404 | Claude |
| D7 | `/relations`: access check before the target lookup (404 for both) ; `/vote` refuses variants not `pending`/`conflict` | Claude |
| D8 | Tests AC for each (extends AA19/AA20 patterns); UC-18 step 3 gains "fork, withdraw, share" | Claude |

### S.E — Hygiene (S3.1, S3.4, S3.5)

| Step | Change | Who |
|---|---|---|
| E1 | `errors.js`: generic text for 500 | Claude |
| E2 | `VOTETEXT_URL` added to the production boot check; `--check` warns when missing | Claude |
| E3 | `GET /documents/:id` returns a whitelisted field set (no settings blob/`resolved_text` for anonymous); `/votes` per Q16 | Claude |

### S.F — Docs, specs, skills, memory

ARCHITECTURE (§ Global roles rewritten, § Limits new), README (API table: role route, grant script, limits), CLAUDE.md (role gate + limits helper in "patterns"), `specs/use-cases.md` (UC-22 Site roles; UC-18 step 3), `specs/user-stories.md`, `specs/test-plan.md` (group AC, migration fixture row), `specs/manual-validation.md` (role rows), tutorial scripts (persona who creates = creator), `.claude/commands/vt-check.md` (limits helper present, no route without a cap), memory. | Claude |

### S.G — Ship

| Step | Who |
|---|---|
| G1 Review round with independent agents on the diff (the pattern that found all of the above) | Claude |
| G2 `npm test`, `npm run test:e2e`, `npm run test:deploy` green; commit; merge to main; push; CI green | **You** (commit/push) |
| G3 `./scripts/deploy.sh --dry-run` → `./scripts/deploy.sh` (migrates `users`; pre-deploy backup automatic) | **You** |
| G4 A8 (grant superadmin + creators), C3 (nginx), `./scripts/deploy.sh --check`, browser check: sign in as a plain user → no "New document" | **You** — done 2026-10-22 except C3 (audit still warns) |

### Omissions checked after the first draft

- **Existing accounts on the live DB**: only the owner today; the migration keeps `role='user'` for everyone, so A8 is required before anyone can create a document — including you.
- **Invited users who later should create**: superadmin promotes them in `#/admin/users`; no self-service request flow (deliberate; a mailto line in the notice is enough).
- **`default_access` documents** still let any sign-up propose/comment there — that is the owner's explicit choice per document; the caps in S.B bound the damage.
- **Supervisors can still invite** (they need no creator role) — fine, they were appointed by a creator; B5 removes the free-text from the mail.
- **Demo/seed data**: `seed.js`, `seed-demo.js` set `creator` on the persona that uploads; the tutorial scripts mention the role once.
- **Tests that create documents as ad-hoc users** (api.test.js groups A–AB, e2e fixtures): the test helper that signs a user in gets a `role` option; default `creator` so existing groups stay green, `user` where the gate is under test.
- **Migration of `users`** rebuilds a table referenced by six foreign keys — `migrate.js` already disables FK enforcement during rebuilds and the new fixture (A2) proves it on real data.
- **Rollback**: deploying the previous commit keeps the new schema (role list is a superset in practice: `creator` rows would violate the old CHECK only if the old code tried to rewrite them, which it never does).
- **Rate-limit state is in memory**: resets on restart and per process — acceptable for one VM; noted in ARCHITECTURE.
- **`--check` audit**: add a line that `VOTETEXT_URL` is set and that nginx has `limit_req` (already warns).

Effort: S.A M, S.B M, S.C S, S.D S, S.E S, S.F S, S.G S — about two working sessions, S.A first because everything else assumes the role gate.

---

## Phase K — Modal keyboard and focus (noticed after Phase M, designed 2026-11-09, K.1 + K.2 built 2026-11-10, committed 1220fd9)

Three items noticed during the Phase M omission passes, analysed here. K.1 and K.2 are
small, behaviour-only and belong *before* the design pass (phase 4), whose gate is the e2e
suite and which should restyle finished behaviour. K.3 folds into the design pass itself.

### What exists today

- `openModal(html, title)` in `app.js` swaps in a fresh `#modal-content`, shows `#modal-overlay`
  and wires three ways to close: the × button, a click on the overlay, `.modal-cancel`. There is
  no Escape, no `role="dialog"`, focus stays on the button behind the overlay, and Tab walks the
  page underneath. Thirteen callers (`app.js` 5, `review.js` 5, `selection.js` 2, `auth.js` 1)
  rely only on `openModal`/`closeModal`, so the change is confined to those two functions.
- `selection.js` already hides the floating bar on Escape; the bar is hidden before any modal opens.
- `#toast-container` moves above the phone bottom bar through `body:has(.doc-bottom-bar)`;
  Firefox < 121 (ESR 115) ignores `:has()` and shows the toast under the bar.
- The two proposal-list selectors are rebuilt on every `renderVariantList()`; focus is handed back
  by class name (2026-11-06).

### Design

**K.1 Keyboard and focus for every modal (S, ~40 lines in `app.js`).** `openModal` records
`document.activeElement` as the opener, sets `role="dialog"`, `aria-modal="true"` and
`aria-labelledby` (the `.modal-title` gets an id) on `#modal-box`, then moves focus: on a fine
pointer to the first field or button in the content that is not `.modal-cancel`, on a coarse
pointer (phone sheet) to `#modal-box` itself (`tabindex="-1"`) so the on-screen keyboard does not
jump up before the reader has seen the sheet. One document-level `keydown` listener, wired once:
Escape while the overlay is visible → `closeModal()`; Tab/Shift+Tab at the last/first focusable
element inside `#modal-box` wraps around (focus trap). `closeModal` returns focus to the opener
when it is still in the document, otherwise to `#app-main`. The destructive confirmations
(withdraw, hide, delete comment, resolve) use `confirm()`, and document delete is a two-step inside
the settings modal, so Escape can only cancel, never skip a confirmation.
Tests: new `tests/e2e/modal.spec.js` (3 tests, Firefox): Propose → focus is in the form → Escape
closes and focus is back on `#propose-btn`; Tab from the last button wraps to the first field;
`mobile.spec.js` gains an assertion that the sheet opens with focus on `#modal-box` and no field
focused. Docs: ARCHITECTURE § Frontend (modal paragraph), `specs/test-plan.md` row, manual rows
for VoiceOver/TalkBack announcing the dialog title.

**K.2 Toast placement without `:has()` (S, 3 lines).** `setMain()` toggles
`document.body.classList` `has-bottom-bar` from whether the new view contains `.doc-bottom-bar`;
the CSS rule becomes `body.has-bottom-bar #toast-container`. Covered by the existing
`mobile.spec.js` toast-above-bar assertion. Same commit as K.1.

**K.3 Build the list controls once (S, inside phase 4).** `renderVariantList()` creates the two
selectors on first render per holder and afterwards only rewrites option labels (counts) and
values, which removes the focus hand-back. Do it when the design pass restyles the controls
(and decides whether desktop gets segments), not before — the e2e assertions stay the same.

**Owner items, unchanged:** commit the working tree; deploy Phase P + M + K together and run the
real-phone rows in `specs/manual-validation.md`; D1 (`howot-host-service.md`, `resume.txt`).

**Order:** K.1 + K.2 (one commit, full suite) → K.4 (done) → owner deploy → phase 4 with K.3 (done 2026-11-16).

**K.1 + K.2 done 2026-11-10:** `openModal`/`closeModal`/`wireModalKeys` in `app.js` as designed (`MODAL_FOCUSABLE`, `modalOpener`; one document keydown listener; coarse pointer → focus on `#modal-box`); `#modal-box:focus, #app-main:focus { outline: none }`; `setMain()` toggles `body.has-bottom-bar`, CSS rule renamed. Tests: `tests/e2e/modal.spec.js` (2 tests: focus in + dialog attributes + Escape returns focus; Tab/Shift+Tab wrap + × returns focus) and a phone assertion in `mobile.spec.js`. app.js 1 631 lines. Tests: 363 node (incl. the tutorial-cue contract), 87 e2e. K.3 stays in phase 4.

**Omission pass after K (2026-11-10, later the same day):** the *Manage access* modal replaces its
content after the data loads and lost the `id="modal-title"` the dialog's `aria-labelledby` points at
(fixed in `review.js`, both the loaded and the error branch; third test in `modal.spec.js`, which also
checks Escape from a `<select>`). UC-2 step 6 still said submit navigates to the proposal page; it
now describes the stay-in-place flow. Checked and fine: every one of the thirteen callers passes a
title; the selection toolbar never takes focus (its `mousedown` is prevented), so focus on close
returns to what had it before the bar was pressed; Escape in `selection.js` only hides the bar.
88 e2e.

**K.4 Keep typed text on an accidental close (S, ~15 lines in `app.js`, before the design pass).**
Six modals take free text (Propose, Fork, Edit proposal, New document, Document settings, Profile).
Three ways out are deliberate (×, Cancel, submit); two are easy to hit by accident: Escape, and a
click or tap on the dim overlay — on a phone the overlay is the whole area above the sheet, so a tap
meant to scroll the document throws away a half-written proposal. Design: `openModal` snapshots the
value of every text input and textarea in the fresh content; `modalDirty()` compares; Escape and the
overlay click go through `requestClose()`, which asks `confirm('Discard what you typed?')` only when
something changed. × and Cancel stay immediate (they are explicit), submit paths call `closeModal()`
directly as today. Chooser → fork (two `openModal` calls while open) simply re-snapshots. Test:
`modal.spec.js` — type in *New text*, Escape with the confirm dismissed → the dialog stays and the text
is kept; Escape with it accepted → closed. Docs: UC-2 note, ARCHITECTURE modal paragraph, manual row
for the phone overlay tap. Recommendation: build in the next round together with any further K items,
one commit with K.1–K.2.

**K.4 done 2026-11-16:** `MODAL_TEXT`, `modalInitial` (node → value at open) and `requestCloseModal()` in `app.js`; Escape and the overlay click use it, ×/Cancel/submit call `closeModal()` directly. Fourth test in `modal.spec.js` (dismiss keeps dialog and text, overlay click asks too, accept closes, Cancel and an untouched form never ask). app.js 1 642 lines. 89 e2e.

## Phase V — Tutorial video production (designed 2026-11-10, voice decided 2026-11-13, V.1 + V.2 built 2026-11-16 for English)

**Ask:** short clips with voice-over, a visible pointer that moves and clicks, and typing that the
viewer can follow — in English and Norwegian — showing how VoteText works.

### What exists today

- `specs/tutorial-video-script.md` / `.no.md`: 14 chapters (0–13, ~12 min), each a sequence of
  `[screen: …]` cues followed by the narration spoken over that cue; the cues are identical in both
  files (enforced by convention, checked in the vt-docs round). `npm run seed-demo` builds the cast
  (four personas with printed session cookies) and four documents frozen at open / voting /
  final_voting / resolved. Chapters are independent and restart from the seeded state.
- Playwright (`@playwright/test`, already a devDependency; Firefox + Chromium installed) can drive a
  real browser, type with a per-key delay, record each page to WebM (`recordVideo`), and emulate a
  phone (`devices['iPhone 13']`). Its recording does **not** show an OS cursor.
- `ffmpeg` is installed (`/usr/bin/ffmpeg`). `db.js` honours `DATABASE_PATH`, so a tutorial database
  can live beside the e2e one. The e2e global setup already shows how to boot the server on a spare
  port against its own database and read OTP codes straight from SQLite.
- No text-to-speech on the machine (`edge_tts` is not installed; Python 3 and Node 22 are).

### Options

| | Approach | Pros | Cons |
|---|---|---|---|
| A | **Scripted recording** — one Playwright script per chapter drives the browser against seed-demo data, records WebM, overlays a drawn cursor, types with a human delay; narration is synthesised per cue; ffmpeg mixes audio and video and concatenates | Re-recordable with one command after every UI change (the design pass is next); EN and NO from one action script; exact timing of voice to screen; the same scripts double as living documentation of the flows | Up-front toolkit (M); synthetic voice unless replaced; a drawn cursor, not the OS one |
| B | **Manual recording** — OBS or the OS recorder, the owner clicks and reads the script | Zero code, natural voice and pointer | 12 minutes × 2 languages of takes, redone after the design pass and after every later UI change; timing drifts between the two languages |
| C | **Hybrid** — A for the screen (video + cue timeline), owner records the voice per cue into the same file slots, ffmpeg assembles | Natural voice, automated screen | The owner still records ~25 minutes of speech, once per revision of the script text |

**Verdict: A, built so that C is a drop-in later.** The pipeline is file-based (`audio/<lang>/<chapter>-<beat>.wav`);
synthesised files can be replaced by recorded ones per beat without touching the scripts.

### Design

**Layout.** `tutorial/` at the repo root (not under `tests/`, so Playwright's test runner ignores it):

```
tutorial/
  record.js            # node tutorial/record.js <chapter|all> --lang en|no [--phone]
  lib/server.js        # boots src/server.js on port 3002 with DATABASE_PATH=data/tutorial_votetext.db, runs seed-demo, returns cookies + doc ids
  lib/script.js        # parses the chapter's [screen: …] cues + narration paragraphs out of the .md (both languages)
  lib/stage.js         # the acting primitives: glide(sel), click(sel), type(sel, text), spotlight(sel), beat(id)
  lib/cursor.js        # addInitScript: draws #tutorial-cursor (SVG arrow / touch dot) that follows mousemove, ripple on mousedown
  lib/tts.js           # kokoro-js (EN) / Piper or recorded files (NO) → wav per beat, cached by text hash; returns durations
  lib/assemble.js      # ffmpeg: beat audio placed on the timeline → one track; mux with the WebM → mp4; SRT; title card; concat
  chapters/ch01-signin.js … ch13-outro.js   # one action script per chapter, cue ids match the .md order
  out/                 # gitignored: webm, wav, mp4, srt, timeline.json
```

**Beats.** A chapter script is a list of `beat(n, async () => { …actions… })`. The toolkit looks up
cue *n* of that chapter in the script file for the chosen language, has the audio for its narration
(generated beforehand, so its duration is known), starts the clock, runs the actions, then holds the
screen for `max(0, audioDuration − elapsed) + 400 ms`. Every beat's actual start offset is written to
`timeline.json`; assembly puts each audio file at its offset (`adelay` + `amix` in one ffmpeg call),
so the voice starts exactly when the cue starts even if an action was slower than expected. One
action script serves both languages because the cues are identical; only the hold times differ.

**Pointer and typing.** `cursor.js` is injected with `context.addInitScript`: a fixed-position SVG
arrow that follows `mousemove` (Playwright's `mouse.move` dispatches real events) with a click ripple
on `mousedown`; the phone variant is a translucent touch dot. `glide(sel)` moves in ~25 steps with
ease-in-out over 500–700 ms to the element's centre; `spotlight(sel)` pulses a ring around an element
for the duration of a beat ("pointing"); `type(sel, text)` uses `pressSequentially` with 45–70 ms
per key and a longer pause after punctuation. Text selection for the propose chapter uses
`mouse.down` → `glide` → `mouse.up` across the sentence, so the floating bar appears exactly as in
UC-24.

**Voice (decided 2026-11-13: Kokoro).** Narration is synthesised at build time with
[kokoro-js](https://www.npmjs.com/package/kokoro-js) (Apache-2.0, the 82M Kokoro model as ONNX,
runs on the CPU in Node, nothing in the request path and no key). `tts.js` loads the model once per
run, renders one WAV per beat (24 kHz) and caches by text hash; the model weights (~300 MB
quantised) download on first use into the package cache, which stays out of the repo. English voice:
`bm_george` or `bf_emma` (British) — the owner picks after hearing chapter 6. Cost: one devDependency
(`kokoro-js`), which the owner adds himself or approves before V.2.
**Norwegian gap:** Kokoro v1.0 covers eight languages (American/British English, Spanish, French,
Hindi, Italian, Brazilian Portuguese, Japanese, Mandarin) and no Norwegian; kokoro-js also phonemises
everything with English rules. The NO track therefore needs one of: (a) **Piper** offline voice
`no_NO-talesyntese-medium` (free, ONNX, a standalone binary release — no pip needed, downloaded into
`tutorial/bin/`, gitignored; quality is plain but clear), (b) the owner's own recording per beat (option
C, the file slots are the same), (c) Azure `nb-NO-FinnNeural` (rejected 2026-11-13 in favour of a
local voice). Recommendation: (a) for every draft, (b) for the release if the Piper voice is not good
enough. Decision Q30 below.

**Output.** Per chapter: `chNN-<lang>.mp4` (1280×800 H.264 + AAC, 3 s title card from an HTML slide
rendered in the same browser, burnt-in subtitles optional, sidecar `.srt` always) — the "short
clips". Plus `votetext-tutorial-<lang>.mp4`: all chapters concatenated with MP4 chapter markers.
A phone clip (`--phone`, iPhone viewport at 2× → 750×1334) for chapter 6 proposing from a phone.
Nothing under `tutorial/out/` is tracked (the root `.gitignore` already ignores any `out` directory; `data/*` covers the tutorial database).

**Server and data.** `lib/server.js` mirrors `tests/e2e/global-setup.js` (busy-port guard, health
wait) on port 3002 with its own database; `seed-demo` runs against it; chapter 1's OTP is read from
the database as the tests do. Chapter 9 changes the Budget document's status, so `all` records it
last and the seed is rebuilt before each chapter anyway (seeding takes well under a second).

### Phases

| Phase | Content | Effort |
|---|---|---|
| V.1 | **Done 2026-11-16.** Toolkit without audio: server boot + seed, cursor overlay, stage primitives, script parser, timeline; chapter 6 (proposing) recorded in EN as a silent clip for review of pace and pointer | M |
| V.2 | **Done 2026-11-16 (EN).** Voice and assembly: `tts.js` (kokoro-js for EN; recorded files for NO), `assemble.js` (track, mux, SRT, burnt-in copy), chapter 6 in EN with voice; README/ARCHITECTURE/CLAUDE.md/tutorial production notes | M |
| V.3 | **Done 2026-11-16.** All 14 chapters, the phone clip (`--phone`, chapter 6), `all` mode with concat and chapter markers, `--list-beats` and per-beat recorded takes for the Norwegian track. Open: owner review of the `bm_george` voice against `bf_emma` | L |
| V.4 | **In progress.** Owner review of the English videos: the Oslo video approved 2026-11-18 ("Video was good"), production record in `specs/tutorial-video-script.oslo.md`; the Norwegian takes follow `specs/tutorial-norwegian-recording.md`; then one `all --burn` per language and scenario for the release | S |

**Tests.** The toolkit is not part of `npm test`. `tests/unit.test.js` already asserts (since
2026-11-10) that the `[screen: …]` cues of the EN and NO scripts are identical and in the same order —
the contract one action script per chapter depends on; V.1 extends it to the parser (one beat per cue
per chapter). Recording runs are manual and local.

**Order.** V.1 and V.2 can be built now against the current UI (the toolkit is UI-independent apart
from selectors, and chapter 6 exercises the Phase M bar). V.3 followed the design pass the same day, so
the remaining scripts were written once against the final DOM. The existing plan item "record after the
design pass" (Phase 6) became V.4: the owner's review of the full video and the release recording.

### V.1 + V.2 done 2026-11-16 (English)

Built as designed, with these differences: audio is WAV throughout and the narration track is laid
out in Node (`lib/wav.js`) instead of an ffmpeg `adelay`/`amix` graph, which the installed ffmpeg 4.4
handles unevenly; the title card is rendered in the recorded page for 3 s (no concat per chapter);
`stage.narrate()` lets an action script start the narration mid-beat (chapter 6 beat 3: the words
"Submitted…" come after the 30 s of typing, not before); `npm run tutorial -- <chapter>` exists as a
script line. One devDependency added with the owner's go: `kokoro-js` (pulls `@huggingface/transformers`
and the ONNX runtime; the q8 model, ~90 MB, lands in the package cache on first run, never in the repo).
Chapter 6 recorded in English: 105 s, five beats, `bm_george`, sidecar and burnt-in subtitles; frames
checked (pointer, drag selection, floating bar, typed form, spotlight). Running `--lang no` needs
`--silent` or the owner's WAV files in `out/audio/no/` (Q30). Found on the way and fixed: the scripts and
UC-2/UC-24 said pending lines turn *amber*; the app highlights them in blue (`--color-highlight-pending`),
so three cues and two narration lines changed in both languages. Chapter 1 has a cue with no narration
(the profile save, followed at once by the empty list) — the toolkit treats it as a silent beat.
Tests: three unit tests in `tests/unit.test.js` (parser shape and EN/NO parity, one action per cue in
every `chapters/` file; WAV round trip, track offsets, SRT and ASS; recorded takes and the missing-take error). The toolkit itself is not under `npm test`
beyond those contracts; a recording is the review.

**Norwegian track (parallel, owner's voice; built 2026-11-16).** Same action scripts.
`npm run tutorial -- 6 --lang no --list-beats` prints, per beat, the text to read and the file it must be saved
as: `tutorial/out/audio/no/ch06-<beat>.wav` (any sample rate, mono, 16-bit or float; beats without narration
need no file). The owner records them and runs `npm run tutorial -- 6 --lang no`; a recorded take wins over
Kokoro for every language, so an English beat can be re-voiced the same way. Missing takes in a language
without a Kokoro voice stop the run with the list of files still needed; `--silent` records without audio
(the timeline and the Norwegian `.srt` still come out). Verified end to end with stand-in takes: 108 s
Norwegian clip, Norwegian title card and subtitles. The hash-named cache files were never usable as
drop-in slots because the owner could not compute the names — that was the omission this closes.
Found on the way: the burnt-in subtitles were stretched sideways (libass lays a plain SRT out in a 4:3
reference frame, the clip is 16:10) and touched the toast in the corner; the burnt-in copy now renders from
a generated `.ass` with the real picture size (Liberation Sans, 3 % of the height, translucent box, 8 %
bottom margin).

### V.3 done 2026-11-16 (all chapters, phone clip, one video)

One action script per chapter in `tutorial/chapters/` (0–13, one function per cue; the unit test keeps them
in step with both scripts). `npm run tutorial -- all --burn` records every chapter against a fresh seed and
joins them into `out/votetext-tutorial-en.mp4` with MP4 chapter markers (ffconcat + ffmetadata, streams
copied). `--phone` records the iPhone 13 viewport with touch emulation: the selection is set as the phone
e2e test sets it (Playwright cannot drag native handles) and the toolbar lands below the words as in UC-24;
`out/ch06-en.phone.mp4`. The first full English run: 14 chapters, 11.1 minutes (the script's estimate was ~12), chapter 6 the longest at 105 s. New helpers the chapters needed: `server.latestOtp()` (chapter 1 types the real
code from the database) and `server.signUp()` (chapter 3 invites Erik, who exists only after chapter 1, so
the chapter creates him through the OTP flow first; `SIGNUP_MODE=open` is forced for the tutorial server),
`signIn(persona)` for chapters 8 and 12 (the signed-out view and Clara's view of the hidden comment are the
same recorded page with the cookie swapped), `stage.paste/select/scroll/hover/drag` (chapter 9's conflict
ordering is a real HTML5 drag: Chromium emits the drag events for a mouse-driven drag, and the drop onto a
card makes the child). Popups from "Print HTML" are closed on open; downloads are awaited. Every chapter was
smoke-recorded silently and checked frame by frame; chapter 8 needed its own wait (the signed-out proposal
page is a reduced card, not the full layout). Found on the way: the English narration of chapter 4 still said
"Amber lines" (fixed; the Norwegian already said blue).

### Videos shipped with the app, and a second scenario (2026-11-17)

**Shipping.** The finished videos stay out of git (tens of MB, re-recorded after every UI change):
`npm run tutorial:publish` copies `votetext-tutorial[-<scenario>]-<lang>.subtitled.mp4` from `tutorial/out/`
into `public/video/` (gitignored apart from a README), `scripts/deploy.sh` uploads whatever is there from the
working tree into the staged release right after the `git archive`, and prints them in its plan ("video …
from the working tree, not from git"; a warning when the folder is empty). The server lists the files present
at start-up as `config.tutorial_videos`, also on a new public `GET /api/auth/config` so the login page can show
them without a session; the login card and the footer render one link per video. Checked with `npm run
test:deploy` (the stand-in server received `public/video/`), one API test each for `/auth/me` and `/auth/config`.

**Scenarios.** The owner wants the same tutorial told on a real document: Oslo Høyre's first programme draft
(`doctools/1st-utkast-til-Oslo-Hoyres-program.md`, 23 pages, numbered lines with page markers — exactly the
`lines_per_page: "auto"` format of UC-23). The toolkit got a scenario layer: `tutorial/scenarios/<name>.js` holds
the cast, four documents keyed by stage (`open`, `voting`, `final`, `resolved`) with proposals, votes, comments,
tallies and resolved text, the two script files and `targets` (card titles, line prefixes, typed texts). A
data-driven seeder (`tutorial/lib/seed.js`) replaces the hand-written `scripts/seed-demo.js`, which is now a
wrapper taking the scenario name; the garden scenario is the same data as before. Every chapter action script
reads its targets from `ctx.t`, so one set of chapters serves every scenario, enforced by the unit test (equal
cue counts per chapter across all scripts, EN/NO parity per scenario, every target key present).

**The Oslo scenario.** A copy of the draft lives at `tutorial/scenarios/oslo-program.md` with the cover and
contents pages dropped and the page markers renumbered, so the app's page 1 is the first page of text (the
importer takes page numbers from the markers, and an empty first page would open the document on nothing).
The open document is the whole draft (839 lines, 21 pages); the seeded proposals sit on pages 1–2 (the property
tax sentence in the introduction, the kindergarten equal-treatment bullet), the recorded proposal on the
"going around the city" sentence of the introduction, and the voting, final-voting and resolved documents are
the introduction and the two kindergarten/school sections cut from the same pages — "changes only on the
first few pages" as asked. All seeded texts are Norwegian (proposals, rationales, comments); the personas are
the same four with Oslo Høyre affiliations. Scripts: `specs/tutorial-video-script.oslo.md` (EN, Kokoro) and
`.oslo.no.md` (NO, the owner's takes), same cue count per chapter as the garden script. Recording:
`npm run tutorial -- all --scenario oslo --burn` → `tutorial/out/oslo/votetext-tutorial-oslo-en.subtitled.mp4`; first run 11.9 minutes (12.1 after the subtitle fix of 2026-11-18), every chapter smoke-recorded and checked frame by frame (the jump link lands on page 2, the drag ordering and the greyed child work on the Norwegian titles). Both videos published to `public/video/` (29 + 36 MB); the login page and footer show "Tutorial (English)" and "Tutorial · Oslo (English)".

**Owner review 2026-11-18.** The Oslo video approved as is; its setup is recorded under "Production record" in
`specs/tutorial-video-script.oslo.md`, and the Norwegian recording procedure is written up step by step in
`specs/tutorial-norwegian-recording.md` (take list, recorder settings, one-chapter check, full build, publish).
Found on the way: the Oslo scripts separate chapters with `---` rules and the parser read them as narration, so
the last subtitle of every chapter ended in " ---" (the parser now skips Markdown rules, unit test added, video
re-recorded and republished); `--list-beats` only accepted a chapter number although the Norwegian script
header advertised `all` (now prints every chapter, with a heading per chapter).

**Omission pass 2026-11-18 (after commit 938f012).** Three contracts the round had left to the harness alone are
now unit tests: the video-name pattern shared by `src/routes/auth.js`, `tutorial/publish.js` and `tutorial/record.js`
(a renamed release would otherwise be copied but not listed, or listed but never copied); `scripts/deploy.sh`
uploading `public/video/*.mp4` after the archive with the videos gitignored; and the login-card/footer wiring
through `config.tutorial_videos` and the public `/auth/config`. Docs: UC-26 (tutorial videos in the app), US-1
mentions the link, `public/video/` in both trees, the test plan said "four files" since the deploy tests were
added, the skills (`vt-docs` lists the Oslo scripts, scenarios and the recording guide; `vt-check` checks that
`public/video/` holds only its README in git and that `--list-beats` runs), a Norwegian row on the manual
checklist. 371 node, 92 e2e.

*Planned:* V.4 — the owner's Norwegian takes for both scenarios (`specs/tutorial-norwegian-recording.md`), then
one `all --burn` per language and scenario; push and deploy of everything since 1220fd9 (Phase P/M/K, design
pass, dark mode, videos); the manual-validation sign-off rows; the security review before more users join
(asked 2026-11-18, see below). *Unplanned, done:* the `---` subtitle leak and `all --list-beats`. *Noticed, not
done:* the recorder's `.timeline.json` does not record the scenario or the dark flag; the published videos are
served by Express static through nginx with default proxy buffering (works, 36 MB files are buffered to disk on
the proxy — set `proxy_buffering off` for `/video/` if playback start feels slow); `config.tutorial_videos` is
read once at start-up, so a publish without a restart is not listed (deploy restarts, so only local dev notices);
the labels are English-only ("Tutorial · Oslo (norsk)" mixes languages — acceptable until a Norwegian UI exists);
no e2e test opens a video link (the login page is covered by the contract test and the manual row).

### V.7 — Browser recording studio for a voice actor (designed and built 2026-12-21)

*Why.* The Norwegian narration is one WAV per beat, and a voice actor should be able to record them without
Audacity instructions, file-naming rules or a zip round trip. The owner wants it hosted on the live server and
switched on only while a session runs.

*What exists.* `npm run tutorial -- all --lang no --list-beats` prints the take list; the mixer wants 16-bit
mono PCM at one rate per video; a recorded take beats a synthesised one (`tutorial/lib/tts.js`); the lockdown is a
file in the data directory that the server checks per request — the pattern the toggle reuses.

*Design (as recommended).*

- **Toggle:** a `STUDIO` file in the data directory holding a random token (`scripts/studio.sh on [token]`,
  `off`, `status`; `npm run studio`). Present → `/studio/<token>/` serves the page; absent, or a wrong token →
  the request falls through like any unknown URL (the app shell, microphone still blocked), so the feature is
  invisible while off. No restart; survives
  deploys; the lockdown closes it too (the maintenance middleware runs first). `STUDIO_FILE` and
  `STUDIO_TAKES_DIR` only exist so the tests can pin them.
- **Page:** `src/studio/` (not `public/`, so it is never served by the static middleware): `index.html`,
  `studio.js`, `studio.css`, `recorder-worklet.js`, `beats.json`. One beat at a time with the text large, level
  meter, record/stop, playback, retake, *Save and next*; chapter list with progress and "recorded" marks from the
  server; a target length from the word count (about 2.3 words per second) with a green/amber reading after the
  take; labels follow `?lang=`. Microphone opened with echo cancellation, noise suppression and auto gain off;
  an `AudioWorklet` collects the samples; the page trims the silence at both ends to a 0.5 s pad, resamples to
  48 kHz if the browser gave another rate, and encodes 16-bit mono WAV itself. Playback through Web Audio, so
  the CSP stays as it is; the studio responses override the site's `Permissions-Policy` to allow the microphone.
- **Takes on the server:** `PUT /studio/<token>/takes/<scenario>/<lang>/<file>` with the WAV body (40 MB cap),
  file names whitelisted from `beats.json`, header checked by `src/lib/wav.js` (`wavInfo`: PCM 16-bit mono,
  44.1 or 48 kHz, 0.3–300 s), stored under `data/studio/<scenario>/<lang>/`; `takes.json` lists them with
  durations; GET replays one. `scripts/studio.sh pull [scenario] [lang]` rsyncs them into the recorder's audio
  folder (`tutorial/out[/<scenario>]/audio/<lang>/`), after which `npm run tutorial -- all --scenario oslo --lang no
  --burn` builds the video as before.
- **Beats JSON:** deploy ships only `src public scripts …`, never `specs/` or `tutorial/`, so the beats are a
  committed derivative: `npm run studio:beats` (`scripts/studio-beats.js`) writes `src/studio/beats.json` from the
  four scripts through the recorder's parser; a unit test fails when the file is stale.

*Omissions found while designing.* The site's `Permissions-Policy: microphone=()` would have blocked recording
(overridden on the studio routes); `blob:` playback would have hit `default-src 'self'` (Web Audio instead);
specs and tutorial code are not on the server (committed JSON); Safari ignores the requested sample rate
(resample client-side); the e2e server shares `data/` with development, so the e2e run pins its own token file.

*Limits.* A studio-grade recording through an audio interface and a DAW still sounds better; this page is for
a home studio or a session where names, pacing and format matter more than the last dB. Only the token
protects the page: anyone with the link can read the script texts (public in the videos anyway) and upload
takes within the caps — switch it off after the session.

*Tests.* API group AK (off and wrong tokens like an unknown URL, headers, beats, upload, validation, canonical header, cap, lockdown), unit (`wavInfo`, `beats.json` in sync), frontend contract (page assets exist, no inline script), deploy contract (`studio.sh` parses, sudo form, help range, npm scripts), `tests/e2e/studio.spec.js` (page, beats, marks, keyboard, off state) and `studio-record.spec.js` in a third Playwright project (Chromium, fake microphone: play, record, save).

*Review 2026-12-21 (Sonnet sweep + Opus verification, fixed the same day).* Record did nothing after Play had created the audio context without the recorder module (worklet now loaded once per context and reused; Record guarded against double presses); the token compare used string lengths before `timingSafeEqual`, so a same-length path with a non-ASCII character gave a 500 and revealed the token length (SHA-256 digests now); `studio.sh status` and `pull` read the token file and the takes as the deploy user, which the hardened layout forbids (`$AS_SVC` added; `--help` no longer connects; trailing slash in the public URL; 16-character minimum token); a take with a large `LIST` chunk vanished from the listing (canonical header stored); prototype keys in the query gave 500s (`Object.hasOwn`); Firefox fallback to the device rate; download URLs revoked; playback cannot land on another beat; a silent take cannot be saved; manual UI checklist in the test plan gained lockdown and studio items.

### Coverage and UX pass (2026-12-24)

Three sweeps (API coverage per story step, UI/UX best practice, documentation drift), then fixes:

- **API — Group AL (AL1–AL10):** first-time display name, edit persists `new_text` + `rationale`, child outcomes at resolve (parent passes → child not applicable; parent fails → child can pass), unblock, review-status `withdrawn` clears order and releases children, visitor sees the owner's name, numbered-line stripping is the client's job, document-list status and proposal order. AL7 and AL9 pin the Q34 behaviours.
- **Browser — 20 tests:** tutorial links on the login card, amber-line tooltip + click, *This page* persistence, bob replies, insert/delete operations + Pending badge, edit new text, Withdrawn badge, Copy + toast + non-author share modal, tally-sheet Export CSV / Print HTML, failing parent keeps the child open, *Clear them*, Default access selector + Unblock, `.md` upload, draft hidden from a voter, activity All/Mine, Users protect toggle, visitor vote card + owner name, the maintenance 503 page (`maintenance.spec.js`, `MAINTENANCE_FILE` pinned by the e2e server).
- **UX fixes:** labels tied to their inputs in the propose, edit, fork, share, profile, comment, access, settings and new-document forms (aria-label where there is no visible label), `aria-label` on icon buttons (via `t()`), vote buttons as a named group with `aria-pressed`, toast live region, `role="alert"` on error texts, skip link, inline textareas moved to a class, selects in the review and access modals named, touch targets ≥ 2.75 rem under `(pointer: coarse)`, context row wraps on phones, the suggestion button shrinks on phones and `#app-main`/footer keep room for it. Four i18n keys added (*Close*, *Your vote*, *Skip to content*, *Comment text*).
- **Deferred (small, independent):** focus + `document.title` on route changes; restore focus to the pressed vote button after the vote card re-renders; a shared busy-state helper for slow buttons (app.js has 52 lines of headroom — put it in review.js or auth.js); sentence case for the review buttons (they are tutorial targets, re-record afterwards); the "Hide" moderation button apart from Share/Fork; a Norwegian overflow check at 375 px; muted-text contrast at 0.75 rem; a "Tutorials" menu instead of four footer links.
- **Docs drift fixed:** 13 tables, overview diagram routes, trees (limits, cooldown, suggestions, grant-role, specs, tests), README API rows (`/auth/config`, studio), test-plan migration count and `npm test` files, G14 Expected, use-cases planned list, this file's stale "nothing committed" line, memory status.

### Security audit (2026-12-24)

Scope asked by the owner: sign-in and sessions, misuse cases, and whether anything that runs through the app or the ops scripts can reach the file system. Method: own read of `routes/auth.js`, `middleware/auth.js`, `middleware/access.js`, `routes/studio.js`, `server.js`, the three ops scripts and the hardened unit; probes against an ephemeral server; a Sonnet sweep of `routes/variants.js` and the rest of `routes/documents.js`; Opus verification of the fixes; Group AM pins the results.

- **Sound as found.** Session = 32 random bytes plus an HMAC-SHA256 signature in an `HttpOnly; SameSite=Lax` cookie (`Secure` in production), fixed life (`SESSION_LIFETIME_HOURS`, 72 h), the row deleted on logout, expiry, `is_active` and the role read on every request (AM1, AM2, V1–V4, Y11). Codes: `crypto.randomInt`, 10 min, five per email per 15 min, five wrong codes invalidate, per-address caps, constant-time answer in invited mode (A9, AA13–AA23). Cross-site posture: only JSON bodies are parsed, so a cross-site form or `text/plain` post writes nothing even if a cookie were sent, on top of `SameSite=Lax` and the CORS allow-list (AM3). Every access decision goes through `resolveAccessLevel()`; the sweep found no inline check and no cross-document IDOR. No user-controlled value reaches a path: the studio accepts only names from `beats.json`, the lock and token files and the database path come from the environment, dotfiles and anything outside `public/` answer with the app shell (AM4). The hardened unit gives the service `ReadWritePaths=/opt/votetext/data` only, `ProtectSystem=strict`, no capabilities; the ops scripts only ever `sudo -n -u votetext` (deploy contract tests). `npm audit --omit=dev`: the semver ReDoS is fixed in the lockfile; five `domutils` advisories sit under `resend → @react-email/render → html-to-text` and are unreachable (the app never passes `react:` to Resend, so no HTML is parsed) — Q35d.
- **Fixed.** Editing, withdrawing and sharing a proposal now need `proposer` access on the document (a member lowered to viewer kept editing their own proposals; AM7). Those three routes and review-status, conflict-order and final-vote check access before status or ownership, so a signed-in outsider gets the access answer and learns neither the document's status nor who owns a proposal (AM8). `allow_anonymous_view` must be a boolean — a truthy string opened a document to visitors (AM6). The share flag is set only by `true` or `1` (AM10). Malformed input that reached SQLite as NaN, an object or an array and came back as a 500 is now a 4xx: `?page=`, `?line=`, `parent_comment_id`, `target_doc_id`, the studio listing's query, and `new_text: null` on a fork (AM5, AM9). Comment insert and its log row run in one transaction. Stale "editor/admin only" comments on three supervisor routes corrected. From the verification: `?page=` is also capped (a 20-digit page overflowed the OFFSET bind), the proposal page hides *Edit*, *Withdraw* and the share checkbox from a member below proposer (the client mirrors the server rule) and reverts the checkbox with a toast when the server refuses, and a document whose stored `allow_anonymous_view` is a legacy string is healed to a boolean on its next PATCH instead of refusing every edit (AM6). Withdrawing now needs `proposer` too; if a member lowered to commenter should still be able to withdraw their own proposal, lower that one route to `commenter`.
- **Accepted, noted.** Codes are stored in clear in `otp_codes` for at most ten minutes. The per-email code cap lets a stranger lock a member's sign-in for 15 minutes by asking for five codes (and mails them five codes) — the usual trade-off. Fixed session life, no idle timeout, no "sign out everywhere". Rate limits live in memory and reset on restart. `style-src 'unsafe-inline'` stays for the print views. Studio disk use is bounded by beats × 28.8 MB and the token holder is a trusted person. `variant_updated` is logged without the previous text (Q35a). Relations have no cooldown and no status gate below `archived` (Q35e).
- **Operations finding — nginx body size.** The simple layout sets no `client_max_body_size` (nginx default 1 MB) and the hardened template had `2m` for documents; a studio take over about ten seconds (1 MB at 48 kHz mono) or twenty (2 MB) gets a 413 from nginx before the app sees it. The hardened template now carries a `location /studio/` block with `client_max_body_size 40m`; the live server needs the same line before the rehearsal (`ops/notes/server-admin.md` § 7, manual-validation studio row).

### Decisions needed (Q35)

- **Q35a** A proposer may change `new_text` of a pending proposal while the document is `open`, after other members have voted on it; the votes stay. Options: refuse `new_text` edits once any vote exists (422; title and rationale stay editable), clear the votes on edit, or only record the previous text in the log. Recommendation: refuse once a vote exists, and record `previous_text` in `variant_updated` metadata either way (`redactActivity` already hides that key below supervisor).
- **Q35b** No one can switch an account off: `users.is_active` exists and is honoured on every request (AM2), but nothing sets it. Recommendation: a superadmin `PATCH /api/users/:id/active` that also deletes the user's sessions, and a button on the Users page — small, no schema change.
- **Q35c** Visitor payloads carry `proposed_by`, `comments.user_id` and `relations.created_by` while names are masked, so a visitor can tell that two masked contributions are by the same person. The client compares those ids for the proposer badge and the "proposer's comments" filter, so stripping them breaks visitor rendering; per-document pseudonyms would work. Recommendation: accept for now (the masking goal was names), revisit when visitors matter more.
- **Q35d** `resend` 4.8 → 6.x clears the five `domutils` advisories (a major bump, a `package.json` change). Recommendation: do it at the next quiet moment; the app uses `emails.send` only.
- **Q35e** `POST /variants/:id/relations` is open to proposers in every status but `archived` and has no cooldown. Recommendation: draft and open only below supervisor, and the proposal cooldown.

### Decisions needed (Q34)

- **Q34a** Should a visitor on an `allow_anonymous_view` document read the resolved text? Today `GET /resolved-text` is 401 without a session, and 403 for a signed-in reader without a record who falls back to viewer (`req.visitorView`); AL7 pins the 401. Recommendation: yes once the document is resolved or archived — the result is what the public programme is.
- **Q34b** Who may take *Text as markdown*? The Export menu shows it to admins (owner, superadmin) only; the server allows every reader, visitors included (AL7). Recommendation: keep the server open, it is the same text everyone reads.
- **Q34c** Should the server refuse `final_voting` while a conflict group is unordered? Today only the client gates it (AL9); the resolve gate catches overlapping passes later. Recommendation: leave as is, a supervisor may force it on purpose.
- **Q34d** US-2 promised a proposal count on the list cards; the cards show lines, pages, owner and time. The story now says what the card shows. Add the count only if members ask.

### Decisions needed (Q26–Q30)

| # | Question | Recommendation |
|---|---|---|
| Q26 | Voice: Azure neural TTS, `edge-tts`, Piper, or the owner's own recording? | **Decided 2026-11-13: Kokoro (kokoro-js) at build time** — a local, keyless voice; C stays open per beat |
| Q30 | Norwegian voice, since Kokoro has none: Piper `no_NO-talesyntese-medium`, own recording, or Azure? | Piper for drafts, own recording for the release if Piper is not good enough |
| Q27 | Resolution and ratio: 1280×800 (the script's recommended viewport) or 1920×1080? | **Settled 2026-11-16:** 1280×800 layout, 1920×1200 frames (the default `--scale 1.5`). Found on the way: an *emulated* `deviceScaleFactor` only pads the recorder's frame (content stays 1280×800), and CSS `zoom` on the root skews the app's own rectangle maths (the floating bar lands in the wrong place). What works is Chromium's `--force-device-scale-factor=1.5` launch flag with the plain 1280×800 viewport: the recorder then takes real device pixels and the text is sharp |
| Q28 | Subtitles burnt in, sidecar only, or both? | Both: sidecar `.srt` always, a burnt-in variant (from a generated `.ass` at the real picture size) for channels without caption support |
| Q29 | Build V.1 + V.2 before the design pass? | Yes — the toolkit is ready the day the design lands, and chapter 6 gives an early look at pace and voice |

## Phase D — Dark mode (designed and built 2026-11-17, "as recommended")

**Ask (owner, 2026-11-17):** a dark design as an alternative to the light one, switched with an icon at the
right end of the top bar, for every visitor, signed in or not, and back again.

### What the design pass left us

Every component already draws on the token block at the top of `style.css` (the contract test rejects hex
colours below it), so a dark theme is a second set of values for the same names, not a second stylesheet.
Thirty places still bypass the tokens with literal white or near-black: `#fff` text on filled buttons and
badges, `rgba(255,255,255,…)` glass on the header, footer, bottom bar and dropzone, `rgba(15,23,42,…)` hover
washes, the `rgba(2,6,23,0.55)` modal dim, `#fff` on the toast. Those become tokens first (`--color-on-primary`,
`--color-surface-glass`, `--color-hover`, `--color-dim`), and the contract test is widened to three-digit hex
and `rgba(255` / `rgba(15, 23` below the block. The CSP allows no inline scripts, which decides where the
theme script lives (below).

### Design

**Tokens with `light-dark()`.** One block, two values per token:

```css
:root { color-scheme: light dark; }
:root[data-theme="light"] { color-scheme: light; }
:root[data-theme="dark"]  { color-scheme: dark; }
:root {
    --color-bg: light-dark(#f6f8fb, #0b1220);
    --color-surface: light-dark(#ffffff, #111a2e);
    --color-surface-head: light-dark(#f8fafc, #15203a);
    --color-text: light-dark(#0f172a, #e5e9f2);
    --color-text-muted: light-dark(#64748b, #94a3b8);
    --color-border: light-dark(#e6eaf2, #27324a);
    --tint-success-bg: light-dark(#dcfce7, rgba(34, 197, 94, 0.18));
    --tint-success-fg: light-dark(#15803d, #4ade80);
    …
}
```

`light-dark()` follows the element's `color-scheme`, so the system preference works with no script at all,
the toggle only sets `data-theme` on `<html>`, native controls (selects, scrollbars, the date in the resolved
banner) switch with it, and there is no duplicated block to drift. Supported in every evergreen browser since
mid-2024 (Chrome 123, Firefox 120, Safari 17.5); older browsers get the first value, i.e. today's light theme.
The primary blue stays `#2563eb` in both (it reads on both canvases; the hover darkens in light and lightens
in dark: `light-dark(#1d4ed8, #3b82f6)`). Shadows shrink to borders in dark (`--shadow: light-dark(<today>,
0 0 0 1px rgba(255,255,255,0.04))`), the pending/approved/rejected line highlights go from 0.12 to 0.22 alpha,
the dim behind a dialog from 0.55 to 0.7. The tutorial title card and the Kokoro clip are untouched.

**Toggle.** One icon button, last in `.header-inner` so it sits at the right edge whether `#user-area` shows
*Log in* or the user menu: `<button id="theme-toggle" class="btn btn-ghost btn-icon" aria-label="Switch to dark
mode" aria-pressed="false">` with two inline SVGs (sun, moon; the one for the *other* theme is shown, the way
most apps do it) toggled by CSS on `data-theme`. Two states, not three: the first click moves away from
whatever the system gave, the next click back; the stored choice wins over the system from then on. A
"follow system again" option is not worth a third icon state; if wanted later it is one line on the Profile
page. Touch target 40×40 (`.btn-icon`), focus ring from the tokens, `aria-pressed` reflects dark.

**Persistence and first paint.** `localStorage['vt_theme'] = 'light' | 'dark'` (the pattern of
`vt_proposal_prefs`; no schema change, no server call, works signed out). To avoid a light flash for a user
who chose dark on a light system, a 6-line `public/theme.js` is loaded in `<head>` before the stylesheet:
read the key, set `document.documentElement.dataset.theme`, done. It is an external same-origin script, so
the CSP (`script-src 'self'`) allows it; `tests/frontend.test.js` "app.js is first" becomes "theme.js then
app.js". `index.html` also gets `<meta name="color-scheme" content="light dark">` and two `theme-color`
metas (`media="(prefers-color-scheme: …)"`) so the phone browser chrome matches.

**Behaviour in `app.js` (≈15 lines).** `applyTheme(t)` sets `data-theme`, `aria-pressed` and the label;
the button toggles between the current effective theme and the other (effective = stored, else
`matchMedia('(prefers-color-scheme: dark)')`); a `change` listener on that media query re-renders the label
while nothing is stored. Printing forces light: `@media print { :root { color-scheme: light } }`.

**Tutorial.** `--dark` on `record.js` seeds `vt_theme=dark` through `addInitScript` so the clips can be
recorded in either theme; the release video stays light (Q33).

### Work packages

| ID | Work | Effort |
|---|---|---|
| D.1 | Token the thirty literals; widen the contract test; `light-dark()` values for every token; dark check of every view and modal with the screenshot script from the design pass (both themes, 1280 and 390 px) | S–M |
| D.2 | `theme.js`, `index.html` metas, the toggle button and `applyTheme()`; e2e test: the button flips `data-theme`, survives a reload, `aria-pressed` follows; the phone project checks the header still fits at 390 px with the extra button | S |
| D.3 | Docs: ARCHITECTURE token paragraph, CLAUDE.md `style.css` line, README, manual-validation rows (system switch while open, phone sheet and toast in dark, print is light); `--dark` on the tutorial recorder | S |

Order: D.1 → D.2 → D.3, one commit, full e2e as the gate. Recommended slot: before the V.4 release recording,
so the video shows the header as it will ship.

**Done 2026-11-17, as designed.** Every token in `style.css` is a `light-dark()` pair; the thirty literals
became `--color-on-primary`, `--color-surface-glass`, `--color-hover`/`-strong`, `--color-line-sep` and
`--color-dim`; shadows are three layers whose colours switch to `transparent` or a hairline in dark (a shadow
list cannot sit inside `light-dark()`, which takes colours only). `public/theme.js` in `<head>`, the two
`theme-color` metas, the sun/moon button last in `.header-inner`, `applyTheme()`/`wireThemeToggle()` in
`app.js` (1 671 lines), print forced light, `--dark` on the tutorial recorder. Tests: `tests/e2e/theme.spec.js`
(2: dark system → `aria-pressed`, click → `data-theme=light` + stored, reload keeps it, click back; light
system stays light and the button sits at the header's right edge), a phone header assertion in
`mobile.spec.js`, the contract test widened to three-digit hex, white/black rgba and a `light-dark(` check
on eight core tokens. Every view and modal screenshotted with a dark system scheme at 1280 and 390 px.
92 e2e, 367 node tests green.

### Decisions needed (Q31–Q33)

| # | Question | Recommendation |
|---|---|---|
| Q31 | Two-state toggle (light ↔ dark, stored choice wins) or three-state (system → light → dark)? | **Two-state**: one icon, no "auto" state to explain; the system preference is honoured until the first click |
| Q32 | Icon: sun/moon outline icons showing the theme you would switch *to*, or a half-filled circle that stays the same? | **Sun/moon**, the convention users know; inline SVG so it inherits `currentColor` |
| Q33 | Record the tutorial in dark too? | **No**: one video, light; `--dark` exists for a screenshot or a short clip if wanted |

## Security review 2026-11-18 (before onboarding more users; commits 938f012 + 7da2846; three read-only reviews, every listed finding verified in code)

Nothing critical or high was found in the application. The authorisation core, the session scheme, the
`esc()` discipline and the CSP held up to a second independent pass; the 2026-10-21 fixes are all in place.
What remains is one information leak through the activity feeds, lifecycle looseness that lets a
participant disturb a running vote, missing validation on the invite route that onboarding will exercise,
three patched-upstream dependency advisories, and the hardened server template granting the deploy account
more sudo than its own header promises. Production runs `SIGNUP_MODE=open`: anyone with an email address
gets an account, which is fine while documents are reachable only by invitation, but is the first setting
to revisit if the site becomes public.

### T1 — Patch before onboarding (application)

| # | Finding | Where | Fix |
|---|---|---|---|
| T1.1 | **Vote choices leak to every reader**: `vote_cast`/`vote_changed` are logged with `{ vote_value }` and both activity feeds return the row with `user_id`/`user_name`; `redactActivity` strips only `previous_text` and `email`, while `GET /variants/:id/votes` deliberately withholds identities below voter | variants.js:548, documents.js:611, activity.js:154, access.js:86 | Add `vote_value` to the redacted keys below supervisor (one line); test in group AA/AC |
| T1.2 | **Proposing during `voting`/`final_voting`**: `POST /documents/:id/variants` refuses only resolved/archived, so any proposer adds untallied proposals that block `resolveBlocker` (422) until a supervisor marks each not applicable; fork already requires supervisor in those phases | documents.js:542 vs variants.js:147 | Require supervisor while `voting`/`final_voting`, mirror in app.js:376 and ARCHITECTURE |
| T1.3 | **Invite email unvalidated**: `POST /documents/:id/access` checks only `!email`; a number throws (500), any string without `@` or of any length becomes a `users` row and an email attempt | documents.js:647 | Same check as auth.js:77 (`string`, `@`, ≤ 254); wrap user INSERT + access upsert + log in one `transaction()` |
| T1.4 | **Dependency advisories** (production): `body-parser` < 1.20.9 (DoS via trailing bytes after a compressed body, high), `proxy-addr` < 2.0.8 (IP spoofing via IPv4-mapped IPv6 trust subnet, critical upstream; not reachable here because `trust proxy 1` is a hop count, not a subnet), `qs` ≤ 6.16.0 (stringify DoS, moderate) | package-lock.json via express 4.22.3 | `npm audit fix` (lockfile only, stays inside express 4.x ranges), `npm test`, redeploy |

### T2 — Server template and deploy script (hardened layout)

| # | Finding | Where | Fix |
|---|---|---|---|
| T2.1 | **Sudo wildcards reach root**: `/usr/bin/certbot *` accepts `--pre-hook`/`--deploy-hook` (arbitrary command as root); `/usr/bin/journalctl -u votetext *` without `--no-pager` pipes into `less`, whose `!sh` is a root shell. A leaked deploy key is root, which the template header says it must not be | cloud-init-hardened-example.yaml:106-108 | Exact certbot command (renewals run from `certbot.timer` as root anyway), `journalctl -u votetext --no-pager *`, `Defaults!VOTETEXT_SVC,VOTETEXT_WEB noexec`; apply on the live box by editing `/etc/sudoers.d/votetext` with `visudo -f` |
| T2.2 | **App process reaches the backup key and backups**: `ReadWritePaths=… /opt/votetext/backups`, and the offsite key under `/opt/votetext/.ssh` is readable by the service user; an RCE in Node could wipe local and offsite backups | cloud-init-hardened-example.yaml:184, 242 | `InaccessiblePaths=/opt/votetext/.ssh`, drop `backups/` from `ReadWritePaths` (cron and deploy.sh write there outside the unit); update tests/deploy.test.js:500 |
| T2.3 | **Audit accepts a world-readable data dir**: `--check` treats mode 755 as OK; the simple template creates `data/` 755 with umask 022 so the SQLite file (sessions, codes, emails) is readable by every local account | scripts/deploy.sh:108; cloud-init-example.yaml:428 | Warn unless 700/750/2770; confirm production is on the hardened layout (`--check` reports the service user) |
| T2.4 | Video upload follows symlinks in the working tree (`[ -f ]` is true for a link; `tar -cz` stores the link; static serving follows it) — needs a tampered checkout, so low | scripts/deploy.sh:215, 240 | `[ -f "$f" ] && [ ! -L "$f" ]` |
| T2.5 | Simple template serves plain HTTP (certbot without `--redirect`); cookie is `secure` so it cannot leak, but the app loads in cleartext | cloud-init-example.yaml:405 | Add `--redirect` |

### T3 — Lifecycle and hygiene (decide, then fix in one pass)

| # | Finding | Fix |
|---|---|---|
| T3.1 | Unhide after resolve leaves a live `pending` proposal on a resolved document (hidden rows are skipped by `loadOutcomes`) | Refuse unhide when resolved/archived, or set hidden pending rows `not_applicable` at resolve |
| T3.2 | `voting → open` (admin) keeps `final_*` tallies while the proposer may edit `new_text`; a later resolve applies new text to old numbers | Clear tallies when leaving `final_voting` backwards, or block edits on tallied variants |
| T3.3 | Comments and relations have no document-status check (comments on resolved documents are by design — confirm); `to_variant_id` not integer-checked (500 on an object) | Decide on comments; `Number.isInteger` on relation ids |
| T3.4 | Per-document feed shows moderation actions (`user_blocked`, access changes) with target ids to every viewer | Redact or filter below supervisor |
| T3.5 | Several mutation + `logActivity` pairs run outside `transaction()` (PATCH document, doc-vote, access, schedule, threshold, conflict order, comments PATCH, user protection) — a missing log row at worst | Wrap when touching those routes |
| T3.6 | `tests/e2e/xss.spec.js` covers titles, variants and comments but not display names, organisations, the activity feed, user search, access modal or the print popups | One profile with the IMG payload and assertions on those views |
| T3.7 | HSTS without `includeSubDomains`; no `Permissions-Policy`; `restore` in deploy.sh leaves `.deploy-stage` (incl. `.env.new`, mode 600) behind on failure; OTP codes stored in clear for their 10 minutes | Low; fold into the next hardening pass |

### Verified as mitigated this time (no action)

Sessions (32 random bytes, HMAC-signed cookie, timing-safe compare, `is_active` on every request, 72 h, HttpOnly/SameSite=Lax/Secure); OTP (per email 5 per 15 min, per IP 10 code requests and 20 wrong codes per 15 min, 100 sign-in requests/min, older codes invalidated, same response in `invited` mode whether or not the address is allowed, nginx `limit_req` on `/api/auth/`); `X-Forwarded-For` (nginx appends `$remote_addr`, `trust proxy 1` reads exactly that entry, the app binds loopback, ufw opens 2222/80/443 only); CSRF posture (SameSite=Lax + JSON content type + CORS allow-list); CSP blocks inline and external scripts; every `innerHTML` interpolation passes `esc()` or is a server integer/enum; hash router accepts digits only; localStorage values allow-listed; print popups escape every value and inherit the CSP; IDOR (every sub-route re-derives the document; cross-document parent/child refused); mass assignment (settings, profile and role whitelisted); SQL fully parameterised; `deleted_at IS NULL` on every document load; moderation hiding consistent across list, feed, relations, resolve, copy and share; secrets never in the release archive; backups by `VACUUM INTO` with retention.

Effort: T1 ≈ S (four small changes + three API tests + `npm audit fix`), T2 ≈ S in the repo plus one `visudo` and one unit edit on the live box, T3 ≈ M. Recommended order: T1.4 and T1.1–T1.3 in one commit with tests, then T2.1–T2.3 (template + deploy.sh + `npm run test:deploy`), then T3 after the owner's decisions on T3.1–T3.3.

**Patched 2026-11-18 (owner: "go ahead")** — T1.1 (`vote_value` joins the redacted keys), T1.2 (403 below supervisor during `voting`/`final_voting`, `canPropose` in app.js mirrors it, UC-2 preconditions), T1.3 (invite address validated like `request-otp`, user + access + log in one transaction) with API group AF (4 tests) and one frontend contract; T2.1 (exact certbot line, `journalctl … --no-pager *`, `Defaults!VOTETEXT_SVC noexec`), T2.2 (`ReadWritePaths` data only, `InaccessiblePaths=-/opt/votetext/.ssh`), T2.3 (audit accepts 700/750/770/2750/2770 only), T2.4 (`[ ! -L ]`), T2.5 (`--redirect`) with two deploy contracts; `npm run test:deploy` green. T1.4 done by the owner the same day (`npm audit fix`: body-parser 1.20.9, proxy-addr 2.0.8, qs 6.16.2 in the lockfile; the five advisories left are dev-only, minimatch under nodemon and sharp under kokoro-js, and never reach the server's `npm ci --omit=dev`).

**T3 built 2026-11-18 (owner's decisions: comments on resolved documents stay allowed but the admin can close the document; voting → open makes the admin choose between clearing tallies and keeping them with locked proposals; unhide after resolve is refused).** T3.1 refused (422). T3.2 `tallies: 'clear' | 'keep'` on `voting → open`, radio in the status modal, locked Edit on the proposal page (UC-28). T3.3 comments stay; `Number.isInteger` on `to_variant_id`; **UC-27 Close a document**: `archived` = closed (resolved text readable, proposals/discussion/votes supervisor-only, no new comments or relations, status modal explains it, `archived → resolved` reopens; "hide it" = the existing delete). T3.4 access-management rows out of feeds below supervisor and of the global feed. T3.5 every mutation + log pair now runs in `transaction()` (document PATCH, doc-vote, schedule and cancel, threshold, conflict order, self-edit, comment PATCH, user protection). T3.6 `xss.spec.js` covers a hostile profile in the thread, the activity feed, user search and the print popup. T3.7 HSTS `includeSubDomains`, `Permissions-Policy`, `restore` removes `.deploy-stage`; OTP codes stay in clear for their ten minutes (the tests read them from the database, and hashing them would need a test-only path — left as is). API group AG (7), `tests/e2e/lifecycle.spec.js` (2), two more XSS e2e.

**V.5 Voice-over recording service (asked 2026-11-18, designed, not built)** — `specs/voiceover-service.md`: a second Node process in `voiceover/`, token links, browser recorder per beat, owner review and picks converted to the toolkit's WAV format; recommended to run as a second unit on the VM behind nginx `/voiceover/` after B.2 (microphone access needs HTTPS, so a laptop-run service would need a tunnel anyway). Effort M. Cheap alternative: share the printed take list and collect phone recordings by hand.

**V.6 Norwegian narration by synthesis (decided 2026-11-19, planned, not built)** — `specs/tutorial-norwegian-tts.md`: Chatterbox Multilingual clones the owner's voice from one Norwegian clip (`tutorial/voices/`, gitignored) and renders every beat through a `jobs.json` child process from `tutorial/lib/tts.js` (`--engine chatterbox`, cache `chatterbox-<hash>.wav`, resampled to 48 kHz); Piper `no_NO-talesyntese-medium` as `--engine piper` backup. Built 2026-11-19: `tutorial/tts/` (install.sh, chatterbox_tts.py, piper_tts.py, preview.js, README; npm `tutorial:tts-install` / `tutorial:tts-preview`; unit contract 40th), venv installed, chapter 6 rendered with the stock voice: 5½–8½ min per beat on the CPU (≈ 5–6 h for a whole video), 48 kHz mono WAVs under `tutorial/out/tts-preview/`. Owner judged the stock voice "okay-ish, a north-Norwegian/English crossover" → proceed. Same day: `export-jobs.js` packs scripts + 51 beats + clip for the owner's Ryzen 9900X / RTX 4090 machine (Ubuntu under WSL2 recommended: `install.sh --cuda`, CUDA via the Windows driver), `--import` brings the takes back as `chNN-<beat>.wav` with `.txt` sidecars for change detection — no `--engine` flag needed on that path. Owner next: record the clip, pack, render on the GPU, import, build the video. Supersedes the hand-recording round for V.4 and parks V.5.

**Where T2 actually lands.** The live VM was built from the simple template: the deploy account is the service account and has full passwordless sudo, and there is no `/etc/sudoers.d/votetext` to edit. T2.1–T2.3 therefore reach production only through **B.2** (convert the VM in place, `ops/notes/harden-live-vm.md`); its steps 2.5 (unit: `ReadWritePaths` data only, `InaccessiblePaths`) and 2.6 (sudoers without any certbot rule, `journalctl … --no-pager *`, `noexec`) were updated to the patched rules on 2026-11-18. Until then `--check` reports the full-sudo warning and, after this round, the data-dir mode. Still with the owner: B.2, then B.1, and the T3 decisions.

---

## Remaining work packages

### Phase 4 — Visual design pass — done 2026-11-16

**Direction (owner: "as recommended", 2026-11-16):** keep the blue primary, one system font stack, the
current density, light only; restyle the phone sheet and list controls on the way. CSS-first, no DOM
changes beyond three small JS touches.

**Done.** `style.css` now opens with one token block that every component draws on: the palette, five
semantic tints (`--tint-*-bg/fg/border/soft`) replacing some sixty scattered hex values, a radius scale
(8 / 12 / 16 / 20 px + pill) replacing eleven ad-hoc radii, `system-ui` / `ui-monospace` font stacks,
one emphasis weight (700, was 600–900 mixed). Panel headers, toolbars and control strips share one
surface token; selects share a drawn chevron; the toast accent is the primary blue (amber stays for
voting notices). The review, conflict and final-voting screens were the oldest-looking and now use the
same cards, badges and tints as the document page (conflict group = soft amber card, overall document
vote = white card). Phone: the ≤ 480 px header renders the nav as underlined tabs with a current-page
marker (`aria-current="page"`, set in `router()`); the document header wraps its action buttons under
the title; access rows wrap; page headers wrap title, toolbar and notice. The list controls are a
two-column grid in the sidebar and the sheet, still `<select>`s (the e2e browse tests drive them with
`selectOption`; segments were not worth breaking that), built once per holder (**K.3 done**).

**Found on the way and fixed:** `FINAL_VOTING` badge had no rule and showed the underscore
(`statusBadge()` now prints the label with a space; `.status-final_voting` added); two undefined
tokens (`--color-muted`, `--color-text-secondary`) made two texts fall back to black; a duplicate
`.btn-success`; the document header, access rows and final-voting header overflowed a phone screen
(found by a scripted overflow audit over every view and modal at 390 px); no nav link ever showed the
current page; the manual checklist still said submitted lines turn amber.

**Gate:** `tests/frontend.test.js` gained a design-token contract (no six-digit hex below the token
block; a `.status-*` rule for every document status in `schema.sql`); the full e2e suite (89, Firefox +
Chromium phone) and `npm test` green; every view and modal screenshotted at 1280 px and 390 px before
and after. app.js 1 646 lines. Not done, by decision: a webfont, segmented controls; dark mode is now its own Phase D (designed 2026-11-17).

### Phase 5 — Manual validation

All sign-off rows in `specs/manual-validation.md` are empty, including the three added
for the review fixes, phase 3 and the deploy.

### Phase 6 — Tutorial video

Both scripts match the app as of 2026-11-16 (floating bar, filter/order selects, stay-in-place toast, blue pending highlight). Production is Phase V above: V.1 + V.2 are built (chapter 6 in English, `npm run tutorial -- 6`), the Norwegian track takes the owner's recordings per beat (`--list-beats`); V.3 (all chapters, `npm run tutorial -- all --burn`, the phone clip) is done; V.4 is the owner's review and the release recording.

### Phase 7 — Launch

The consolidated list is **Before launch** above (A–D). Nothing else.

### Phase L — Norwegian and English UI (planned 2026-12-16; decisions Q1–Q6 made 2026-12-18; L.1–L.4 built 2026-12-18/19; L.5 open)

Asked for by the first member suggestion; the owner chose the whole app. The plan, the glossary for the owner to correct, the mechanism (`public/i18n.js`, `t()` declared in `app.js`, `vt_lang` like the theme, `DEFAULT_LANG` per deployment, server messages translated on the client) and five phases L.1–L.5 with tests are in `specs/localization-plan.md`. L.1 done: `public/i18n.js`, `t()`, `vt_lang` + header toggle, `DEFAULT_LANG`, the proposing flow, proposal page controls, vote buttons, statuses, relative times (≈100 entries), contract test, `norwegian.spec.js`. L.2 done the same day: the whole client (app.js, review.js, auth.js, index.html; ≈480 entries), recorder `--ui` flag for L.4. L.3 done 2026-12-19: ≈110 server messages as entries, 19 patterns for messages with numbers or names (`I18N.patterns.no`, captures translated in turn), the login email in Norwegian (`otpMail`, `lang` on the OTP request), contract test extended to every `error:` text in `src/`. L.4: short guide (2026-12-18) and the full Oslo Norwegian video (2026-12-19) re-rendered over the Norwegian interface. Next: owner reviews the dictionary (≈600 entries); L.5 `DEFAULT_LANG=no` on production.

### Phase W — Meeting readiness (designed 2026-12-19 from an Opus review measured on a scratch database with 300 users, 3000 proposals, 6000 comments, 28k votes; built 2026-12-19)

The owner's question: will the activity list hold when ~300 members join, each makes up to 10 proposals, comments on them and ~3000 votes are cast? The feed itself does (paged at 20, client renders only those). What breaks first, in order, and what W does about it:

| # | Finding | Fix | Effort |
|---|---|---|---|
| W.1 | Per-IP sign-in limits assume one person per address: 10 codes / 15 min, 20 wrong codes / 15 min, `RATE_LIMIT_MAX` 100/min; mail budget 300/h for the whole server; 20 new-address invites per hour. A venue Wi-Fi is one address, so ~290 of 300 wait | All five configurable (`OTP_CODES_PER_IP`, `OTP_WRONG_CODES_PER_IP`, `RATE_LIMIT_MAX`, `MAIL_BUDGET_PER_HOUR`, `INVITE_EMAILS_PER_HOUR`) with room-sized defaults (300, 300, 1000, 1000, 300); the per-email limits (`OTP_MAX_ATTEMPTS`, codes per email) keep protecting each account | S |
| W.2 | The hardened nginx template rate-limits all of `/api/auth/` at 30/min per address, which includes the session check every page load makes | Limit only `request-otp` and `verify-otp` | S |
| W.3 | `GET /documents/:id/variants` measured 814 ms at 3000 proposals (four per-proposal line/page subqueries, a COUNT for `proposal_num`), on every document open, proposal open and new proposal, on the single synchronous thread | `ROW_NUMBER()` over all variants of the document for `proposal_num` (same numbering as before, withdrawn ones keep their slot); line/page ranges from one read of `document_lines` and a binary search in JS (≈20 ms) | M |
| W.4 | Global feed query plan starts from `users` and sorts every visible row: 25 ms per poll, 300 pollers = 10 req/s | `CROSS JOIN users` so SQLite reads `activity_log` newest-first via its index (0.1 ms) | S |
| W.5 | The poll fetches the newest 20 rows with no `since`: in a busy meeting the voting-scheduled toast and the unread badge miss events | `?since=<iso>` on `GET /api/activity` (up to 100 rows newer than it); the poll sends it and accumulates the unread count | S |
| W.6 | Overlap map in the browser compares every proposal pair: ~4.5M comparisons at 3000, ~1 s on a phone | Sort by `char_start`, stop the inner loop at the first proposal starting after the current one ends | S |
| W.7 | Not done, noted: the sidebar renders every card (3000 cards in one innerHTML works but is heavy on phones — a "show more" cap is a UX decision); gzip for JSON in nginx (`gzip on; gzip_types application/json`, 1.3 MB → ~150 kB per proposal list) belongs in B.2 on the live VM; a load test with 300 simulated clients from one address before the first real meeting | — |

### Any time, in parallel

| ID | Item | Effort |
|---|---|---|
| D1 | Rename `howot-host-service.md` and decide whether it belongs in the repo; drop `resume.txt` | S |
| D2 | Major dependency bumps when convenient: express 5, better-sqlite3 12, resend 6, dotenv 18 — none required, each needs the suite run | M |

### Later — analysed, not implemented

Design notes for the items previously listed as "noted, not planned" and "later, if
wanted" (2026-10-03). Each has a verdict; none is scheduled.

#### L1 — UI stricter than the API: Delete, Copy, Withdraw

*Today.* Delete document and Copy are shown to the owner only; the API allows
`DELETE /documents/:id` for owner or superadmin, and `copy-data` for any document admin.
Withdraw is shown to the proposer only; the API also lets a superadmin withdraw anyone's
proposal.

*Options.* (a) Align the UI with the API: Delete for owner + superadmin, Copy for
`hasLevel(doc, 'admin')`, Withdraw for proposer + superadmin. (b) Tighten the API to the
UI. (c) Leave.

*Verdict.* **(a), S, whenever a superadmin actually needs it.** The API behaviour is the
documented one (ARCHITECTURE § Global roles) and superadmin is a manual DB grant. Three
one-line condition changes plus three assertions in `supervisor.spec.js`'s pattern. Risk:
none — the server already enforces it.

#### L2 — `decideOutcomes` on legacy three-level chains

*Today.* A child whose parent is itself a child (only possible with data created before
the nesting guard of phase 1) is decided by row order: if it is listed after its parent
it is skipped correctly, otherwise both can pass and produce an overlap blocker. Never a
wrong resolved text, only a confusing message.

*Options.* (a) Normalise the data once: `UPDATE variants SET parent_variant_id = NULL,
vote_order = NULL WHERE parent_variant_id IN (SELECT id FROM variants WHERE
parent_variant_id IS NOT NULL)` — releases grandchildren to unordered roots. (b) Make
`decideOutcomes` order-independent: decide roots, then repeat over children until no
outcome changes (at most depth passes), treating a child whose parent is undecided as a
root. (c) Leave.

*Verdict.* **(a) as a one-off SQL in the first live deploy's notes, plus (b) as a
5-line change with a unit test — S.** (a) removes the only data that can trigger it;
(b) costs nothing and closes the class. Not urgent: the production database predates
conflict ordering entirely, so it most likely has no chains at all — check with
`SELECT COUNT(*) FROM variants c JOIN variants p ON p.id = c.parent_variant_id WHERE
p.parent_variant_id IS NOT NULL` before doing anything.

#### L3 — Distributed invalidation of a victim's sign-in code

*Today.* Five wrong codes for an address invalidate its outstanding code. One client
address is capped (20 wrong codes / 15 min) so a single machine cannot keep a victim out;
twenty machines could. The victim just requests a new code, so the effect is annoyance,
not lockout, and it requires the attacker to know the address and keep going.

*Options.* (a) Accept. (b) Bind each code to the browser that requested it: a random
`request_token` stored on the `otp_codes` row (schema change) and set as an HttpOnly
cookie on `request-otp`; `verify-otp` matches email + code + token, and wrong attempts
count per token. An attacker never holds the victim's token, so their attempts touch a
code the victim never sees. Cost: requesting on one device and verifying on another stops
working (rare; the error can say "request the code on this device"). (c) Magic link in
the email instead of a code — bigger change, same device-binding issue. (d) Backoff
instead of invalidation (1 s, 2 s, 4 s … per email) — keeps the code valid but a
distributed attacker still slows the victim down.

*Verdict.* **(a) now; (b) is the right fix if it ever matters — M, needs a `schema.sql`
change (ask first), AA13/AA21/AA22 rewritten, and one e2e login test.** The threat needs
a motivated attacker with many addresses against a small committee tool; the cost of (b)
is a real usability edge case. Revisit if a lockout is ever reported.

#### L4 — Draft text editing (Q3 b)

*Today.* Document text is immutable after creation; a wrong draft is fixed by **Copy**
→ correct → create, which also orphans the draft (there is no delete-and-replace flow).

*Design.* `PATCH /documents/:id` accepts `text` **only** when `status = 'draft'` and the
document has no variants at all (not even withdrawn ones — offsets would be meaningless):
in one transaction delete `document_lines`, re-run `importText` with the current
`lines_per_page`, update `total_lines/pages/chars`, log `document_updated
{ text_replaced: true, from_lines, to_lines }`. 422 otherwise. UI: a "Replace text"
textarea in the settings modal, shown only for drafts without proposals, prefilled from
`GET /:id/text`. Tests: replace succeeds on an empty draft; 422 on open, on a draft with
one variant, on a draft with a withdrawn variant; page count updates; activity row.

*Verdict.* **Worth doing — M — after the design pass, before the tutorial is recorded**
(chapter 2 then regains "room to fix typos" and the Copy workaround note goes away). No
schema change. Risk: low; the guard "no variants" keeps offsets safe.

#### L5 — Documents reached through default access (Q4 b)

*Today.* A document with `default_access` set is reachable by link only; it never
appears in that user's document list or activity feed. The tutorial says "share the link".

*Options.* (a) Auto-join: on the first `GET /documents/:id` by a user without a record,
insert a `user_document_access` row at the default level (`invited_by NULL`). Pros: the
document then behaves exactly like an invitation everywhere. Cons: a GET writes; a
later change of the default no longer affects users who already joined; the access list
fills with everyone who ever opened the link. (b) Query-time inclusion: `GET /documents`
and the feed's visibility SQL also match `d.status != 'draft' AND
json_extract(d.settings, '$.default_access') IS NOT NULL` for any signed-in user, with
`access_level` = that default. Pros: no writes, follows the current default, no new
rows. Cons: on a multi-group instance every signed-in user sees every default-access
document in their list — which is exactly what the setting means ("any signed-in user").
(c) Leave link-only.

*Verdict.* **(b) — S — if asked for; (c) until then.** It is one `OR` clause in
`VISIBLE_DOCUMENT_IDS_SQL` (shared by the list and the feed) plus `access_level` in the
list query, Y7-style tests, and a two-line change to UC-5 and the tutorial. Avoid (a):
hidden state created by a read request is the kind of thing that surprises later. Note
that (b) makes default-access documents visible to *all* accounts on the instance; with
`SIGNUP_MODE=invited` that is the invited circle, with `open` it is the public.

#### L6 — Restore or purge of soft-deleted documents

*Today.* `DELETE /documents/:id` sets `deleted_at`; the row and everything under it stay
forever, invisible, and cannot be brought back without SQL.

*Design.* Restore: `POST /documents/:id/restore` (owner or superadmin), clears
`deleted_at`, logs `document_restored` (schema change: one new action — ask first).
Listing: `GET /documents?deleted=1` returns the caller's own deleted documents; the
document list gets a "Deleted" filter with a Restore button. Purge: the daily
`purgeExpired()` job also hard-deletes documents with `deleted_at` older than
`DELETED_RETENTION_DAYS` (default 30, new env var); `ON DELETE CASCADE` already removes
lines, variants, votes, comments, access rows and activity. Tests: restore round trip;
restore by a non-owner → 403; purge removes a 31-day-old document and its children and
leaves a 29-day-old one; `document_deleted` activity survives as long as the document.

*Verdict.* **Worth doing, M, after launch.** Restore is the user-facing half and is cheap;
purge is what keeps the database from growing with ghosts and is what makes "delete"
honest for GDPR-style requests. Needs one activity action and one env var — both to be
approved.

#### L7 — Pagination for the document and user lists

*Today.* `GET /documents` and `GET /users` return everything; the document grid renders
all cards. Fine up to a few hundred documents.

*Design.* Server: `?page=&limit=` (limit default 50, max 200) with `ORDER BY updated_at
DESC` already in place; response gains `page` and `has_more`. Client: a "Load more"
button under the grid that appends the next page (no page numbers — the list is sorted
by activity). Users page: the same plus the existing `?q=` filter box exposed in the UI.
Tests: two pages of three documents each with `limit=3`; `limit` clamped; the e2e
document list still finds a document created in the test.

*Verdict.* **Not needed for launch — S–M when an instance passes ~200 documents.** The
real cost today is the `GET /documents` payload on every list view, not correctness.
Add a `COUNT` check to the health-check skill instead so it is noticed.

#### L8 — Deactivating a user

*Today.* `users.is_active` exists and is honoured (an inactive user cannot sign in and
existing sessions stop working at the next request), but nothing sets it except SQL.

*Design.* `PATCH /users/:id/active { is_active }` (superadmin, `requireRole`), refusing
to deactivate yourself or another superadmin; on deactivation delete the user's sessions
and mark their outstanding OTP codes used; log `user_deactivated` /
`user_reactivated` (two new actions — ask first). The Users page gets a Deactivate /
Reactivate button next to Protect; the user list already shows "inactive". Their
proposals, votes and comments stay (authorship is history). Tests: X-group style —
non-superadmin 403; deactivate → their session 401 and `verify-otp` 403; reactivate →
sign-in works; self-deactivation 400.

*Verdict.* **Worth doing before the first real multi-group use, S.** It is the only
moderation action that currently requires the database shell, and the first thing an
operator will need when someone leaves a committee. Two activity actions to approve.

#### L9 — "Export resolved document (further polish)"

*Today.* Markdown and print-HTML exports of the resolved text with the
PASSED/FAILED/RESOLVED line and the timestamp. The README roadmap item has no spec.

*Options.* (a) An appendix in both exports listing every proposal with its outcome:
`#N · title · proposer · yes/no/abstain · approved/rejected/not applicable`, so the
exported document carries its own decision record. (b) A side-by-side "original vs
resolved" diff export. (c) `.docx`/PDF generation — needs a dependency or a headless
browser; against the minimal-dependency rule. (d) Include the overall document vote
figures in the header line.

*Verdict.* **(a) + (d), S–M, after launch — it is what a secretary attaches to the
minutes.** The data is already on the page (`GET /documents/:id/variants` carries
status and tallies). (b) is nice but the per-proposal diffs already exist on each
proposal page; (c) stays out unless a group insists — "Print HTML → Save as PDF" covers
it.

### Order, if all of them were wanted

L4 (draft editing) and L8 (deactivate user) first — both small, both close a visible
hole; then L6 (restore/purge) and L9 (export appendix); L1, L2, L5 on demand; L7 when
the numbers call for it; L3 only if a lockout is ever reported.
