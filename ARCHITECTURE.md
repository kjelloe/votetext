# VoteText — Architecture

## Overview

VoteText is a self-hosted collaborative document-voting platform. Users upload text documents, propose targeted changes (variants), vote on proposals, and discuss them in threaded comments. The goal is transparent, auditable text decision-making.

```
Browser (Vanilla JS SPA)
        │  HTTP + cookie session
        ▼
Express HTTP server  ──  static files (public/)
        │
        ├── /api/auth       OTP login, session management
        ├── /api/documents  document CRUD + line parsing
        ├── /api/variants   variant proposals + relations
        ├── /api/comments   comment CRUD
        ├── /api/activity   event feed
        ├── /api/users      superadmin user admin (roles, is_protected)
        ├── /api/suggestions improvement suggestions (UC-32)
        ├── /studio/<token> voice studio (UC-36, only while the token file exists)
        └── /healthz        liveness (exempt from the lockdown)
        │
        ▼
better-sqlite3 (synchronous)
        │
        ▼
data/votetext.db  (single SQLite file, WAL mode)
```

---

## Technology Choices

| Layer | Choice | Why |
|-------|--------|-----|
| Runtime | Node.js 18+ | LTS, native fetch, `node:test` built in |
| HTTP | Express 4 | Minimal, well-understood, enough middleware |
| Database | SQLite via `better-sqlite3` | Zero-config, single file, synchronous API = simpler code |
| Auth | Passwordless email OTP | No password storage, Resend SDK covers email delivery |
| Frontend | Vanilla JS + HTML + CSS | No build step, no framework churn; `app.js` < 2000 lines, split by role into `auth.js`, `review.js` and `selection.js` |
| Deployment target | Single Linux VPS | Single-process, SQLite handles thousands of concurrent readers in WAL mode |

---

## Directory Structure

```
votetext/
├── schema.sql              — canonical DB schema (do not modify)
├── package.json
├── .env                    — secrets (gitignored)
├── data/
│   └── votetext.db         — SQLite database (gitignored)
├── scripts/
│   ├── init-db.js          — creates DB from schema.sql
│   ├── deploy.sh           — deploy the committed HEAD over SSH (tests, upload, backup, migrate, health check, rollback; --check audit)
│   ├── backup-pull.sh      — fresh VACUUM INTO backup on the server, rsync to ~/votetext-backups, integrity check (npm run backup:pull)
│   ├── lockdown.sh         — on|off|status: MAINTENANCE file in the data dir → 503 + notice for everyone (npm run lockdown)
│   ├── studio.sh           — on|off|status|pull: STUDIO token file in the data dir → the voice studio page; pull copies the takes home (npm run studio)
│   ├── studio-beats.js     — renders src/studio/beats.json from the four script files (npm run studio:beats)
│   ├── grant-role.js       — grant creator/superadmin from the shell
│   ├── migrate.js          — brings an existing database in line with schema.sql (schema-driven, one transaction)
│   ├── seed.js             — seeds sample data for development
│   └── seed-demo.js        — tutorial-video demo data: seeds a scenario from tutorial/scenarios/ (garden by default, oslo)
├── tutorial/               — scripted recording of the tutorial video (not part of the app or of npm test; see § Tutorial toolkit)
├── src/
│   ├── server.js           — Express app; only calls listen() when run directly
│   ├── db.js               — single better-sqlite3 connection + query helpers
│   ├── lib/
│   │   ├── text.js         — pure helpers: applyVariantsToText, passesThreshold, decideOutcomes, escapeHtml, importText (unit-tested)
│   │   ├── limits.js       — text caps (checkText) for every stored string
│   │   ├── cooldown.js     — per-user proposal and comment cooldowns
│   │   ├── wav.js          — wavInfo() header check for uploaded takes, encodeWav() for fixtures (unit-tested)
│   │   └── mail.js         — sendMail(): single Resend entry point, client created on first send
│   ├── middleware/
│   │   ├── auth.js         — optionalAuth / requireAuth / requireRole
│   │   ├── access.js       — resolveAccessLevel + meetsLevel (THE access decision) + requireDocumentAccess(minLevel)
│   │   └── errors.js       — centralized JSON error handler
│   └── routes/
│       ├── auth.js         — OTP request/verify, logout, profile
│       ├── documents.js    — document CRUD, text import, variant/access sub-routes
│       ├── variants.js     — variant CRUD, relations, voting, comments
│       ├── comments.js     — comment edit/delete + moderation hide/unhide (standalone path /api/comments/:id)
│       ├── activity.js     — user activity feed
│       ├── users.js        — superadmin user list + is_protected management
│       ├── suggestions.js  — improvement suggestions: POST by any member (hourly cap), GET by the superadmin (UC-32)
│       └── studio.js       — the voice studio: token check, page assets, beats, take upload/list/replay (UC-36)
│   └── studio/             — the studio page itself (index.html, studio.js, studio.css, recorder-worklet.js, beats.json) — served only through routes/studio.js, never by the static middleware
├── public/
│   ├── index.html          — SPA shell
│   ├── maintenance.html    — self-contained bilingual notice served with 503 while the lock file exists ({{note}} placeholder)
│   ├── app.js              — client router + all-role views (< 2000 lines)
│   ├── auth.js             — login, profile completion modal, profile page
│   ├── review.js           — creator/supervisor/editor/admin views and modals: review, conflict resolution, final voting, resolved text, moderation, user admin, new document, settings, status
│   ├── selection.js        — floating Propose / Variant toolbar on a text selection, fork modal, variant chooser, selected-line marks, keyboard-aware bottom sheet (Phase M)
│   ├── style.css           — design tokens (one block of light-dark() pairs: palette, tints, radius scale, font stacks) + all component styles
│   ├── theme.js            — <head> script: stored theme and language onto <html> before first paint
│   ├── i18n.js             — Norwegian dictionary (I18N.no, English-text keys; I18N.en context keys; patterns for server messages; dynamicKeys); t() lives in app.js
│   └── video/              — published tutorial videos (gitignored apart from README; filled by npm run tutorial:publish, shipped by deploy.sh, listed as config.tutorial_videos)
├── specs/
│   ├── localization-plan.md — Phase L: Norwegian + English interface, decisions, glossary, phases L.1–L.5
│   ├── test-plan.md        — human-readable test scenarios
│   ├── user-stories.md     — US-1 … US-20 and their Playwright coverage map
│   ├── manual-validation.md — what only a person can check, with sign-off rows
│   ├── voiceover-service.md — V.5 voice-over service design (parked)
│   ├── tutorial-norwegian-tts.md — Chatterbox voice clone for the Norwegian narration (V.6)
│   ├── use-cases.md        — detailed user flows (UC-1 …)
│   ├── tutorial-video-script.md — video walkthrough script (EN + .no.md Norwegian; .oslo.md/.oslo.no.md for the Oslo scenario, with its production record)
│   └── tutorial-norwegian-recording.md — step by step: the owner's Norwegian narration takes
└── tests/
    ├── api.test.js         — integration tests (node:test, no extra deps)
    ├── unit.test.js        — pure helpers (src/lib/text.js, src/lib/wav.js), the committed beats.json, the tutorial toolkit
    ├── frontend.test.js    — cross-file JS contracts + passesThreshold sync check + i18n contract
    ├── migrate.test.js     — upgrades databases built from the historical schemas in tests/fixtures/
    ├── deploy.test.js      — contract checks for deploy.sh, backup-pull.sh, lockdown.sh, studio.sh and the cloud-init templates
    ├── deploy/run-local.sh — deploy.sh against a local stand-in server (npm run test:deploy)
    ├── fixtures/           — historical schema.sql versions (never edit)
    └── e2e/                — Playwright browser tests (Firefox + Chromium phone + Chromium fake-mic projects; own server + isolated DB)
```

---

## Database Schema

13 tables in a single SQLite file. Key relationships:

```
users ──────────────┬── sessions
       │             └── otp_codes
       │
       ├── documents ──── document_lines
       │       │
       │       └── variants ──── variant_relations
       │               │
       │               ├── votes
       │               ├── comments ── comments (self-ref, max 1 level)
       │               └── final_vote_log   (audit trail, unix ms timestamps)
       └── suggestions   (site-level improvement suggestions, UC-32; not document activity)
       │
       └── user_document_access (per-user, per-document ACL)

activity_log ── references users, documents, variants
```

### Key design decisions

**Character offsets** — Variants target `[char_start, char_end)` in the original document text, independent of line/page structure. This allows precise diffs even if line boundaries change.

**Denormalized vote tallies** — `variants.votes_for/against/abstain` are updated atomically alongside the `votes` table insert/update inside a transaction. This gives O(1) tally reads.

**JSON settings blob** — `documents.settings` stores configurable options (`allow_anonymous_view`, `lines_per_page` — a number or `"auto"`, fixed once imported —, `default_access`, etc.) without schema migrations.

**Soft delete** — `documents.deleted_at TEXT` (NULL = active). All queries filter `AND deleted_at IS NULL`.

**Migrations** — `schema.sql` is the only description of the schema. `scripts/migrate.js` loads it into an in-memory database and compares every table and index with the live database, ignoring names, comments and whitespace. A missing table or index is created. A table whose definition differs is rebuilt the SQLite-recommended way: create `<table>_new` from `schema.sql`, copy rows **by column name**, drop the old table, rename, restore the `AUTOINCREMENT` sequence, recreate the indexes. Foreign keys are off during the rebuild and `PRAGMA foreign_key_check` must not get worse. The whole run is one transaction, so a failure (for example a row that violates a new CHECK) changes nothing and exits non-zero. A table that has columns `schema.sql` does not define is left untouched with a warning — that is the signature of a database newer than the code, i.e. a rollback. `tests/migrate.test.js` upgrades databases built from three historical schema snapshots in `tests/fixtures/` and checks structure, data, sequences and idempotency. The script replaced a hand-written list of `ALTER TABLE` and table-recreate blocks (2026-10-02) that copied rows positionally and failed on databases created from early schemas.

