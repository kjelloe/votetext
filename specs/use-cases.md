# VoteText — Use Cases

Detailed use cases capturing intended user flows and UI behaviour. These serve as the reference for feature refinement and future test scenarios.

---

## UC-1: Create a document from a file or pasted text

**Actor:** Authenticated user  
**Entry point:** Documents list → "+ New document"

### Preconditions
- User is logged in
- User has a `.txt` or `.md` file, or text on their clipboard

### Main flow — pasted text

1. User clicks "+ New document".
2. Modal opens with title, description, a drop zone, a textarea, and a lines-per-page selector.
3. User pastes text into the textarea.
4. System detects format automatically (see Format Detection below) and shows a notice.
5. User fills in title (required) and optional description.
6. User adjusts lines-per-page if needed, then clicks "Create document".
7. System strips format artefacts (if applicable), sends text to the API, navigates to the new document.

### Alternate flow — file upload

3a. User drops a `.txt` or `.md` file onto the drop zone, or clicks "browse" and selects one.  
3b. File is read client-side via FileReader; content is placed in the textarea.  
3c. Continue from step 4.

Only `.txt` and `.md` are accepted; other file types show an error.

### Format detection

| Detected format | Trigger | Client-side transform |
|---|---|---|
| **Paged markdown** | `---` separator lines present AND at least one section has ≥ 5 pre-numbered lines | Strip `---` lines, strip `*Page N*` / `*Page N - …*` header lines, strip leading line-number prefixes, collapse excess blank lines; set lines-per-page to the line count of the first content page |
| **Pre-numbered** | ≥ 50 % of non-empty lines match `/^\s*\d+\s/` | Optionally strip leading line-number prefixes (checkbox, on by default) |
| **Plain text** | Neither above | No transform |

The lines-per-page selector auto-populates with the detected value. A `(detected)` option is added if the value is not in the preset list (27 / 30 / 35 / 40 / 50 / 60). User can override.

### Notes
- Maximum document size: 1 000 000 characters (overridable via `MAX_DOCUMENT_CHARS` env var).
- Lines-per-page range: 27–60.
- At 60 lpp, a 4 000-line document produces ~67 pages. The page-jump control (Go to page) appears automatically when total pages > 10.

---

## UC-2: Propose a variant by selecting text

**Actor:** Authenticated user with at least `proposer` access  
**Entry point:** Document viewer

### Preconditions
- Document is open (status `draft` or `open`). During `voting` and `final_voting` only supervisor+ may add a proposal (the server answers 403, the Propose button and the selection toolbar are not offered), because every untallied proposal blocks resolution until a supervisor marks it not applicable; resolved and archived documents refuse with 422.
- User has `proposer` (or higher) access level.

### Main flow

1. User reads through the document text on the current page.
2. User clicks and drags to select the passage they want to target.
   - Selection is captured on `mouseup`; the system resolves it to absolute character offsets using `data-char-start` / `data-char-end` on each rendered line span.
3. User clicks "Propose" in the Proposals sidebar, or **Propose** on the toolbar that floats on the selection (UC-24).
4. "Propose variant" modal opens:
   - **Collapsible "Selected text" panel** (open by default) shows the raw selected text in monospace. User can collapse it.
   - **Operation** selector: Replace / Insert / Delete.
   - **New text** field (hidden for Delete).
   - **Title** (required) and **Rationale** (optional).
   - **Grayed-out info row** just above "Submit proposal" shows the resolved character range (`chars N–M`).
5. User chooses operation, fills in new text and title, clicks "Submit proposal".
6. System posts to `POST /api/documents/:id/variants`; on success the modal closes and the reader stays on the document: the lines are highlighted in blue (the pending-proposal colour), the list and counts refresh in place, and a toast *Proposal #N added · Open* links to the proposal page (UC-24, since 2026-10-30; before that the app navigated to the proposal).

### Alternate flow — no selection

3a. User clicks "Propose" without having selected any text first.  
3b. Modal opens with "No text selected — select text in the document before proposing" in the info row; "Submit proposal" is disabled.  
3c. User must close the modal, select text, and click Propose again.

### Selection resolution details

Each `<span class="line-text">` carries `data-char-start` and `data-char-end` (absolute byte offsets in the document). On `mouseup`, the browser's `Selection` API provides anchor and focus nodes with character offsets within their text nodes. `resolveSelectionOffset` maps these to document offsets:
- If the node is inside `.line-text`: `char_start + in-span offset`.
- If the node is in the line-number gutter: clamped to the line's `char_start`.

`Math.min` / `Math.max` normalise drag direction (left-to-right or right-to-left).

---

## UC-3: Navigate a large document

**Actor:** Any user with at least `viewer` access  
**Entry point:** Document viewer

### Main flow

1. Document loads on page 1.
2. User uses "← Prev" / "Next →" buttons to step through pages.
3. For documents with more than 10 pages, a numeric input and "Go" button appear. User types a page number and presses Enter or clicks Go; the view jumps directly to that page.
4. The text panel re-renders for the new page; the Proposals sidebar remains unchanged (it always shows all proposals for the document).

---

## UC-4: Browse and locate proposals

**Actor:** Any user with at least `viewer` access  
**Entry point:** Document viewer — Proposals sidebar

### Proposal card contents

Each card in the sidebar shows:
- **#N** — sequential proposal number within the document (assigned client-side by creation order, i.e. `id` ascending)
- **Title** (or operation + char offset if untitled)
- **Status badge · lines X–Y · by [Author]** — line range is resolved server-side via correlated subqueries on `document_lines`; author name has a dotted underline with a tooltip showing `Display Name · Organisation`
- **Vote tallies** (▲ for / ▼ against / ◆ abstain)

### Card ordering

Cards are displayed in **document position order** (`char_start ASC, created_at ASC`). Overlapping proposals — those whose character ranges intersect — appear adjacent to each other in the sidebar, matching the order a reader encounters them in the text.

### Numbering

`#N` is assigned by the server (`proposal_num` = rank by creation among all proposals of the document, including withdrawn and hidden ones), so numbers never shift when a proposal is withdrawn or hidden mid-vote and printed tally sheets stay valid *(Q13, 2026-10-03)*. Cards are keyboard-focusable; Enter opens the proposal.

### Hover behaviour

When the user hovers any proposal card:

1. **If the proposal's char range overlaps the current page** — all matching `.line-text` spans receive a blue highlight outline and tint. Highlight is removed when the cursor leaves the card boundary.
2. **Always** — a **↗ p.N** goto-link appears in the lower-right of the card footer.
   - Clicking navigates to page N (skipping the network fetch if already on that page) and scrolls the first line of the proposal to the centre of the viewport (`scrollIntoView({ behavior: 'smooth', block: 'center' })`).
   - The link disappears when the cursor leaves the card.
3. **If the proposal overlaps other proposals** — an **⊕ #N, #M** overlap indicator appears to the left of the goto-link.
   - Calculated client-side from char range intersections across all variants in the document.
   - The indicator disappears when the cursor leaves the card.

### Overlap group highlight

Clicking the **⊕** overlap indicator toggles an amber highlight on all cards in the overlap group (the current card plus every card it overlaps). The highlight persists across page navigation since all cards remain in the sidebar DOM. Clicking the indicator again (or clicking any indicator in the group) clears the highlight. Only one overlap group can be highlighted at a time — opening a new group automatically clears the previous one.

### Filter and order

Two selectors sit above the list (see UC-25): *filter* **All (N) · This page (N) · Not yet voted by me (N)** and *order* **Document order · Most discussed · Most voted · Newest**. *This page* counts proposals whose char range overlaps the current page and updates on page navigation. The choice is remembered per device (browser storage), not per document. *(Until 2026-10-30 the header had three buttons All / On-page / Top N %; Top folded into Most voted.)*

### Comment count heatmap

Each proposal card shows a 💬 N comment count to the right of the vote tallies. The colour signals relative comment activity on this proposal versus the document as a whole:

- **Normal** (muted) — proposal holds < `COMMENT_HEAT_ORANGE`% of total document comments
- **Orange, bold** — ≥ `COMMENT_HEAT_ORANGE`% (default 10%)
- **Red, bold** — ≥ `COMMENT_HEAT_RED`% (default 25%)

Both thresholds are system-configurable env vars. Total comment count is computed client-side from the `comment_count` field returned per variant by `GET /api/documents/:id/variants`.

---

## UC-7: View a proposal detail

**Actor:** Any user with at least `viewer` access  
**Entry point:** Clicking a proposal card in the sidebar, or a "view variant" link in the activity feed

### Page header

- **← Back to document** button (top-left) — navigates back to the document and automatically scrolls to the line where the proposal begins, replicating the goto-link behaviour. The sidebar filter mode is preserved.
- **← Prev** / **Next →** buttons (top-right) — navigate to the previous or next proposal in **document position order** (same order as the sidebar). Each button shows a native tooltip on hover with the target proposal's number and title, e.g. `#3 Fjern streng skole`. Buttons are omitted when there is no previous/next proposal.

### Proposal title

The page heading shows **Proposal #N** where N is the sequential number from creation order (same as the sidebar `#N`). The variant's title appears as a subtitle line beneath.

### Proposal metadata line

Below the heading a metadata line shows: `operation · position · proposed by Name · time ago`.

For **INSERT** proposals the position is shown as `char N` (a single insertion point — there is no range being removed). For **replace** and **delete** the position is `chars N–M`. The same rule holds when the document is resolved: an approved insert adds its text at the start of the selection and keeps the selected text *(fixed 2026-10-02 — the merge used to drop it)*.

### Voting (voter+ access)

Three vote buttons — **▲ For**, **▼ Against**, **◆ Abstain** — show live tallies and highlight the user's current vote:

- Clicking a button casts that vote (or changes an existing vote — the previous count decrements, the new one increments).
- Clicking the **currently active** vote button retracts the vote entirely (`DELETE /api/variants/:id/vote`); all counts return to their pre-vote values. *(Added to the UI 2026-07-10 — previously retraction was API-only.)*

### Comment sorting

A row of sort/filter buttons appears above the comment list:

- **Oldest** (default) — chronological order, oldest thread first
- **Newest** — reverse chronological, newest top-level thread first
- **Most replied** — top-level threads ordered by reply count, descending
- **Author's** — shows only comments posted by the proposal's author

Sorting applies to top-level threads only; replies remain nested under their parent. The sort mode resets to **Oldest** each time a new proposal page is loaded.

### Line context preview

Below the diff block, an **"In context"** section shows the affected document lines with an **Original / Proposed** toggle:

