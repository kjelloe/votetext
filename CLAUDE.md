# VoteText — Claude Instructions

## What this project is

A self-hosted collaborative text-voting platform. Users upload documents, propose targeted text changes (variants), vote on them, and discuss them. Stack: Node.js + Express + SQLite + Vanilla JS SPA.

Read `ARCHITECTURE.md` for the full picture. The rest of this file is operational guidance.

---

## Commands

```bash
npm run init-db   # initialise data/votetext.db from schema.sql (run once)
npm run migrate   # bring an existing database in line with schema.sql (idempotent, one transaction)
npm run seed      # seed sample users + document (prints browser session cookie)
npm run seed-demo # tutorial-video demo data (four personas, four documents; `-- oslo` seeds the Oslo programme scenario instead — tutorial/scenarios/)
npm run tutorial -- 6 # record tutorial chapter 6 as a narrated clip (tutorial/record.js; `all` = every chapter into one video with markers; --scenario oslo = the Oslo programme scenario; --phone = iPhone viewport; --silent skips Kokoro; --lang no --list-beats prints the text + WAV name per beat for the owner's Norwegian takes, `all --list-beats` for every chapter — specs/tutorial-norwegian-recording.md; `--ui no` records the Norwegian interface (defaults to --lang); `howto` = chapter 6 alone released as votetext-howto-propose[-<scenario>]-<lang>, the short guide listed first in the app; output in tutorial/out/, gitignored)
npm run tutorial:publish # copy the finished *.subtitled.mp4 videos into public/video/ (gitignored; scripts/deploy.sh ships them from the working tree; the app links to them)
npm run tutorial:tts-install # local dev tool: tutorial/.venv with Chatterbox Multilingual (--piper adds Piper) for Norwegian narration — specs/tutorial-norwegian-tts.md; never shipped
npm run tutorial:tts-preview -- --scenario oslo --chapter 6 --ref tutorial/voices/no-owner.wav # render one chapter's beats into tutorial/out/tts-preview/ to judge the cloned voice
npm run tutorial:tts-pack -- --scenario oslo --lang no --ref tutorial/voices/no-owner.wav # pack scripts + beats + clip for a GPU machine (tutorial/out/tts-pack/); `--import <dir>` brings the rendered takes back as chNN-<beat>.wav
npm run dev       # start with nodemon auto-reload → http://localhost:3000
npm start         # production start
npm test          # integration + unit + frontend-contract + migration + deploy-contract tests (isolated DBs, no email needed)
npm run test:e2e  # Playwright browser tests (Firefox desktop + a Chromium phone project for mobile.spec.js + a Chromium fake-microphone project for studio-record.spec.js, own server on port 3001)
npm run test:deploy # scripts/deploy.sh against a local stand-in server (never touches the real server)
npm run backup:pull   # fresh backup on the server + copy of every backup to ~/votetext-backups — connects to production, only when the owner asks (passphrase-protected key: the owner runs it)
npm run lockdown -- on|off|status # close/reopen the live site (MAINTENANCE file in the data dir → 503 + notice for everyone) — only when the owner asks
npm run studio -- on|off|status|pull [scenario] [lang] # voice studio: STUDIO token file in the data dir → hidden recording page /studio/<token>/ for a voice actor; pull copies the takes into tutorial/out[/<scenario>]/audio/<lang>/ — connects to production, only when the owner asks
npm run studio:beats # re-render src/studio/beats.json from the four tutorial scripts (a unit test fails while it is stale)
npm run clean-db  # drop and reinitialise the database
./scripts/deploy.sh   # deploy the committed HEAD to production — only when the owner asks (settings in deploy.env)
./scripts/deploy.sh --check  # read-only hardening audit of the server — also only when asked (it connects to production)
```

Open work, decisions and their order live in `plan-update.md`.

---

## Immovable constraints

- **Do not modify `schema.sql`** — it is the authoritative schema. If columns are needed, ask first. Once approved, `schema.sql` is the only file to edit: `scripts/migrate.js` derives every change from it.
- **Do not modify `package.json` dependencies** without a clear reason — the stack is intentionally minimal.
- **Keep `public/app.js` under 2000 lines** — prefer removing complexity over adding abstraction.
- **No TypeScript, no ORM, no build step** — plain JS, raw SQL with prepared statements.
- **No `innerHTML` with user-supplied data** — always pass through `esc()` first.

---

## Architecture summary

