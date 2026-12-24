# VoteText — User Stories

These stories describe the main user flows as experienced from the browser. They are written to serve two purposes simultaneously:

1. **Playwright test spec** — each numbered step maps directly to a UI interaction or assertion.
2. **Tutorial script** — read these in sequence as the narration for a walkthrough video.

The stories assume a document has already been created and is in **Open** status, with at least one invited participant. Supervisor actions use the `supervisor` access role (UC-19) — editor/admin also qualify.

> Phase 3 (2026-10-03) closed the gaps noted here earlier: the profile modal appears for new accounts, highlighted lines carry a tooltip, and supervisors who do not own the document see **Change status** and **Mark as Resolved**. `tests/e2e/supervisor.spec.js` walks US-8/US-9 as a non-owner supervisor.

---

## Roles in these stories

Site roles (`users.role`, UC-22):

| Site role | What they can do |
|------|-----------------|
| **User** | Default — takes part in the documents they are invited to or that are open to all members |
| **Creator** | May also start documents and copy data between them |
| **Superadmin** | Administers the site: user admin, Feedback page, admin on every document |

Document access levels, lowest to highest (the owner is always admin; Norwegian labels run Leser … Møteleder):

| Level | What they can do |
|------|-----------------|
| **Viewer** | Read the text and the proposals |
| **Commenter** | Post and edit comments on proposals |
| **Proposer** | Propose text changes and variants |
| **Voter** | Cast and change votes |
| **Supervisor** (Møteleder) | Run the voting process — review, conflicts, tallies, status changes, invites up to their own level — and moderate (hide/unhide proposals and comments, UC-18); cannot edit the text or see drafts |
| **Editor** | Also edit a draft's text and settings |
| **Admin** | Also manage access records, export the text as markdown, delete the document |

A **visitor** is not signed in and reads a document that allows anonymous viewing (US-15).

---

## US-1 — Sign in

**Actor:** Any user (first visit or returning)
**Goal:** Authenticate and land on the document list

1. User opens the app URL; the login page appears with an email field (and, when the server ships them, links to the tutorial videos — UC-26).
2. User types their email address and clicks **Send code**.
3. User opens their email, copies the 6-digit code and types or pastes it into the code field; the page signs them in as soon as the sixth digit is entered (**Verify** does the same when pressed).
4. *(First-time only)* A profile completion modal appears. User types their display name and organisation, then clicks **Save and continue** — or clicks **Skip for now** to fill it in later.
5. User lands on the document list. Their name appears in the navigation header.

---

## US-2 — Find and read a document

**Actor:** Any authenticated user
**Goal:** Navigate to a document and understand its proposal landscape

1. The document list shows each document's title, status badge (Draft / Open / Voting / Resolved), line and page counts, the owner and when it last changed.
2. User clicks a document in **Open** status.
3. The document view opens: paginated text on the left, a proposal sidebar on the right.
4. Lines covered by proposals are highlighted in amber. Hovering a highlighted line shows a tooltip with the overlapping proposal numbers; clicking it opens the first of them.
5. User scrolls through the text. The sidebar lists every proposal in the document, in document order.
6. User picks **This page** in the filter above the list to see only the proposals that overlap the current page, and an order (**Most voted**, **Newest** …) if document order is not what they want; both are remembered on this device. On a phone the list opens as a sheet from the sticky **N proposals** bar.
7. User hovers a proposal card and clicks the **↗ p.N** link that appears — the page jumps to the relevant line.
8. User clicks the proposal card to open the full proposal detail page.
9. User clicks the browser **Back** button (or the **← Back to document** button) to return to the document, scrolled back to the proposal's line.
10. To point a colleague at a passage, the user clicks the line number: a link to that line is copied, and whoever opens it lands on the right page with the line marked until they start reading on their own.
11. A visitor on a document that allows anonymous viewing reads it the same way, without the Export menu; **Propose a change** in the sidebar (the bottom bar on a phone) explains that proposing needs a login or a profile and brings them back to the document after the code (UC-35).

---

## US-3 — Read and comment on a proposal

**Actor:** Commenter (commenter access or higher)
**Goal:** Understand a proposal and contribute to the discussion

