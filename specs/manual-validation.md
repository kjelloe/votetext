# Manual Validation — pending sign-off

Compact per-UC checklist for features that shipped recently and are not covered by
automated e2e tests. A UC is closed in `use-cases.md` only when its section here is
fully checked. Run against `npm run dev`; `npm run seed-demo` gives the four tutorial personas (owner,
proposer, voter, commenter) with documents in every status, `npm run seed` the smaller alice/bob/carol set.
Rows marked `[x] (covered by …spec.js)` are now automated and need no hand check; they stay as a map of what
the suite proves. Omission pass 2026-11-18.

---

## 0. Post-fix browser boot (regression for the viewLogin bug)

The app was unbootable in real browsers between the app.js split and 2026-07-09
(routes array referenced `viewLogin`/`viewProfile` before auth.js loaded).

- [x] Hard-refresh (Ctrl+Shift+R) → login page renders, no console errors *(covered by `crossfile.spec.js` and the Chromium `mobile` project — every run boots the app in two real browsers`)*
- [x] Log in → document list renders; Profile page opens from the header menu *(covered by `crossfile.spec.js`)*
- [x] Quick click-through: document view → proposal detail → back *(covered by `navigation.spec.js`)*

---

## UC-15 — Resolved text

- [ ] `final_voting` doc → Review → **Voting walkthrough** → **Resolved text** (also on the document page for supervisors) → preview shows approved variants applied, line numbers correct
- [x] **Mark as Resolved** → confirm → status becomes `resolved`; PASSED or FAILED banner with timestamp *(covered by `resolved.spec.js`)*
- [x] **Export Markdown** downloads a correct `.md`; **Print HTML** opens a clean printable tab *(covered by `resolved.spec.js`)*
- [ ] **Fork as new document** → new draft; contains resolved text if PASSED, original text if FAILED
- [x] Resolved/archived doc → "Resolved text" button visible in document toolbar (owner) *(covered by `resolved.spec.js`)*

## UC-16 — Fork a variant

- [x] Open doc, as proposer: proposal detail shows **Fork** button → modal pre-filled with "Your variant of {title}" + original proposed text *(covered by `fork.spec.js`)*
- [x] Submit fork → navigates to the new proposal; original shows a "based on" relation *(covered by `fork.spec.js`)*
- [ ] Voting doc, as editor/admin: fork works
- [ ] Voting doc, as plain proposer: fork submit is rejected with a 403 error toast
- [ ] Withdrawn/rejected proposal: no Fork button

## UC-17 — Majority thresholds

- [ ] Doc settings modal: **Majority threshold** dropdown → set ⅔ → save → reopen shows ⅔ persisted
- [ ] Final voting walkthrough: per-proposal Threshold dropdown defaults to "Doc default (…)"; changing it updates the majority label immediately and persists on reload
- [ ] Majority label uses the right denominator: simple = yes/(yes+no); absolute/⅔/¾ = yes/(yes+no+abstain) — try 4 yes / 2 no / 2 abstain with ⅔ → "50% yes — needs ⅔ majority" in red
- [ ] Review list: compact threshold selector on cards works
- [ ] Export CSV has a Threshold column; Print HTML shows "Threshold: X" per proposal
- [ ] Resolve a doc where a ⅔ proposal has yes ≤ ⅔ of total → proposal ends `rejected`

## UC-19 — Supervisor role

Invite a test user as `supervisor` on a doc you own, log in as them in a second browser.

- [ ] Supervisor sees **Manage access** button; modal shows the access list read-only (no Remove buttons, no Default access selector) with an invite form capped at supervisor
- [ ] Supervisor invites a new user at `supervisor` → appears in list; re-inviting an existing user → error toast (admin required)
- [x] Supervisor moves doc open → voting; runs Review (status buttons work), Resolve conflicts, transitions to final voting *(covered by `supervisor.spec.js`)*
- [ ] Supervisor records tallies, changes a per-proposal threshold, fills overall doc vote, views resolved text, clicks Mark as Resolved → doc resolves
- [ ] Supervisor can NOT: edit document settings (settings modal hidden/403), see a draft doc, archive a resolved doc
- [x] Voter-level user still gets 403 on all of the above *(covered by `supervisor.spec.js`)*

---

## UC-18 — Moderation

Use the supervisor from UC-19 (or any editor/admin) plus a voter in a second browser.

- [x] Supervisor opens a proposal → **Hide** button → confirm → red "Hidden by moderator" banner appears *(covered by `moderation.spec.js`)*
- [x] Voter's sidebar no longer lists the proposal; opening its direct URL shows an error (404) *(covered by `moderation.spec.js`)*
- [x] Document sidebar shows a **Moderation** link for the supervisor (voter has none) → page lists the hidden proposal → **Unhide** restores it for the voter *(covered by `moderation.spec.js`)*
- [x] Supervisor clicks **Hide** on the voter's comment → voter sees "*Comment hidden by moderator*" placeholder (no text/author); supervisor still sees the text inline + Unhide *(covered by `moderation.spec.js`)*
- [ ] Voter deletes their own comment → gone for everyone; it does NOT appear on the Moderation page and cannot be unhidden
- [ ] Set your own `users.role = 'superadmin'` in the DB, re-login → **Users** link in the header menu → Protect a user → they vanish from the access-invite search; Unprotect brings them back

---

## UC-20 — Comment editing

Post a comment as one user; use a second browser for the reply-grace checks.

- [x] Own comment shows an **Edit** button within the window → click → inline form pre-filled with the current text; Save updates it in place *(covered by `comment.spec.js`)*
- [x] After saving, a "· edited <time>" marker appears next to the timestamp; reload keeps the marker and the new text *(covered by `comment.spec.js`)*
- [ ] Another user's comment shows no Edit button; your own comment past the 30-min window (`COMMENT_EDIT_WINDOW_MINUTES`) no longer offers Edit
- [ ] Edit a parent comment → its direct replies show a "parent comment was edited" hint and regain an **Edit** button even if their own window had passed
- [ ] A comment hidden by a moderator cannot be edited (no Edit button; direct PATCH returns 422)
- [ ] Activity feed / log records the edit (`comment_updated`); the previous text is not shown in the UI payload

---

## Review fixes, phase 1 (2026-10-02)

Two browsers: the document owner and an invited voter.

- [ ] Draft doc with a proposal: a user invited as viewer gets an error opening the proposal link, and their Activity page shows nothing about the draft
- [x] Draft doc: **Edit text** opens the text (paged markdown for an auto-paged document), a saved change re-numbers the lines; the button is gone once the doc is open, and a draft that already has a proposal answers "copy the document instead" *(covered by `lifecycle.spec.js`, AH1–AH5)*
- [x] A PDF import whose first pages are pictures opens on the first page with text; unticking *Open on the first page with text* in Settings makes it open on page 1 *(covered by `lifecycle.spec.js`, AH6)*
- [x] A document with `# Heading`, `**bold**` and `*italic*` lines shows the heading larger and bold, the bold and italic words formatted, the markers dimmed but present; a paged import with a line ending in `\` shows that line broken in two under one number; proposing on a selection inside an italic word reports the same character range as without formatting *(covered by `markdown.spec.js`)*
- [x] **Export → All proposals** opens in Norwegian Excel with one proposal per row in the committee's columns; **My proposals** lists only mine; **Text as markdown** is only offered to the owner *(covered by `export.spec.js`)*
- [x] A member who was never invited signs in and sees every open document whose default access is set, with Propose available at the proposer level *(covered by `access.spec.js`, AH7)*
- [x] The floating **Suggest improvements?** button sits above the phone bottom bar on a document page and is absent for visitors; a sent suggestion shows on the superadmin's **Feedback** page and in the markdown download *(covered by `feedback.spec.js`, AI1–AI3; the phone placement is a look to confirm by eye)*
- [x] Open doc: your own pending proposal shows **Edit** and **Withdraw**; move the doc to voting → both buttons are gone *(covered by `proposal.spec.js`)*
- [ ] Final voting: save a passing tally → **Resolved text** preview shows that change applied; a failing tally is not applied
- [x] Leave one proposal without a tally → **Mark as Resolved** shows an error naming it and the doc stays in final voting; record the tally → resolve works *(covered by `resolved.spec.js`)*
- [ ] Two overlapping proposals with passing tallies → **Mark as Resolved** names both; mark one NOT VOTING in the review view → resolve works and only the other is applied
- [ ] Login: five wrong codes → "Too many incorrect codes", the emailed code no longer works, a newly requested code does
- [ ] Activity page as a voter: an edited comment shows "comment updated" with no old text anywhere in the page or the network response
- [ ] Create a document with more than 6000 short lines → clear error about the page limit, no blank failure
- [ ] Propose an **Insert** over a selected word, approve it in final voting, resolve → the resolved text has the new text *and* the selected word
- [ ] Voting doc whose proposals do not overlap: Review → Resolve conflicts shows "No conflicts" and a green **Ready for final voting** button that works
- [x] Open Change status on one document, close it, go to another document and change its status → only the second document changes *(covered by `regression.spec.js`)*
- [x] Post a comment, then click **Reply** on it without reloading → the reply form opens (and closes on a second click) *(covered by `regression.spec.js`)*
- [ ] On a line that already has a proposal, drag-select a phrase → you stay on the document and can click Propose
- [ ] Make a proposal a child in conflict resolution, then mark its parent NOT VOTING → the child is back under Unassigned
- [ ] Activity page shows an icon and a readable line for: access changed, access removed, share changed, document deleted

## Phase 3 (2026-10-03) — UI gaps and review findings

- [x] Supervisor who is not the owner: document page shows **Change status** (voting-cycle options only) but no **Settings**; can start voting, order conflicts with the **+ root / ↑ ↓ / child of…** controls without dragging, record tallies, and **Mark as Resolved** *(covered by `supervisor.spec.js`)*
- [ ] Viewer-level user: no Propose button, vote buttons greyed with "Voter access is required", no comment form, review page refuses
- [ ] Final voting: red banner lists missing tallies and overlapping winners and disappears when fixed; order badges read 1, 2, 3; progress reaches "N of N" when a child is skipped because its parent passed
- [ ] Resolved document with no overall vote shows **RESOLVED** (not PASSED) in the banner, the Markdown export and the print view
- [ ] Manage access as admin: change a level from the dropdown, Block/Unblock, Remove; as supervisor the list is read-only
- [x] Settings modal (owner): **Delete document** → OK → back on the list without it *(covered by `document.spec.js`)*
- [x] Fork a proposal → new proposal shows "based on #N"; the original shows "forked as #M" *(covered by `fork.spec.js`)*
- [ ] Hover a highlighted line → tooltip with proposal numbers; Tab to a proposal card and press Enter → it opens
- [ ] Phone (≤480px): Documents and Activity links visible under the logo; long-press to select text, then Propose works; review page stacks text above proposals
- [ ] Let the session expire (or delete the cookie) → next action returns you to the login page instead of an empty document list
- [ ] Log in in the same tab → the unread badge and voting toasts work without a reload
- [ ] An insert proposal: the final-voting card says "Inserted at character N — nothing removed"

## Security hardening (2026-10-21) — site roles and limits

- [x] Sign in with a brand-new address → documents list shows the notice and no **New document** button; `#/admin/users` is not in the menu *(covered by `roles.spec.js`)*
- [x] As superadmin, **Users** → set that account to **creator** → after a reload it sees **New document** and can create; set it back to **user** → button gone *(covered by `roles.spec.js` since 2026-10-22)*
- [x] As superadmin, the dropdown is absent on your own row *(covered by `roles.spec.js`)*
- [ ] On the server, `node scripts/grant-role.js <email> creator` prints the change and the Users page reflects it
- [ ] Manage access as a non-owner supervisor: the invite search still returns results (it passes the document id)
- [ ] Paste a 60 000-character proposal text → "new_text is too long (max 50000 characters)" and nothing saved
- [ ] Request a sign-in code twice → only the second code works
- [x] Anonymous visit to a document with *Anyone can view*: proposal page shows tallies, no voter names *(covered by `share.spec.js`)*

## Automatic page detection (2026-10-23, UC-23)

- [ ] As superadmin, drop the real `1st-utkast-til-Oslo-Hoyres-program.md` (after the `pdf2md.py` heading fix): notice shows 23 pages and the skipped contents lines, *Auto* preselected; after creation page 3 starts at line 1 and page 4 at line 22, matching the PDF; pages 1–2 show the empty-page note
- [x] Hover a proposal card → the ↗ p.N link names the printed page *(covered by `paged.spec.js`)*; the proposal page's back link lands on that page
- [x] **Copy** on the auto document → the modal shows paged markdown with *Auto* preselected → the copy has the same page count and line numbers; copied proposals sit on the same lines *(covered by `paged.spec.js`)*
- [x] As a creator, the same file also offers *Auto* *(covered by `paged.spec.js`)*

## Selection toolbar on a real phone (2026-10-29, UC-24)

Playwright covers the toolbar with programmatic selections (Firefox mouse, Chromium touch); only a real phone shows the OS callout and handle dragging.

- [ ] iPhone (Safari): long-press a word in a document you may propose on, drag the handles → after lifting the finger the Propose bar appears *below* the selection, under Safari's own callout, and stays inside the screen
- [ ] Android (Chrome): same, with Chrome's callout above and the bar below
- [ ] Tap **Propose** → the modal shows *Selected range: chars N–M* for the words that were selected (the selection may clear visually when the modal opens; the range must still be right)
- [ ] Select across a highlighted passage → **Variant of #N** appears; tap → *Fork proposal* with the parent's text prefilled
- [ ] Scroll with a selection active → the bar follows it; scroll it off-screen and back → still attached
- [ ] Tap elsewhere to clear the selection → the bar disappears; the sidebar **Propose** button below the text still works
- [ ] Desktop mouse: the bar appears *above* the selection; selecting the first line near the top of the viewport flips it below
- [ ] Keyboard (desktop): Shift+arrow selection shows the bar after a short pause

## Sheets, bottom bar and browsing on a real phone (2026-10-30, UC-24/UC-25)

- [ ] iPhone (Safari) and Android (Chrome): tap **Propose** on the bar → the form rises as a bottom sheet; tap the *New text* field → the sheet sits above the keyboard and **Submit proposal** is reachable without closing the keyboard; the selected lines stay marked blue behind the sheet
- [ ] Submit → the sheet closes, the lines turn blue, the toast *Proposal #N added · Open* sits above the bottom bar and does not cover it; the page did not scroll
- [ ] Select across a highlighted passage → **Variant of #N** → the sheet shows the parent proposal's text above the form
- [ ] Scroll to the middle of the programme → the bottom bar is still there; **N proposals** opens the list sheet; change the order to *Most voted* → the list reorders; tap a card → proposal page; **← Back to document** returns to its page and line
- [ ] On the proposal page, set *Not yet voted by me* on the document first, vote on a proposal, then **Next ›** skips it
- [ ] Scroll to the very end of a document → the footer text is readable above the bottom bar (safe-area padding on a phone with a home indicator)
- [ ] Turn the phone to landscape on a notched iPhone → the bottom bar's buttons and the sheet's form sit clear of the notch on both sides (`viewport-fit=cover` + `env(safe-area-inset-left/right)`)
- [ ] Screen reader (VoiceOver/TalkBack): opening **Propose** announces "Propose variant, dialog"; the keyboard does not open until a field is tapped; Escape on a hardware keyboard closes the sheet
- [ ] Desktop: the filter and order chosen on one document are still selected on another document and after a reload
- [ ] Phone: start a proposal in the sheet, type a few words, tap the dimmed document above the sheet → *Discard what you typed?*; Cancel keeps the sheet and the text, OK closes it

## Deploy (`scripts/deploy.sh`)

- [ ] `./scripts/deploy.sh --dry-run` prints the commit, the server's current version (or "unknown") and changes nothing
- [ ] `./scripts/deploy.sh` → tests run, confirmation prompt, service back within seconds, `https://<domain>/healthz` returns `{"ok":true}`
- [ ] `~/backups/votetext-predeploy-*.db` (simple layout) or `/opt/votetext/backups/votetext-predeploy-*.db` (service user) exists on the server after the deploy
- [ ] Data created before the deploy is still there afterwards
- [ ] After `~/first-deploy.sh`: `./scripts/deploy.sh --check` shows `nginx client_max_body_size set` (add `client_max_body_size 2m;` to the HTTPS server block and reload nginx if not); a 1.5 MB document imports without a 413
- [ ] With `SIGNUP_MODE=invited`: an unknown address gets "Code sent" but no email; an invited address and an allowlisted address get a code
- [ ] `--check` on the simple layout (2026-11-18) warns `data dir mode 755`; after `chmod 750 /opt/votetext/data` on the server the warning is gone and the app still works
- [ ] After `sudo reboot` in a quiet minute: the `reboot required` warning is gone and the service came back by itself
- [ ] The tutorial videos listed on the login page after a deploy are the ones in `public/video/` on the laptop (the upload is from the working tree)

## Server hardening in place (2026-10-22 guide, private ops notes)

- [ ] Admin account logs in with its own key (`IdentitiesOnly=yes`) and `sudo -n true` succeeds before anything else changes
- [ ] After the restart under the hardened unit: `systemctl status votetext` active, `/healthz` OK, `ps` shows `node src/server.js` running as `votetext`, sign-in works in the browser
- [ ] Deploy user: `sudo -n -l` lists only the service commands and `(votetext) ALL`; `sudo -n apt-get update` is refused
- [ ] `./scripts/deploy.sh` on the same commit: "Dependencies unchanged", backup written under `/opt/votetext/backups/`, healthy
- [ ] `./scripts/deploy.sh --check`: service user, limited sudo and the three unit options OK; no "unmanaged files" warning for `.ssh`; no data-dir warning
- [ ] Deploy user (2026-11-18 rules): `sudo -n journalctl -u votetext --no-pager -n 5` works, `sudo -n journalctl -u votetext -n 5` is refused, `sudo -n certbot --version` is refused, `sudo -n systemctl restart votetext` still works under `noexec`
- [ ] `systemctl show votetext -p ReadWritePaths -p InaccessiblePaths` prints `/opt/votetext/data` and `/opt/votetext/.ssh`; the nightly backup still appears in `/opt/votetext/backups/` the next morning
- [ ] Offsite: the Storage Box lists `votetext-<date>.db` the morning after the cron was installed; a copy pulled to the laptop opens in `sqlite3` with sane row counts

---

## Design pass (2026-11-16, phase 4)

- [ ] Phone (≤ 480 px): the header shows the logo and account controls on one row and **Documents · Activity** as tabs below; the current tab is underlined in blue
- [ ] Phone: open a document you own → the title and badge take the first row and **Settings · Copy · Change status** wrap below them; nothing is cut off at the right edge
- [ ] Phone: **Manage access** → each row wraps (email, level select, then Block · Remove); **Final voting** and **Resolved text** headers stack title, toolbar and notice
- [ ] Desktop and phone: the document list shows a **FINAL VOTING** badge (amber, no underscore) for a document in final voting
- [ ] Desktop: change the proposal filter with the keyboard (Tab to it, arrow keys) → the list re-renders and the select keeps focus (K.3)
- [ ] Desktop: the review, conflict and final-voting screens use the same card corners, badges and tints as the document page; the final-voting conflict group is a soft amber card, the overall document vote a white card

## Dark mode (2026-11-17, Phase D)

- [ ] Phone with the system set to dark: open the app signed out → it is dark at once, no light flash; the browser chrome matches; the header shows a sun icon at the right
- [ ] Tap the icon → light; close and reopen the browser → still light; switch the phone's system setting → nothing changes (your choice wins); tap the icon again → dark
- [ ] Dark, signed in: the bottom bar, the Propose sheet above the keyboard, the selected lines, the toast and the proposal list sheet are all readable; the status badges and vote colours keep their meaning
- [ ] Desktop dark: review, conflicts, final voting (conflict group, greyed child, saved indicator), resolved text banner, Manage access dropdown, user search results
- [ ] Print (Ctrl+P) from dark → the preview is light and the toggle is not printed
- [ ] Screen reader: the button announces "Switch to dark mode, toggle button, not pressed" and flips after activation

## Tutorial videos in the app (2026-11-17)

- [ ] After `npm run tutorial:publish` and a deploy: the login page shows "New here? Tutorial (English) ↗" and the footer the same link; the video plays in the browser and seeking works (Range requests); no link appears on a server without `public/video/*.mp4`
- [ ] With the Oslo video published too: both links appear, labelled Tutorial (English) and Tutorial · Oslo (English)
- [ ] **Norwegian interface in the videos (2026-12-19):** the short guide and "Tutorial · Oslo (norsk)" show Norwegian buttons and labels throughout (Foreslå, Send inn forslag, Gjennomgang, Endelig avstemning); the English videos are unchanged
- [ ] **Norwegian login email on production (Resend):** with the login card in Norwegian, request a code → the mail arrives with the subject «Innloggingskoden din til VoteText» and a Norwegian body; in English the old subject
- [ ] After the Norwegian takes: `npm run tutorial -- all --scenario oslo --lang no --burn` (from 2026-12-18 this records the Norwegian interface, `--ui` defaults to `--lang`), publish, deploy — a third link "Tutorial · Oslo (norsk)" appears, plays with Norwegian voice and Norwegian burnt-in subtitles, and the chapter markers show the Norwegian chapter titles

## Short guide, proposal context, Norwegian interface and visitors (2026-12-16 – 2026-12-19)

- [ ] **Short guide (UC-26):** after `npm run tutorial -- howto --scenario oslo --lang no --burn` (re-rendered 2026-12-18 over the Norwegian interface), publish and deploy — the login card and the footer list "Slik foreslår du en endring · Oslo (norsk)" *first*, before the long tutorials; it plays with the owner's voice and Norwegian subtitles (about 1 min 40 s)
- [ ] **TUTORIAL_HIDE:** with `TUTORIAL_HIDE=votetext-tutorial-en.subtitled.mp4` in the production `.env` and a restart, the generic English tutorial is gone from both places while the file is still served at its URL; removing the line and restarting brings it back
- [ ] **Show N lines around (UC-7):** open a proposal that deletes a single word → "In context" shows one line → **Show 3 lines around** shows three dimmed lines before and after → **Proposed** keeps them → **Only the changed lines** goes back; on a proposal on the first line of page 2 of a paged document the lines of page 1 appear (fetched on demand); **Go to document ↗** opens the document on the right page with the line highlighted
- [ ] **Meeting readiness (Phase W):** on the live VM, if the hardened nginx layout is in use, replace `location /api/auth/` by the `location ~ ^/api/auth/(request-otp|verify-otp)$` block from `cloud-init-hardened-example.yaml` and reload nginx; confirm the production `.env` has no old `RATE_LIMIT_MAX=100`; open a document with many proposals and check the list loads in well under a second; two browsers: one schedules a voting countdown while the other has 30+ newer events — the toast still appears
- [ ] **Link to a line (UC-34):** click a line number → toast, the link is on the clipboard; paste it in another browser (signed in as a member) → the page opens on the right page, scrolled, the line amber; scroll and switch theme → still marked; start selecting text → mark gone; same link in a private window on a document with anonymous viewing → marked, Log in button in the header; on a private document → login card → after the code the same line opens
- [ ] **Norwegian interface (UC-33), member path:** click **NO** in the header → header links, document list, document page (buttons, Export menu, info, pagination), proposals sidebar (filter and order menus, empty state), selection toolbar, propose modal, toast, card meta (venter, linje 1, av …, akkurat nå), proposal page (Tilbake til dokumentet, Stemmer, For/Mot/Avstår, Vis 3 linjer rundt, comments, share, diff), activity feed phrases, profile modal; a server message (open `#/variants/999999` → «Fant ikke forslaget»; post twice quickly → the cooldown message in Norwegian with the seconds); reload keeps Norwegian; **EN** switches back
- [ ] **Norwegian interface, supervisor path:** as the owner in Norwegian: Settings, Manage access (levels as Leser … Møteleder), Change status, new document, Edit text, Review (sort buttons, thresholds «Simpelt flertall»), Conflicts, Final voting (tallies, audit trail dates in nb-NO), Resolved text and its print view («Generert:»), Moderation, Users, Feedback page; the login email arrives in Norwegian when the login card was Norwegian
- [ ] **Norwegian interface, phone:** the NO/EN button fits in the header; the bottom bar reads "N forslag · Foreslå"; the propose sheet is Norwegian
- [ ] **Visitors (UC-35):** private window on an open document with anonymous viewing → no **Export** in the header, **Propose a change** in the sidebar (bottom bar on a phone) → the login card reads "To propose changes, log in or create a profile …" → code with a new address → back on the same document, **Export** visible, no visitor button; in Norwegian the button reads «Foreslå en endring»; proposer names on the cards and the proposal page and comment authors read «s\*\*\*\*\*» with a login tooltip, the owner's name in Document info is written out, and the names appear after signing in; a document without `default_access` now opens for any signed-in user as a viewer (trimmed like a visitor: no activity tab data, no resolved text) instead of "Access denied"; press **Propose a change**, go back, press **Log in** in the header → plain subtitle
- [ ] **Lockdown:** `npm run lockdown -- on "Test"` → within a few seconds the live site shows the maintenance notice in both languages with «Test» under it, an open tab switches to it by itself within half a minute, `curl -I <url>/api/auth/me` answers 503, `/healthz` 200; `npm run lockdown -- status` reports locked with the message; `npm run lockdown -- off` → the site is back; `npm run backup:pull` → a fresh `votetext-manual-<stamp>.db` on the server and every backup in `~/votetext-backups` with «integrity ok»
- [ ] **Voice studio:** `npm run studio -- on` → open the printed URL in a private window: the Oslo chapters in Norwegian, the first beat text, **Spill inn** asks for the microphone once; a short take shows the waveform, a length line and, after **Lagre og gå videre**, «Lagret på serveren», a green beat and «1 av 51 innspilt»; reload keeps the mark and **Spill av** replays the stored take; the URL with the last character changed shows the ordinary app; `npm run studio -- status` lists one take; `npm run studio -- pull oslo no` brings `ch00-1.wav` into `tutorial/out/oslo/audio/no/`; `npm run studio -- off` → the URL shows the ordinary app (delete the test take from the server folder or re-record the beat later). A 413 on **Lagre** means nginx's `client_max_body_size` is below 40m for `/studio/` — add the `location /studio/` block from `ops/notes/server-admin.md` § 7 first
- [ ] **Norwegian by default (L.5, later):** with `DEFAULT_LANG=no` on the server a fresh browser (no `vt_lang`) opens in Norwegian and the login page shows `<html lang="no">`

## Accessibility pass (2026-12-24)

- [ ] **Keyboard:** Tab once on any page → the *Skip to content* link appears top left; Enter lands in the main area. Tab through a proposal page: the vote buttons, Share, Fork and the comment form are all reachable, the focus ring is visible.
- [ ] **Screen reader (VoiceOver on the phone or NVDA):** the vote card reads *Your vote, group*; a pressed vote reads *pressed*; after voting the toast is read out; a validation message under a form is read out; the modal close button reads *Close* (Norwegian: *Lukk*).
- [ ] **Phone:** every small button (Share, Fork, Export, Manage access, the NO/EN toggle, the nav links) is comfortably tappable; the *Suggest improvements?* button does not cover the proposal list header or the bottom bar; the Original / Proposed / In context row wraps instead of clipping.

## Security review (2026-11-18)

- [ ] Document in `voting`, signed in as a plain **proposer**: no Propose button, no bottom-bar Propose on the phone, drag-selecting text shows no toolbar; the same account on an `open` document still proposes
- [ ] The same document as **supervisor** (or owner): Propose is offered during voting and the proposal lands as pending
- [ ] Vote on a proposal as a voter, then open the document's Activity as another voter: the vote event is listed with the voter's name but without for/against; the owner's feed shows the choice
- [ ] Manage access → type `nobody` (no `@`) and Invite: the error toast says *Valid email required* and the list is unchanged
- [ ] After the deploy: `curl -sI https://votetext.kjell.solutions/ | grep -iE "permissions-policy|strict-transport"` shows `microphone=()` and `includeSubDomains`

## Lifecycle decisions (2026-11-18, UC-27 close a document, UC-28 reopen voting)

`lifecycle.spec.js` covers the tallies radio, the locked proposal page and the closed view for a voter on desktop. By hand:

- [ ] Voting document with a recorded tally, **Change status** → **open** with *Clear* (the default): the proposer can edit the proposal again; the final-voting walkthrough later shows the tally gone
- [ ] Same with *Keep*: as the **proposer** (not the owner) the proposal page shows *Locked: a recorded tally was kept…* and no **Edit**; **Withdraw** still works
- [ ] Voting document with no tallies: **open** goes through without the server asking (the radio is shown but ignored)
- [ ] Resolved document: a voter can still comment; the owner's **Change status** modal explains what **archived** does; after archiving, the voter on a **phone** lands on the resolved text with the closed notice and *← Documents*; the document is still listed with its badge and its activity still shows
- [ ] Owner on the archived document: proposals and comments still visible, but posting a comment answers *This document is closed*
- [ ] **archived → resolved**: the voter sees the proposals again; nothing changed in the resolved text
- [ ] Supervisor who is not the owner: neither **archived** nor the reopen is offered
- [ ] Hide a proposal, resolve, open the Moderation page: **Unhide** answers an error mentioning resolved and the proposal stays hidden
- [ ] Owner blocks and unblocks a participant: the owner's document Activity lists both events; a voter's Activity (document and global) shows neither

## Sign-off

| UC | Validated by | Date | Result |
|----|--------------|------|--------|
| Boot regression | | | |
| UC-15 | | | |
| UC-16 | | | |
| UC-17 | | | |
| UC-18 | | | |
| UC-19 | | | |
| UC-20 | | | |
| Review fixes, phase 1 | | | |
| Phase 3 UI | | | |
| UC-24 (phone) | | | |
| UC-25 (phone + desktop) | | | |
| Phase K dialogs (screen reader) | | | |
| K.4 discard guard (phone) | | | |
| Design pass (phone + desktop) | | | |
| Dark mode (phone + desktop + print) | | | |
| UC-34 link to a line (phone + desktop) | | | |
| UC-35 visitors (phone + desktop) | | | |
| Meeting readiness (Phase W) on the live VM | | | |
| Norwegian by default (L.5) | | | |
| Lockdown and backup pull (live) | | | |
| Voice studio on/record/pull/off (live) | | | |
| Security audit 2026-12-24 (nginx `/studio/` body size on the live VM, Q35 decisions) | | | |
| Accessibility pass (keyboard, screen reader, phone) | | | |
| Tutorial video links | | | |
| Security review 2026-11-18 | | | |
| Lifecycle decisions 2026-11-18 (UC-27, UC-28) | | | |
| Draft text editing, first page with text, markdown look, Export menu (UC-29–UC-31, 2026-12-15) | | | |
| Improvement suggestions (UC-32, 2026-12-15) — the deploy migrates the live database to add the `suggestions` table | | | |
| Short guide video + TUTORIAL_HIDE, Show N lines around, Norwegian interface L.1–L.3 (2026-12-16 – 2026-12-19) | | | |
| Security hardening 2026-10-21 (site roles) | | | |
| UC-23 (paged import) | | | |
| Deploy | | | |
| Server hardening (B.2) | | | |