- **Original** (default) — shows the complete affected lines. For **replace** and **delete** proposals the targeted range is highlighted in red. For **insert** proposals no highlight is shown (nothing is being removed from the original).
- **Proposed** — reconstructs the same lines with the change applied: replaced/inserted text highlighted in green, deleted text removed. For multiline replacements the resulting line count may differ from the original; line numbers start from the first affected line.
- **Show N lines around** *(2026-12-16)* — widens either view to the N lines before the first and after the last affected line (N = `PROPOSAL_CONTEXT_LINES`, default 3; the server sends it as `config.proposal_context_lines`), so a one-word deletion can be read in its paragraph. The surrounding lines are dimmed; lines on a neighbouring page are fetched on demand. The button then reads *Only the changed lines* and toggles back. Asked for by a member: a proposal that only deletes a word is hard to place without its context.
- **Go to document ↗** — next to it, the same jump as *← Back to document*: opens the document on the proposal's page and scrolls to its first line.

The preview is shown to all users (not just the author).

---

## UC-5: Manage document access

**Actor:** Document owner or admin-level user  
**Entry point:** Document viewer → Settings sidebar → "Manage access"

### Default access

At the top of the modal a **Default access** selector sets the role granted to any signed-in user who visits the document without being explicitly invited. Valid values: `viewer`, `commenter`, `proposer`, `voter` (not `editor` or `admin` — those must be explicitly invited). Changing the selector saves immediately via `PATCH /api/documents/:id`.

When a user with no explicit access record requests any document endpoint:
- If `default_access` is set to a valid level, that level is used as the effective access for this request.
- If not set, the request is denied with 403 — unless the document allows anonymous viewing, in which case the user gets `viewer` with the visitor's trimmed payload (UC-35).
- Explicitly blocked users are always denied regardless of the default.
- `default_access` never applies to `draft` documents (see UC-14).
- A non-draft document with a `default_access` level appears in every signed-in member's document list (with that level shown) and global activity feed, without an invitation; a member blocked on it does not see it. *(Changed 2026-12-15 — until then such documents were reachable only through their link, decided 2026-10-02 for small invited groups; with self-sign-up members had no way to find them. The list's empty state says documents also appear when an owner opens one to all members.)*

*(Hardened 2026-07-11)* All access decisions — document reads, variant sub-routes, comment moderation, middleware — now run through a single `resolveAccessLevel()` in `middleware/access.js`. This closed a hole where `GET /:id/lines`, `/:id/text`, and `/:id/variants` accepted any authenticated user, and made `default_access` apply consistently to variant sub-routes (previously a default-access commenter could open a document but got 403 posting a comment). Site-level `superadmin` now acts as document admin everywhere. Guard-rail coverage: test-plan Group Y.

### Invite user — search flow

1. User types 3+ characters into the search input and presses **Enter** or clicks 🔍.
2. System calls `GET /api/auth/search?q=…` and shows a dropdown of matching users (by email, display name, or organisation).
3. Users marked **non-searchable** or **protected** are excluded from results.
4. User clicks a result — the email fills in and the dropdown closes.
5. User selects a role from the dropdown (options capped at their own access level) and clicks **Invite**.

### Invite user — exact email

If the intended recipient does not appear in search results (new user or non-searchable), the inviter types a full email address directly and clicks Invite. The server accepts only a string containing `@` of at most 254 characters (400 otherwise, nothing written) and creates a user record if none exists.

### Invite email (new users only)

When the invited email has no prior account, an invitation email is sent via Resend:
- **Subject:** `You have been invited to "{document name}" on VoteText`
- **Body:** inviter's name, document name, role, sign-in URL with the invited email address noted, one-line opt-out sentence
- Plain text + minimal HTML, no images, no tracking
- Email is fire-and-forget — a send failure does not roll back the access grant
- User-supplied values (inviter name, document title) are HTML-escaped
- Each inviter may send at most 20 invitations to new addresses per hour (429 beyond that)

### Change level, block, remove