**Activity actions** — the `activity_log.action` CHECK list in `schema.sql` is authoritative. Besides the content actions (`document_*`, `variant_*`, `vote_*`, `comment_*`), it records access and moderation: `user_invited`, `user_access_changed` (`{ user_id, from, to }`), `user_access_removed`, `user_blocked`/`user_unblocked`, `variant_share_changed`, `variant_relation_added`, `document_data_copied` (logged on the target document), `document_deleted`, `comment_deleted` (author delete; a moderator's delete logs `comment_hidden`), plus the hide/unhide and protect/unprotect pairs. Adding one: `/vt-new-action`.

**Voting countdown** — `documents.voting_scheduled_at TEXT` stores the ISO-8601 UTC timestamp when an `open` document should auto-transition to `voting`. Checked lazily via `applyVotingSchedules()` (see below). NULL = not scheduled.

**Anonymous share** — `variants.allow_anonymous_share INTEGER DEFAULT 0`. When 1, `GET /api/variants/:id` is allowed for unauthenticated requests even if the document is not publicly viewable. Toggled by the proposer via `PATCH /api/variants/:id/share`.

**Final vote audit log** — `final_vote_log` table stores one row per `PATCH /api/variants/:id/final-vote` save, with the full set of tallies at that moment and a Unix millisecond timestamp (`recorded_at`). Enables post-meeting dispute resolution. Rows are never updated — each save is a new append.

**Draft visibility** — documents in `draft` status are only visible to the owner and users with `editor` or `admin` access. This is enforced in `GET /documents` (SQL filter), `GET /documents/:id` (inline check), and `checkDocAccess()` in variants.js (all variant sub-routes).

**Resolved text storage** — on `final_voting → resolved` transition, `resolveVariants()` applies all approved variants to the concatenated `document_lines` text via `applyVariantsToText()` (char-offset order, overlapping approved variants skipped) and stores the result in `documents.resolved_text TEXT`. `documents.resolved_at TEXT` is set to the current ISO-8601 timestamp. `GET /api/documents/:id/resolved-text` returns the stored text for resolved/archived docs to any participant with access (viewer+, per US-10), or computes it on-the-fly for `final_voting` docs — that preview stays supervisor+ since the result is not final.

**WAL mode** — All reads happen concurrently; writes are serialised by SQLite. Busy timeout is 5 s.

---

## Authentication Flow

```
Client                          Server                       DB
  │                               │                           │
  │── POST /api/auth/request-otp ─▶                           │
  │       { email, lang }         │── INSERT otp_codes ───────▶
  │                               │── sendMail(otpMail(code, mins, lang)) │
  │◀─── 200 { message: 'Code sent' }                          │
  │                               │                           │
  │── POST /api/auth/verify-otp ──▶                           │
  │      { email, code }          │── SELECT otp_codes ───────▶
  │                               │◀─── row (if valid) ───────│
  │                               │── UPDATE otp used = 1     │
  │                               │── UPSERT users            │
  │                               │── INSERT sessions         │
  │◀── 200 { user } + Set-Cookie: session_id=<hex>.<hmac> ─────
  │                               │                           │
  │── (subsequent requests) ──────▶                           │
  │   Cookie: session_id=<hex>.<hmac>                         │
  │                               │── optionalAuth middleware  │
  │                               │   verifies HMAC signature │
  │                               │   joins sessions + users  │
  │                               │   attaches req.user       │
```

Session tokens are 32-byte random hex strings stored as plain values in the `sessions` table. The cookie carries `sessionId.signature` where the signature is HMAC-SHA256 over the session id, keyed by `SESSION_SECRET` (`signSessionId`/`unwrapSessionId` in `middleware/auth.js`). `optionalAuth` verifies the signature with a timing-safe compare before any DB lookup, so forged or tampered cookies never touch the sessions table. HttpOnly + SameSite=Lax cookies. Secure flag is set when `NODE_ENV=production`, and the server refuses to start in production without `SESSION_SECRET`.

OTP codes are generated with `crypto.randomInt` and rate-limited at `OTP_MAX_ATTEMPTS` (default 5) requests per email per 15 minutes using an in-memory Map (resets on server restart, acceptable for this scale). Wrong codes are counted per email while a code is outstanding (requesting a new code does not reset the count); at `OTP_MAX_ATTEMPTS` every outstanding code for that email is marked used and the response is 429, so a code cannot be brute-forced — the user requests a new one. Two limits per client address (`req.ip`, real behind nginx because of `trust proxy 1`) bound what one machine can do: `RATE_LIMIT_MAX` sign-in requests per `RATE_LIMIT_WINDOW_MS` across both endpoints (default 1000 a minute), and `OTP_WRONG_CODES_PER_IP` wrong codes per 15 minutes (default 300 — the defaults are sized for a meeting room that shares one address, Phase W) — beyond that the address gets 429 and its attempts no longer count against anyone's email, so a single attacker cannot keep invalidating a victim's code. Email and code are type- and length-checked before anything is stored or counted. In production, OTP expiry is 10 minutes. Expired OTPs and sessions are deleted at startup and once a day (`purgeExpired()` in `db.js`).

**Sign-up mode** — `SIGNUP_MODE=open` (default) lets any email sign in. With `SIGNUP_MODE=invited`, `request-otp` only issues a code when the email already has a `users` row (created by an invite) or matches `SIGNUP_ALLOWLIST` (comma-separated emails or `@domains`); everyone else gets the same `Code sent` response and no code, so accounts cannot be enumerated.

---

## Access Control

### Document access levels (ordered, lowest to highest)

```
viewer < commenter < proposer < voter < supervisor < editor < admin
```

Each level includes all permissions of lower levels:
- **viewer** — read document, lines, variants, votes, comments
- **commenter** — viewer + post comments
- **proposer** — commenter + propose variants
- **voter** — proposer + cast/change votes
- **supervisor** — voter + manage the voting process: review-status, conflict-order, per-proposal thresholds, final-vote tallies + audit log, doc-vote, resolved-text preview during final_voting, fork during voting phases, voting-cycle status transitions (open→voting incl. scheduling, voting↔final_voting, final_voting→resolved), inviting **new** users up to own level, and moderation (hide/unhide variants and comments, per-document moderation page — UC-18). Cannot edit the document, see drafts, modify existing access records, or perform draft/archive transitions.
- **editor** — supervisor + edit document metadata and settings
- **admin** — full control (co-owner), manage access list

`POST /documents/:id/status` is gated at `supervisor` with an inline per-transition check (`SUPERVISOR_TRANSITIONS` in `documents.js`): non-admins get only the voting-cycle set; everything else returns 403. `POST /access` is an upsert — non-admins are rejected when the target user already has an access record, so supervisors can only create new invites (level capped at their own by the invite-cap rule).

### Decision rules — `resolveAccessLevel()` in `src/middleware/access.js`

Since the 2026-07-11 hardening there is exactly **one** access decision in the codebase: `resolveAccessLevel(doc, settings, req)` returns the effective level string or `null` (denied). `meetsLevel(level, minLevel, req)` compares against a route's minimum. Everything delegates to the pair: `requireDocumentAccess` middleware, `checkDocAccess` in variants.js, the document read endpoints (`GET /:id`, `/lines`, `/text`, `/variants`), and `canModerate` in comments.js.

1. Document owner **and site `superadmin`** always resolve to `admin`
2. Anonymous users get `viewer` if `settings.allow_anonymous_view = true` **and** the document is not in `draft` status; anonymous never satisfies an elevated `minLevel`
3. Blocked users (explicit record with `blocked = 1`) are denied regardless of default access
4. Drafts require an explicit `editor`+ record — `default_access` and anonymous view never apply
5. Users with an explicit access record use that level; level must meet the route's `minLevel`
6. Readers **without a session** get author names masked: `maskAuthors(rows, req)` in `middleware/access.js` replaces `proposer_name`, `author_name` and `created_by_name` by the first letter and five asterisks (`maskName()` in `lib/text.js`) and nulls `proposer_org` on the proposal list, the proposal, its relations and its comments; the owner name in the document payload is untouched, and any signed-in reader gets the real names (UC-35)
7. Users with **no** explicit record fall back to `settings.default_access` (if set and a valid level), else to `viewer` when `settings.allow_anonymous_view` is on, with `req.visitorView` set so `GET /:id` trims the payload as for anonymous and `/activity` and `/resolved-text` answer 403 — a signed-in reader never sees less than a visitor, and no more (UC-35) — this applies uniformly, including variant sub-routes (vote/comment/etc.)

History: before 2026-07-11 this logic existed in five divergent copies; `/lines`, `/text`, and `/variants` accepted **any** authenticated user (no record/blocked/draft checks), and `default_access` was ignored by variant sub-routes. Test-plan Group Y pins the matrix so refactors cannot reopen these holes.

### Default access

`documents.settings.default_access` stores a per-document open-access level (`viewer` / `commenter` / `proposer` / `voter`; `editor` and `admin` cannot be defaults). When set, any authenticated non-blocked user without an explicit access record is granted that effective level. When it is unset and `allow_anonymous_view` is on, such a user gets `viewer` with the visitor's trimmed payload (`req.visitorView`), so signing in never shows less, or more, than a visitor saw (UC-35). Document admins control this via the Manage Access modal (saved with `PATCH /api/documents/:id`).

### Invite cap

`POST /api/documents/:id/access` (supervisor+) enforces that the assigned `access_level` index ≤ the inviter's own level index (`ACCESS_LEVELS` from `src/middleware/access.js`). Returns 403 with a descriptive message if exceeded. Because the endpoint upserts, non-admins are additionally rejected when the target user already has an access record — modifying existing access is admin-only.

### User searchability

`users.is_non_searchable` (user-controlled via `PATCH /api/auth/profile`) and `users.is_protected` (superadmin-controlled via `PATCH /api/users/:id/protection`, UI at `#/admin/users`) exclude users from `GET /api/auth/search`. Both columns default to 0. Excluded users can still be invited by exact email.

### Invite email

`POST /api/documents/:id/access` validates the address like `request-otp` (a string with `@`, at most 254 characters, trimmed and lower-cased) and writes the user row, the access record and the activity entry in one transaction. When an invited email has no existing account, it sends a fire-and-forget invitation email through `sendMail()` in `src/lib/mail.js` (same path as OTP). The plain-text part is a fixed template (role, address, app URL from `VOTETEXT_URL`, which production requires); only the HTML part names the inviter and the document, through `escapeHtml()`, so no user text reaches a mail client unescaped. Email failure does not roll back the access grant. Each inviter is limited to 20 invitations to new addresses per hour (in-memory, 429 beyond that).

### Global roles

`users.role` controls platform-wide permissions: `user`, `creator`, `superadmin` (2026-10-21; the unused `admin` value was replaced).

- `user` — every new account. Takes part in documents it is invited to or that open themselves through `default_access`; cannot create documents, copy data between documents, or search users.
- `creator` — may also `POST /api/documents` and `POST /api/documents/:id/copy-data` (`requireRole('creator', 'superadmin')`) and search users for invitations. Document-level rights are unchanged: a creator is admin of its own documents only.
- `superadmin` — everything a creator can, plus deleting other users' documents, withdrawing others' variants, moderating any document, user protection and roles via `/api/users`. Implied document admin everywhere.

Roles are granted by a superadmin in `#/admin/users` (`PATCH /api/users/:id/role`, never on yourself, logged as `user_role_changed`) or from the server shell with `node scripts/grant-role.js <email> <role>` — the only way to create the first superadmin. Supervisors invite without a creator role: they were appointed by one. `GET /api/auth/search` requires creator/superadmin or supervisor+ on the document passed as `?document_id=`; the manage-access modal passes it.

---

## API Design

All endpoints return JSON. Error responses use `{ "error": "<message>" }`.

Routes are grouped by resource and mounted in `server.js`:

```
/api/auth/*        → src/routes/auth.js
                       (includes GET /search — user lookup, excludes non-searchable/protected)
/api/documents/*   → src/routes/documents.js
                       (includes GET /:id/text — full reconstructed text for copy/export; ?format=paged → paged markdown that re-imports to the same pages)
                       (includes PUT /:id/text — replace a draft's text while no proposal exists, editor+; re-split through splitDocumentText() like creation — UC-29)
                       (includes GET /:id/resolved-text — resolved text with approved variants applied; stored for resolved/archived (viewer+), on-the-fly preview for final_voting (supervisor+))
                       (includes PATCH /:id/doc-vote — overall document vote tallies, supervisor+, final_voting only)
                       (includes GET /:id/moderation — hidden variants + moderator-hidden comments, supervisor+)
/api/suggestions/* → src/routes/suggestions.js   (POST — any signed-in user, 10/hour; GET — superadmin list; UC-32)
/api/users/*       → src/routes/users.js   (superadmin: list, PATCH /:id/role, PATCH /:id/protection)
                       (the full per-endpoint table, incl. POST /auth/logout, DELETE /variants/:id/vote and PATCH|DELETE /documents/:id/access/:userId, is README § API Endpoints)
                       (includes /variants, /access, /activity sub-routes)
/api/variants/*    → src/routes/variants.js
                       (includes /vote, /votes, /comments, /relations)
                       (includes PATCH /:id/share — proposer only, toggle allow_anonymous_share)
                       (includes POST /:id/fork — new variant based on an existing one, based_on relation; proposer+ on open docs, supervisor+ on voting/final_voting)
                       (includes PATCH /:id/threshold — supervisor+, voting/final_voting only, sets majority_threshold)
                       (includes PATCH /:id/review-status — supervisor+ status update)
                       (includes PATCH /:id/conflict-order — vote_order / parent_variant_id for conflict resolution, supervisor+)
                       (includes PATCH /:id/final-vote — final_yes/no/abstain tallies, supervisor+, final_voting only)
                       (includes GET /:id/final-vote-log — audit trail, supervisor+ only)
                       (includes POST /:id/hide and /:id/unhide — moderation, supervisor+)
/api/comments/*    → src/routes/comments.js   (PATCH edit — author, window + reply-grace, sets edited_at; DELETE; POST /:id/hide, /:id/unhide — moderation, supervisor+)
/api/activity      → src/routes/activity.js
/api/users/*       → src/routes/users.js      (superadmin only: GET / list, PATCH /:id/protection)
/studio/<token>/*  → src/routes/studio.js     (UC-36 voice studio: only while data/STUDIO holds the token; page assets, beats.json, takes.json, GET/PUT takes/<scenario>/<lang>/<file>; otherwise falls through like any unknown URL)
/healthz           → src/server.js            (200 { ok: true } after a DB round-trip; used by scripts/deploy.sh; the only path that still answers while the MAINTENANCE lock is on — every other /api/* call is then 503 { error: 'The site is down for maintenance' } and every page public/maintenance.html)
```

Unknown `/api/*` paths return a JSON 404 rather than the SPA shell.

Activity metadata is redacted for readers below supervisor: `previous_text` (comment edits), `email` (invites) and `vote_value` (how a voter voted — `GET /variants/:id/votes` withholds identities below voter, so the feed must not hand them out) are stripped by `redactActivity()` in `middleware/access.js`; access-management rows (`user_blocked`, `user_unblocked`, `user_access_changed`, `user_access_removed`, `MANAGEMENT_ACTIONS_SQL`) are left out of the feed below supervisor and of the global feed altogether. `GET /api/documents/:id/activity` returns the full metadata to supervisor+; the cross-document `GET /api/activity` is always redacted. Both feeds and the document list use the same visibility rule (`VISIBLE_DOCUMENT_IDS_SQL`), so drafts never surface for users below editor. **Meeting scale (Phase W, 2026-12-19):** the global feed query uses `CROSS JOIN users` so SQLite reads `activity_log` newest-first through its index instead of starting from `users` and sorting (25 ms → 0.1 ms at 38k rows); `?since=<iso>` returns up to 100 rows newer than the client's newest, and `pollActivity()` sends it after the first fetch and accumulates the unread count, so a busy meeting cannot push the voting-scheduled toast past the poll. `GET /documents/:id/variants` takes `proposal_num` from `ROW_NUMBER() OVER (ORDER BY id)` over all variants of the document (same numbering as the old count, withdrawn ones keep their slot) and derives `line_start/line_end/page_start/page_end` from one read of `document_lines` with a binary search (`lineRange()`), replacing four per-proposal subqueries (814 ms → ≈20 ms at 3000 proposals). The per-address sign-in limits, the mail budget and the invite limit are env-configurable with room-sized defaults (`OTP_CODES_PER_IP`, `OTP_WRONG_CODES_PER_IP`, `RATE_LIMIT_MAX`, `MAIL_BUDGET_PER_HOUR`, `INVITE_EMAILS_PER_HOUR`), and the hardened nginx template rate-limits only `request-otp` and `verify-otp`.

All write endpoints (except logout) require a valid session cookie. Read endpoints on documents with `allow_anonymous_view = true` (and status ≠ `draft`) permit unauthenticated access. `GET /api/variants/:id` additionally allows anonymous access when `allow_anonymous_share = 1` on the variant — unless the variant is hidden by a moderator, in which case non-supervisors get 404.

### HTTP status codes used

| Code | Meaning |
|------|---------|
| 200 | OK |
| 201 | Created |
| 204 | No Content (DELETE success) |
| 400 | Bad Request (invalid input) |
| 401 | Unauthenticated (no session cookie on a `requireAuth` endpoint) |
| 403 | Forbidden — wrong role/access level, or unauthenticated access to a private document |
| 404 | Not Found |
| 409 | Conflict (duplicate, e.g., unique constraint) |
| 422 | Unprocessable (business rule violation, e.g., invalid status transition) |
| 429 | Too Many Requests (OTP rate limit, or comment/variant cooldown) |
| 500 | Internal Server Error |

---

## Text Import

### Client-side pre-processing (in `public/app.js` → `openCreateDocModal`)

Before the text is sent to the server, the browser detects the format and pre-processes the content:

| Detected format | Trigger | Action |
|----------------|---------|--------|
| **Paged markdown** | `---` lines present and ≥1 section has ≥5 numbered lines | Nothing: *Auto (page breaks in file)* is preselected and the text goes to the server as is with `settings.lines_per_page = "auto"` (plus `keep_unnumbered` from the checkbox); the notice counts pages, numbered lines and unnumbered lines that will be skipped |
| **Paged markdown, fixed size chosen** | as above, but the user picks a number instead of *Auto* | Strip `---` separators, strip `*Page N*` / `*Page N - …*` headers, strip leading line-number prefixes, collapse excess blank lines; set `lines_per_page` to the line count of the first content page |
| **Pre-numbered** | ≥50% of non-empty lines match `/^\s*\d+\s/` | Optionally strip leading line-number prefixes (user toggle, default on) |
| **Plain text** | Neither above | No transformation |

The `lines_per_page` selector auto-populates with the detected value (added as a dynamic option if not already in the preset list). The user can override before submitting.

### Server-side import

When a document is created, the raw text body is split into lines and inserted into `document_lines`:

```
Input: raw text string
       settings.lines_per_page (default: 30, range: 27–60)

For each line i (0-indexed):
    page_num          = floor(i / linesPerPage) + 1
    line_num          = i + 1
    char_offset_start = running byte counter
    char_offset_end   = char_offset_start + line.length
    advance counter   = char_offset_end + 1   (for the \n separator)

total_chars = text.length   (raw byte count)
total_lines = lines.length
total_pages = ceil(total_lines / linesPerPage)
```

The entire import runs inside a single `db.transaction()` call alongside the `documents` INSERT and the owner's access record.

### Automatic page detection (`lines_per_page: "auto"`)

The reader renders each stored line through `renderMarkdownLine()` in `app.js` (UC-30): `#`–`####` headings get `md-h1`–`md-h4`, bold and italic markers become `strong`/`em`, and every marker stays in the DOM as a dimmed `.md-mark` span, so the `.line-text` text content equals the stored line; `resolveSelectionOffset()` sums the text nodes before the selection inside the line, which is what keeps proposal anchors exact when a selection starts inside a formatted run. Nothing else (diffs, resolved text, exports) interprets markdown. The header's **Export** menu (UC-31) builds the proposals CSV (`proposalsCsvRows()`, the committee's submission-form columns) and the markdown download in the browser from the list and text endpoints; `csvText()`/`downloadFile()` in `app.js` are shared with the final-voting tally sheet in `review.js`.

