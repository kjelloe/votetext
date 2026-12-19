# Phase L — Norwegian and English UI (localization plan)

**Written 2026-12-16.** Triggered by the first member suggestion through the Feedback page: a Norwegian member asked for Norwegian labels in the proposing dialogs. The owner chose the whole app over the proposing flow alone. L.1–L.4 were built 2026-12-18/19 (status on each phase heading); L.5 is the owner's one-line production setting. The phases are in the order they were built, each leaving the suite green and the app deployable.

Sizing comes from a read-only sweep of `public/` and `src/` on 2026-12-16: about 330 user-visible client strings (app.js ≈130, review.js ≈140, auth.js ≈30, selection.js ≈15, index.html ≈14) and about 210 `error:` literals in `src/` (roughly 150 distinct) that reach the UI as `err.message`. One email template. Six date renderings. The CSV export header is already Norwegian (UC-31).

---

## Decisions (made 2026-12-18 by the owner: Q1–Q5 as recommended, Q6 the owner reviews the dictionary; Q5 noted for later, together with the group / pre-approved-list work; glossary approved, Møteleder kept)

| # | Question | Recommendation |
|---|---|---|
| Q1 | Default language | **Per deployment, by `DEFAULT_LANG` (`en`/`no`, default `en`) in `.env`,** sent as `config.default_lang`. Production for Oslo sets `no`; dev and the test servers stay English, so no existing test changes. A visitor's choice in `localStorage.vt_lang` wins over the default. Do not read `navigator.language`. |
| Q2 | Where the switch lives | **Header, next to the sun/moon toggle: a small `EN` / `NO` button** (the one not active is shown). Same pattern as the theme: `theme.js` sets `<html lang>` before first paint, `app.js` owns the toggle and re-renders through `runRoute()`. Also shown on the login page, since the first screen must be switchable before signing in. |
| Q3 | Variants of Norwegian | **Bokmål only.** Nynorsk is a dictionary away if ever wanted; the mechanism does not care. |
| Q4 | Server messages | **Translate on the client**, not on the server. The server keeps returning English; the client's `t()` looks the message up like any other string, so one mechanism covers everything and the routes stay untouched. A contract test keeps the dictionary complete (see Tests). |
| Q5 | Remember the language per account | **No column.** `localStorage`, like the theme. Revisit together with the group / pre-approved-list work, which is the next time the `users` table is opened. |
| Q6 | Who approves the Norwegian wording | **The owner**, against the glossary below. Drafts come from a Sonnet subagent per file; the owner corrects the glossary first, then skims the dictionary once. |

---

## Mechanism

**One new file, `public/i18n.js`**, loaded after `app.js` in `index.html` (the script-order contract test requires `theme.js` in `<head>` and `app.js` first in `<body>`; definitions are only called after boot, so the order is fine). It holds:

```javascript
const I18N = {
    no: {
        'Submit proposal': 'Send inn forslag',
        '{n} proposals': { one: '{n} forslag', other: '{n} forslag' },
        ...
    },
};
```

**Keys are the English source strings.** The lookup chain is `I18N.no[key]` → `I18N.en[key]` → the key itself, so the app can never show a blank and every `t('…')` call reads as English in the code. `I18N.en` holds only *context keys*: English words that need two translations get a key with a suffix and an English entry, e.g. `'Delete (operation)'` → en `Delete`, no `Stryk`, while plain `'Delete'` (the comment button) → `Slett`. Plurals are two keys (`'{n} proposal'` / `'{n} proposals'`, `'1h ago'` / `'{n}h ago'`) chosen at the call site, each in its own `t()` call so the contract test sees both. Values looked up from data rather than written literally — document and proposal statuses, operations, access levels, site roles, activity actions, outcome labels, the field names in server messages — are listed in `I18N.dynamicKeys` so the contract test knows they are in use.

**`function t(key, vars)` is declared in `app.js`** (one line delegating to `I18N[state.lang]`), because the cross-file contract tests only accept globals that `app.js` declares as functions. Interpolation is `{name}` → `vars.name` inserted as given: call sites pass escaped values where the result goes into HTML, the same rule as every template today, so there is no double escaping and no change of habit.

**Language state:** `state.lang` from `localStorage.vt_lang`, else `config.default_lang`, else `en`. `theme.js` also copies `vt_lang` onto `<html lang>` before first paint so the login card does not flash English. Switching calls `applyLang()` which stores, sets `<html lang>`, rewrites the static `index.html` strings (marked with `data-i18n`), and calls `runRoute()`.