```
src/server.js       — Express entry point (does NOT call listen() when imported); its first middleware is the MAINTENANCE lock (503 for everything but /healthz while the file exists — scripts/lockdown.sh)
src/db.js           — single better-sqlite3 instance; getOne/getAll/run/transaction/logActivity
src/lib/text.js     — pure helpers (applyVariantsToText, passesThreshold, decideOutcomes, escapeHtml, importText, importPagedText/exportPagedText for `lines_per_page: "auto"`); unit-tested; passesThreshold is mirrored in public/review.js and a contract test enforces sync
src/lib/mail.js     — sendMail(): the only place that talks to Resend (client created on first send)
src/lib/wav.js      — wavInfo() header check for uploaded narration takes, encodeWav() for test fixtures; pure
src/lib/limits.js   — checkText(): the caps for every stored string; src/lib/cooldown.js — per-user proposal/comment cooldowns
src/middleware/
    auth.js         — optionalAuth (attaches req.user), requireAuth, requireRole
    access.js       — resolveAccessLevel/meetsLevel (the ONLY access decision — all checks delegate here) + requireDocumentAccess(minLevel)
    errors.js       — catch-all JSON error handler
src/routes/
    auth.js         — OTP flow: request (body `lang` picks the mail language via otpMail()) → verify → session cookie; profile update; clientConfig() incl. default_lang and tutorial_videos
    documents.js    — CRUD + text import + nested /variants /access /activity routes
    variants.js     — variant CRUD + relations + /comments + /vote /votes
    comments.js     — PATCH/DELETE /api/comments/:id + moderation /hide /unhide
    activity.js     — GET /api/activity (user feed)
    users.js        — superadmin only: user list + is_protected toggle
    suggestions.js  — POST (any signed-in user, hourly cap) + GET (superadmin): improvement suggestions, site-level, not logged to activity_log
    studio.js       — UC-36 voice studio under /studio/<token>/: serves src/studio/ and stores takes only while the STUDIO token file exists; otherwise falls through like any unknown URL (no document access involved, no activity log)
src/studio/         — the voice studio page (index.html, studio.js with its own NO/EN labels, studio.css, recorder-worklet.js, beats.json rendered by scripts/studio-beats.js) — not under public/, so never served without the token; its labels and server errors are outside the i18n contract
public/
    app.js          — hash router (#/documents, #/variants/:id, …); all-role views; esc() for XSS; renderMarkdownLine() (markers kept, `<br>` breaks, offsets exact), Export menu + csvText()/downloadFile()
    auth.js         — viewLogin, showProfileModal, viewProfile, openSuggestModal (depends on app.js globals)
    review.js       — creator/supervisor/editor/admin views and modals: review, conflicts, final voting, resolved text, moderation, user admin, feedback page, manage-access, new document, document settings, status change
    selection.js    — floating Propose / Variant toolbar on a text selection (wired from viewDocument), fork modal, variant chooser, selected-line marks while a sheet is open, visualViewport tracking for the phone bottom sheet (budget 600 lines)
    style.css       — one token block first, every colour token a light-dark() pair (--color-*, --tint-*-bg/fg/border/soft, --radius-*, --font-*), then components that use only those names (a frontend contract test rejects hex colours and white/black rgba below the block and a document status without a .status-* rule); mobile-first
    theme.js        — loaded from <head> (CSP: no inline scripts): sets data-theme and lang on <html> from localStorage vt_theme / vt_lang before first paint; the toggles live in app.js (applyTheme/wireThemeToggle, applyLang/wireLangToggle)
    maintenance.html — self-contained bilingual notice for the lockdown ({{note}} placeholder, inline style only: CSP-safe, no scripts)
    i18n.js         — the Norwegian dictionary (I18N.no, keys = English source strings; I18N.en for context keys such as 'Delete (operation)'; patterns for server messages with numbers or names; dynamicKeys for words looked up from data); t(key, vars) itself is declared in app.js; a frontend contract test keeps every t() key, data-i18n key, server error text and entry in sync — specs/localization-plan.md
```

---

## Coding patterns to follow

### Backend