`importPagedText()` in `src/lib/text.js` reads the structure that `pdf2md.py` writes: `*Page N*` markers (also `*Page 1 - …*`), `---` separators, and lines of the form `[# |## ]<number>  <text>`. Each kept line gets `page_num` = the source page number, so VoteText's "Page 5" is the printed page 5; pages without numbered text (cover, contents) exist as empty pages and the reader shows a note. `line_num` is sequential over the kept lines, which equals the printed number when the source numbering runs continuously from 1; the response's `import.renumbered` counts the lines where it does not and the modal says so. Heading markers (`# `, `## `) stay in the stored text, numbers are removed, empty numbered lines are kept as empty lines. A line ending with ` \` continues on the next unnumbered line and the parts are stored joined by `<br>` (the reader breaks the display there, markers dimmed); `exportPagedText()` writes a `<br>` back as ` \` + newline + four spaces, so the round trip is exact. Unnumbered lines are skipped by default (`import.skipped_unnumbered`); `keep_unnumbered: true` stores them on their page, shifting the numbering. `GET /documents/:id/text?format=paged` is the inverse (`exportPagedText()`): one section per page including empty ones, each line as `<line_num>  <text>`, and re-importing it reproduces lines, pages and offsets — that is how **Copy** works for such documents. `lines_per_page` cannot be changed after import for any document (`PATCH` → 422) because the stored pages would not follow; proposal lists carry `page_start`/`page_end` next to `line_start`/`line_end`, so the frontend never computes a page from a line count. Any account that may create documents (creator or superadmin) may use it; it was superadmin-only for its first day.

`VISIBLE_DOCUMENT_IDS_SQL` in `middleware/access.js` decides what the document list and the global activity feed show a signed-in user: own documents, invited ones (drafts only as editor+), and since 2026-12-15 every non-draft document whose `settings.default_access` is set (`json_extract`), unless the user is blocked on it. The list reports the default level as `access_level` for those rows. Before that change a default-access document was reachable only through its link.

---

## Variant Overlap Detection

When a variant is proposed, overlapping variants in the same document are automatically detected and linked with an `overlaps` relation:

```sql
SELECT id FROM variants
WHERE document_id = ?
  AND id != <new_variant_id>
  AND status != 'withdrawn'
  AND char_start < <new_char_end>
  AND char_end   > <new_char_start>