An admin sees a level dropdown on each row (saves immediately via `PATCH /api/documents/:id/access/:userId`), a **Block**/**Unblock** button (same endpoint, `blocked`), and a **Remove** button. Supervisors see the list read-only. *(Level and block controls added 2026-10-03; e2e `access.spec.js`.)*

### Remove user access

Each row in the access list has a **Remove** button. Clicking it replaces the button inline with **OK** (red) and **Cancel** — no browser confirm dialog. Clicking OK calls `DELETE /api/documents/:id/access/:userId` and refreshes the list; Cancel restores the Remove button. This allows multiple removals in quick succession without repeated native prompts.

### Role cap

An inviter can never assign a level higher than their own. The role dropdown only shows permitted levels; the backend enforces the cap with 403.

### Non-searchable profile

Users can toggle **Non-searchable profile** in their profile page (`PATCH /api/auth/profile` with `is_non_searchable: 1`). Non-searchable users are excluded from `GET /api/auth/search` results but can still be added by exact email.

---

## UC-6: Copy a document

**Actor:** Document owner  
**Entry point:** Document viewer → "Copy" button (between Settings and Change status)

1. Owner clicks **Copy**.
2. Client fetches `GET /api/documents/:id/text` to retrieve the full reconstructed text.
3. **New Document** modal opens pre-filled with the original title + " (copy)" and the full text; description is blank; lines-per-page matches the source document.
4. Format detection runs on the pre-filled text (paged/numbered banners appear if applicable).
5. An optional **"Copy from source"** row appears above the Create button with three checkboxes: **Copy proposals**, **Copy votes** (enabled only when proposals is checked), **Copy comments** (same dependency).
6. User edits title/description as needed and clicks **Create document**.
7. A new `draft` document is created. If copy options were selected, `POST /api/documents/:sourceId/copy-data` copies the chosen data (proposals → votes → comments, in dependency order) into the new document in a single transaction.

---

**Tests:** context preview and *Go to document* in `tests/e2e/navigation.spec.js` (single page and a 3-lines-per-page document).

## UC-8: Schedule a document for voting

**Actor:** Document owner  
**Entry point:** Document viewer → "Change status" button → voting option

### Preconditions

- Document is in `open` status — a countdown is only accepted there (400 otherwise); `final_voting → voting` is a plain transition.
- User has `supervisor` access or higher (UC-19).

### Main flow — scheduled countdown

1. Owner clicks **Change status**.
2. "Change status" modal opens. "voting" appears as a transition button alongside other valid transitions.
3. Owner clicks **voting**.
4. The button is replaced inline by a mini-form:
   - Label: *Minutes until voting opens (0 = immediate)*
   - Number input, default `VOTING_COUNTDOWN_DEFAULT_MINUTES` (default 5), range 0–10080 (14 days)
   - **Schedule** and **Cancel** buttons
5. Owner adjusts the minutes and clicks **Schedule**.
6. System calls `POST /api/documents/:id/status { status: 'voting', countdown_minutes: N }`.
7. Server sets `documents.voting_scheduled_at = now + N minutes`, logs `voting_scheduled` activity, returns the updated document. **Status remains `open`.**
8. Modal closes; the page reloads.
9. An **amber countdown banner** appears between the document header and the text body:
   - Shows `⏱ Voting opens in M:SS` (live tick every second)
   - Owner sees a **[Cancel]** button on the right
10. All users who have access to the document and are active in the app see a **toast notification** in the bottom-right corner: `⏱ Voting for "Doc Title" opens in N minutes [View] ×`
    - Toast auto-dismisses after `TOAST_DISMISS_SECONDS` (default 30 s) or when the user clicks ×.
11. The `voting_scheduled` event appears prominently in the activity feed (amber background, ⏱ icon, countdown minutes in the body).

### Alternate flow — immediate (countdown = 0)

5a. Owner sets minutes to 0 and clicks **Schedule**.  
5b. System transitions the document immediately to `voting` status (same as `POST … { status: 'voting' }` with no countdown).  
5c. No banner is shown; document is now in voting state.

### Alternate flow — cancel schedule

1. Owner clicks **Cancel** in the amber banner, or opens "Change status" and clicks **Cancel schedule** in the warning notice at the top of the modal.
2. System calls `POST /api/documents/:id/status { cancel_schedule: true }`.
3. Server clears `voting_scheduled_at`, logs `voting_schedule_cancelled`, returns updated document.
4. Banner disappears; status remains `open`.
5. Owner can immediately reschedule with a new countdown.

### Auto-transition (server-side)

- `applyVotingSchedules()` in `src/db.js` is called lazily on every `GET /api/documents`, `GET /api/documents/:id`, and `GET /api/activity` request.
- Any document with `status = 'open'` and `voting_scheduled_at ≤ now` is transitioned to `voting`, `voting_scheduled_at` is cleared, and a `document_status_changed { from: 'open', to: 'voting', auto: true }` activity entry is logged under the document owner's user ID.
- If the countdown expires while a user is viewing the document, the banner's live countdown will reach 0 and trigger `location.reload()`, which calls the GET endpoint and returns the document already in `voting` status.

### Activity feed display

`voting_scheduled` events are shown with:
- ⏱ icon
- Amber background highlight
- Countdown minutes appended: `· N min countdown`

`voting_schedule_cancelled` events are shown with a 🚫 icon.

---

## UC-9: Review proposals before resolution

**Actor:** Document owner or user with `supervisor` access or higher (UC-19)
**Entry point:** Document viewer → "Review" button (visible when document is in `voting` status)

### Preconditions

- Document is in `voting` status.
- User is authenticated and has `supervisor` access or higher (or is the document owner).

### Main flow

1. Owner/editor clicks **Review** in the document header.
2. Browser navigates to `#/documents/:id/review`.
3. The review view loads with a two-panel layout:
   - **Left panel** — full document text (paginated, sticky), same line rendering as the document view.
   - **Right panel** — all proposals listed by default in **document position order** (line number / char_start).
4. Each proposal card shows:
   - **#N** — sequential proposal number (id-ascending, same as sidebar)
   - **Title** and optional **overlap badge** (⊕N) showing how many other proposals share a character range
   - **Line range · operation · ▲ for / ▼ against** vote tallies
   - **Action buttons** (see below)
5. Editor reviews each proposal and selects an action. Changes are saved immediately to the backend on each click; no submit step.
6. After reviewing all proposals the editor navigates back or continues to document status management.

### Action buttons per proposal

| Button | Status set | Colour | Default suggested when |
|--------|------------|--------|------------------------|
| **VOTING** | `pending` | Green | Proposal has no character-range overlaps with other proposals |
| **CONFLICT** | `conflict` | Yellow | Proposal overlaps ≥1 other proposal (auto-suggested) |
| **NOT VOTING** | `rejected` | Red | — |
| **Not applicable** | `not_applicable` | Red | — |
| **Withdrawn** | `withdrawn` | Red | — |

The currently active status is highlighted on the button. An editor can change any proposal's status at any time, including overriding the suggested state.

### Sort options

| Sort | Behaviour |
|------|-----------|
| **Line** (default) | Document position order (`char_start ASC`) |
| **#** | Proposal number order (creation order, id ASC) |
| **Votes** | Highest total vote count (for + against + abstain) first |
| **Conflicts** | Most overlapping proposals first (descending overlap count) |

### Filter

A **Hide 0-vote** checkbox removes proposals that have received no votes (for + against + abstain = 0), helping editors focus on actively-discussed proposals.

### Pagination (left panel)

The document text panel supports the same page navigation as the regular document view (Prev / Next / Go to page). Proposals in the right panel always show all proposals regardless of the current page.

### New variant statuses

Two statuses are only set via the review endpoint, not by proposers:

- **`conflict`** — the proposal overlaps another; editor excludes it from the final vote. Displayed with the existing status badge in the sidebar.
- **`not_applicable`** — the proposal no longer applies to the document as currently worded.

---

## UC-10: Resolve conflicts before final voting

**Actor:** Document owner or user with `supervisor` access or higher (UC-19)
**Entry point:** Review view (`#/documents/:id/review`) → "Resolve conflicts" button

### Preconditions

- Document is in `voting` status.
- At least two active proposals target overlapping character ranges.

### Conflict group computation

A conflict group is a set of ≥ 2 active proposals (not withdrawn / rejected / not_applicable) whose character ranges overlap. The system computes connected components of the overlap graph client-side. Each group must be resolved before the document can proceed to final voting.

When no proposals overlap, the conflict view shows "No conflicts to resolve" with the green **✓ Ready for final voting** button directly *(added 2026-10-02 — before that such a document had no way into final voting from the browser)*.

### Main flow

1. Editor clicks **Resolve conflicts** in the review view toolbar.
2. Browser navigates to `#/documents/:id/conflicts`.
3. The conflict resolution view shows one card per conflict group, labelled by line range. Each card starts with all proposals in an **Unassigned** section at the bottom.
4. For each group, the editor drags proposals into the numbered **ordered list** above:
   - **Drag to a drop zone** (highlighted line between roots) → proposal becomes a root at that position, receiving a vote-order number [1], [2], [3]…
   - **Drag onto a root proposal card** → dropped proposal becomes a **child** of that root (indented, amber "child of #N" badge, amber numbered order badge). Children are voted only if their parent proposal fails.
   - **Drag between child cards** (drop zones appear between children of the same parent) → reorders children within that parent. Child order determines voting sequence if the parent fails.
5. To remove a child relationship, the editor clicks **×** on the child card (returns it to Unassigned).
6. Hovering over any proposal's title shows its **rationale** text (browser tooltip).
7. A group is marked **✓ Resolved** once every proposal has either a vote-order number (root) or a parent (child). Max two levels of nesting.
7. When all groups are resolved, the **Ready for final voting** button turns green.
8. Editor clicks **Ready for final voting** → document transitions to `final_voting` status → browser navigates to document view.

### "Ready for final voting" button states

| State | Appearance | Click action |
|-------|-----------|--------------|
| Conflicts remain | Yellow button | Alert explaining what's needed |
| All resolved | Green **✓ Ready for final voting** | `POST /documents/:id/status { status: 'final_voting' }` |

### Voting semantics (conflict resolution ordering)

Within a conflict group, root proposals are voted in vote-order number sequence (1 first, then 2, etc.). If a root proposal **passes**, its children are skipped (become `not_applicable`). If a root **fails**, its children proceed to their own vote in their child-order sequence.

---

## UC-11: Conduct final voting

**Actor:** Document owner or user with `supervisor` access or higher (UC-19)
**Entry point:** Review view (`#/documents/:id/review`) → "Voting walkthrough" button (visible when document is in `final_voting`)

### Preconditions

- Document is in `final_voting` status.
- All conflict groups have been ordered (UC-10 completed).

### Main flow

1. Editor clicks **Voting walkthrough** in the review view toolbar.
2. Browser navigates to `#/documents/:id/final-vote`.
3. The walkthrough view shows:
   - **Export CSV** button — downloads a Nordic CSV (semi-colon separated, double-quoted, UTF-8 BOM) with all voteable proposals in document-position order.
   - **Print HTML** button — opens a new browser tab with a print-ready HTML tally sheet.
   - All voteable proposals (pending + ordered conflict proposals) in a scrollable list, ordered by document position. Conflict groups appear as a labelled section; child proposals are indented with a "↳ child of #N — voted only if parent fails" note.
4. For each proposal, the editor records the physical vote tally: **Yes**, **No**, **Abstain** (integer counts). Clicking **Save** calls `PATCH /api/variants/:id/final-vote`.
   - After saving, a coloured **majority percentage** appears below the inputs: green if yes > 50%, yellow if exactly 50/50, red if yes < 50%.
   - The save indicator shows **"✓ Saved at HH:MM"** (human-readable timestamp).
   - Each save also writes a new row to `final_vote_log` with a Unix-millisecond timestamp, enabling a full audit trail.
   - Clicking **"View audit trail"** on a proposal expands a collapsible panel showing all save events — timestamp, user name, and the yes/no/abstain values recorded at each save. Clicking again collapses it.
   - If a **parent** proposal passes (yes > no), its child cards collapse and grey out, showing "Not voting on — parent passed". A **"✓ Passed"** badge appears on the parent card. If the parent fails, a **"✗ Failed"** badge appears and children remain active.
5. At the bottom, an **Overall document vote** section records the total vote on the document as a whole. Clicking **Save** calls `PATCH /api/documents/:id/doc-vote`.
6. After all tallies are recorded, the editor can click **Resolved text** in the toolbar to preview the document with all approved variants applied (see UC-15).
7. The document remains in `final_voting` until the owner clicks **Mark as Resolved** on the resolved-text view (or uses **Change Status → resolved**), which triggers the status transition and stores the resolved text.

### Resolve gate *(added 2026-10-02)*

Resolving is refused, with nothing changed, in two situations:

- **Overlapping winners** — two proposals whose character ranges overlap have both passed. The error names both. The supervisor marks one of them NOT VOTING in the review view (allowed during final voting), or rolls back to `voting` and makes one a child of the other.
- **Missing tally** — a voteable proposal has no recorded tally. The error names up to three. The supervisor records a tally or marks the proposal NOT VOTING. A child whose parent passed needs no tally.

The same rule applies to the `voting → resolved` shortcut, which therefore only works when no voteable proposals remain.

The final-voting walkthrough shows the same two conditions in a red banner under the progress line as tallies are saved, so the supervisor sees "#3 and #5 overlap and both pass" or "no tally yet for #4" before clicking Mark as Resolved *(2026-10-03)*. When no overall document vote was recorded, the resolved document is labelled **RESOLVED** rather than PASSED or FAILED *(Q10, 2026-10-03)*.

### Proposal ordering in export and walkthrough

All voteable proposals are merged into a single document-position sequence. Conflict groups appear as a unit at the position of their earliest character offset; within each group, root proposals are ordered by `vote_order`, with children immediately following their parent. Proposals not in any conflict group appear at their own character position, interleaved with groups by document order.

**Excluded from the walkthrough:** `withdrawn`, `rejected`, `not_applicable`, and hidden proposals.

### Export columns (CSV)

`Order; Proposal #; Title; Type; Line Start; Line End; Proposer; Organization; Original Text; Proposed Text; Conflict Group; Vote Order; Parent Proposal #; Yes; No; Abstain`

### Overall document vote

After all individual proposals are voted on, the assembly votes on the document as a whole (a common requirement in formal Nordic parliamentary procedure, typically failing only at a very high no-vote threshold such as ≥1% of total). The yes/no/abstain totals from this vote are stored on the document and appear in the print HTML tally sheet.

---

## UC-12: Share a proposal via direct link

**Actor:** Any authenticated user viewing a proposal; proposer to control anonymous access  
**Entry point:** Proposal view (`#/variants/:id`) → **Share** button

### Main flow

1. User clicks **Share** in the top-right of the proposal card.
2. A modal opens showing the direct link (`origin/#/variants/:id`) and a **Copy** button.
3. Clicking **Copy** writes the URL to the clipboard, shows a brief toast, and closes the modal.
4. If the user is the proposer of the variant, the modal also shows a checkbox: **"Allow anyone to view this proposal without logging in"**. The checkbox reflects the current `allow_anonymous_share` setting.
5. Toggling the checkbox immediately calls `PATCH /api/variants/:id/share` to update the setting.

### Anonymous access via share link

When `allow_anonymous_share = 1`:
- `GET /api/variants/:id` succeeds for anonymous (unauthenticated) requests even if the document does not allow anonymous viewing.
- The frontend detects the anonymous-with-no-doc-access scenario and renders a **simplified view**: proposal title, rationale, and diff only — no vote card, no comment section. The proposer's name is masked as for every anonymous reader (UC-35 § Names shown to visitors).
- A **"Log in"** link invites the visitor to register/log in to access the full document.

When `allow_anonymous_share = 0` (default): anonymous access to a non-public document returns 403 as usual.

---

## UC-13: Profile completion after first login

**Actor:** New user who just verified their OTP for the first time (display name not yet set)  
**Entry point:** Automatic — triggered after `POST /auth/verify-otp` succeeds when `display_name` is empty

### Main flow

1. User verifies their OTP and the server returns a valid session.
2. Client detects `user.display_name === ''` and shows a **modal overlay** before navigating away.
3. The modal displays:
   - **Email** (read-only)
   - **Display name** text input
   - **Organization** text input (optional)
   - **"Skip for now"** and **"Save and continue"** buttons
4. If user clicks **Save and continue**: client calls `PATCH /auth/profile` with the entered values, updates `state.user`, then navigates to `#/documents`.
5. If user clicks **Skip for now**: client navigates to `#/documents` without saving. The modal appears again on the next login if the name is still empty.

New accounts are created with the email prefix as display name, so the client treats a name that is empty *or still equals the email prefix* as "not chosen yet" and shows the modal *(fixed 2026-10-03; e2e `profile.spec.js`, `crossfile.spec.js`)*.

---

## UC-14: Draft document visibility restriction

**Actor:** Any user  
**Applies to:** Documents in `draft` status

### Rules

| User type | Can see draft document? |
|-----------|------------------------|
| Owner / superadmin | Yes |
| User with `editor` or `admin` access | Yes |
| User with `viewer`–`supervisor` access | No (403) |
| User relying on `settings.default_access` | No (403 — defaults never apply to drafts) |
| Anonymous (even with `allow_anonymous_view = true`) | No (403) |

This restriction applies to **every** document read: `GET /documents/:id`, `/lines`, `/text`, `/variants`, `/activity`, the document list, and all variant sub-routes — enforced centrally by `resolveAccessLevel()` since the 2026-07-11 hardening (previously `/lines`, `/text`, and `/variants` were not covered). The 2026-10-02 review found the variant sub-routes `/comments`, `/votes` and `/relations` and the cross-document activity feed still let a viewer-level user through on drafts; both are closed (test-plan AA2, AA3). Once a document transitions to `open`, normal access rules apply.

---

---

## UC-15: View and export resolved text

**Actor:** Supervisor+ during final voting; **any participant** once the document is resolved  
**Entry point:** Final voting walkthrough toolbar → "Resolved text", or document viewer → "Resolved text" button (any logged-in participant for `resolved` / `archived` documents; supervisor+ during `final_voting`)

### Preconditions

- Document is in `final_voting`, `resolved`, or `archived` status.
- Access *(aligned with US-10, 2026-07-11)*: `resolved`/`archived` → any participant with document access (viewer+); `final_voting` preview → supervisor+ (the result is not final yet).

### Main flow — during final_voting

1. Editor clicks **Resolved text** from the final-vote walkthrough toolbar.
2. Browser navigates to `#/documents/:id/resolved-text`.
3. The system computes the resolved text on-the-fly: every proposal whose recorded tally currently passes its threshold is applied to the original text in character-offset order; children of a passing parent are left out. Nothing is written, so the preview follows the tallies as they are saved.
4. The view shows the resolved text in a scrollable read-only pane with line numbers.
5. The toolbar offers:
   - **Export Markdown** — downloads `<title>_resolved.md` with a `# Title` heading.
   - **Print HTML** — opens a print-ready HTML tab.
   - **Mark as Resolved** (owner only) — transitions the document to `resolved` status, persisting the resolved text and `resolved_at` timestamp.
   - **← Back** — returns to the final-vote walkthrough.

### Main flow — after resolution

1. Any participant navigates to a `resolved` or `archived` document and clicks **Resolved text**.
2. The view shows the stored resolved text with a **PASSED** or **FAILED** banner (derived from `doc_vote_yes` / `doc_vote_no`).
   - The banner includes the timestamp: "PASSED at <date/time>" or "FAILED at <date/time>".
3. Export Markdown and Print HTML include the PASSED/FAILED line with the timestamp.
4. Owner can click **Fork as new document** to create a new draft based on:
   - The **resolved text** if the document vote PASSED.
   - The **original text** if the document vote FAILED.
   The fork is created as a new document (`<title> (fork)`) owned by the same user.

### Data storage

- On `final_voting → resolved` transition, `resolveVariants()` applies approved variants to the original text and stores the result in `documents.resolved_text`; `resolved_at` is set to the current ISO-8601 timestamp.
- The `GET /api/documents/:id/resolved-text` endpoint returns `{ text, resolved_at, doc_vote_passed }`.
  - During `final_voting`: text is computed on-the-fly; `resolved_at` and `doc_vote_passed` are `null`.
  - After resolution: stored values are returned.

### Access control

| User | `final_voting` preview | `resolved` / `archived` |
|------|------------------------|-------------------------|
| Owner, admin, editor, supervisor | Yes | Yes |
| Viewer–voter | No (403) | Yes |
| Anonymous | No (401) | No (401) |

---

## UC-17: Configurable majority thresholds

**Status: implemented (designed 2026-06-12, shipped 2026-06-19).**

**Actor:** Document owner (default) / editor or admin (per-proposal override)
**Entry points:** Document settings (document default); review view proposal cards (per-proposal override)

### Threshold semantics

| Value | Rule | Boundary |
|-------|------|----------|
| `simple` (default) | yes > no — abstentions ignored | strict: exact tie fails |
| `absolute` | yes > ½ × (yes + no + abstain) | strict: exactly half fails |
| `two_thirds` | yes ≥ ⅔ × (yes + no + abstain) | inclusive: exactly ⅔ passes |
| `three_quarters` | yes ≥ ¾ × (yes + no + abstain) | inclusive: exactly ¾ passes |

- All non-simple thresholds use the **full vote count including abstentions** as denominator — abstaining works against the proposal.
- Zero votes recorded (denominator 0) always fails.
- Comparisons use integer math to avoid float edge cases: `2*yes > total`, `3*yes >= 2*total`, `4*yes >= 3*total`.

### Storage

- **Document default:** `documents.settings.majority_threshold` (JSON blob, no migration). Absent = `simple` — fully backward compatible.
- **Per-proposal override:** new column `variants.majority_threshold TEXT` (NULL = inherit document default). Requires a `schema.sql` change + `migrate.js` addition.

### API

- Document default saved via existing `PATCH /api/documents/:id` (settings merge); value validated against the four allowed strings.
- Per-proposal: new `PATCH /api/variants/:id/threshold { majority_threshold: <value|null> }` — mirrors the share/conflict-order endpoint pattern. Requires editor/admin access and document status `voting` **or** `final_voting` (editable during the walkthrough; final state is fixed at resolve). `null` resets to inherit. Invalid value → 400; wrong status → 422; insufficient access → 403.
- New activity action `variant_threshold_changed` (requires `activity_log` CHECK constraint update — see `vt-new-action` skill).

### Where it is applied

A single shared `passesThreshold(yes, no, abstain, threshold)` helper, implemented once server-side (used by `resolveVariants()` for roots and children) and mirrored in `review.js` (no build step — the two copies must be kept in sync):

1. `resolveVariants()` — approved/rejected decision on `final_voting → resolved`
2. Walkthrough parent ✓ Passed / ✗ Failed badge and child-skip logic
3. Walkthrough majority indicator — shows percentage against the correct denominator plus the requirement, e.g. `64% yes — requires ⅔`

The **overall document vote** (`doc-vote`, PASSED/FAILED banner) intentionally stays simple majority — out of scope for this feature.

### UI

- **Document default:** selector in the document settings area (same place as `allow_anonymous_view` / `default_access`), labelled "Majority required", options: Simple majority / Absolute majority / ⅔ majority / ¾ majority.
- **Per-proposal:** compact dropdown on each review-view proposal card, default option "(document default)", saving immediately on change like the existing action buttons.
- **Walkthrough:** each card shows its effective threshold; CSV export and print HTML gain a `Threshold` column.

### Implementation notes

- `passesThreshold(yes, no, abstain, threshold)` lives in `src/lib/text.js` (server-side) and is mirrored verbatim in `public/review.js` (client-side). A contract test in `tests/frontend.test.js` fails if the two copies differ.
- The document-level default is set in the document settings modal ("Majority required for proposals").
- `VALID_THRESHOLDS` Set is exported from `src/lib/text.js`; `variants.js` has an inline `VALID` array — both guard `simple|absolute|two_thirds|three_quarters`.
- The pass/fail decision at resolve and in the final-voting preview goes through `decideOutcomes()` in `src/lib/text.js`, which applies the per-proposal threshold or the document default.

### Test plan (Group T, 8 tests)

- T1: Setup (doc → voting + variant)
- T2: viewer → 403
- T3: invalid value → 400
- T4: owner sets `two_thirds` → 200, value stored
- T5: GET /variants/:id confirms threshold persists
- T6: PATCH /documents/:id with invalid `settings.majority_threshold` → 400
- T7: PATCH /documents/:id with valid threshold → stored in settings
- T8: resolve with `two_thirds` and 2/2/2 tally → rejected (boundary: 3×2=6 < 2×6=12)

---

## UC-16: Fork a variant

**Status: implemented (shipped 2026-06-22). Pending manual validation — see `specs/manual-validation.md`.**

**Actor:** Proposer (open documents); supervisor/editor/admin (voting/final_voting documents)

**Goal:** Create a new variant based on an existing one, e.g. an alternative wording of someone else's proposal.

**Flow:**

1. User opens a proposal detail page. A **Fork** button is shown when the document is `open`/`voting`/`final_voting` and the variant is not withdrawn/rejected/not_applicable/merged.
2. Clicking Fork opens the proposal modal pre-filled with title "Your variant of {original title}", the original proposed text, and an empty rationale.
3. Submitting calls `POST /api/variants/:id/fork` — creates the new variant, a `based_on` relation to the original, and logs `variant_proposed` with `forked_from`. The proposal page shows "based on #N <title>" under the heading, and the original shows "forked as #M" *(2026-10-03)*.
4. The user is navigated to the new proposal's detail page.

**Access:** proposer+ on `open` documents; supervisor+ on `voting`/`final_voting` (the button is shown to any authenticated user in an eligible status — the backend enforces the level, 403 otherwise). Draft/resolved/archived documents → 422.

**Tests:** Group U in `tests/api.test.js` (9 tests) — see `specs/test-plan.md`.

---

## UC-19: Supervisor access role

**Status: implemented (designed and shipped 2026-07-10). Pending manual validation.**

**Actor:** A meeting chair or secretary who runs the voting process on a document they do not own.

**Goal:** Delegate vote management (review, conflict resolution, tallies, phase transitions) without granting document-editing or full access-management rights.

### Role placement

`supervisor` sits between `voter` and `editor`:

```
viewer < commenter < proposer < voter < supervisor < editor < admin
```

A supervisor therefore inherits everything up to voter (view, comment, propose, vote).

### Permission matrix

| Capability | Today | With UC-19 |
|------------|-------|------------|
| View, comment, propose, vote | voter | inherited |
| Fork variant on `voting`/`final_voting` doc (UC-16) | editor | **supervisor** |
| `PATCH /variants/:id/review-status` | editor | **supervisor** |
| `PATCH /variants/:id/conflict-order` | editor | **supervisor** |
| `PATCH /variants/:id/final-vote` (tallies) | editor | **supervisor** |
| `GET /variants/:id/final-vote-log` (audit trail) | editor | **supervisor** |
| `PATCH /variants/:id/threshold` (per-proposal) | editor | **supervisor** |
| `PATCH /documents/:id/doc-vote` (overall tally) | editor | **supervisor** |
| `GET /documents/:id/resolved-text` | editor | **supervisor** (final_voting preview); viewer+ once resolved (2026-07-11) |
| Voting-cycle status transitions (see below) | admin | **supervisor** |
| Invite new users up to own level (see below) | admin | **supervisor** |
| `GET /documents/:id/access` (read-only list) | admin | **supervisor** |
| `PATCH /documents/:id` (title/text/settings incl. doc default threshold) | editor | editor (unchanged) |
| Change/block/remove existing access; grant supervisor+ | admin | admin (unchanged) |
| Draft document visibility | editor | editor (unchanged) |
| Delete, copy-data, draft→open, resolved→archived (close, UC-27), archived→resolved (reopen), voting→open (with the tallies choice, UC-28) | admin/owner | admin/owner (unchanged) |

### Status transitions — voting cycle only

Supervisor may perform: `open → voting` (including scheduling a countdown and cancelling it), `voting → final_voting`, `final_voting → voting` (rollback), and `final_voting → resolved` (which stores the resolved text). All other transitions (`draft → open`, `open → draft`, `resolved → archived`) remain admin-only.

Implementation: `POST /documents/:id/status` drops from `requireDocumentAccess('admin')` to `requireDocumentAccess('supervisor')` with an inline per-transition check — the supervisor-allowed set is `{open→voting, voting→final_voting, final_voting→voting, final_voting→resolved}` plus `cancel_schedule`; anything else requires `admin`.

### Invites — new participants up to own level

*(Revised 2026-07-10: owner decided supervisors may invite other supervisors.)*

Supervisor may `POST /documents/:id/access` for users **without an existing access record**, at any level allowed by the existing invite-cap rule (inviter cannot grant above their own level — so up to `supervisor`). Because `POST /access` is an upsert, non-admins are blocked from POSTing for a user who already has an access record — upgrading, downgrading, blocking, or removing existing access remains admin-only (`PATCH`/`DELETE /access/:userId` unchanged). Supervisor gets read access to `GET /documents/:id/access` so the manage-access modal can render (with edit controls hidden).

### Guard rails

- `settings.default_access` must NOT accept `supervisor` (stays viewer–voter only) — validate in `PATCH /documents/:id`.
- Draft filter in `GET /documents` (`access_level IN ('editor','admin')`) is unchanged — supervisors do not see drafts.
- Index-based comparisons (`ACCESS_LEVELS.indexOf`) keep working since supervisor is inserted, not appended.

### Browser controls (2026-10-03)

Every control is gated on `my_access_level` with `hasLevel(doc, level)` in `app.js`, mirroring the API: **Change status** for supervisor+ (the modal offers only the voting-cycle transitions below admin, including `final_voting → voting`), **Mark as Resolved** for supervisor+, **Settings** for editor+, **Propose** for proposer+ while the document is draft/open and supervisor+ during voting/final_voting (never when resolved/archived), vote buttons enabled for voter+ while voting is open, the comment form for commenter+, **Fork** for proposer+ on open documents and supervisor+ during voting. The review, conflict and final-voting pages refuse below supervisor. Covered by `tests/e2e/supervisor.spec.js`.

### Implementation checklist

1. **`schema.sql`** — add `'supervisor'` to the `user_document_access.access_level` CHECK constraint. ⚠ Requires table-recreate migration in `scripts/migrate.js` (PRAGMA foreign_keys OFF pattern), same as previous CHECK extensions.
2. **`src/middleware/access.js`** — insert `'supervisor'` into `ACCESS_LEVELS` between `'voter'` and `'editor'`.
3. **`src/routes/variants.js`** — change `'editor'` → `'supervisor'` in: fork voting-phase minLevel, `/threshold`, `/review-status`, `/conflict-order`, `/final-vote`, `/final-vote-log`.
4. **`src/routes/documents.js`** — `/doc-vote` and `/resolved-text` → `'supervisor'`; `/status` → `'supervisor'` + inline transition check; `/access` GET → `'supervisor'`; `/access` POST → supervisor path with ≤ voter + new-users-only restriction; `default_access` validation excludes supervisor.
5. **`public/app.js`** — invite modal role dropdown: add Supervisor (admin only can grant it); manage-access modal read-only mode for supervisors; Review button visibility already status-based.
6. **`public/review.js`** — no guard changes expected (views rely on backend 403s), verify button visibility for supervisor.
7. **Tests** — new Group W in `tests/api.test.js` + `specs/test-plan.md`: supervisor can do each granted action; cannot edit doc, cannot grant supervisor, cannot block/remove, cannot transition draft→open or resolved→archived, cannot see drafts; default_access rejects supervisor.
8. **Docs** — ARCHITECTURE.md access hierarchy + CLAUDE.md hierarchy line + user-stories.md supervisor note.

---

## UC-18: Moderation dashboard

**Status: implemented 2026-07-10. Pending manual validation.**

**Actor:** A supervisor, editor, or document admin moderating content on a document; a superadmin managing user protection site-wide.

**Entry point:** *Moderation* link in the document sidebar (next to *Manage access*, supervisor+ only); *Hide*/*Unhide* buttons inline on proposal pages and comment threads; *Users* link in the header user menu (superadmin only).