```javascript
// DB calls are synchronous — no async/await needed in route handlers for DB ops
const doc = getOne('SELECT * FROM documents WHERE id = ?', [req.params.id]);

// Always wrap multi-step mutations in a transaction
const newId = transaction(() => {
    const r = run('INSERT INTO documents ...', [...]);
    run('INSERT INTO user_document_access ...', [...]);
    logActivity(userId, r.lastInsertRowid, null, 'document_created', {});
    return r.lastInsertRowid;
});

// Log every significant mutation
logActivity(userId, documentId, variantId, 'variant_proposed', { title });

// Every stored text goes through the caps in src/lib/limits.js; cooldowns through src/lib/cooldown.js
const bad = checkText(title, 'title'); if (bad) return res.status(400).json({ error: bad });
const wait = proposalCooldown(req.user.id); if (wait) return res.status(429).json(wait);

// Throw structured errors for the error handler to catch
const err = new Error('Not found'); err.status = 404; throw err;
// — or just — 
return res.status(404).json({ error: 'Not found' });
```

### Frontend

```javascript
// Escape ALL user-supplied data before inserting into HTML
container.innerHTML = `<p>${esc(user.display_name)}</p>`;

// Use el() for dynamic DOM when escaping is complex
const p = el('p', { class: 'text-muted' }, user.display_name); // textContent, safe

// Central API helper — always use it, never fetch() directly
const data = await api('GET', '/documents/1');
const data = await api('POST', '/documents', { title, text });

// Navigate via hash; never manipulate history directly
location.hash = '#/documents/5';

// Every user-visible string goes through t(): the key is the English text, and the same change adds the Norwegian
// entry to public/i18n.js (the contract test fails otherwise). Pass escaped values as placeholders where the result is HTML.
// Same English word, two meanings → a context key with an I18N.en entry ('Delete (operation)'). A new server error text
// needs its Norwegian entry too; one with a number or a name needs a pattern (re + text + sample) in I18N.patterns.no.
const label = t('Submit proposal'); const meta = t('line {n}', { n: esc(v.line_start) });

// Show a control only when the server would allow the action — mirror the route's minLevel
${hasLevel(doc, 'supervisor') ? '<button id="doc-status-btn">Change status</button>' : ''}

// Accessibility: every control gets an id and a <label for=> (or aria-label through t() when there is no visible label);
// icon-only buttons get aria-label; toggles expose aria-pressed; error texts are <p class="error-msg" role="alert">;
// no inline style= on new fields (use a class in style.css); the toast container is the live region, do not add another.

// openModal() gives each modal a fresh #modal-content node — attach listeners after opening,
// never to the overlay or document. It also moves focus in, closes on Escape (asking first when text was typed) and returns focus on
// closeModal(); do not add per-modal key handlers. Re-render the current view with runRoute(), not by calling it.
```

---

## Access control hierarchy

```
viewer < commenter < proposer < voter < supervisor < editor < admin
```

Site roles (`users.role`): `user` (default, takes part in documents it is invited to), `creator` (may also create documents and copy data — `requireRole('creator', 'superadmin')` on those two routes), `superadmin`. Granted via `PATCH /api/users/:id/role` or `scripts/grant-role.js`; tests grant `creator` to the owner account with a direct `UPDATE users` after login.

Owner of a document always has `admin`. A signed-in user with no record falls back to `default_access`, else to `viewer` when `allow_anonymous_view` is on (UC-35) — only `resolveAccessLevel()` decides this, and it sets `req.visitorView` so `GET /documents/:id`, `/activity` and `/resolved-text` treat that reader as a visitor. Responses that carry author names to a reader without a session go through `maskAuthors(rows, req)` (proposal list, proposal, relations, comments) — a new route that returns `display_name`s must do the same. Check `requireDocumentAccess('proposer')` etc. as route middleware. `supervisor` manages the voting process (review, conflicts, tallies, voting-cycle status transitions, new invites up to own level) and moderation (hide/unhide variants and comments — UC-18) but cannot edit the document, see drafts, or modify existing access records — see ARCHITECTURE.md § Access Control.

Per-address sign-in limits, the mail budget and the invite limit are sized for a meeting room that shares one address (`OTP_CODES_PER_IP`, `OTP_WRONG_CODES_PER_IP`, `RATE_LIMIT_MAX`, `MAIL_BUDGET_PER_HOUR`, `INVITE_EMAILS_PER_HOUR` — Phase W in `plan-update.md`); the per-email limits protect the individual account. Tests pin `OTP_WRONG_CODES_PER_IP=20` so AA22 stays meaningful.