```

This uses the index `idx_variants_range`.

---

## Frontend Architecture

Single HTML page (`public/index.html`) with hash-based routing:

```
#/login                  → viewLogin()
#/documents              → viewDocumentList()
#/documents/:id          → viewDocument(id)
#/documents/:id/review      → viewDocumentReview(id)        — supervisor+ two-panel review view (public/review.js)
#/documents/:id/conflicts   → viewConflictResolution(id)    — drag-and-drop conflict ordering (public/review.js)
#/documents/:id/final-vote    → viewFinalVoting(id)          — final voting walkthrough + export (public/review.js)
#/documents/:id/resolved-text → viewResolvedText(id)        — resolved text preview/export, Mark as Resolved, Fork (public/review.js)
#/documents/:id/moderation → viewModeration(id)             — hidden variants/comments + unhide, supervisor+ (public/review.js)
#/documents/:id/line/:n   → viewDocument(id, n)            — the page that holds line n, with the line marked until the reader moves on (UC-34)
#/admin/users            → viewUserAdmin()                  — user list + is_protected toggles, superadmin (public/review.js)
#/feedback               → viewFeedback()                   — suggestions newest first + markdown download, superadmin (public/review.js)
#/variants/:id           → viewVariant(id)
#/activity               → viewActivity()
#/profile                → viewProfile()
```

Boot is deferred to `DOMContentLoaded` so `auth.js`/`review.js` are guaranteed to have executed before the first route resolves, and navigations are serialized through a promise queue (`runRoute()`) — a new route waits for the previous async view handler to finish, so a stale handler can never replace the DOM out from under the next view.

### Key patterns

- **`api(method, path, body)`** — central fetch wrapper; always sends/receives JSON, attaches credentials
- **`esc(str)`** — HTML-escapes all user-supplied values before inserting into innerHTML
- **`el(tag, attrs, ...children)`** — creates DOM nodes programmatically for dynamic content
- **Event delegation** — one listener on a container, not per-item
- **Minimal client state** — `state.user`, `state.afterLogin` and `state.loginReason` (§ Session and modal hygiene), `state.config` (server-delivered config: `toast_dismiss_seconds`, `voting_countdown_default_minutes`, `comment_edit_window_minutes`, `proposal_context_lines`, `default_lang`, `tutorial_videos`), `state.lang`, `state.docLines` (line cache per document), `state.docCache`, `state.pendingVariantJump` (back-to-doc scroll target), `state.commentSort` / `state.commentAuthorId` (comment sort mode + author id for variant page), `state.lastActivityTime` (newest activity event seen, for toast deduplication), `state.votingBannerInterval` (live countdown setInterval handle), `state.activityUnread` (unread badge count), `state.activitySeenTime` (ISO timestamp of last activity page visit, loaded from localStorage). The proposal list's filter and order live in `localStorage.vt_proposal_prefs`, not in `state`. Fresh fetch on every view render except review (variants mutated in-place after each action)

### Proposals sidebar

Cards are ordered by `char_start ASC, created_at ASC` so overlapping proposals appear adjacent, matching document reading order. Each card carries `data-char-start`, `data-char-end`, and `data-line-start` attributes. A `mouseover`/`mouseout` delegation listener on the list:

- **On-page variant** (char range overlaps `state.docLines[docId][currentPage]`): adds `.hover-highlight` to matching `.line-text` spans (blue outline + tint); removed on leave.
- **All variants on hover**: shows a `↗ p.N` goto-link in the card footer. Clicking calls `navigatePage(N, lineStart)` — if already on page N the API fetch is skipped and only the scroll is performed; otherwise the page is fetched, rendered, then scrolled via `scrollIntoView({ behavior: 'smooth', block: 'center' })` on the target `.doc-line[data-line-num]`.
- **Overlapping variants on hover**: shows a `⊕ #N, #M` overlap indicator to the left of the goto-link. Overlaps are computed client-side with an O(n²) char-range intersection pass after variants load and stored in `overlapMap: { id → [{id, num}] }`. Clicking the indicator toggles `.overlap-highlight` (amber border + cream background) on all cards in the overlap group; clicking again or opening a different group clears it.

**Filter and order (UC-25, 2026-10-30)** — two `<select>`s above the list, rendered by `controlsHtml()` into every `.proposal-controls-holder` (the sidebar and, on phones, the proposals sheet): *filter* **All (N) · This page (N) · Not yet voted by me (N)** (the last only where `votingOpen(doc)` holds: signed-in voter+ on a draft, open or voting document, the same rule as the vote buttons and `POST /variants/:id/vote`) and *order* **Document order · Most discussed · Most voted · Newest**. The choice is stored per device in `localStorage.vt_proposal_prefs` (`proposalPrefs()` / `saveProposalPrefs()`), so it survives navigation and reloads and also drives the proposal page's Previous/Next. `sortProposals(list, mode)` is the single ordering function (document order = `char_start, created_at`; most discussed = `comment_count`; most voted = for + against + abstain; newest = `id` desc), `isUnvoted(v)` the single filter predicate (`my_vote` null and the proposal still votable). The former *Top N %* filter and `PROPOSALS_TOP_PERCENT` were retired: *Most voted* covers it. `renderVariantList()` is an inner function called after every page navigation, on every control change and after a new proposal; it re-renders the controls (handing keyboard focus back to the selector that had it), both lists and the bottom bar's count.

**Phone bottom bar and sheet** — `#doc-bottom-bar` ("N proposals" + **Propose** under the same rule as `#propose-btn`) is `position: fixed` below 768 px and `display: none` above. "N proposals" opens the list in the modal (`#variants-list-sheet`) with the same controls; a tapped card closes the sheet and navigates.

`GET /api/documents/:id/variants` enriches each row with:
- `proposer_org` (joined from `users`)
- `line_start` / `line_end` — correlated `MIN`/`MAX` subqueries on `document_lines` matching the variant's char range
- `comment_count` — correlated `COUNT(*)` of non-hidden comments for the variant
- `my_vote` — the caller's `vote_value` on that proposal, `null` when they have not voted or are anonymous (drives *Not yet voted by me* and the Previous/Next walk)

The response also includes one config object read from env vars:
- `comment_heat: { orange, red }` — percentage thresholds for comment heatmap colouring (`COMMENT_HEAT_ORANGE`, `COMMENT_HEAT_RED`)

**Comment count heatmap** — each card shows a 💬 N bubble. `renderVariantCard` computes the proposal's share of total document comments and applies `comment-heat-orange` or `comment-heat-red` CSS classes at the configured thresholds.

Proposal numbers (`#1`, `#2` …) are assigned client-side in creation order (`id` ascending) and are stable regardless of document-position sort.

### Proposal detail page (`#/variants/:id`)

`viewVariant` fetches the individual variant, all document variants, comments, and votes in parallel. From the full variants list it derives:

- **Proposal number** (`#N`) — id-ascending order, same as sidebar numbering
- **Prev / Next** — document-position order (`char_start ASC, created_at ASC`); buttons show `← Prev` / `Next →` with a native `title` tooltip of `#N Title`
- **Back to document** — stores `state.pendingVariantJump = { docId, page, lineStart }` before navigating; `viewDocument` consumes it at the end and calls `navigatePage(page, lineStart)` to scroll the proposal into view
- **Fork button** — shown when the user is authenticated, the document is `open`/`voting`/`final_voting`, and the variant is not withdrawn/rejected/not_applicable/merged. Opens the proposal modal pre-filled with "Your variant of {title}" and the original proposed text; submits to `POST /api/variants/:id/fork` and navigates to the new proposal. The backend enforces the access level (proposer+ on open, supervisor+ on voting phases) — insufficient access surfaces as a 403 error toast.
- **Vote buttons** — For/Against/Abstain post `POST /api/variants/:id/vote`; clicking the currently active vote button retracts it via `DELETE /api/variants/:id/vote` (tallies re-fetched from `GET /votes`). The handler tracks `currentVote` locally so the toggle works without a page reload.

`GET /api/documents/:id` returns `owner_organization` (joined from `users`) in addition to `owner_name`. Both are shown in the document info sidebar with a dotted-underline tooltip (`Name · Organisation`) matching the proposal author tooltip style.

**Line context preview** — rendered below the diff block for all users. Two helper functions, `renderOriginalPreview(lines, v)` and `renderProposedPreview(lines, v)`, build line-numbered monospace views from the already-cached `state.docLines` entries:
- Original: affected lines with the selected char range highlighted in red inline. For INSERT proposals no highlight is shown — nothing is removed from the original text.
- Proposed: reconstructed text after applying the operation (insert/replace/delete), changed portion highlighted in green; line numbers start from the first affected line

**Comment sort bar** — above the comment list, four buttons select the top-level thread ordering: **Oldest** (default, chronological), **Newest** (reverse chronological), **Most replied** (by reply count), **Author's** (filter: only threads by the proposal author). Sort mode is stored in `state.commentSort` and resets to `chrono` on each `viewVariant` call. Post/reply/delete mutations route through the sort-aware `_refreshCommentThread` closure attached to the sort bar element.

**Proposal metadata line** — for INSERT proposals the position shows as `char N` (insertion point only); replace/delete show `chars N–M`.

### Text selection → variant proposal

Each rendered line span (`<span class="line-text">`) carries `data-char-start` and `data-char-end` (absolute byte offsets from the DB). On `mouseup` in `#doc-lines-container`, `resolveSelectionOffset` maps the browser's `Selection` anchor/focus nodes to document offsets:

- Node inside `.line-text` → `data-char-start + in-span character offset`
- Node in the line-number gutter → clamped to the line's `data-char-start`

The resolved `{ char_start, char_end, text }` is stored in `pendingSelection` and passed to `openProposeModal`. The modal shows the raw selected text in a collapsible `<details>` panel and disables submit if no selection is present.