**Preconditions:** Moderator has `supervisor` access or higher on the document (owner and superadmin always qualify). User protection management requires the site-level `superadmin` role.

### Main flow — hide a proposal

1. Moderator opens a proposal and clicks **Hide** in the header row, confirming the prompt.
2. `POST /api/variants/:id/hide` sets `variants.is_hidden = 1` and logs `variant_hidden`.
3. The proposal disappears from all listings and the resolved-text merge for regular participants; a direct link returns 404 for them (including anonymous share links), and so do its comments, votes, relations, fork, withdraw and share toggle (its author included). A moderator-hidden comment's placeholder carries no author or moderator id below supervisor. Activity entries about it are left out of their feeds. If it was the parent of other proposals in a conflict group, those children become ordinary unordered proposals again.
4. Supervisors still see the proposal, with a red *Hidden by moderator* banner and an **Unhide** button.
5. The document's **Moderation** page lists it under *Hidden proposals* with an Unhide action (`POST /api/variants/:id/unhide`, logs `variant_unhidden`).

### Main flow — hide a comment

1. Moderator clicks **Hide** on another user's comment (button not shown on own comments — use Delete).
2. `POST /api/comments/:id/hide` sets `is_hidden = 1` **and `hidden_by = <moderator id>`**, logs `comment_hidden`.
3. Participants see a placeholder — *Comment hidden by moderator* — with text and author redacted server-side; replies stay attached. Supervisors see the original text inline plus an **Unhide** button.
4. `POST /api/comments/:id/unhide` clears both flags and logs `comment_unhidden`.