1. On the proposal detail page, user reads the **Title** and **Rationale** written by the proposer.
2. User reads the side-by-side diff: **Original** text on the left, **Proposed** text on the right.
3. User clicks the **Proposed** toggle in the line context preview to see how the passage would read with the change applied; **Show 3 lines around** widens both views to the surrounding lines when the change is too small to place, and **Go to document ↗** opens it in the full text.
4. User scrolls to the **Comments** section and types a comment in the text field.
5. User clicks **Post comment**. The comment appears immediately, showing their display name and "just now".
6. Another user sees the comment and clicks **Reply**. Their reply appears indented beneath the original comment.
7. Within the edit window (default 30 minutes), the original commenter clicks **Edit**, adjusts the wording inline, and saves. The comment now shows an "edited" marker with the time. If the edit changes the meaning, replies to that comment get a fresh window to be adjusted or deleted, and show a "parent comment was edited" hint (UC-20).

---

## US-4 — Propose a text change

**Actor:** Proposer
**Goal:** Highlight a passage and submit a proposal to change it

1. On the document view, user reads through the text and identifies a passage they want to change.
2. User clicks at the start of the passage and drags to the end to select it.
3. A small bar floats on the selection as soon as the mouse button or finger lifts: **Propose**, and **Variant of #N** when the passage already has a proposal (above the selection with a mouse, below it on a phone). User clicks **Propose** there, or at the top of the proposal sidebar. A modal opens showing the selected text, the operation selector and three fields.
4. User fills in:
   - **Title** — a short label, e.g. "Replace vague deadline with specific date"
   - **Proposed text** — the replacement wording
   - **Rationale** — why this change is needed
5. User clicks **Submit proposal**. The reader stays on the document: the selected lines turn amber, the card appears in the list, and a toast *Proposal #N added · Open* leads to the proposal page when wanted.
6. The proposal begins in **Pending** status. Other participants can now see it, vote on it, and comment.

---

## US-5 — Edit or withdraw a proposal