**Dates and relative times:** `timeAgo()` uses `'just now'`, `'{n}m ago'`, `'1h ago'`/`'{n}h ago'`, `'1d ago'`/`'{n}d ago'`; `toLocaleString()` calls pass `state.lang === 'no' ? 'nb-NO' : 'en-GB'`. Status badges and activity actions translate the English word of the code (`t(status.replace('_', ' '))`, `t(action.replace(/_/g, ' '))`), so the CSS class keeps the code and only the text changes. Operation names (`replace`/`insert`/`delete`) stay English as option values; only their labels translate.

**Server messages (L.3):** the server keeps answering in English. `api()` passes `data.error` through `t()`. Static messages are plain entries (the `// server messages — L.3` section); messages that carry a number or a name are matched by `I18N.patterns.no`, an ordered list of `{ re, text, sample }` where `{1}`… are the regex captures, each translated in turn (so `title is required` becomes `tittel må fylles ut` and the cooldown's action phrase is translated too). The login email takes `lang` in the request body (`otpMail()` in `src/routes/auth.js`).

**Plurals and hand-built sentences:** the four `!== 1 ? 's' : ''` sites and the `[statusBadge, lineRange, author, timeAgo].join(' · ')` pieces become whole-sentence keys with placeholders, so Norwegian word order is free.

**Line budget:** `app.js` is at 1839 of 2000 lines. `t()` adds one line; moving `timeAgo`, `statusBadge` and the action-label table into `i18n.js` (allowed, the declarations test accepts any `public/*.js` file) frees about 20. The dictionary itself never touches the cap.

---

## Glossary (owner to correct before any dictionary is written)

| English | Norwegian | Note |
|---|---|---|
| Document / Draft / Open / Voting / Final voting / Resolved / Closed | Dokument / Utkast / Åpent / Avstemning / Endelig avstemning / Avgjort / Lukket | document statuses |
| Proposal | Forslag | the member-facing word for a variant |
| Variant (of #N) | Variant (av #N) | a proposal with the same lines, other wording |
| Propose | Foreslå | the button; the scripts call it *Forslagsknappen* |
| Replace / Insert / Delete | Erstatt / Sett inn / Stryk | matches the CSV *Type endring* values Endre / Legge til / Stryke |
| Title / Rationale / New text | Tittel / Begrunnelse / Ny tekst | |
| Vote · For / Against / Abstain | Stem · For / Mot / Avstår | |
| Pending / Conflict / Passed / Failed / Withdrawn / Hidden | Venter / Konflikt / Vedtatt / Falt / Trukket / Skjult | proposal statuses |
| Comment(s) | Kommentar(er) | |
| Review / Conflicts / Tallies / Resolved text | Gjennomgang / Konflikter / Opptelling / Endelig tekst | supervisor views |
| Viewer / Commenter / Proposer / Voter / Supervisor / Editor / Admin | Leser / Kommentator / Forslagsstiller / Stemmeberettiget / Møteleder / Redaktør / Administrator | access levels; *Møteleder* is a judgment call |
| Manage access / Settings / Change status / Export | Administrer tilgang / Innstillinger / Endre status / Eksporter | |
| Activity / Feedback / Suggest improvements? | Aktivitet / Tilbakemeldinger / Forslag til forbedringer? | |
| Back to document / Go to document / Show N lines around | Tilbake til dokumentet / Gå til dokumentet / Vis N linjer rundt | |
| Line / Page / lines A–B | Linje / Side / linjene A–B | |
| Sign in / Your code / Profile / Sign out | Logg inn / Koden din / Profil / Logg ut | |

---

## Phases

### L.1 — Mechanism and the proposing flow (half a day) — built 2026-12-18

`i18n.js`, `t()`, `state.lang`, `DEFAULT_LANG`, the header switch, `<html lang>`, `applyLang()`. Translate the member's path end to end: selection toolbar, propose modal, fork modal, the toast, the document-page Propose buttons and the proposal card labels (about 48 strings), plus `timeAgo` and the status badge. Ship this as soon as it is green: it answers the member, and it proves the mechanism before the bulk work.

### L.2 — The rest of the client (two days, one file per step) — built 2026-12-18 (review.js and auth.js/index.html by Sonnet subagents, app.js in the main session; ~340 new entries, dictionary at ~480 entries; Opus verification; the owner reviews the dictionary)

1. `app.js`: document list, document page, proposal page, votes, comments, activity feed, export menu, theme toggle labels.
2. `review.js`: review, conflicts, final voting, resolved text, moderation, user admin, document settings, manage access, new document, edit text, Feedback page, the printed resolved text.
3. `auth.js` + `index.html`: login, OTP, profile, suggestion form, footer, static labels via `data-i18n`.
4. `selection.js` leftovers (variant chooser titles).

Each step: a Sonnet subagent drafts the Norwegian entries for that file from the glossary; the main session wires the call sites; the owner skims the drafts. A Sonnet sweep at the end of L.2 looks for English left in templates (the contract test cannot catch raw literals).

### L.3 — Server messages and the email (half a day) — built 2026-12-19

Collect the `error:` literals from `src/` into the dictionary (a script in `tutorial/`-style under `scripts/` lists them; the contract test keeps the list honest). Messages with numbers ("Wait 42 seconds", "at most 5000 characters") get `{n}` patterns matched by a small regex table. The OTP mail takes `lang` in the request body and has two texts. The `/api/auth/config` payload gains `default_lang`.

### L.4 — Videos and documentation (half a day) — recorder `--ui en|no` (defaults to `--lang`) built 2026-12-18 and the short guide re-rendered over the Norwegian interface and published the same day; the full Oslo Norwegian video re-rendered 2026-12-19 (cached takes, no new recording)

`tutorial/record.js --ui no` sets `vt_lang` before the first page so the Norwegian narration runs over a Norwegian interface; the chapters click by element id, not by label, so they keep working. Re-render the Oslo Norwegian video and the short guide (takes are cached, no new recording), publish, deploy. Scripts: where the Norwegian narration names an English label, change it to the Norwegian one (one pass over `tutorial-video-script.oslo.no.md` and `.no.md`; cues unchanged, so no chapter edits). Docs pass: UC-33 "Choose the interface language", ARCHITECTURE (i18n.js, `t()`, contracts), README (feature, `DEFAULT_LANG`), CLAUDE.md (the `t()` rule: every new user-visible string goes through it; Norwegian entry added in the same change), `.env.example`, `vt-docs` skill, manual-validation rows, memory.

### L.5 — Norwegian by default on production (an hour, owner)

`DEFAULT_LANG=no` in the production `.env`, deploy, walk the manual-validation rows once in Norwegian as a member and once in English.

Total: about four days of session work spread over the steps, plus the owner's glossary pass and two skims.

---

## Tests

- **Contract (frontend.test.js):** every `t('…')` key in `public/`, every `data-i18n` key in `index.html` (entities decoded) and every static `error:` literal in `src/` has a Norwegian entry; every dynamic error literal starts like the `sample` of a pattern and every sample matches its own regex; no Norwegian entry is unused (`dynamicKeys` declares the data-driven ones); every `{placeholder}` in a translation also appears in its key; `app.js` declares `t`; `theme.js` applies `vt_lang`; `index.html` has `#lang-toggle` and loads `i18n.js` after `app.js`. `I18N.en` keys are not checked separately: each has a `no` entry and is used literally, so the ordinary checks cover them.
- **Unit:** `otpMail()` in both languages. `t()` itself runs only in the browser and is covered by the e2e specs.
- **e2e:** English stays the default on the test server (`DEFAULT_LANG` unset), so no pre-existing assertion changed. `norwegian.spec.js` sets `vt_lang=no` with `addInitScript`: the member path (header, sidebar, toolbar, propose modal, toast, card), the proposal page and the toggle back; the document list, comments and activity; a server message (`Fant ikke forslaget`), the operation/comment Delete context, persistence across a reload; the signed-out login card. `mobile.spec.js` covers the phone bar and the toggle. API tests cover `default_lang`.
- **Manual:** the supervisor path in Norwegian (`specs/manual-validation.md`), since the e2e specs cover the member path.

---

## Risks and how the plan meets them

- **Missed strings.** The contract tests catch unused and missing entries, not raw literals. The Sonnet sweep at the end of L.2 and the Norwegian e2e walk are the net; after that, every member report of an English label is a one-line dictionary fix.
- **Mixed language for a while.** Resolved: L.1 and L.2 shipped the same day.
- **Raw literals the contract test cannot see.** A string written straight into a template without `t()` is invisible to the test. Two Sonnet sweeps caught fourteen after L.1 and three after L.2; the next net is a member reporting an English label, which is a one-line fix. `toLocaleTimeString([])` in the final-voting audit uses the browser locale, not `state.lang`, a cosmetic inconsistency.
- **`app.js` cap.** Monitored by the existing test; the planned moves to `i18n.js` give headroom.
- **Translation quality.** The glossary is corrected by the owner before drafting; the drafts are skimmed; the terms match the CSV form the committee already uses.
- **Videos out of step.** Re-rendering is cheap (cached takes); the chapters do not depend on labels.