### Moderator hide vs author delete

`comments.hidden_by` distinguishes the two states sharing `is_hidden`:

| | `is_hidden` | `hidden_by` | Visible as | Reversible |
|---|---|---|---|---|
| Author delete (`DELETE /comments/:id` by author) | 1 | NULL | gone for everyone | no (422 on unhide) — refused with 422 while the comment is moderator-hidden *(Q12, 2026-10-03)* |
| Moderator hide (`POST /hide`, or `DELETE` by doc admin/superadmin) | 1 | moderator's user id | placeholder; full text for supervisor+ | yes |

A `DELETE` of someone else's comment by a doc admin is recorded as a moderation hide (`hidden_by` set, `comment_hidden` logged) so it appears on the Moderation page and can be reversed.

### Moderation page

`#/documents/:id/moderation` (view lives in `review.js`) renders `GET /api/documents/:id/moderation` (supervisor+): all hidden proposals and all moderator-hidden comments for the document, each with an Unhide button. Author-deleted comments are excluded — they are not moderation state.

### User protection (superadmin)

`#/admin/users` (nav link rendered only for `users.role = 'superadmin'`) lists all users via `GET /api/users`. **Protect**/**Unprotect** toggles `users.is_protected` via `PATCH /api/users/:id/protection`, logging `user_protected`/`user_unprotected`. Protected users are excluded from `GET /api/auth/search` (access invites), same as before — UC-18 only adds the setter. Granting the `superadmin` role itself remains a manual DB operation by design.

### Schema and logging

- `comments.hidden_by INTEGER REFERENCES users(id)` — added to `schema.sql` and `scripts/migrate.js` (idempotent `addColumnIfMissing`).
- `activity_log.action` CHECK extended with `variant_hidden`, `variant_unhidden`, `comment_hidden`, `comment_unhidden`, `user_protected`, `user_unprotected` (third table-recreate block in `migrate.js`).
- Every moderation mutation is logged via `logActivity`.

---

## UC-20: Comment editing with edit transparency

**Status: implemented 2026-07-11.**

**Actor:** Comment author (commenter+ access); indirectly, users who replied to the edited comment.

**Goal:** Let authors fix and refine their comments in the UI (the API has allowed this since UC-7), while keeping the discussion honest: every edit is visibly marked, and repliers get a chance to adjust or remove replies that no longer fit.

**Entry point:** **Edit** button on your own comments in the proposal discussion thread.

### Approved design decisions

| Decision | Choice |
|---|---|
| Edit marker storage | New `comments.edited_at TEXT` column — set **only** by the author's PATCH. `updated_at` cannot be used: moderation hide/unhide touches it, which would show false "edited" markers. |
| Edit window | Unchanged: 30 minutes from posting (`COMMENT_EDIT_WINDOW_MINUTES`). Later fixes remain delete-and-repost. |
| Reply grace period | Editing a comment re-opens the edit window for its **direct replies**, measured from the parent's `edited_at`. Deleting a reply is already possible at any time. |
| Edit history | The previous text is snapshotted into the `comment_updated` activity-log metadata (`previous_text`) — audit trail without UI or schema cost. Since 2026-10-02 the activity API returns it only to supervisor+ on the document's own feed. |

### Main flow — author edits

1. Within 30 minutes of posting, the author sees an **Edit** button next to Reply/Delete on their comment.
2. Clicking it swaps the comment text for an inline textarea (pre-filled) with **Save** / **Cancel** — same pattern as the reply form.
3. Save calls `PATCH /api/comments/:id`; the server re-checks the window, stores the new text, sets `edited_at`, and logs `comment_updated` with `previous_text` in the metadata.
4. The thread re-renders; the comment now shows **"edited \<time ago\>"** next to its timestamp (exact time in the tooltip).

### Main flow — replier reacts to an edit

1. A reply whose parent was edited *after* the reply was posted shows a hint: *"parent comment was edited"*.
2. For 30 minutes after the parent's `edited_at`, the replier's **Edit** button is available again on that reply (even if the reply's own window has passed).
3. The replier updates the reply — or deletes it (always possible) if it no longer makes sense.

### Guard rails

- Author-only, unchanged (`403` otherwise); window expiry → `422` (existing behaviour).
- Hidden comments (author-deleted or moderator-hidden) are **not editable** — PATCH must reject them (currently unguarded).
- `edited_at` is never touched by hide/unhide/delete, so the marker cannot be forged by moderation actions.
- Server enforces both windows (own `created_at` + grace via parent `edited_at`); the client only decides button visibility, using `comment_edit_window_minutes` newly exposed in `GET /auth/me` config.

### As built

1. **`schema.sql` / `scripts/migrate.js`** — `comments.edited_at TEXT` (idempotent `addColumnIfMissing`).
2. **`src/routes/comments.js`** — PATCH sets `edited_at`, extends the window check with the parent-grace rule, rejects hidden comments (422), and records `previous_text` in the `comment_updated` activity metadata.
3. **`src/routes/auth.js`** — `comment_edit_window_minutes` added to the `/me` config payload.
4. **`public/app.js`** — `renderCommentThread` renders the "edited \<time\>" marker, the author Edit button (within own window or reply grace), and the "parent comment was edited" hint; `wireCommentActions` handles the inline edit form. (1928 lines, under the 2000 cap.)
5. **Tests** — Group Z (Z1–Z9) in `tests/api.test.js`; `tests/e2e/comment.spec.js` gained the edit flow.

---

## UC-21: Invite-only sign-in

**Status: implemented 2026-10-02 (off by default).**

**Actor:** The person hosting the instance.

**Goal:** Stop strangers from signing in, creating documents and sending invitation mail from the host's domain.

### Behaviour

- `SIGNUP_MODE=open` (default): any email address can request a code and gets an account on first sign-in.
- `SIGNUP_MODE=invited`: `POST /api/auth/request-otp` issues a code only when the address already has an account — which an invitation to a document creates — or matches `SIGNUP_ALLOWLIST`, a comma-separated list of addresses and `@domains`.
- Everyone else receives the same `200 { message: 'Code sent' }` and no code, so the response does not reveal which addresses have accounts.
- The host's own address or domain must be on the allowlist unless the account already exists.

Since 2026-10-21 a new account cannot create documents or invite anyone (see UC-22), so with `open` sign-up a stranger can only reach documents they were pointed to; `invited` additionally closes self-registration.

**Tests:** AA14 in `tests/api.test.js`.

---

## UC-22: Site roles — who may create documents

**Status: implemented 2026-10-21.**

**Actor:** The site's superadmin granting roles; any account.

**Goal:** Sign-up is open, but creating documents (and with it inviting, copying data and searching users) is a granted right, so a stranger's account can only take part where it is invited.

### Behaviour

- Every account starts as `user`. The documents list shows no **New document** button but a notice: *You can take part in documents you are invited to. Ask the site administrator for permission to create documents.* `POST /api/documents` and `POST /api/documents/:id/copy-data` answer 403.
- `creator` may create documents and copy data; document-level rights are unchanged (admin of own documents only). `superadmin` implies creator.
- Roles are set in **Users** (header menu, superadmin) with a dropdown per user — never on yourself — via `PATCH /api/users/:id/role`, logged as `user_role_changed { target_user_id, role, previous_role }`. The first superadmin is created on the server with `node scripts/grant-role.js <email> superadmin`.
- Supervisors still invite on their documents (they were appointed by a creator). `GET /api/auth/search` needs creator/superadmin, or supervisor+ on the document given as `document_id`.
- Invited users who should later start documents are promoted by the superadmin; there is no self-service request.

### Related hardening (same date)

Text caps on every stored field, hourly quotas (documents, copies, invitations per user and per address), the proposal cooldown also on forks, settings validated on create, one live sign-in code per address, 10 code requests per client address per 15 minutes, a process-wide mail budget, generic 500 messages, anonymous readers get tallies but no voter identities and a trimmed document, shared proposals are refused on drafts and for blocked users, blocked users cannot edit or delete their comments. See `plan-update.md` § Security review 2026-10-21.

**Tests:** group AC in `tests/api.test.js`; `tests/e2e/roles.spec.js`.

---

## UC-23: Automatic page detection on import

**Actor:** Creator or superadmin creating a document from paged markdown (the output of `pdf2md.py`: `*Page N*` markers, `---` separators, numbered lines, `#`/`##` heading markers).
**Entry point:** **New document** → paste or drop the `.md` file.
**Preconditions:** the signed-in user may create documents (UC-22); the text contains at least one page marker and one numbered line.

### Main flow

1. The modal detects page breaks and preselects **Auto (page breaks in file)** in *Lines per page*. The notice reads "Page breaks detected — N pages, M numbered lines, K unnumbered lines skipped"; a checkbox *Keep unnumbered lines (shifts line numbers)* appears when K > 0.
2. The user submits. The server stores every numbered line on its source page (`page_num` = printed page), removes the number, keeps heading markers and empty numbered lines, skips unnumbered lines unless the checkbox was ticked. A line ending with a backslash continues on the following unnumbered line(s): the parts are stored as one line joined by `<br>` (UC-30), and such continuation lines are neither skipped nor counted as unnumbered.
3. The reader opens on the first page that has text (`first_text_page` in `GET /documents/:id`), so three cover or picture pages do not greet the reader with an empty page; the document setting `skip_empty_pages` (on unless set to `false`, checkbox *Open on the first page with text* in **Settings**) turns that off and the reader opens on page 1. Pages without numbered text (cover, contents) show *No numbered text on this page (a title or contents page in the source document)*; pagination counts to the last printed page with numbered text.
4. Line numbers in the reader equal the printed ones when the source numbering is continuous from 1; otherwise an alert after creation says how many lines got a different number.

### Alternative flows

- The user picks a fixed number instead of *Auto*: the older client-side path applies (markers stripped, first section's count as page size).
- Text without page markers or without numbered lines under *Auto* → 400 with a message to choose a fixed number.
- **Copy** on such a document fetches `GET /documents/:id/text?format=paged` and re-imports it, so pages, lines and proposal offsets carry over.
- Changing *lines per page* after import is refused for every document (422): the stored pages would not follow.

**Tests:** group AD in `tests/api.test.js`, the paged cases in `tests/unit.test.js`, `tests/e2e/paged.spec.js`.

---

## UC-24: Selection toolbar — propose where you read

**Actor:** Proposer or higher on a document that still accepts proposals (not `resolved`/`archived` — the same rule as the sidebar **Propose** button).
**Entry point:** Selecting text in the document reader, with a mouse, keyboard or finger.
**Preconditions:** signed in with proposer access; the selection lies inside the text panel.

### Main flow

1. The user selects a passage. When the mouse button or finger lifts (`pointerup`/`mouseup`/`touchend`, or 350 ms after the last `selectionchange` when native touch handles are dragged), a small floating bar appears on the selection: **Propose**, plus **Variant of #N** when the selection overlaps exactly one forkable proposal, or **Variant…** when it overlaps several.
2. Mouse: the bar sits above the selection. Touch: below it, because iOS and Android draw their own callout above. Either placement flips when there is no room (the sticky header counts as no room), and the bar stays within the viewport horizontally. It follows the selection on scroll and resize.
3. **Propose** opens the usual *Propose variant* modal (UC-2) with the captured range; the bar hides. While the modal is open the captured lines keep a blue mark (focusing the form collapses the native selection). After submitting, the reader stays on the document: the lines turn blue (pending), the list and counts refresh in place, and a toast *Proposal #N added · Open* offers the proposal page. The same holds for the sidebar and bottom-bar **Propose** buttons, on desktop too.
4. **Variant of #N** loads that proposal and opens the *Fork proposal* modal (UC-16) with the parent (number, title, text) shown above the form and its text prefilled; the new proposal keeps the parent's lines (`based_on`) and the reader stays on the document as in step 3. **Variant…** first shows a chooser listing the overlapping proposals, with the note that a variant keeps the proposal's lines and only changes the wording, and that different lines call for **Propose** instead.
5. The bar hides when the selection collapses, on Escape, when the route changes, and when one of its buttons is used. Pressing a button does not clear the selection (the press is `preventDefault`ed and the captured range is snapshotted when the bar is shown).

### Alternative flows

- The document is `resolved`/`archived`, or the user is below proposer: no bar, as there is no sidebar button either.
- **Variant** follows the proposal page's fork rule: pending/conflict proposals only; proposer+ while the document is `open`, supervisor+ during `voting`/`final_voting`. Outside that, only **Propose** is offered.
- The sidebar **Propose** button remains as the keyboard and desktop path.

### On a phone (≤ 768 px)

Every modal is a bottom sheet: anchored to the bottom edge, rounded top, at most 85 % of the height, scrolling inside, padded for the home indicator, and sized to the visual viewport so it rides above the on-screen keyboard.

**Tests:** `tests/e2e/selection.spec.js` (Firefox, mouse), `tests/e2e/mobile.spec.js` (Chromium phone project, touch). Playwright cannot drag native selection handles, so the specs build the selection with the DOM `Range` API and dispatch the lift event; real-phone checks are on the manual list.

### Every dialog, desktop and phone (Phase K, 2026-11-10)

Each modal is announced as a dialog with its title (`role="dialog"`, `aria-modal`, `aria-labelledby`). Opening moves keyboard focus to the first field on a desktop and to the sheet itself on a phone, so the on-screen keyboard waits for a tap. Escape closes, Tab and Shift+Tab stay inside, and closing returns focus to the button that opened the dialog. Escape and a click on the dim overlay ask *Discard what you typed?* when a text field was changed, because both are easy to hit by accident (on a phone the overlay is the whole area above the sheet); the ×, Cancel and submit close without asking.

---

## UC-25: Browse proposals in an order of your choice

**Actor:** Any user with at least `viewer` access; the *Not yet voted by me* filter needs a signed-in voter on a document that still takes votes (draft, open, voting).
**Entry point:** Document viewer — the controls above the proposal list (sidebar on desktop, the proposals sheet on phones) and the Previous/Next arrows on the proposal page.

### Main flow

1. The user picks a *filter* (**All · This page · Not yet voted by me**) and an *order* (**Document order · Most discussed · Most voted · Newest**). The list re-renders at once; each option shows its count.
2. The choice is remembered on this device (browser storage) and applies to every document and to the proposal page.
3. On the proposal page, **‹ Prev / Next ›** step through the proposals in that order. With *Not yet voted by me* active they skip proposals the user has already voted on, so a voter can walk the remaining set from any device.
4. On a phone, the sticky bottom bar reads **N proposals · Propose**. **N proposals** opens the list as a bottom sheet with the same controls, from any scroll position; tapping a card closes the sheet and opens the proposal, whose **← Back to document** returns to its page and line. **Propose** behaves like the sidebar button.

### Rules

- `GET /documents/:id/variants` carries `my_vote` (the caller's ballot or `null`); *Not yet voted by me* lists proposals with `my_vote` null that are still votable (not withdrawn, rejected, not applicable or merged).
- *Most voted* ranks by for + against + abstain, *Most discussed* by visible comments, *Newest* by creation; ties fall back to document order.
- Once the document is in final voting, resolved or archived the server refuses ballots, so *Not yet voted by me* is not offered there; a stored choice falls back to **All** and Prev/Next walk every proposal again.
- Changing a selector keeps keyboard focus on it, so the options can be stepped through with the arrow keys.
- The former *Top N %* filter and its `PROPOSALS_TOP_PERCENT` setting are gone.

**Tests:** group AE in `tests/api.test.js` (`my_vote`), `tests/e2e/browse.spec.js`, `tests/e2e/navigation.spec.js`, the sheet tests in `tests/e2e/mobile.spec.js`.

---

## UC-26: Tutorial videos in the app

**Actor:** Any visitor, signed in or not.
**Entry point:** The login card ("New here? Slik foreslår du en endring · Oslo (norsk) ↗ · Tutorial · Oslo (English) ↗ · …") and the footer of every page; the short guide is listed first.

### Main flow

1. The server lists the release videos present in `public/video/` when it starts (`votetext-tutorial[-<scenario>]-<lang>.subtitled.mp4`, the full tutorial, and `votetext-howto-propose[-<scenario>]-<lang>.subtitled.mp4`, the short guide: chapter 6 alone, `npm run tutorial -- howto`; names in `TUTORIAL_HIDE` are left off the list) and sends them as `config.tutorial_videos` with `/auth/me`, and on the public `GET /api/auth/config` for the signed-out login page.
2. The login card shows one link per video under the subtitle; the footer shows the same links on every page. Each opens the MP4 in a new tab; the browser's player handles seeking (Express static answers Range requests).
3. Without any video on the server, neither the login line nor the footer links are rendered.

### Rules

- Labels are built from the file name: `Slik foreslår du en endring · Oslo (norsk)` / `How to propose a change (English)` for the short guide, `Tutorial (English)`, `Tutorial · Oslo (norsk)`; the short guides sort first, then the plain video, then the scenarios. *(2026-12-16: a member who had to watch the whole tutorial to learn how to select text asked for a short one that only covers proposing — the first suggestion through UC-32.)*
- The videos are not in git: `npm run tutorial:publish` copies them from `tutorial/out/`, `scripts/deploy.sh` ships the folder from the working tree with the release. A new video needs a restart (the deploy does one).
- Production: `specs/tutorial-video-script*.md`, `specs/tutorial-norwegian-recording.md`, ARCHITECTURE § Tutorial toolkit.

**Tests:** `GET /auth/config` and `tutorial_videos` in group J (`tests/api.test.js`), the wiring contract in `tests/frontend.test.js`, the name-pattern and deploy contracts in `tests/unit.test.js` and `tests/deploy.test.js`; manual rows in `manual-validation.md`.

---

## UC-33: Choose the interface language

**Actor:** Any visitor, signed in or not.
**Entry point:** The `NO` / `EN` button in the header, left of the theme toggle (shows the language that is *not* active).

### Main flow

1. The server sends `config.default_lang` (`DEFAULT_LANG` in `.env`: `en` unless set to `no`) with `/auth/me` and the public `/auth/config`.
2. Without a stored choice the interface follows that default. `theme.js` copies a stored choice onto `<html lang>` before first paint; `app.js` sets `state.lang` once the config has loaded.
3. Clicking the button stores the other language in `localStorage.vt_lang`, rewrites the static header labels (`data-i18n`), updates `<html lang>` and re-renders the current view through `runRoute()`.
4. Every rendered string goes through `t(key, vars)` in `app.js`: the key is the English text, `public/i18n.js` holds the Norwegian (Bokmål) entries, the lookup falls back to `I18N.en` (context keys such as `Delete (operation)`) and then to the key. Status codes, operations, access levels, roles and activity actions are looked up by their English word (`dynamicKeys`). Server error texts arrive in English and are translated by the same lookup in `api()`; messages with a number or a name match `I18N.patterns`. The login email follows the language the client sends (`lang` on the OTP request).

### Rules

- Phase L.1 and L.2 (2026-12-18) cover the whole client: header, login card and profile, document list, document page (header buttons, Export menu, info, voting banner, pagination, proposals sidebar, phone bar), selection toolbar, propose/fork/edit/share modals, proposal page (controls, votes, comments, diff, context preview, relations), activity feed (action phrases), the supervisor views (review, conflicts, final voting, resolved text and print, moderation, user admin, settings, manage access, new document, edit text, Feedback page) and the suggestion form. Dates use `nb-NO`/`en-GB`. L.3 (2026-12-19) adds the server messages and the login email. Still English: the markdown feedback download (developer-facing), stored data such as the `(fork)` suffix, the CSV header (already Norwegian by design).
- Server error texts arrive in English and are translated on the client by the same lookup (L.3, 2026-12-19: ~110 entries plus 19 patterns for messages with numbers or names); the login email follows `lang` on the OTP request.
- No per-account setting: the choice lives in the browser, like the theme.

**Tests:** the dictionary contract in `tests/frontend.test.js` (every `t()` key, `data-i18n` key and server error text has an entry, dynamic server messages have a pattern, no entry unused, placeholders match, script order), `default_lang` in group J, `otpMail` in `tests/unit.test.js`, `tests/e2e/norwegian.spec.js` and the phone test in `mobile.spec.js`.

---

## UC-34: Link to a line

**Actor:** Any reader of a document; the person who follows the link may be signed in or, on a document with anonymous viewing, a visitor.
**Entry point:** Clicking a line number in the document view; or opening a link of the form `#/documents/:id/line/:n`.

### Main flow

1. The reader clicks the line number in the left margin. The link `…/#/documents/:id/line/:n` is copied to the clipboard, the line is marked, and a toast says *Link to line N copied*.
2. Someone opens the link. The app loads the document, asks the server which page holds line N (`GET /documents/:id/lines?line=N` answers with that page's lines and its number), switches to the page, scrolls the line into view and marks it (amber background, left bar).
3. The mark stays while the reader scrolls or switches theme or language. It disappears on the first pointer-down in the text (the start of a selection) or on a control in the view (button, link, select, input, proposal card).

### Rules

- Access is the document's: a signed-in member sees it with their level, a visitor only when `allow_anonymous_view` is on and the document is not a draft.
- A link opened without a session on a private document goes to the login card and returns to the same link after signing in (`state.afterLogin`); a member without access then sees the usual access message.
- An unknown line shows the document and a toast *Line not found* (404 from the server).
- No new route on the server and no new data; the line route is client-side.

**Tests:** `GET /documents/:id/lines?line=N` in group B (`tests/api.test.js`); `tests/e2e/linkline.spec.js` (mark, clearing by selection and by a control, copy on click, another page, unknown line, anonymous viewing, login and return).

---

## UC-27: Close a document

**Actor:** Document admin (the owner, or site superadmin).
**Entry point:** Document viewer → **Change status** on a `resolved` document → **archived**.

Decision 2026-11-18 (owner): commenting on a resolved document stays allowed, so a resolved document keeps its discussion open indefinitely. Closing is the admin's way to end it without hiding the outcome.

### Main flow

1. The admin opens **Change status** on a resolved document. The modal explains what **archived** does before the button is pressed.
2. On `archived` the document is *closed*: every participant with access can still open it and reads the resolved text (the document page itself renders the resolved-text view with a "This document is closed" notice and a link back to the list). Proposals, discussion and votes are no longer shown.
3. Supervisor+ still see the proposals, comments and votes for the record, but nobody, the owner included, can add a comment or a relation; proposing and voting were already refused on archived documents.
4. **archived → resolved** (admin) reopens the document to its participants; the resolve itself is not re-run and the stored resolved text and outcomes are untouched.
5. To hide a document altogether, including its resolved text, the owner deletes it (soft delete, UC-6 rules).

### API

- `GET /documents/:id/variants` answers `{ variants: [], comment_heat, closed: true }` below supervisor on an archived document.
- `GET /variants/:id`, `/comments`, `/votes`, `/relations` answer 403 `This document is closed` below supervisor; `POST /variants/:id/comments` and `/relations` answer 422 for everyone.
- `GET /documents/:id/resolved-text` and `GET /documents/:id` are unchanged (viewer+).
- `VALID_TRANSITIONS.archived = ['resolved']`.

**Tests:** AG5 (`tests/api.test.js`), `tests/e2e/lifecycle.spec.js`; manual rows in `manual-validation.md`.

---

## UC-28: Reopen voting — what happens to recorded tallies

**Actor:** Document admin.
**Entry point:** **Change status** on a `voting` document → **open** (editing resumes for proposers).

Decision 2026-11-18 (owner): the admin chooses, every time, between clearing the tallies recorded in final voting and keeping them with the tallied proposals locked against editing, so a later resolve never applies new text to old numbers.

### Rules

- The status modal shows the choice (radio, *Clear* preselected) whenever a voting document goes back to open. The server requires `tallies: 'clear' | 'keep'` only when at least one proposal carries a tally and answers 422 `{ error, tallied: n }` otherwise.
- **clear** sets `final_yes/no/abstain` to NULL on every tallied proposal of the document; the final-vote log keeps the history.
- **keep** leaves the numbers; `PATCH /variants/:id` answers 422 "locked" for a tallied proposal and the proposal page shows a *Locked* note instead of **Edit** (withdrawing stays possible). The lock lifts when the tallies are cleared on a later reopen.
- The choice is written into the `document_status_changed` metadata (`tallies`).
- Unhiding a proposal once the document is `resolved` or `archived` is refused (422): a hidden proposal was skipped by the resolve and must not reappear as a live pending proposal.

**Tests:** AG2–AG4 (`tests/api.test.js`), `tests/e2e/lifecycle.spec.js`.

---

## UC-29: Edit the text of a draft

**Actor:** Document editor or admin.
**Entry point:** **Edit text** in the document header, shown only while the document is a `draft`.
**Preconditions:** no proposal exists on the document (proposals anchor to character offsets, so the text is frozen once the first one is made).

### Main flow

1. The modal loads the full text — for an auto-paged document the paged markdown (`*Page N*` markers and numbered lines, the same form **Copy** uses), otherwise the plain text, one stored line per line.
2. The editor fixes line breaks and page markers until the line numbers match the printed source, and saves.
3. `PUT /documents/:id/text` re-splits the text with the document's fixed `lines_per_page` (or `auto`, with `keep_unnumbered` as on creation), replaces every stored line, updates `total_pages/lines/chars` and logs `document_updated` with `{ text: true, lines_before, lines_after }`. The reader re-renders; an auto-paged save reports skipped and renumbered lines like creation does.

### Alternative flows

- Not a draft → 422 "The text can only be edited while the document is a draft"; the button is not rendered.
- Proposals exist (also after `open → draft`) → 422 `{ proposals: n }` pointing to **Copy**; nothing is written.
- Below editor → 403; empty text → 400; the size and page caps of creation apply (400).

**Tests:** AH1–AH5 (`tests/api.test.js`), `tests/e2e/lifecycle.spec.js`. The `skip_empty_pages` setting: AH6 and the same spec.

---

## UC-30: Markdown look in the reader

**Actor:** Any reader.

The stored text is plain; the reader only dresses it. A line starting with `#` to `####` and a space renders as a heading (larger, bold, four sizes), `**bold**`/`__bold__` as bold and `*italic*`/`_italic_` as italic (underscore italics only between non-word characters, so `snake_case_name` and `2*3*4` stay as they are). A `<br>` inside a line (also `<br/>`, `<br />`) breaks the display there, so one numbered line can run over two screen lines; in the paged markdown (import, **Edit text**, **Copy**, the markdown export) the same break is written as a line ending with a backslash, the markdown hard break, continued on the next unnumbered line, which the importer joins with `<br>` and the exporter writes back as the two-line form. The markers remain in the line, dimmed, so what is on screen is exactly the stored text: selections, proposal anchors (`char_start`/`char_end`), diffs and the resolved text are unchanged, and a selection that starts inside a bold or italic run still maps to the stored characters (`resolveSelectionOffset` sums the text nodes before the selection within the line).

**Tests:** `tests/e2e/markdown.spec.js`.

---

## UC-31: Export proposals and text

**Actor:** Any signed-in reader who can open the document; the markdown export needs document admin (owner, superadmin). Visitors (anonymous viewing) get no Export menu — the proposals stay readable on the page, but not as a file (UC-35).
**Entry point:** **Export** in the document header, right of **Change status**, opens an inline menu.

### Main flow

- **All proposals (CSV)** / **My proposals (CSV)**: one row per visible proposal (hidden and withdrawn ones are not listed, the same set as the proposal list), semicolon-separated UTF-8 with BOM so a Norwegian Excel opens it directly. The first ten columns are the submission form of a programme committee: *Jeg sender inn forslag som* (always "Enkeltmedlem(mer)"), *Ditt navn / navn på forslagsstillere* (display name), *Din forening* (organisation), *Jeg sender inn forslag på vegne av* ("Meg selv"), *Kapittel i programmet* (the document title), *Type endring* (Endre / Legge til / Stryke from the operation), *Fra linje nummer*, *Til linje nummer* (blank for an addition), *Skriv inn ditt endringsforslag* (`Endre fra: "…" til: "…"`, the added text, or `Stryke: "…"`), *Eventuell begrunnelse til redaksjonskomiteen* (rationale). Then *Forslag nr.*, *Tittel*, *Status*. A point insert at the end of a line gets its line from the text (the list API reports none for it).
- **Text as markdown**: the stored text as `<title>.md`, in the paged form for an auto-paged document (the same text **Copy** uses).

Files are built in the browser from `GET /documents/:id/variants` and `GET /documents/:id/text`; the menu closes on Escape or a click elsewhere. Cells starting with `=`, `+`, `-`, `@` are prefixed with `'` (formula injection).

**Tests:** `tests/e2e/export.spec.js`; the visitor case in `tests/e2e/anonymous.spec.js`.

---

## UC-32: Improvement suggestions

**Actor:** Any signed-in user (sending); site superadmin (reading).
**Entry point:** the floating **Suggest improvements?** button in the lower right corner of every page (above the phone bottom bar on a document page); **Feedback** in the header navigation, right of **Activity**, superadmin only.

### Main flow

1. The user clicks the button; a modal asks for a title and the suggestion, with **Send** and **Cancel**. Both fields are required (title ≤ 200, text ≤ 5 000 characters).
2. `POST /api/suggestions` stores the suggestion with the sender and the app location it was sent from (`page`, the `#/…` hash); a toast thanks the user. At most 10 suggestions per user per hour (429).
3. A superadmin opens **Feedback** (`#/feedback`): every suggestion, newest first, with title, sender name, organisation, time, location and text. **Download markdown** saves `votetext-feedback-<date>.md` with one `##` section per suggestion.

### Notes

- Suggestions are site-level, not document activity, so nothing is written to `activity_log`; the `suggestions` table is the record (schema section 13).
- Anonymous visitors see no button (401 on the route); users below superadmin get 403 on the list.

**Tests:** AI1–AI3 (`tests/api.test.js`), `tests/e2e/feedback.spec.js`.

---

## UC-35: Visitor on a public document

**Actor:** A visitor (not signed in) on a document with `allow_anonymous_view` on; the same person after signing in.
**Entry point:** any document link while signed out (UC-34 line links included).

### Main flow

1. The visitor reads the text and the proposals as a `viewer`. The header shows no **Export** menu (UC-31), and the sidebar has no **Propose** button.
2. While the document is **open**, the sidebar header (and the phone bottom bar) carries **Propose a change** instead. Pressing it remembers the document and opens the login card, whose subtitle reads *To propose changes, log in or create a profile: enter your email to get a login code* — the code creates the profile for a new address, there is no separate sign-up step.
3. After the code the browser returns to the same document. The visitor is now a signed-in reader: **Export** appears, **Propose a change** is gone, and **Propose** appears only once their access level allows it (an access record or the document's `default_access`).

### Access rule

A signed-in user without an access record falls back to `default_access`; when that is unset, a document with `allow_anonymous_view` gives them `viewer`, so signing in never shows less than the visitor saw — and no more: `resolveAccessLevel()` marks the fallback (`req.visitorView`), the document payload is trimmed as for a visitor (no `resolved_text`, `owner_organization` or full settings), and the per-document activity feed and the resolved text answer 403 as they would to a visitor. A `default_access` of `viewer` is a membership and gets the full reader payload. Drafts are unchanged (editor+ record required). The rule lives in `resolveAccessLevel()` only.

### Names shown to visitors

A reader without a session sees who took part only as an initial: proposer names on the cards and the proposal page, comment and reply authors, and the author of a hand-made relation (forks record none) are replaced by the first letter and five asterisks (`sverre sal` → `s*****`, the same length for every name), and the proposer's organisation is dropped. The masking is done on the server (`maskAuthors()` in `middleware/access.js`, `maskName()` in `lib/text.js`) on the proposal list, the proposal, its relations and its comments — the same rule for a proposal opened through its own anonymous share link (UC-17). The document owner's name in the document panel stays. A signed-in reader, with or without an access record, sees the real names: the point is to make people sign up with an email. Hovering a masked name shows *Log in to see who proposed this* / *Log in to see who wrote this*. Hidden comments keep their empty author. *(Owner's decision 2026-12-19, after a member asked that visitors should not see who proposes and comments.)*

### Notes

- In `voting`, `final_voting`, `resolved` and `archived` the button is not shown: a new member could not propose there either.
- The button cannot know whether the document will let the new member propose: without a `default_access` of `proposer` or `voter`, or an invitation, the returning reader is a viewer and still sees no **Propose**. The hint therefore promises only that proposing needs a login or a profile. Showing the button only when `default_access` allows proposing would need that value in the visitor payload — an owner's call.
- The hint is cleared as soon as the router leaves `#/login` without a login, so the header **Log in** shows the plain subtitle afterwards.
- Norwegian: *Foreslå en endring*; the login hint is translated the same way (`public/i18n.js`).

**Tests:** Y8b (`tests/api.test.js`: viewer fallback, trimmed payload, 403 on activity and resolved text, `default_access: viewer` gives the full payload, anonymous viewing off gives 403), Y8c (masked names on the list, the proposal and the comments for anonymous; real names for a member), `maskName` in `tests/unit.test.js`, `tests/e2e/anonymous.spec.js` (visitor path and return, Norwegian, hint cleared, no button while voting, masked names with tooltips and real names after signing in), the phone bar in `tests/e2e/mobile.spec.js`.

---

## UC-36: Voice studio — a hidden recording page for a voice actor

**Actor:** a voice actor (or the owner) who has the studio link; the owner switches the page on and off from the laptop.
**Entry point:** `/studio/<token>/?scenario=oslo&lang=no` — the URL that `npm run studio -- on` prints. Nothing in the app links to it.
**Preconditions:** the `STUDIO` token file exists in the server's data directory (`scripts/studio.sh on`); a desktop browser over HTTPS with a microphone; the site is not locked down.

**Main flow**

1. The actor opens the link. The page lists the chapters of the chosen scenario and language with a recorded count per chapter, and opens on the first beat without a take. Labels follow `?lang=` (Norwegian by default).
2. The beat card shows the chapter, the beat number, the take's file name, the text to read in large type, the screen cue and a target length from the word count (about 2.3 words per second).
3. **Record** (or `R`) opens the microphone once — echo cancellation, noise suppression and auto gain off — and shows a level meter. **Stop** ends the take: the page trims the silence at both ends to half a second, resamples to 48 kHz if the browser recorded at another rate, encodes 16-bit mono WAV, draws the waveform and reports the length against the target («god lengde», «litt raskt lest», «litt sakte lest») and the level («for sterkt signal», «svakt signal»).
4. **Spill av** (`P`) plays the take through Web Audio; **Ta på nytt** discards it; a **Last ned filen** link offers the WAV locally. A take with no sound at all («Ingen lyd tatt opp») cannot be saved.
5. **Lagre og gå videre** (`S`) uploads the take to the server, marks the beat green in the chapter list, updates the progress («12 av 51 innspilt») and opens the next beat without a take. Arrow keys and the chapter list move between beats; a beat with a take on the server shows its length and can be replayed or re-recorded.
6. The owner runs `npm run studio -- pull oslo no`: the takes land in `tutorial/out/oslo/audio/no/`, and `npm run tutorial -- all --scenario oslo --lang no --burn` builds the video as in `specs/tutorial-norwegian-recording.md`. `npm run studio -- off` removes the page.

**Rules**

- The page, its assets, `beats.json`, `takes.json` and the take routes exist only while the token file exists and the first path segment equals its content (SHA-256 digests compared in constant time, so neither the answer nor its timing tells the token's length). Otherwise the request falls through like any unknown URL: a GET gets the app shell, with the microphone still blocked by the site's `Permissions-Policy`; uploads get a 404. Switching off is immediate and needs no restart; the file survives deploys; the lockdown (UC-35's sibling, `scripts/lockdown.sh`) closes the studio too.
- Studio responses carry `Permissions-Policy: microphone=(self)`, `Cache-Control: no-store` and `X-Robots-Tag: noindex`. The CSP is unchanged: no inline script, playback through Web Audio rather than `blob:` URLs.
- An upload is accepted only for a file name that `beats.json` lists for that scenario and language, as 16-bit PCM mono WAV at 44.1 or 48 kHz, between 0.3 s and 5 minutes, up to 40 MB (413 above; nginx must allow that size under `/studio/` — the hardened template and `ops/notes/server-admin.md` § 7 carry the block, the default is 1 MB). The samples are stored behind a canonical 44-byte header (any other chunks the sender put in front are dropped), written to a temporary file and renamed into place, replacing an earlier take of the same beat; a failed write removes the temporary file. Takes are stored under `data/studio/<scenario>/<lang>/` and never served without the token.
- `src/studio/beats.json` is a committed derivative of the four script files (`npm run studio:beats`); a unit test fails when it is stale. The server never reads `specs/` or `tutorial/`, which the deploy does not ship.
- The page is a dev-and-operations tool, not part of the member interface: its labels live in `src/studio/studio.js`, not in `public/i18n.js`, and its server errors are excluded from the interface-dictionary contract.

**Limits.** Only the token protects the page: anyone with the link reads the narration texts (public in the videos) and can upload takes within the caps. A studio recording through an audio interface and a DAW still beats a browser take; the page is for a home studio or a session where names, pacing and format matter most.

**Tests:** AK1–AK6 (`tests/api.test.js`: off, empty token file and wrong tokens of every length behave like an unknown URL, headers and assets, store/list/replay/replace, every rejection incl. prototype keys and truncated or empty bodies, the canonical header for a take with extra chunks, the 40 MB cap, lockdown), `wavInfo`/`encodeWav` and the beats sync in `tests/unit.test.js`, the page contract in `tests/frontend.test.js`, `scripts/studio.sh` in `tests/deploy.test.js`, `tests/e2e/studio.spec.js` (chapters, beat text, progress, recorded mark, English labels, scenario switch, keyboard, off state) and `tests/e2e/studio-record.spec.js` in the `studio` Playwright project (Chromium with a fake microphone: play a stored take, then record, stop, re-record, save; the stored file is 48 kHz mono 16-bit).

---

## Planned / future use cases

No planned use case is open: every specced use case is implemented and covered by API and browser tests (`specs/test-plan.md`). Open decisions live in `plan-update.md` as Q34 (visitor access to the resolved text, who may take the paged markdown, a server gate for final voting, a proposal count on the list cards); the deferred interface items are listed under *Coverage and UX pass (2026-12-24)* there.