**Actor:** Proposer (owner of the proposal; document must be in Draft or Open status — once voting starts the Edit and Withdraw buttons are gone and removal is the supervisor's call)
**Goal:** Refine wording or retract a proposal that is no longer needed

**Edit:**

1. User opens their proposal detail page.
2. User clicks **Edit**. The title, proposed text, and rationale fields become editable.
3. User updates the wording and clicks **Save**. The changes are visible immediately to all participants.

**Withdraw:**

1. User opens their proposal detail page.
2. User clicks **Withdraw** and confirms in the prompt.
3. The proposal status changes to **Withdrawn** and it disappears from the active sidebar.

---

## US-6 — Vote on proposals

**Actor:** Voter (voter access or higher; document in Open or Voting status)
**Goal:** Express a position on each proposal

1. User opens a proposal detail page. Three vote buttons are visible: **For**, **Against**, **Abstain**.
2. User clicks **For**. The "For" count increments by one; the button stays highlighted to show the current vote.
3. User changes their mind and clicks **Against**. The counts adjust: "For" drops by one, "Against" rises by one.
4. User clicks **Against** again to retract the vote entirely. All counts return to their previous values.
5. Back on the document view, proposal cards in the sidebar show the running tallies (▲ for / ▼ against).

---

## US-7 — Share a proposal with an outsider

**Actor:** Proposer
**Goal:** Let someone without an account read a specific proposal

1. User opens their proposal detail page and clicks **Share**.
2. A **Share proposal** modal appears with a direct link. User clicks **Copy** next to it — the modal closes and a *Link copied!* toast appears.
3. As the proposal's author, the user also sees an **Allow anyone to view this proposal without logging in** checkbox. They tick it to enable unauthenticated access via this link.
4. User sends the link by email or message.
5. Recipient opens the link in a browser without logging in. They see the proposal title, rationale, and diff, plus an invitation to log in to vote or comment.
6. A recipient of a link to a whole document that allows anonymous viewing reads it as a visitor: see US-15.

---

## US-8 — Supervisor: review proposals and resolve conflicts

**Actor:** Supervisor
**Goal:** Categorise all proposals and put overlapping ones into a clean voting order before the final vote

1. Document is in **Voting** status. Supervisor clicks **Review** in the document toolbar. The two-panel review view opens.
2. The right panel lists all proposals. Each card shows action buttons: **VOTING** (green), **CONFLICT** (yellow), **NOT VOTING**, **Not applicable**, **Withdrawn**.
3. Proposals that cover the same text range are flagged with an orange **⊕** overlap badge. Supervisor clicks **CONFLICT** on those proposals; their cards turn yellow.
4. Proposals that are outdated or irrelevant are marked **NOT VOTING** or **Withdrawn**.
5. Supervisor clicks **Resolve conflicts** in the toolbar. The conflict resolution view opens.
6. Each conflict group is shown as a card stack. Supervisor drags proposals within a group to set the voting order — a blue numbered badge appears on each root proposal.
7. For a proposal that should only be voted on as a fallback, supervisor drags it onto a root proposal to make it a **child** — an amber "child of #N" badge appears. Children are only put to a vote if their parent fails.
8. When every conflict group is resolved, the **Ready for final voting** button turns green. Supervisor clicks it; the document transitions to **Final voting** status.

---

## US-9 — Supervisor: run the final vote and record results

**Actor:** Supervisor
**Goal:** Record the physical vote tallies, verify thresholds, and finalise the document

1. Document is in **Final voting** status. Supervisor clicks **Voting walkthrough** in the Review view toolbar.
2. All proposals appear in document order. Conflict groups are shown as labelled sections; child proposals are indented below their parent.
3. For each proposal, supervisor checks the **Threshold** dropdown. The default is the document default (Simple majority). For a proposal that requires a higher bar, supervisor changes it to **Absolute majority**, **⅔ majority**, or **¾ majority** — the requirement label on the majority indicator updates immediately.
4. Supervisor enters the physical vote counts — **Yes**, **No**, **Abstain** — then clicks **Save**. The majority indicator shows e.g. `64% yes — needs ⅔ majority` in green (passes) or red (fails).
5. When a parent proposal passes, its child proposals automatically grey out with a "Not voting on — parent passed" label. If the parent fails, child proposals stay open for tallies.
6. The progress bar at the top tracks completion: "N of N proposals recorded".
7. Supervisor fills in the **Overall document vote** totals at the bottom of the page and clicks **Save**.
8. Supervisor optionally clicks **Export CSV** to download a full tally sheet, or **Print HTML** to open a printable version in a new tab — each proposal shows its threshold requirement alongside the yes/no/abstain blanks.
9. Supervisor clicks **Resolved text** in the toolbar to preview the document with all passing proposals applied.
10. Supervisor clicks **Mark as Resolved** and confirms. If a proposal still has no tally, or two overlapping proposals have both passed, the app refuses and names them; the supervisor records the missing tally or marks one proposal NOT VOTING and tries again. Otherwise the document transitions to **Resolved** status; the resolved text is stored and a PASSED or FAILED banner appears with the timestamp.

---

## US-10 — Read the resolved document

**Actor:** Any authenticated user
**Goal:** Read the final adopted text and understand what changed

1. Document is in **Resolved** (or **Archived**) status. User opens it from the document list.
2. A **Resolved text** button appears in the document toolbar.
3. User clicks it. The resolved-text view opens, showing the document with all approved proposals applied, with line numbers.
4. A green **PASSED** or red **FAILED** banner displays the resolution timestamp.
5. User clicks **Export Markdown** to download the text as a `.md` file, or **Print HTML** to open a clean printable version in a new tab.
6. On a closed (**Archived**) document, readers below supervisor land straight on the resolved text with a closed notice; proposals, discussion and votes are no longer shown (UC-27).

---

## US-11 — Prepare a draft until the line numbers match the printed source

**Actor:** Document owner or editor
**Goal:** Members who hold the printed programme find the same line numbers on screen

1. The owner imports the paged markdown of the programme; the document is a **Draft** and opens on the first page with text (cover pages are skipped).
2. **Edit text** in the header opens the text as paged markdown. The owner moves words between numbered lines, breaks a long line in two with a trailing `\` and a continuation line, and saves.
3. The reader renumbers; headings, bold and italic render as such with their markers dimmed. The owner repeats until every number matches the print.
4. The owner opens the document. **Edit text** disappears; the first proposal freezes the text for good.

---

## US-12 — Export the proposals for the programme committee

**Actor:** Any participant; the owner for the markdown
**Goal:** Hand the proposals to the committee in the form its submission sheet expects

1. In the document header the user opens **Export** and picks **All proposals (CSV)** or **My proposals (CSV)**.
2. The browser downloads a semicolon CSV that Norwegian Excel opens as columns: who submits, name, association, on behalf of, chapter, type of change, from and to line, the change, the rationale, then proposal number, title and status.
3. The owner can also take **Text as markdown**, the stored text in the paged form.

---

## US-13 — Suggest an improvement to VoteText

**Actor:** Any signed-in user; the site superadmin reads
**Goal:** Tell the people running the site what would make it better, without leaving the page

1. The user clicks the floating **Suggest improvements?** button in the lower right corner (above the bottom bar on a phone).
2. A short form asks for a title and the suggestion; **Send** stores it with the page it was sent from, **Cancel** closes it.
3. A toast thanks the user. The superadmin opens **Feedback** in the header, reads every suggestion newest first and downloads them as one markdown file.

---

## US-14 — Use VoteText in Norwegian

**Actor:** Any visitor, signed in or not
**Goal:** Read and use the proposing flow in Norwegian, and switch back to English when wanted

1. The visitor clicks **NO** in the header (left of the sun/moon button). The whole client switches to Norwegian, including the messages the server sends back and the login email; the choice is kept in the browser and applied before first paint on the next visit.
2. On a phone the bottom bar reads "N forslag · Foreslå" and the same button sits in the header.
3. **EN** switches back. A deployment can make Norwegian the default for everyone (`DEFAULT_LANG=no`); the visitor's own choice still wins.

*Phases L.1–L.3 (2026-12-18/19); the Norwegian default on production (L.5) follows `specs/localization-plan.md`.*

---

## US-15 — A visitor arrives through a document link and signs up to propose

**Actor:** Visitor (no account yet) on a document with anonymous viewing
**Goal:** Read the programme draft, then take part

1. The visitor opens a document link (or a line link, US-2) from a message or a web page without logging in. The text and the proposals open read-only; the header shows **Log in**, no **Export** menu, and the sidebar no **Propose** button. Proposer and commenter names show as an initial and asterisks (*by A\*\*\*\*\**) with the tooltip *Log in to see who proposed this*; the owner's name in Document info is shown.
2. They read, follow the amber marks to the proposals, and open one; the vote card says *Log in to vote*.
3. Back on the document they press **Propose a change** in the sidebar header (the bottom bar on a phone).
4. The login card opens with the hint that proposing needs a login or a profile and that the code creates it. They enter their email and the code from the mail.
5. The browser returns to the same document. Names are now written out; **Export** is now in the header; **Propose** appears once the document's default access or an invitation allows it. The visitor button is gone.

---

## US-16 — Close and reopen a document

**Actor:** Document owner or supervisor; a voter as the reader
**Goal:** Finish a cycle cleanly, or run another round on the same text

1. After **Mark as Resolved** the owner opens **Change status** and picks **archived**. The document is closed (UC-27).
2. A voter who opens it now lands straight on the resolved text with the closed notice; proposals, discussion and votes are no longer shown (US-10 step 6).
3. Later the owner moves a **Voting** document back to **Open**. The status dialog asks what to do with the recorded tallies: **Clear them — proposals can be edited again** or **Keep them — tallied proposals are locked against editing** (UC-28).
4. They keep the tallies. On a tallied proposal the author sees *Locked: a recorded tally was kept when voting was reopened* instead of **Edit**.

---

## US-17 — Moderate a proposal or comment

**Actor:** Supervisor (or editor/admin)
**Goal:** Take an abusive or off-topic contribution out of sight without deleting the record

1. On the proposal page the supervisor presses **Hide** in the comment's row and confirms *Hide this comment for all participants?*.
2. A voter now sees *Comment hidden by moderator* in its place; the supervisor sees the text and an **Unhide** button.
3. For a whole proposal the supervisor presses **Hide** in the proposal header and confirms. The proposal disappears from the list and the text marks for participants (UC-18).
4. **Moderation** in the sidebar lists everything hidden on the document; **Unhide** restores it.

---

## US-18 — Invite people and set their level

**Actor:** Document owner (admin) or supervisor
**Goal:** Get the right people in at the right level before the document opens

1. In the sidebar the owner presses **Manage access**. The list shows every record with its level and a **Default access** selector for members without a record.
2. They type an email under **Invite user**, pick a level and press **Invite**; the person gets a mail. A supervisor can invite up to their own level (UC-19).
3. They change a member's level from the row's selector, **Block** a disruptive member (and **Unblock** later), or **Remove** a record.
4. Setting **Default access** to proposer opens the document to every member: it appears in each member's list without an invitation (UC-5, UC-13).

---

## US-19 — Create a document

**Actor:** Creator (site role)
**Goal:** Turn the programme draft into a document members can work on

1. On the document list a creator sees **+ New document**; a plain user sees the notice *You can take part in documents you are invited to. Ask the site administrator for permission to create documents.* (UC-22).
2. They give a title, paste the text or choose a `.txt`/`.md` file. Numbered lines are detected and the numbers stripped; a source with page markers is imported page by page (**Auto (page breaks in file)**, UC-23).
3. They press **Create document**. It opens as a **Draft**, visible only to editors, where the text can still be edited until the line numbers match the printed source (US-11).
4. **Copy** on an existing document prefills the same modal with its text and settings (UC-8); **Change status** later schedules the voting countdown (**Schedule**), and **Settings** holds **Delete document**.

---

## US-20 — Propose a variant of another proposal

**Actor:** Proposer
**Goal:** Offer a different wording for lines someone has already proposed on

1. The proposer selects text that an existing proposal already covers. The floating toolbar offers **Propose** and **Variant of #N** (or **Variant…** when several proposals share the lines, with a chooser).
2. They press **Variant of #N**. The fork modal opens prefilled with the original's text and the title *Your variant of …*; they edit the wording and press **Submit fork** (UC-16).
3. The new proposal appears with *forked as* / *based on* links between the two, so voters can compare the wordings side by side.
4. The same is possible from the proposal page with the **Fork** button.

---

## Coverage map

> Every story has Playwright tests (160 tests in `tests/e2e/`; reviewed step by step on 2026-12-22 and completed on 2026-12-24: every numbered step a browser can perform has a test, several still reach the page by URL before pressing the button; the server behaviour behind the steps is Group AL + the earlier groups in `test-plan.md`; what no browser test can do is listed under *Known limitations* there; `maintenance.spec.js` covers the lockdown notice, which belongs to no story; the voice studio of UC-36 is an operations page outside the stories, covered by `studio.spec.js` and `studio-record.spec.js`; the Spec files column names the files per story; US-16–US-20 were written on 2026-12-19 for flows the specs already covered: US-15 in `anonymous.spec.js` + the phone bar in `mobile.spec.js`, US-14 in `norwegian.spec.js` (member path, list, comments, activity, login card) + the phone bar in `mobile.spec.js`, US-11 in `lifecycle.spec.js` + `markdown.spec.js` + `paged.spec.js`, US-12 in `export.spec.js`, US-13 in `feedback.spec.js` + the phone placement in `mobile.spec.js`, incl. XSS and regression guard-rail specs, the site-role flows of UC-22, the paged import of UC-23, the selection toolbar and sheets of UC-24 and the proposal order/filter of UC-25 on desktop and in a Chromium phone project) — see the Playwright section of `test-plan.md` for the story→spec-file mapping and known limitations (conflict drag-and-drop, comment edit UI).

| Story | Playwright priority | Video segment | Spec files (`tests/e2e/*.spec.js`) |
|-------|--------------------|-|-|
| US-1  Sign in | Critical — prerequisite for all | Opening: "Getting started" | crossfile, auth, profile |
| US-2  Read a document | Critical — first thing most users do | "Finding your document" | navigation, browse, linkline, paged, anonymous |
| US-3  Comment | High — most common engagement | "Joining the discussion" | comment |
| US-4  Propose a change | High — core proposer flow | "Proposing a change" | proposal, selection, mobile |
| US-5  Edit / withdraw | Medium — needed for completeness | "Refining your proposal" | proposal |
| US-6  Vote | High — all voters, every session | "Casting your vote" | vote |
| US-7  Share | Low — occasional | "Sharing a proposal" | share |
| US-8  Resolve conflicts | High — supervisor, every vote | "Preparing the final vote" | review-flow (buttons + toolbar path), supervisor (keyboard ordering) |
| US-9  Final vote | High — supervisor, every vote | "Running the vote" | final-voting, supervisor |
| US-10 Read result | Medium — post-vote audience | "Reading the result" | resolved, lifecycle |
| US-11 Prepare a draft | Medium — owner, once per document | — | lifecycle, markdown, paged |
| US-12 Export proposals | Medium — committee hand-over | — | export |
| US-13 Suggest an improvement | Low — occasional | — | feedback, mobile |
| US-14 Use VoteText in Norwegian | High — the Oslo members' language; English stays the test default | Short guide and the Oslo tutorial re-rendered over the Norwegian interface (`--ui no`) | norwegian, mobile |
| US-15 Visitor signs up to propose | Medium — every new member of an open programme | "Joining in" | anonymous, mobile |
| US-16 Close and reopen a document | Medium — owner, end of every cycle | — | lifecycle |
| US-17 Moderate a proposal or comment | Low — rare, but urgent when needed | — | moderation |
| US-18 Invite people and set their level | High — owner/supervisor before every document | — | access, supervisor |
| US-19 Create a document | High — creator, once per document | "Getting the text in" | document, paged, roles |
| US-20 Propose a variant of another proposal | Medium — proposer, when wording competes | "Proposing a change" | fork, selection, mobile |