Variant sub-routes (`/vote`, `/comments`, `/relations`) cannot use the middleware directly because the document ID is derived from the variant, not the URL. They load the document with `getDoc(variant.document_id)` — never an inline `SELECT … FROM documents`, which is how the draft rule was once skipped — and use `checkDocAccess(doc, req, minLevel)` in `variants.js` instead — pass `'commenter'` for POST /comments, `'voter'` for POST /vote, omit `minLevel` for reads. It is a thin wrapper over `resolveAccessLevel`/`meetsLevel` from `middleware/access.js` — never write a new inline access check; delegate to those. Site `superadmin` resolves to document admin everywhere; drafts require an explicit editor+ record (`default_access` never applies); a signed-in user without a record gets `default_access`, else `viewer` when `allow_anonymous_view` is on (UC-35).

---

## Activity logging

Call `logActivity` for **every** mutation, inside the same `transaction()` as the mutation, and only when something actually changed. Valid actions are defined by the `CHECK` constraint on `activity_log.action` — see `schema.sql`. If you add a new action type, the schema constraint must be updated (discuss first, then follow `/vt-new-action`).

Activity metadata is returned by the feeds. `redactActivity()` in `middleware/access.js` strips `previous_text`, `email` and `vote_value` for readers below supervisor, and `MANAGEMENT_ACTIONS_SQL` keeps access-management rows out of their feeds — add a key or an action there if new metadata should not be readable by every participant.

---

## Resolving a document

Any transition to `resolved` goes through `resolveBlocker()` in `documents.js`: it refuses (422, nothing written) when two passing proposals overlap or a voteable proposal has no tally. Outcomes come from the pure `decideOutcomes()` in `src/lib/text.js`, which the final-voting preview also uses. Do not decide pass/fail anywhere else.

---

## Testing

`npm test` runs five files under `node:test` (no extra deps): `tests/api.test.js` (integration, groups A–AM — see `specs/test-plan.md`), `tests/unit.test.js` (pure helpers in `src/lib/text.js` and `src/lib/wav.js`, the committed `src/studio/beats.json`, plus the EN/NO tutorial-cue contract and the `tutorial/lib` parser, WAV and SRT helpers), `tests/frontend.test.js` (cross-file contracts in `public/`) `tests/migrate.test.js` (upgrades databases built from the historical schemas in `tests/fixtures/` — never edit those) and `tests/deploy.test.js` (every `sudo` in `scripts/deploy.sh` must be allowed by the hardened sudoers; `backup-pull.sh`, `lockdown.sh` and `studio.sh` parse and only ever `sudo -n -u votetext`; the cloud-init templates' embedded scripts must parse). Browser tests are in `tests/e2e/` (`npm run test:e2e`). Key conventions:

- **Never mock the database** — tests run against a real (ephemeral) SQLite file.
- OTPs are retrieved directly from the test DB (`db.prepare(...).get()`), so SMTP is not required.
- Tests are sequential and share state intentionally (session cookies, docId, variantId etc.) — this mirrors real user workflows.
- Set env vars at the top of the test file **before** requiring any project module, so `dotenv` does not override them.
- The test DB is deleted after every run; never rely on data from a previous run.

---

## Email

Uses the **Resend SDK** (`resend` npm package, CJS-compatible). Set `RESEND_API_KEY`, `MAIL_FROM_ADDRESS`, and `MAIL_FROM_NAME` in `.env`. Domain `kjell.solutions` is verified in Resend (eu-west-1).

All mail goes through `sendMail({ to, subject, text, html })` in `src/lib/mail.js` — never call the SDK from a route. The client is created on first send, so the app loads without a key; `sendMail` throws when the key is missing or Resend returns an error. Escape user-supplied values in HTML bodies with `escapeHtml()` from `src/lib/text.js`.

The login code mail is built by `otpMail(code, minutes, lang)` in `routes/auth.js` and follows the `lang` the client sends on `request-otp` (Norwegian for `no`, English otherwise).

In `NODE_ENV !== 'production'`, email failures are non-fatal — the OTP is saved to the DB and logged to the console. Dev/test flows work without an API key. In production the server refuses to start without `RESEND_API_KEY`.

## Soft delete

Documents use soft delete: `DELETE /documents/:id` sets `deleted_at` instead of removing the row. All document lookups must include `AND deleted_at IS NULL`. 

---

## What to avoid

- Do not use `db.run()` with string concatenation — only prepared statements.
- Do not add route-level `try/catch` that swallows errors without calling `next(err)`.
- Do not add `console.log` for normal operation paths — use it for warnings/errors only.
- Do not add features not asked for (no extra columns, no new settings fields, no extra UI widgets).
- Do not add TypeScript types, JSDoc blocks, or inline comments explaining what code does.