**Selection toolbar (`public/selection.js`, UC-24, 2026-10-29).** `viewDocument` calls `wireSelectionToolbar({ doc, linesContainer, variants, getSelection })` whenever it rendered `#propose-btn`, so the bar follows the same proposer/status rule. One `#selection-toolbar` element lives in `<body>` (`position: fixed`, z-index below the modal). It is shown after `pointerup`/`mouseup`/`touchend` in the text panel, or 350 ms after the last `selectionchange` while no pointer is down (native touch handles fire no pointer events), and hidden on collapse, Escape, `hashchange` or a button press. Placement: above the selection rectangle for a mouse, below for touch (`pointerType`, falling back to `(pointer: coarse)`), flipped when there is no room (the sticky header's bottom edge is the top limit), clamped horizontally; repositioned on capture-phase `scroll` and `resize`. `data-placement` carries the result for tests. The bar renders **Propose** and, when the range overlaps forkable proposals under the proposal page's `canFork` rule, **Variant of #N** (one) or **Variant…** (chooser modal). Pressing a button is `preventDefault`ed and the captured range is snapshotted on show, so a collapsing native selection cannot empty the modal. `openForkModal(v, onCreated)` moved here from `viewVariant` and is shared by the proposal page's Fork button and the toolbar (which first fetches `GET /variants/:id` for the parent's text); it shows the parent (number, title, text) above the form.

**Sheets and staying in place (M.2, 2026-10-30).** Below 768 px the modal is a bottom sheet by CSS alone (`#modal-overlay` aligns to the end, `#modal-box` gets rounded top corners, 85 vh, safe-area padding and a grab handle; the viewport meta carries `viewport-fit=cover`, without which `env(safe-area-inset-*)` is 0 on iPhones, and a print rule hides every fixed overlay). `wireSheetSupport()` in `selection.js` runs at load: a `MutationObserver` on the overlay's class clears the `.line-selected` marks when it closes, and `visualViewport` resize/scroll events size and offset the overlay so the sheet rides above the on-screen keyboard (`fitSheetToViewport()`, no-op on desktop widths). `markSelectedLines(range)` keeps the captured lines highlighted while the propose or fork sheet is open, because focusing a textarea collapses the native selection. `openProposeModal(doc, selection, onCreated)` and `openForkModal(v, onCreated)` take an optional callback: `viewDocument` passes `onProposalCreated`, which re-fetches the list, rebuilds the overlap map, re-renders the current page's lines and the list in place (scroll position kept) and shows a toast "Proposal #N added · Open" (`showToast(msg, { href, label })`). Without the callback (the proposal page's Fork button) the app navigates to the new proposal as before.

See `specs/use-cases.md` for full user-facing flows.

### Role gating in the browser

`hasLevel(doc, minLevel)` in `app.js` compares `doc.my_access_level` (returned by `GET /documents/:id`) with the same `ACCESS_LEVELS` order the server uses. Every control that triggers a write is shown only when the server would accept it: Change status (supervisor+, voting-cycle transitions only below admin), Mark as Resolved (supervisor+), Settings and Delete (editor+ / owner), Propose (proposer+ while draft/open, supervisor+ during voting/final_voting like Fork, never when resolved/archived — `POST /documents/:id/variants` answers 403 below that, since an untallied late proposal blocks the resolve gate), vote buttons (voter+, voting open — otherwise disabled with a note), comment form (commenter+), Fork (proposer+ on open, supervisor+ during voting), Manage access and Moderation (supervisor+, edits admin-only). The review, conflict and final-voting views call `_requireSupervisor(doc)` first.

### Session and modal hygiene A cold link that needs a login (`401`/`403` while signed out) and the visitor's **Propose a change** button store the target in `state.afterLogin` (the button also sets `state.loginReason = 'propose'`, which switches the login card's subtitle to the sign-up hint); both are cleared after the code is verified, and `loginReason` also when the router leaves `#/login` without a login.

`api()` clears `state.user` and routes to `#/login` on any 401, so an expired session cannot leave the app looking signed in; on a 503 carrying `The site is down for maintenance` it reloads the page and never resolves, so an open tab lands on the maintenance notice. `startSession()` (config, unread badge, 30-second activity polling) runs at boot and again after an in-tab login. `openModal()` replaces `#modal-content` with a fresh node, so listeners from a previous modal never fire for the next one; cancel buttons use the `.modal-cancel` class instead of inline handlers (the CSP forbids them). Text selection is captured on `selectionchange` (works for touch and for releases outside the text panel); element-anchored selections (triple-click) resolve to line boundaries. Since Phase K (2026-11-10) every modal is a dialog: `#modal-box` carries `role="dialog"`, `aria-modal` and `aria-labelledby` → `#modal-title`; `openModal()` remembers the opener and moves focus to the first field or button (on a coarse pointer to the sheet itself, so the on-screen keyboard does not open before the reader has seen it); one document-level `keydown` listener closes on Escape and wraps Tab/Shift+Tab inside the box; `closeModal()` returns focus to the opener, or to `#app-main` when the view was re-rendered. Escape and a click on the dim overlay go through `requestCloseModal()` (K.4, 2026-11-16), which asks *Discard what you typed?* when a text input or textarea differs from its value at open time — the ×, Cancel and submit paths close at once. `setMain()` toggles `body.has-bottom-bar` so the toast moves above the phone bar without `:has()`.

### Security headers

`server.js` sets `Content-Security-Policy` (`default-src 'self'`, inline styles allowed, no inline scripts, `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, HSTS in production, and disables `X-Powered-By`. The print views open `about:blank` and inherit the policy, which is why they use inline `<style>` only.

### Security audit (2026-12-24)

Sign-in and sessions, misuse surfaces and the file-system reach of the app and the ops scripts were audited (`plan-update.md` § Security audit; API group AM). Rules that came out of it: a route that acts on a proposal checks document access (`proposer` for edit, withdraw and share) and `hiddenFrom()` *before* it answers anything about ownership or the document's status, so an outsider only ever sees the access error; booleans in settings and flags are checked with `typeof`/`=== true` (the client sends `1`/`0` for the share flag, which is accepted too); every number taken from a query or body is validated with `Number.isInteger` before it is bound, because better-sqlite3 throws on NaN, objects and arrays and that surfaced as 500s; nothing the client sends is ever used in a path. The server touches the disk only for the database, the `MAINTENANCE` and `STUDIO` files and the studio takes under `data/studio/` with names from `beats.json`.

### XSS prevention

All interpolated user values go through `esc()` before entering any innerHTML string. Trusted static HTML (from template literals with only escaped values) is safe. DOM node creation via `el()` never touches innerHTML.

---

**Design tokens (phase 4, 2026-11-16).** `style.css` opens with one `:root` block and every component below it draws only on those names: the blue primary, five semantic tints (`--tint-{success,danger,warning,info,neutral}-{bg,fg,border,soft}`) for badges, alerts, diff blocks and flagged cards, a radius scale (`--radius-sm` 8 px for controls and chips, `--radius` 12, `--radius-lg` 16 for cards, `--radius-xl` 20 for dialogs and sheets, `--radius-pill`), the platform's own font stacks (`system-ui` and `ui-monospace`), one emphasis weight (700) and light mode only. `tests/frontend.test.js` fails on a hex colour or white/black rgba below the token block, on a document status without a `.status-*` rule, and on a core token without a `light-dark()` pair. **Dark mode (Phase D, 2026-11-17):** every colour token is a `light-dark(light, dark)` pair under `:root { color-scheme: light dark }`, so the page follows the system scheme with no script; `data-theme="light"|"dark"` on `<html>` pins one. `public/theme.js`, loaded from `<head>` before the stylesheet (external, so the CSP's `script-src 'self'` allows it), applies `localStorage.vt_theme` before first paint; `wireThemeToggle()` in `app.js` drives the sun/moon button last in `.header-inner` (`aria-pressed` = dark, label flips, works signed out), stores the choice and re-labels on a system change while nothing is stored. Printing forces light. Shadows are layers whose colours become `transparent` or a hairline in dark, since `light-dark()` takes colours only. Selects share a drawn chevron; the current nav link carries `aria-current="page"` (set in `router()`), which the ≤480 px header renders as an underlined tab. The proposal-list controls are built once per holder and only their counts and values refreshed on re-render (K.3), so an open select keeps focus.

## Deployment

**Lockdown and offsite backups (2026-12-19).** `scripts/lockdown.sh on|off|status` writes or removes `MAINTENANCE` in the server's data directory over SSH (as the service user on the hardened layout). `src/server.js` checks for that file on every request before any other middleware: when it exists, `/api/*` answers `503 { error: 'The site is down for maintenance' }` and every other path the self-contained bilingual `public/maintenance.html` (503, `Retry-After: 600`, `no-store`, an optional message from the file's content escaped into it, a meta refresh every five minutes); `/healthz` is exempt so monitoring and the deploy health check still see a live process. The client's `api()` reloads the page on that 503, so open tabs show the notice within a poll interval. `MAINTENANCE_FILE` overrides the path (tests use it). `scripts/backup-pull.sh` (`npm run backup:pull`) takes a fresh `VACUUM INTO` backup on the server, rsyncs the whole backup directory to `~/votetext-backups` (outside every repository) and runs `PRAGMA integrity_check` on the newest copy with better-sqlite3. Both read `deploy.env` exactly as `deploy.sh` does, and all three multiplex their SSH calls over one master connection (`ControlMaster=auto`, a per-run `ControlPath`, closed by an EXIT trap) so a passphrase-protected key is asked for once per run; `tests/deploy.test.js` checks that they parse and only ever `sudo -n -u votetext`.

**Voice studio (2026-12-21, UC-36).** `scripts/studio.sh on [token]` writes a `STUDIO` file with a random token into the data directory the same way; while it exists, `src/routes/studio.js` serves `src/studio/` at `/studio/<token>/` (SHA-256 digests compared in constant time, so no length oracle; a wrong or missing token falls through to the SPA shell, uploads to 404). The studio responses override the site's `Permissions-Policy` to `microphone=(self)` and add `no-store` and `noindex`; the CSP is untouched, so the page uses an external script, an `AudioWorklet` module and Web Audio playback instead of `blob:` URLs. The page records one beat at a time, trims and pads the silence, resamples to 48 kHz and encodes 16-bit mono WAV itself, then `PUT`s it to `takes/<scenario>/<lang>/<file>`; the route accepts only file names from `src/studio/beats.json`, checks the header with `wavInfo()` (`src/lib/wav.js`), caps the body at 40 MB and the length at 0.3–300 s, and writes the samples behind a canonical 44-byte header under `data/studio/` (so the listing can read 1 KB per file). `scripts/studio.sh` reads the token file and the takes as the service user on the hardened layout. `beats.json` is rendered from the four script files by `scripts/studio-beats.js` because the server never has `specs/` or `tutorial/`; a unit test fails when it is stale. `scripts/studio.sh pull [scenario] [lang]` rsyncs the takes into the recorder's audio folder, where a recorded take wins over a synthesised one. The maintenance lock closes the studio too.

**Accessibility pass (2026-12-24).** The controls of the propose, edit, fork, share, profile, comment, access, settings and new-document forms have an `id` and their `<label for>`, or an `aria-label` through `t()` where there is no visible label; icon-only buttons carry an `aria-label` set through `t()` (modal close, toast dismiss); the vote card is a `role="group"` named *Your vote* whose buttons expose `aria-pressed` and hide the ▲▼◆ glyphs from readers; `#toast-container` is a polite live region and every `.error-msg` is `role="alert"`; a skip link (first element in `<body>`, visible on focus) jumps to `#app-main`; under `(pointer: coarse)` small buttons, vote pills, nav links and the language toggle are at least 2.75 rem tall; on phones the suggestion button shrinks and `#app-main` keeps room for it, and on desktop the footer leaves it room. Deferred: moving focus and the document title on route changes, a loading state on every slow button, a Norwegian overflow check at 375 px, sentence case for the review buttons (their labels are tutorial targets).

**Link to a line (UC-34, 2026-12-19).** `#/documents/:id/line/:n` calls `viewDocument(id, n)`, which asks `GET /documents/:id/lines?line=n` for the page holding the line (the only server change: the lines route resolves `page_num` from `document_lines`, 404 `Line not found`), runs the existing `navigatePage(page, line)` scroll and adds `.line-linked` to the `.doc-line`; `markLinkedLine()` installs one capturing `pointerdown` listener that clears the mark on the first press inside the text or on a control within `#app-main` (header toggles do not clear). Clicking a `.line-num` copies the link to the clipboard, marks the line and toasts. A cold link without a session hits 401/403 in `router()`, which stores the hash in `state.afterLogin` and sends the visitor to the login card; `verify-otp` returns there.

**Proposal context (2026-12-16).** On the proposal page the "In context" preview has *Show N lines around* (`#preview-context-btn`): `surroundingLines()` returns the unbroken run of cached lines up to N before the first and N after the last affected line, `renderOriginalPreview`/`renderProposedPreview` dim the non-affected ones (`.preview-context`), and the click handler walks outwards page by page (`GET /documents/:id/lines?page=p`, cached in `state.docLines`) from the exact `page_num` of the affected lines until the clamped window is cached, so empty pages and short pages are crossed. N is `config.proposal_context_lines` (`PROPOSAL_CONTEXT_LINES`, default 3; 0 hides the button). *Go to document ↗* (`#preview-goto-btn`) reuses the back-button jump.

**Interface language (Phase L, 2026-12-18/19).** `t(key, vars)` in `app.js` looks the English key up in `I18N[state.lang]` from `public/i18n.js` (loaded after `app.js`; Bokmål only), then in `I18N.en` (context keys such as `'Delete (operation)'`), then in `I18N.patterns[lang]` (server messages with numbers or names: ordered `{ re, text, sample }`, captures translated in turn) and finally falls back to the key; `{name}` placeholders are filled as given, so call sites pass escaped values where the result is HTML. `state.lang` is `localStorage.vt_lang`, else `config.default_lang` (`DEFAULT_LANG`, `en` unless `no`). `theme.js` sets `<html lang>` before first paint; the header `#lang-toggle` stores the other language, rewrites `[data-i18n]` labels and re-renders via `runRoute()`. Status badges, operations, access levels, roles and activity actions translate their English word (`I18N.dynamicKeys`). Dates pass `nb-NO`/`en-GB` to `toLocaleString`. Server messages stay English on the wire and are translated by the same lookup in `api()`; the login email follows `lang` on the OTP request (`otpMail()`). Plan and phases: `specs/localization-plan.md`.

**Tutorial videos (2026-11-17).** The finished `votetext-tutorial[-<scenario>]-<lang>.subtitled.mp4` files (and, since 2026-12-16, `votetext-howto-propose[-<scenario>]-<lang>.subtitled.mp4`: chapter 6 alone from `npm run tutorial -- howto`, listed first; `TUTORIAL_HIDE` hides named files) are not committed (tens of MB, re-recorded after UI changes): `npm run tutorial:publish` copies them from `tutorial/out/` into `public/video/` (gitignored apart from its README), and `scripts/deploy.sh` uploads whatever is there from the working tree into the staged release after the `git archive` of the commit, listing them in its plan output. `src/routes/auth.js` lists the files present at start-up as `config.tutorial_videos` (also on the public `GET /api/auth/config` for the login page), and the login card and the footer render one link per video. Express static serves them with Range support, so seeking works.

Designed for a single Hetzner cx23 (2 vCPU, 4 GB RAM, €4.51/month).

```
systemd → node src/server.js
nginx   → reverse proxy to 127.0.0.1:3000 (in production the app listens on loopback only)
certbot → TLS via Let's Encrypt
```

SQLite backups via `sqlite3 data/votetext.db "VACUUM INTO '/backup/votetext-$(date +%F).db'"` — a consistent copy, safe with WAL mode active (the CLI's `.backup` dot-command failed on the production VM; `VACUUM INTO` is plain SQL). Restore with `.restore`.

Two cloud-init templates exist: `cloud-init-example.yaml` (one account) and `cloud-init-hardened-example.yaml` (dedicated `votetext` service user with a locked-down unit, limited sudoers for the deploy account, admin account, unattended upgrades, nginx rate limit on `/api/auth/`, backups as the service user, offsite rsync stub). `scripts/deploy.sh` (settings from the gitignored `deploy.env`, see `deploy.env.example`) detects the service user from the unit and runs migrations and backups as that user; `./scripts/deploy.sh --check` audits the server (service user, sudo breadth, unit hardening, `.env` permissions and contents, data dir mode, backups and their age, nginx limits, certbot timer, unattended upgrades, pending reboot, ufw, fail2ban, SSH port, loopback bind, disk) and the public URL (health, security headers, TLS expiry, HTTP→HTTPS redirect). A server provisioned from the simple template can be converted to the hardened layout in place without a rebuild: admin account first, then the `votetext` user, ownership of `data/` and `backups/`, the locked-down unit and the limited sudoers, and only then the deploy user's full sudo is removed; the audit tolerates `.ssh` under the app directory because the offsite rsync key lives there.

Email is sent via the **Resend SDK** (`resend` npm package, CJS-compatible — loaded with `require('resend')`). Configure `RESEND_API_KEY`, `MAIL_FROM_ADDRESS`, and `MAIL_FROM_NAME` in `.env`. Domain `kjell.solutions` is verified in Resend (eu-west-1).

Email behaviour by environment:

| `NODE_ENV` | OTP email | Invite email |
|------------|-----------|--------------|
| `production` | Sent; failure throws and returns 500 | Sent fire-and-forget; failure logged |
| `development` (default) | OTP logged via `console.debug` before send; send failure is non-fatal and logged | Invite details logged via `console.debug` before send; send failure logged |
| `test` | Send skipped entirely; OTP logged via `console.warn` | Send skipped entirely; logged via `console.warn` |

The `test` skip prevents real Resend API calls during `npm test`. Tests read OTPs directly from the database.

### Variant statuses

The `variants.status` column tracks a proposal through its lifecycle:

| Status | Set by | Meaning |
|--------|--------|---------|
| `pending` | Default on creation; review endpoint | In the vote — will count toward the final decision |
| `conflict` | Review endpoint (supervisor+) | Overlaps another proposal; excluded from final vote |
| `rejected` | Review endpoint (supervisor+) | Explicitly not voted on |
| `not_applicable` | Review endpoint (supervisor+) | No longer applies to the current document wording |
| `withdrawn` | Proposer or review endpoint | Proposer or editor retracted the proposal |
| `approved` | Resolve flow (future) | Won the vote |
| `merged` | Resolve flow (future) | Applied to the document text |

### Conflict ordering fields

Two new columns on `variants` support the voting-order tree established in the conflict resolution view:

- **`vote_order INTEGER`** — position within the conflict group for root proposals (1 = voted first). NULL for children and proposals with no group.
- **`parent_variant_id INTEGER`** — NULL for root proposals; set to parent's `id` for child proposals. Children are voted only if their parent fails. Max two levels (no grandchildren). `ON DELETE SET NULL` so deleting a parent doesn't cascade-delete children.

`conflict` and `not_applicable` are set exclusively via `PATCH /api/variants/:id/review-status` — only the existing `PATCH /api/variants/:id` (proposer self-edit) and `DELETE /api/variants/:id` (withdraw) affect statuses outside the review endpoint.

### Document status lifecycle

```
draft → open → voting → final_voting → resolved ⇄ archived
          ↑       ↑           ↓
          │       └── voting ←┘  (can roll back)
          └── open  (admin; with tallies recorded the body must say tallies: 'clear' | 'keep')
```

`archived` is the closed state (UC-27, 2026-11-18): the resolved text stays readable for viewer+, while `GET /documents/:id/variants` answers an empty list with `closed: true` below supervisor, the variant sub-routes answer 403 `This document is closed`, and comments and relations are refused with 422 for everyone (`closedFor()` in `variants.js`). `archived → resolved` reopens without re-running the resolve. `voting → open` with recorded tallies needs the admin's choice (UC-28): `clear` nulls `final_*` on the document's proposals, `keep` leaves them and `PATCH /variants/:id` refuses a tallied proposal with 422. Unhide is refused once a document is `resolved`/`archived`.

`final_voting` is the stage after all conflicts have been ordered. The document transitions there via the **Ready for final voting** button in the conflict resolution view. From `final_voting`, an owner can roll back to `voting` (via the Change Status flow) or proceed to `resolved`.

**Resolve gate** — any transition to `resolved` first runs `decideOutcomes()` (`src/lib/text.js`) over the voteable proposals (`pending`/`conflict`, not hidden). The transition is refused with 422 and nothing is written when (a) two proposals that both pass have overlapping character ranges (`{ error, overlaps: [[idA, idB]] }`) or (b) a voteable proposal has no recorded tally (`{ error, untallied: [ids] }`); a child whose parent passed needs no tally. The supervisor clears a blocker by marking a proposal not voting (`review-status`, allowed in `final_voting`) or by rolling back to `voting` and making one proposal a child of the other. Once the gate passes, the status change, the activity entry, the variant outcomes and the stored resolved text are written in one transaction. The `final_voting` preview (`GET /:id/resolved-text`) uses the same function without writing, so it shows the text as the current tallies would produce it.

Proposers can withdraw their own proposal only while the document is `draft` or `open`; from `voting` onward removal is a supervisor decision through `review-status`.

**Insert proposals are points.** The propose dialog always sends the selected range, but an `insert` adds its text at `char_start` and removes nothing — `consumedEnd()` in `src/lib/text.js` is the single definition, used by `applyVariantsToText()` and by the overlap check in `decideOutcomes()`. (Until 2026-10-02 the merge treated an insert like a replace and dropped the selected text.) Character offsets are validated as integers on `POST /documents/:id/variants`.

**Leaving the vote releases children.** When a proposal is withdrawn, hidden, or marked rejected / not applicable / withdrawn in review, `releaseChildren()` in `variants.js` clears `parent_variant_id` and `vote_order` on its children in the same transaction, so they reappear as ordinary unordered proposals instead of vanishing from the conflict and final-voting views while still blocking the resolve gate.

**Hidden proposals** return 404 below supervisor on every variant route (`hiddenFrom()` in `variants.js`), are left out of other proposals' relation lists, and their activity rows are filtered from both feeds.

### Review view

When a document is in `voting` or `final_voting` status, the **Review** button appears in the document header for authenticated users. Navigating to `#/documents/:id/review` opens the two-panel review UI:

- **Left** — document text, paginated, sticky; reuses `renderLines` / `renderPagination`
- **Right** — all proposals with sort (line / # / votes / conflicts) and a "Hide 0-vote" filter toggle

Each proposal card has five action buttons (VOTING, CONFLICT, NOT VOTING, Not applicable, Withdrawn). Clicking any button immediately calls `PATCH /api/variants/:id/review-status`, updates the in-memory variant, and re-renders the list without a full page reload.

Proposals that overlap another proposal (character-range intersection) auto-suggest CONFLICT (the CONFLICT button is highlighted by default). An editor overrides this by clicking VOTING or any other action.

The review view toolbar shows a **Resolve conflicts** button (→ `#/documents/:id/conflicts`) when status is `voting`. When status is `final_voting` the toolbar shows a **Final voting** badge instead, and the action buttons are still visible but will return 422 from the backend (read-only state in practice).

### Conflict resolution view (`public/review.js`)

A standalone JS file (loaded after `app.js`) that defines `viewConflictResolution(docId)` as a global function, accessible from `app.js`'s router. It:

1. Fetches all variants and computes conflict groups client-side (connected components of the char-range overlap graph, excluding withdrawn / rejected / not_applicable proposals).
2. Renders one card per group, each with a numbered root list and child indentation.
3. Uses HTML5 Drag-and-Drop API — drag handle `⠿` on each card, drop zones (dashed lines) between root proposals, and card-surface drop targets for parent-child assignment.
4. Each drag-and-drop action calls `PATCH /api/variants/:id/conflict-order` (one PATCH per affected variant, run in parallel via `Promise.all`), then re-renders.
5. A **Ready for final voting** button turns green when every group is resolved (every proposal has `vote_order` or `parent_variant_id`); clicking it calls `POST /documents/:id/status { status: 'final_voting' }`.

`PATCH /api/variants/:id/conflict-order` requires:
- Document status = `voting`
- Editor or admin access (same check as `review-status`)
- Body: `{ vote_order?, parent_variant_id? }`. If `parent_variant_id` is non-null, `vote_order` is forced to null. Setting a child as a parent returns 400.

**Access control** — `PATCH /api/variants/:id/review-status` requires:
1. The requesting user to be authenticated
2. The document to be in `voting` status (422 otherwise)
3. The user to be the document owner, or to have `editor` or `admin` access level (403 otherwise)

The review route (`#/documents/:id/review`) is shown to all authenticated users on voting documents; users without supervisor+ access will receive a 403 on the first status-update attempt, which triggers an inline error.

### Final voting walkthrough (`public/review.js`)

After all conflicts are resolved and the document is in `final_voting`, the editor opens the walkthrough at `#/documents/:id/final-vote`. This view:

1. Fetches variants and the full document text (`GET /documents/:id/text` for original-text extraction by char range).
2. Builds an ordered proposal list using `_buildOrderedBlocks()`: all voteable proposals (pending + conflict, excluding withdrawn/rejected/not_applicable/hidden) sorted by document position. Conflict groups appear as a labelled unit at their earliest character offset; within each group roots are ordered by `vote_order`, children follow their parent.
3. Renders each proposal with Original / Proposed text, and yes/no/abstain integer inputs. A **Threshold** dropdown (default: doc default; options: simple/absolute/⅔/¾) calls `PATCH /api/variants/:id/threshold` on change. Clicking **Save** calls `PATCH /api/variants/:id/final-vote`.
4. A majority indicator shows below the inputs: `X% yes — needs <threshold>`. Percentage denominator is `yes+no` for simple, `yes+no+abstain` for all other thresholds. Colour: green = passes, yellow = simple tie, red = fails.
5. Provides **Export CSV** (Nordic format: semi-colon separated, double-quoted, UTF-8 BOM; includes Threshold column) and **Print HTML** (standalone printable tally sheet with threshold label per proposal) — both generated client-side from in-memory data.
6. An **Overall document vote** section at the bottom records yes/no/abstain totals for the whole document via `PATCH /api/documents/:id/doc-vote`.

Both PATCH endpoints require `final_voting` document status (422 otherwise) and supervisor+ access (403 otherwise). Partial updates supported.

**`passesThreshold(yes, no, abstain, threshold)`** — pure helper implementing the four threshold rules with integer math. Lives in `src/lib/text.js` and is mirrored verbatim in `public/review.js` (no build step, so no shared import). Used by `resolveVariants()` (server-side) and the walkthrough's `updateChildrenState()` + `updateMajority()` (client-side). A contract test in `tests/frontend.test.js` fails if the two copies drift; boundary behaviour (exact ⅔ passes, exact half on absolute fails) is pinned by `tests/unit.test.js`.

**New schema fields:**
- `variants.final_yes`, `variants.final_no`, `variants.final_abstain` — INTEGER, null until recorded
- `variants.majority_threshold TEXT` — NULL = inherit document default (`documents.settings.majority_threshold`, absent = `simple`)
- `documents.doc_vote_yes`, `documents.doc_vote_no`, `documents.doc_vote_abstain` — INTEGER, null until recorded

---

### Voting transition

Documents transition from `open` to `voting` either immediately or after a countdown set by the owner:

| API call | Effect |
|----------|--------|
| `POST /documents/:id/status { status: 'voting', countdown_minutes: N }` (N > 0) | Sets `voting_scheduled_at = now + N min`, logs `voting_scheduled`, status stays `open` |
| `POST /documents/:id/status { status: 'voting', countdown_minutes: 0 }` | Immediate transition to `voting` |
| `POST /documents/:id/status { cancel_schedule: true }` | Clears `voting_scheduled_at`, logs `voting_schedule_cancelled` |

**Lazy evaluation** — no background job or cron. `applyVotingSchedules()` in `src/db.js` is called at the top of `GET /documents`, `GET /documents/:id`, and `GET /activity`. It finds all docs with `status='open' AND voting_scheduled_at <= now()` and transitions them, logging `document_status_changed { from, to, auto: true }` under the document owner's user ID.

**Client countdown banner** — `viewDocument` checks `doc.voting_scheduled_at`. If set, it inserts an amber `.voting-banner` between the document header and the text body. A `setInterval` ticks every second, displaying `⏱ Voting opens in M:SS`. When the countdown reaches 0 the interval fires `location.reload()`, which fetches the already-transitioned document. The interval handle is stored in `state.votingBannerInterval` and cleared at the start of each route navigation to prevent stale intervals.

**Toast notifications** — `init()` fetches the activity feed once on startup to record `state.lastActivityTime`. A `setInterval` polling loop then calls `pollActivity()` every 30 seconds with `?since=<newest seen>` (Phase W.5). If new `voting_scheduled` events appear newer than `state.lastActivityTime`, `showToast()` appends an amber-bordered toast to `#toast-container` (fixed, bottom-right). Toasts auto-dismiss after `state.config.toast_dismiss_seconds` (default 30) or when the user clicks ×.

**Config delivery** — `GET /api/auth/me` returns a `config` object alongside the user:
```json
{
  "toast_dismiss_seconds": 30,
  "voting_countdown_default_minutes": 5,
  "comment_edit_window_minutes": 30,
  "proposal_context_lines": 3,
  "default_lang": "en",
  "tutorial_videos": [{ "url": "/video/votetext-howto-propose-oslo-no.subtitled.mp4", "label": "Slik foreslår du en endring · Oslo (norsk)" }]
}
```
Stored in `state.config` during `init()`. Used by `openStatusModal` (default countdown value), `pollActivity` (dismiss duration), and `renderCommentThread` (edit-button visibility).

### Spam cooldowns

`POST /api/variants/:id/comments`, `POST /api/documents/:id/variants` and `POST /api/variants/:id/fork` enforce per-user cooldowns (`src/lib/cooldown.js`) to prevent scripted flooding:

| Env var | Default | Applies to |
|---------|---------|-----------|
| `COMMENT_COOLDOWN_SECONDS` | 5 | Posting a comment or reply |
| `VARIANT_COOLDOWN_SECONDS` | 5 | Submitting a new proposal |

The check queries the user's most recent comment/variant timestamp and returns `429 { error, retry_after }` if within the window. Skipped when `NODE_ENV=test`. The frontend mirrors the cooldown with a live countdown on the submit button after a successful post, and applies `retry_after` seconds from a 429 response.

### Input limits and quotas (2026-10-21)

`src/lib/limits.js` holds the caps every text-storing route applies through `checkText()`: title 200, description 2 000, `new_text` 50 000, rationale 5 000, comment 5 000, display name / organisation 100 characters. A value over the cap, or a non-string, is a 400 before anything is written. `pickSettings()` keeps only `lines_per_page`, `majority_threshold`, `default_access`, `allow_anonymous_view`, `skip_empty_pages` (boolean; unset = on: the reader opens on `first_text_page`, the lowest `page_num` with a stored line, which `GET /documents/:id` reports), and `settingsError()` validates them on create and update alike. In-memory hourly quotas in `documents.js`: 10 documents and 5 `copy-data` calls per user, `INVITE_EMAILS_PER_HOUR` invitations to new addresses per user and per client address; `copy-data` refuses its own document as target. Sign-in: `OTP_CODES_PER_IP` code requests per client address per 15 minutes (default 300, `request-otp` only), a new request invalidates the address's earlier codes, and `src/lib/mail.js` enforces a process-wide `MAIL_BUDGET_PER_HOUR` budget (default 1000; `MailBudgetError` → 503 on sign-in, warning on invites); invitations to new addresses are capped per user and per client address at `INVITE_EMAILS_PER_HOUR` (default 300). All counters live in memory and reset on restart — fine for one process on one VM.

### Share proposal

`PATCH /api/variants/:id/share { allow_anonymous_share: 0|1 }` — proposer only; hidden proposals answer 404. No status requirement to toggle it, but the shared read (`GET /api/variants/:id`) is refused while the document is a draft and for signed-in users with a blocked access record. Sets the `allow_anonymous_share` flag which enables anonymous `GET /api/variants/:id` access even on non-public documents.

Frontend: a **Share** button lives in the top-right of every proposal card in `viewVariant`. Clicking it opens a modal with the full URL and a Copy button. For the proposer, an extra checkbox toggles the flag immediately on change (no separate Save needed).

**Anonymous simplified view** — when the frontend fetches a variant that succeeds but the document fetch returns 403 (non-public doc, anonymous user), it detects the `!state.user && !doc` combination and renders a stripped view: title, rationale, diff block, and a "Log in" link. No vote or comment sections are rendered.

### Profile completion modal

After `POST /auth/verify-otp` succeeds, `viewLogin` checks `state.user.display_name`. If empty, it calls `showProfileModal(onDone)` before navigating to `#/documents`. The modal presents: email (read-only), display name input, organization input (optional), Skip / Save buttons. Save calls `PATCH /auth/profile`, updating `state.user` and the header. Skip navigates immediately without saving.

### Activity unread badge

`<span id="act-badge">` sits inside the Activity nav link in `index.html`. `updateHeader()` toggles its `hidden` class and sets its text content from `state.activityUnread`. The count is set in:

- `init()` — loads `act_seen_{userId}` from `localStorage`, counts events newer than that timestamp
- `pollActivity()` — recounts events newer than `state.activitySeenTime` after each poll
- `renderActivity()` — resets count to 0, writes current ISO timestamp to `localStorage`, calls `updateHeader()`

### Draft restriction

Documents in `draft` status are restricted to the owner and users with `editor`/`admin` access. Three enforcement points:

1. **`GET /api/documents`** — SQL WHERE adds `AND (d.status != 'draft' OR uda.access_level IN ('editor', 'admin'))` for non-owner rows
2. **`GET /api/documents/:id`** — inline check after the access record lookup; returns 403 for non-editors on draft docs, and denies anonymous users even if `allow_anonymous_view = true`
3. **`checkDocAccess()` in `variants.js`** — enforces `effective = doc.status === 'draft' ? 'editor' : minLevel` for all variant sub-routes; also short-circuits anonymous users on drafts

### Final vote audit log

`PATCH /api/variants/:id/final-vote` now always inserts into `final_vote_log(variant_id, user_id, final_yes, final_no, final_abstain, recorded_at)` after updating the variant. `recorded_at` is `Date.now()` (Unix ms). Rows are never updated — every save produces a new row. `GET /api/variants/:id/final-vote-log` (supervisor+ only) returns all rows ordered by `recorded_at`.

Frontend: each proposal card in the final voting walkthrough has a collapsed `<div class="fv-audit">` below the majority percentage. Clicking **View audit trail** fetches the log and renders one row per entry; clicking again collapses it.

### Moderation (UC-18)

Supervisor+ (per-document; owner and superadmin always qualify) can hide/unhide variants and comments.

**Variants** — `POST /api/variants/:id/hide` / `/unhide` toggle `variants.is_hidden` (already filtered by every listing and the resolved-text merge). `GET /api/variants/:id` returns 404 for non-supervisors when the variant is hidden, overriding `allow_anonymous_share`. Supervisors see the variant with a *Hidden by moderator* banner and an inline Unhide button (`viewVariant` sets `state.canModerate` from `doc.my_access_level`).

**Comments** — `comments.hidden_by` distinguishes two states behind the shared `is_hidden` flag: author delete (`hidden_by NULL`, permanent, invisible to everyone) vs moderator hide (`hidden_by` = moderator id, reversible). `POST /api/comments/:id/hide` sets both; `/unhide` requires `hidden_by` to be non-NULL (422 for author deletes). A `DELETE` of someone else's comment by a doc admin records `hidden_by` too, so it is reversible and auditable. The comments listing returns moderator-hidden rows with text/author redacted server-side for non-supervisors — the thread renders a *Comment hidden by moderator* placeholder; supervisors get the full text plus Unhide. `canModerate()` in `comments.js` duplicates the supervisor check because these routes derive the document from the comment's variant (same reason `variants.js` has `checkDocAccess`).

### Comment editing (UC-20)

`PATCH /api/comments/:id` (author only) lets a commenter revise their own comment. `comments.edited_at` records the last author edit — set **only** here, never by hide/unhide/delete, so the "edited" marker cannot be forged by moderation. Two windows are enforced server-side (the client only decides button visibility, using `comment_edit_window_minutes` from the `/me` config):

- **Own window** — editable for `COMMENT_EDIT_WINDOW_MINUTES` (default 30) after `created_at`.
- **Reply grace** — a reply past its own window is editable again while its parent's `edited_at` is within the window, so replies can be adjusted when an edit changes the parent's meaning. Deleting a reply is always possible.

Hidden comments (author-deleted or moderator-hidden) are rejected (422). Each edit logs `comment_updated` with the **previous text** in the activity metadata (audit trail; never returned in the comment payload). Frontend: `renderCommentThread` shows `· edited <time>` (exact time in tooltip), renders the author **Edit** button when in-window, and adds a *parent comment was edited* hint on replies whose parent's `edited_at` is newer than the reply. `wireCommentActions` drives the inline edit textarea (same delegation pattern as the reply form).

**Moderation page** — `#/documents/:id/moderation` (`viewModeration` in `review.js`, linked from the document sidebar for supervisor+) renders `GET /api/documents/:id/moderation`: hidden variants and moderator-hidden comments with Unhide actions.

**User protection** — `#/admin/users` (`viewUserAdmin` in `review.js`; nav link only for `role = 'superadmin'`) lists users via `GET /api/users` and toggles `users.is_protected` via `PATCH /api/users/:id/protection`.

All six mutations log to `activity_log` (`variant_hidden`/`variant_unhidden`, `comment_hidden`/`comment_unhidden`, `user_protected`/`user_unprotected` — CHECK constraint extended in `schema.sql` + third table-recreate block in `migrate.js`).

### `app.js` split strategy

`app.js` is capped at 2000 lines (enforced by `tests/frontend.test.js`). The current split (1,876 lines after the 2026-10-23 move of the creator/editor modals to `review.js`, the 2026-10-29 move of the fork modal to `selection.js`, the 2026-10-30 proposal filter/order + bottom bar, the 2026-12-15 markdown look, Export menu and shared CSV/download helpers, and the 2026-12-16/18 context preview and `t()`/language toggle in `app.js`):

| File | Contents | Audience |
|---|---|---|
| `app.js` | Router, helpers, document/variant/comment/activity/access views | all roles, every session |
| `auth.js` | `viewLogin`, `showProfileModal`, `viewProfile`, `openSuggestModal` | once per session / infrequent |
| `review.js` | `viewDocumentReview`, `viewConflictResolution`, `viewFinalVoting`, `viewResolvedText`, `viewModeration`, `viewUserAdmin`, `viewFeedback`, `openCreateDocModal`, `openDocSettingsModal`, `openStatusModal`, manage-access modal | creators, supervisors, editors, admins |
| `i18n.js` | `I18N.no` dictionary, `I18N.en` context keys, `patterns` for server messages, `dynamicKeys`; no functions (loaded after `app.js`, read lazily by `t()`) | every session in Norwegian |
| `theme.js` | `<head>` script: stored theme and language onto `<html>` before first paint | every session |
| `selection.js` | `wireSelectionToolbar`, `openForkModal`, variant chooser, `markSelectedLines`, `wireSheetSupport` (keyboard-aware bottom sheet) | proposers, on the document page |

⚠ Route handlers defined in `auth.js`/`review.js`/`selection.js` and referenced from the `routes` array in `app.js` **must be wrapped in arrow functions** (`() => viewLogin()`), never referenced bare — `app.js` executes before the other files load, so a bare reference throws a `ReferenceError` that kills the entire script. This broke the app in real browsers after the initial split; the e2e smoke suite now guards it.

If `app.js` approaches the limit again (about 120 lines of headroom after 2026-12-18; moving `timeAgo`, `statusBadge` and the activity-action labels next to the dictionary is the cheapest gain once the cross-file contract tests accept `i18n.js` as a declaring file), the next candidates are `openAccessModal` and the propose modal (~250 lines together) which could move to a `public/admin.js`, followed by `proposalsCsvRows`/the Export menu wiring (~70 lines) into `review.js`. Core document/variant rendering stays in `app.js` since all roles use it on every page.

All files share globals: `app.js` loads first and defines the helpers (`esc`, `el`, `api`, `state`, etc.); `auth.js`, `review.js` and `selection.js` depend on those globals, and `app.js` calls into them only from event handlers, never at load time. Cross-file dependency contracts are verified by `tests/frontend.test.js`.

---

## Tutorial toolkit (`tutorial/`, Phase V, 2026-11-16)

`npm run tutorial -- <chapter|all|howto> [--scenario garden|oslo] [--lang en|no] [--ui en|no] [--voice bm_george] [--silent] [--scale 1.5] [--burn] [--phone] [--dark] [--list-beats]` records one chapter (`--ui` sets the interface language of the recorded app and defaults to `--lang`; the chapter scripts locate controls by id, class or `href`, never by label, so one set of chapters records both languages — the export/print buttons carry ids `export-md-btn`, `print-html-btn`, `export-csv-btn`, `fv-print-btn` for that reason) (or every chapter, joined into `out/votetext-tutorial-<lang>.mp4` with MP4 chapter markers through an ffconcat list and ffmetadata, streams copied) of `specs/tutorial-video-script.md` as a video clip without a human at the mouse. `lib/server.js` boots `src/server.js` on port 3002 against `data/tutorial_votetext.db` (fresh schema + `scripts/seed-demo.js <scenario>`, whose printed session cookies and document ids it parses), so the dev and e2e databases are never touched. **Scenarios (2026-11-17):** `scenarios/<name>.js` holds the cast, the four documents (keyed `open`, `voting`, `final`, `resolved`) with their proposals, votes, comments, tallies and resolved text, the two script files, and `targets` — the card titles, line prefixes and typed texts the chapter scripts use (`ctx.t`). `lib/seed.js` seeds any scenario (documents with `linesPerPage: 'auto'` go through `importPagedText`, so a PDF-derived draft keeps its page numbers); `npm run seed-demo` is the garden scenario on the dev database. `garden` is the Community Garden of the main script; `oslo` is Oslo Høyre's programme draft (`scenarios/oslo-program.md`, cover and contents pages dropped and markers renumbered so page 1 is the first page of text) with every proposal on its first pages and three short documents cut from the same pages for the voting, final-voting and resolved chapters. One action script per chapter serves every scenario, which the unit test enforces by equal cue counts per chapter across scripts; `--scenario oslo` writes under `out/oslo/` and names the video `votetext-tutorial-oslo-<lang>.mp4`. `lib/script.js` parses the chapter's `[screen: …]` cues and the narration under each into *beats*; the cues are identical in both language files (unit test), so one action script per chapter (`chapters/chNN-*.js`, one async function per cue, all fourteen written) drives both languages. Each beat receives `{ page, context, docs, cookies, server, signIn }`: `server.latestOtp()` reads the login code from the tutorial database (chapter 1), `server.signUp()` creates an account through the OTP flow (chapter 3 invites a user who otherwise exists only after chapter 1; the tutorial server runs with `SIGNUP_MODE=open`), and `signIn(persona)` swaps the session cookie mid-chapter (the signed-out share view in chapter 8, Clara's view of a hidden comment in chapter 12). `--phone` records the iPhone 13 viewport with touch emulation (default scale 2); the selection is then set programmatically with a dispatched `touchend`, as `tests/e2e/mobile.spec.js` does. `lib/stage.js` is the actor: a pointer that glides with ease-in-out over real `mouse.move` events, clicks with a ripple, drag-selects text by character offsets, types with a per-key delay, pastes long text, picks select options, scrolls, drags (HTML5 drag and drop from real mouse events, used for the conflict ordering), and a pulsing spotlight ring for "pointing"; `lib/cursor.js` is the `addInitScript` that draws the pointer (Playwright's video shows no OS cursor). Each beat starts its narration at its start offset and holds the screen until the audio has finished, and the offsets go to `out/chNN-<lang>.timeline.json`. `lib/tts.js` looks for a recorded take first (`out/audio/<lang>/chNN-<beat>.wav`, any mono WAV) and otherwise synthesises the beat with Kokoro (`kokoro-js`, Apache-2.0, 82M ONNX on the CPU, model fetched into the package cache on first run; default English voice `bm_george`), cached under `out/audio/<lang>/<voice>-<hash>.wav` so unchanged narration is never re-rendered. `lib/wav.js` lays the clips onto one track at their offsets (pure Node, no ffmpeg filter graphs); `lib/assemble.js` muxes track and WebM to H.264/AAC MP4 (1920×1200 by default: the 1280×800 layout with Chromium launched at `--force-device-scale-factor=1.5`; an emulated scale factor would only pad the frame), writes the sidecar `.srt` and, with `--burn`, a subtitled copy rendered from a generated `.ass` at the real picture size (a plain SRT would be laid out in libass's 4:3 reference frame and stretched on the 16:10 clip). Everything under `tutorial/out/` is gitignored. Kokoro has no Norwegian voice: `--lang no --list-beats` prints the narration per beat with the file name its take must have (`all --list-beats` for every chapter), the owner records those WAVs (`specs/tutorial-norwegian-recording.md`), and `--lang no` then builds the clip from them; with takes missing the run stops and names them, and `--silent` records without audio. The parser skips Markdown `---` rules between chapters, so they never reach the narration or the subtitles. **Synthesised Norwegian (2026-11-19, `tutorial/tts/`, local dev tools, never shipped):** `install.sh` builds `tutorial/.venv/` with Chatterbox Multilingual (CPU Torch; `--piper` adds Piper and its Norwegian Bokmål voice), `chatterbox_tts.py` / `piper_tts.py` render a `jobs.json` list of beats to 16-bit mono WAV at 48 kHz (one process per batch, model loaded once, voice cloned from the owner's clip in the gitignored `tutorial/voices/`), and `preview.js` renders one chapter into `out/tts-preview/` for listening. The toolkit's `--engine` integration follows once the chapter-6 preview is approved (`specs/tutorial-norwegian-tts.md`).

## Testing

```bash
npm test          # api + unit + frontend-contract + migration + deploy-contract tests (node:test)
npm run test:e2e  # Playwright browser tests (Firefox desktop + Chromium phone project + Chromium fake-microphone project for the voice studio, own server on port 3001)
npm run init-db   # (re)create database from schema
npm run seed      # seed dev data + print session cookie for browser login
```

`npm test` runs five files under Node's built-in `node:test` runner (each in its own process, no extra framework): `tests/api.test.js` (integration — spins up Express on port 3099 against an ephemeral `data/test_votetext.db`, deleted after each run; OTPs read directly from the test DB to avoid SMTP), `tests/unit.test.js` (pure helpers in `src/lib/text.js` — resolve-merge and threshold boundary maths), `tests/frontend.test.js` (cross-file JS contracts: script load order, duplicate/missing function declarations, router dispatch targets, `passesThreshold` backend↔frontend sync), and `tests/migrate.test.js` (runs `scripts/migrate.js` against databases built from historical schema snapshots — see Migrations above), and `tests/deploy.test.js` (contracts between `scripts/deploy.sh` and the cloud-init templates). `npm run test:deploy` runs the deploy script end to end against a local stand-in server (stand-in `ssh`/`sudo`/`systemctl` on `PATH`, app really started and stopped) — it needs network for `npm ci` and is not part of `npm test`. `.github/workflows/ci.yml` runs `npm test`, then the deploy harness and the Playwright suite, on every push. Note the frontend contract scanner is regex-based: it only recognises `function` declarations (not const arrows) and flags `word(`-shaped text even inside comments.

E2E tests (`tests/e2e/*.spec.js`) run under `@playwright/test` (the only extra dev dependency) against Firefox. `global-setup.js` owns the server lifecycle: it creates `data/e2e_votetext.db` from `schema.sql` **before** spawning `src/server.js` on port 3001 (db.js opens the SQLite file at module load, so Playwright's built-in `webServer` cannot be used), logs in the fixture users via the OTP flow, and stores their session cookies as Playwright `storageState` files under `tests/e2e/.auth/`. `global-teardown.js` kills the server via its PID file and deletes the DB. Specs create their own documents through the API (`tests/e2e/helpers.js`), so files stay order-independent. A test-only endpoint `GET /api/auth/test-otp` (registered only when `NODE_ENV === 'test'`) exposes the latest OTP for browser-driven login flows. Coverage maps to the user stories in `specs/user-stories.md` — see the Playwright section of `specs/test-plan.md`.
