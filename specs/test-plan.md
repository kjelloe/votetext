# VoteText — Test Plan

> Automated: `npm test` runs five files — `tests/api.test.js` (integration, isolated SQLite DB on port 3099),
> `tests/unit.test.js` (pure helpers in `src/lib/text.js`, plus the tutorial-script cue contract and the `tutorial/lib` parser, WAV-track, subtitle and recorded-take helpers), `tests/frontend.test.js` (cross-file JS contracts) and
> `tests/migrate.test.js` (schema migration from historical snapshots) and `tests/deploy.test.js` (contracts between `scripts/deploy.sh`, the cloud-init templates and the shipped tutorial videos).
> Browser: `npm run test:e2e` runs the Playwright suite (own server on port 3001).
> Manual UI: open `http://localhost:3000` after `npm run dev` and follow the flows below.

---

## Group A — Authentication

| ID | Scenario | Expected |
|----|----------|----------|
| A1 | POST `/auth/request-otp` with valid email | 200, OTP code stored in `otp_codes` table |
| A1b | POST `/auth/request-otp` with `lang: "no"` | 200, code stored; the Norwegian mail text is covered by the `otpMail` unit test |
| A2 | POST `/auth/request-otp` with missing/invalid email | 400 |
| A3 | POST `/auth/verify-otp` with correct code | 200, `session_id` cookie set, user object returned |
| A4 | POST `/auth/verify-otp` with wrong code | 401 |
| A5 | POST `/auth/verify-otp` with already-used code | 401 |
| A6 | GET `/auth/me` with valid cookie | 200, user object |
| A7 | GET `/auth/me` with no cookie | 401 |
| A8 | POST `/auth/logout` | 200, cookie cleared, subsequent `/me` returns 401 |
| A9 | OTP rate limit: 5 requests per email per 15 min | 6th request returns 429 |
| A10 | POST `/auth/profile` — update display_name, organization | 200, changes persisted |

---

## Group B — Document Import

| ID | Scenario | Expected |
|----|----------|----------|
| B1 | POST `/documents` with plain text | 201, `document_lines` rows created |
| B2 | Char offsets are contiguous and cover full text length | `char_offset_end` of last line equals `total_chars` − 1 |
| B3 | Page breaks occur at correct line intervals | Lines per page matches `settings.lines_per_page` |
| B4 | GET `/documents/:id/lines?page=2` | Returns lines for page 2 only |
| B4b | GET `/documents/:id/lines?line=N` | 200 with `page` = the page holding line N and that page's lines; the last line maps to the last page; unknown N → 404 `Line not found` |
| B5 | POST `/documents` with text exceeding `MAX_DOCUMENT_CHARS` | 400 |
| B6 | POST `/documents` without title | 400 |
| B7 | POST `/documents` without text | 400 |

---

## Group C — Variants

| ID | Scenario | Expected |
|----|----------|----------|
| C1 | Create `replace` variant with valid range | 201, `status = pending` |
| C2 | Create `insert` variant (char_start = char_end) | 201 |
| C3 | Create `delete` variant | 201 |
| C4 | Create variant with char_end > total_chars | 400 |
| C5 | Create variant with char_end < char_start | 400 |
| C6 | Create two overlapping variants | Both 201; `overlaps` relation auto-created |
| C7 | PATCH variant while pending, by proposer | 200 |
| C8 | PATCH variant by non-proposer | 403 |
| C9 | PATCH variant that is not pending | 422 |
| C10 | DELETE (withdraw) variant by proposer | 200, `status = withdrawn` |
| C11 | GET `/documents/:id/variants` | 200, withdrawn and hidden variants excluded |
| C12 | Propose variant on `draft` document | 201 (allowed) |

---

## Group D — Variant Relations

| ID | Scenario | Expected |
|----|----------|----------|
| D1 | POST `/variants/:id/relations` with valid relation | 201 |
| D2 | POST with duplicate relation | 409 |
| D3 | POST with self-relation | 400 |
| D4 | POST with invalid `relation_type` | 400 |
| D5 | POST with `to_variant_id` from different document | 422 |
| D6 | GET `/variants/:id/relations` | 200, both sides of relation returned |

---

## Group E — Voting

| ID | Scenario | Expected |
|----|----------|----------|
| E1 | POST `/variants/:id/vote` with value 1 | 200, `votes_for` increments |
| E2 | POST same variant again with value -1 | 200, `votes_for` = 0, `votes_against` = 1 (upsert) |
| E3 | POST with value 0 (abstain) | 200, `votes_abstain` increments |
| E4 | POST with invalid value (e.g., 2) | 400 |
| E5 | DELETE `/variants/:id/vote` | 204, tallies decremented |
| E6 | GET `/variants/:id/votes` | 200, vote list + tallies |
| E7 | Cast vote on document with status `resolved` | 422 |
| E8 | Two different users vote on same variant | Both 200, count = 2 |

---

## Group F — Comments

| ID | Scenario | Expected |
|----|----------|----------|
| F1 | POST top-level comment | 201 |
| F2 | POST reply to top-level comment | 201, `parent_comment_id` set |
| F3 | POST reply to a reply (3rd level) | 422 |
| F4 | GET `/variants/:id/comments` | 200, top-level comments with `replies` array |
| F5 | PATCH comment within 30-min window by author | 200 |
| F6 | PATCH comment by non-author | 403 |
| F7 | DELETE comment by author | 204, comment hidden |
| F8 | DELETE comment by document admin | 204 |
| F9 | DELETE comment by non-author, non-admin | 403 |

---

## Group G — Access Control

| ID | Scenario | Expected |
|----|----------|----------|
| G1 | `viewer` tries to POST a variant | 403 |
| G2 | `commenter` tries to POST a variant | 403 |
| G3 | `proposer` can POST a variant | 201 |
| G4 | Upgrade user from `viewer` to `proposer` | 200 |
| G5 | Block user → blocked user GET document | 403 |
| G6 | Unblock user → user can GET document again | 200 |
| G7 | Unauthenticated GET on document with `allow_anonymous_view = false` | 403 |
| G8 | Unauthenticated GET on document with `allow_anonymous_view = true` | 200 |
| G9 | DELETE `/documents/:id/access/:userId` | 204, access revoked |
| G10 | Non-owner tries to DELETE document | 403 |
| G11 | GET `/variants/:id/comments` on private document without auth | 403 |
| G12 | GET `/variants/:id/votes` on private document without auth | 403 |
| G13 | GET `/variants/:id/relations` on private document without auth | 403 |
| G14 | DELETE `/documents/:id` | 200; the document is soft-deleted and a subsequent GET → 404 |

---

## Group H — Document Status Lifecycle

| ID | Scenario | Expected |
|----|----------|----------|
| H1 | `draft → open` | 200 |
| H2 | `draft → voting` (invalid skip) | 422 |
| H3 | `open → voting` | 200 |
| H4 | `open → draft` (rollback) | 200 |
| H5 | `voting → resolved` | 422 while any voteable proposal lacks a tally (resolve gate, see AA11); 200 once they are marked not voting |
| H6 | `resolved → archived` | 200 |
| H7 | `archived → any` | 422 (no further transitions) |
| H8 | Vote on `resolved` document | 422 |
| H9 | Propose variant on `archived` document | 422 |
| H10 | `POST /status { status: 'voting', countdown_minutes: 5 }` on open doc | 200, status stays `open`, `voting_scheduled_at` set ≥5 min from now |
| H11 | `GET /documents/:id` after scheduling | 200, `voting_scheduled_at` field present and set |
| H12 | `POST /status { cancel_schedule: true }` with active schedule | 200, `voting_scheduled_at` = null |
| H13 | `POST /status { cancel_schedule: true }` with no active schedule | 422 |
| H14 | Auto-transition: set `voting_scheduled_at` to past, then `GET /documents/:id` | 200, status = `voting`, `voting_scheduled_at` = null |
| H15 | `POST /status { status: 'voting', countdown_minutes: 0 }` | 200, status = `voting` immediately, `voting_scheduled_at` = null |

---

## Group I — Activity Feed

| ID | Scenario | Expected |
|----|----------|----------|
| I1 | GET `/activity` — default feed | 200, all activity on documents user owns or has access to, reverse chronological |
| I2 | GET `/activity?mine=true` — filtered feed | 200, only actions performed by the requesting user |
| I3 | GET `/documents/:id/activity` | 200, `document_created` action present |
| I4 | Pagination: `?page=2` | 200, second page of results |
| I5 | `GET /activity?since=<iso>` (the poll, Phase W.5) | 200, only rows newer than `since`, up to 100; `since` equal to the newest row → `[]`; a malformed value is ignored and the normal page is returned |

---

## Group J — Client Config Delivery

| ID | Scenario | Expected |
|----|----------|----------|
| J1a | GET `/auth/config` without a session — the login page's copy of the settings | 200, same keys, `tutorial_videos` an array of `/video/votetext-(tutorial|howto-propose)[-<scenario>]-<lang>.subtitled.mp4` URLs, no `user` |
| J1 | GET `/auth/me` — response includes `config` | 200, `config.toast_dismiss_seconds` (number), `config.voting_countdown_default_minutes` (number), `config.default_lang` = `en` with `DEFAULT_LANG` unset, `proposal_context_lines` (number) |
| J1b | GET `/auth/config` with `DEFAULT_LANG=no`, then `sv`, then unset | `default_lang` `no`, then `en` (unknown values fall back), then `en` |

---

## Group K — Review View & Conflict Resolution

| ID | Scenario | Expected |
|----|----------|----------|
| K1 | PATCH `/variants/:id/review-status { status: 'conflict' }` — owner on voting doc | 200, `status = conflict` |
| K2 | PATCH `/variants/:id/review-status { status: 'rejected' }` — change from prior status | 200, `status = rejected` |
| K3 | PATCH `/variants/:id/review-status { status: 'pending' }` — restore to voting | 200, `status = pending` |
| K4 | PATCH `/variants/:id/review-status { status: 'not_applicable' }` | 200, `status = not_applicable` |
| K5 | PATCH with `status: 'approved'` (not in allowed list) | 400 |
| K6 | PATCH on variant in a non-voting document (e.g., archived) | 422 |
| K7 | PATCH by user with only `viewer` access | 403 |
| K8 | PATCH `/variants/:id/conflict-order { vote_order: 1 }` — owner on voting doc | 200, `vote_order = 1` |
| K9 | PATCH `/variants/:id/conflict-order { vote_order: null, parent_variant_id: N }` — make child with explicit null | 200, `parent_variant_id` set, `vote_order` null |
| K10 | PATCH with `parent_variant_id` pointing to a child (3-level nesting) | 400 |
| K11 | PATCH with self as parent | 400 |
| K12 | PATCH conflict-order on non-voting doc | 422 |
| K13 | PATCH conflict-order by viewer | 403 |
| K14 | POST `/documents/:id/status { status: 'final_voting' }` — voting doc → 200 | 200, `status = final_voting` |
| K15 | POST `/documents/:id/status { status: 'voting' }` — final_voting → voting (rollback) → 200 | 200, `status = voting` |

---

## Group L — Final Voting

| ID | Scenario | Expected |
|----|----------|----------|
| L1 | PATCH `/variants/:id/final-vote { yes: 12, no: 3, abstain: 2 }` — editor on final_voting doc | 200, `final_yes = 12`, `final_no = 3`, `final_abstain = 2` |
| L2 | PATCH partial update `{ yes: 15 }` — other fields preserved | 200, `final_yes = 15`, `final_no = 3`, `final_abstain = 2` |
| L3 | PATCH with negative count `{ yes: -1 }` | 400 |
| L4 | PATCH `/variants/:id/final-vote` on doc not in `final_voting` | 422 |
| L5 | PATCH `/variants/:id/final-vote` by viewer | 403 |
| L6 | PATCH `/documents/:id/doc-vote { yes: 42, no: 1, abstain: 3 }` — editor on final_voting doc | 200, fields stored on document |
| L7 | PATCH `/documents/:id/doc-vote` on doc not in `final_voting` | 422 |
| L8 | PATCH `/documents/:id/doc-vote` by viewer | 403 |

---

## Group M — Gap Fixes (voting lifecycle guards)

| ID | Scenario | Expected |
|----|----------|----------|
| M1 | PATCH variant (proposer self-edit) while doc in `voting` | 422 |
| M2 | POST `/variants/:id/vote` while doc in `final_voting` | 422 |
| M3 | PATCH `/variants/:id/review-status` in `final_voting` | 200, status updated |
| M4 | PATCH `/review-status` with `rejected`/`not_applicable`/`withdrawn` — clears `vote_order` | 200, `vote_order = null` |
| M5 | POST `/documents/:id/status → resolved` — runs `resolveVariants()` | 200, `status = resolved`; variants with yes > no → `approved` |
| M6 | GET variant after resolve — yes > no variant | `status = approved` |

---

## Group N — Auto-assign child `vote_order`

| ID | Scenario | Expected |
|----|----------|----------|
| N1 | PATCH `/variants/:id/conflict-order { parent_variant_id: N }` — no `vote_order` sent | 200, `vote_order = 1` (auto-assigned as first child) |
| N2 | PATCH same endpoint with `{ vote_order: null, parent_variant_id: null }` — explicit null | 200, `vote_order = null`, `parent_variant_id = null` (explicit null honoured, no auto-assign) |

---

## Group O — Share Proposal

| ID | Scenario | Expected |
|----|----------|----------|
| O1 | GET `/variants/:id` — anonymous on non-public doc, share disabled | 403 |
| O2 | PATCH `/variants/:id/share` by non-proposer | 403 |
| O3 | PATCH `/variants/:id/share { allow_anonymous_share: 1 }` by proposer | 200, field updated |
| O4 | GET `/variants/:id` — anonymous after share enabled | 200, variant returned |
| O5 | PATCH `/variants/:id/share { allow_anonymous_share: 0 }` — disable | 200, field cleared |

---

## Group P — Draft Document Restriction

| ID | Scenario | Expected |
|----|----------|----------|
| P1 | GET `/documents/:id` — draft doc, viewer access | 403 |
| P2 | GET `/documents` — draft doc not visible in non-editor user's list | absent from list |
| P3 | GET `/documents/:id` — draft doc, owner | 200 |
| P4 | GET `/documents/:id` — draft doc, anonymous with allow_anonymous_view=true | 403 (draft always blocked) |

---

## Group Q — Final Vote Log

| ID | Scenario | Expected |
|----|----------|----------|
| Q1 | GET `/variants/:id/final-vote-log` — no auth | 401 |
| Q2 | GET `/variants/:id/final-vote-log` — viewer | 403 |
| Q3 | GET `/variants/:id/final-vote-log` — owner on resolved doc | 200, entries with `recorded_at` (unix ms) and `user_name` present |

---

## Group R — Resolved Text

| ID | Scenario | Expected |
|----|----------|----------|
| R1 | GET `/documents/:id/resolved-text` — no auth | 401 |
| R2 | GET `/documents/:id/resolved-text` — invited viewer during `final_voting` | 403 (preview stays supervisor+ until resolved) |
| R3 | GET `/documents/:id/resolved-text` — `final_voting` doc, editor | 200, `text` string, `resolved_at: null`, `doc_vote_passed: null` |
| R4 | GET `/documents/:id/resolved-text` — doc in `open` status | 422 |
| R5 | POST `/documents/:id/status` `{ status: 'resolved' }` | 200, response doc has `resolved_text` and `resolved_at` set |
| R6 | GET `/documents/:id/resolved-text` — resolved doc, owner | 200, `resolved_at` present, `doc_vote_passed: null` (no doc vote recorded), approved variant text present in `text` |
| R7 | GET `/documents/:id/resolved-text` — resolved doc, invited viewer | 200 with stored text (US-10: any participant reads the outcome) |

---

## Group S — Copy Document Data (UC-6)

| ID | Scenario | Expected |
|----|----------|----------|
| S1 | POST `/documents/:sourceId/copy-data { target_doc_id, copy_variants: true }` — owner of both | 200, `copied.variants` > 0; copied variants exist on target with `status = pending` |
| S2 | Copy with `copy_votes: true` | 200, votes copied; target variant tallies match source |
| S3 | Copy with `copy_comments: true` | 200, comments and replies copied; reply parent remapped to new comment id |
| S4 | Source has a withdrawn variant | Withdrawn variant not copied |
| S5 | `copy_votes: true` without `copy_variants` | 200, nothing copied (`copied` all 0) |
| S6 | `target_doc_id` not owned by requester | 403 |
| S7 | `target_doc_id` does not exist | 404 |
| S8 | Requester lacks admin access on source document | 403 |

---

## Group T — Majority Thresholds (UC-17)

| ID | Scenario | Expected |
|----|----------|----------|
| T1 | Create doc in `voting` status with one variant (owner) | 200, `threshDocId` and `threshVarId` captured |
| T2 | `PATCH /variants/:id/threshold { majority_threshold: 'absolute' }` — viewer | 403 |
| T3 | `PATCH /variants/:id/threshold { majority_threshold: 'half_and_half' }` — owner | 400 |
| T4 | `PATCH /variants/:id/threshold { majority_threshold: 'two_thirds' }` — owner | 200, `variant.majority_threshold = 'two_thirds'` |
| T5 | `GET /variants/:id` | 200, `majority_threshold` persists |
| T6 | `PATCH /documents/:id { settings: { majority_threshold: 'consensus' } }` | 400 |
| T7 | `PATCH /documents/:id { settings: { majority_threshold: 'absolute' } }` | 200, settings updated |
| T8 | Move doc to `final_voting`, record 2/2/2 tally, resolve — variant has `two_thirds` threshold | variant.status = `rejected` (3×2=6 < 2×6=12) |

---

## Group U — Fork Variant (UC-16)

| ID | Scenario | Expected |
|----|----------|----------|
| U1 | Create open doc with a variant | 200, `forkDocId` and `forkVarId` captured |
| U2 | `POST /variants/:id/fork` — unauthenticated | 401 |
| U3 | `POST /variants/:id/fork` on a draft document | 422 |
| U4 | `POST /variants/:id/fork` by viewer | 403 |
| U5 | `POST /variants/:id/fork` by owner (open doc) — valid body | 201, new variant returned |
| U6 | Forked variant title pre-filled from original | `new_title` matches `"Your variant of …"` prefix |
| U7 | `GET /variants/:newId/relations` | 200, `based_on` relation to original present |
| U8 | `POST /variants/:id/fork` on voting doc by viewer | 403 |
| U9 | `POST /variants/:id/fork` on voting doc by editor | 201 |

---

## Group W — Supervisor Role (UC-19)

> `supervisor` sits between `voter` and `editor`. Manages the voting process
> (review, conflicts, tallies, voting-cycle transitions, invites up to own level)
> without document-editing rights. See `specs/use-cases.md` § UC-19.

| ID | Scenario | Expected |
|----|----------|----------|
| W1 | Setup: draft doc, invite supervisor, supervisor GET draft doc | 403 (draft stays editor+) |
| W2 | GET `/documents/:id` as supervisor | 200, `my_access_level = 'supervisor'` |
| W3 | PATCH `/documents/:id` (edit title) as supervisor | 403 |
| W4 | POST `/access` — supervisor invites new user at `supervisor` | 201 (cap allows own level) |
| W5 | POST `/access` — supervisor grants `editor` | 403 (above own level) |
| W6 | POST `/access` — supervisor re-invites user with existing record | 403 (upsert = modification, admin only) |
| W7 | PATCH/DELETE `/access/:userId` as supervisor | 403 both; GET `/access` → 200 |
| W8 | POST `/status` open→voting as supervisor | 200 |
| W9 | review-status + conflict-order as supervisor | 200 both |
| W10 | Fork during voting as supervisor | 201 |
| W11 | PATCH `/variants/:id/threshold` as supervisor | 200 |
| W12 | POST `/status` voting→final_voting as supervisor | 200 |
| W13 | final-vote, final-vote-log, doc-vote, resolved-text as supervisor | 200 all |
| W14 | POST `/status` final_voting→resolved as supervisor | 200 |
| W15 | POST `/status` resolved→archived as supervisor | 403 (admin only) |
| W16 | PATCH `/documents/:id` `settings.default_access = 'supervisor'` | 400 (default_access capped at voter) |

---

## Group X — Moderation (UC-18)

> Supervisor+ can hide/unhide variants and comments; `comments.hidden_by`
> distinguishes reversible moderator hides from permanent author deletes.
> Superadmin manages `users.is_protected`. See `specs/use-cases.md` § UC-18.

| ID | Scenario | Expected |
|----|----------|----------|
| X1 | Setup: open doc, supervisor + voter invited, variant + voter comment created | 201s; sessions established |
| X2 | POST `/variants/:id/hide` as voter | 403 |
| X3 | POST `/variants/:id/hide` as supervisor | 200, `is_hidden = 1`, `variant_hidden` in activity_log |
| X4 | GET `/variants/:id` on hidden variant | voter → 404; supervisor → 200 with `is_hidden = 1` |
| X5 | GET `/documents/:id/variants` after hide | hidden variant absent from listing |
| X6 | GET `/documents/:id/moderation` | voter → 403; supervisor → 200, lists hidden variant |
| X7 | POST `/variants/:id/unhide` as supervisor | 200, `is_hidden = 0`; voter GET → 200 again; second unhide → 422 |
| X8 | POST `/comments/:id/hide` — voter then supervisor; both re-fetch thread | voter → 403; supervisor → 204; voter sees placeholder (`is_hidden = 1`, empty text/author), supervisor sees full text |
| X9 | POST `/comments/:id/unhide` — voter then supervisor | voter → 403; supervisor → 204; text restored for voter |
| X10 | Author DELETE own comment, then supervisor unhide | 204; `hidden_by` NULL; gone from thread and moderation list; unhide → 422 |
| X11 | Doc admin DELETE another user's comment | 204; `hidden_by` set; appears in moderation list; unhide → 204 |
| X12 | GET `/api/users` as non-superadmin | 403 |
| X13 | Superadmin lists users, toggles `is_protected` on/off | 200s; `user_protected` logged; protected user absent from `/auth/search`, searchable again after unprotect |

---

## Group V — HMAC Session Signing

> Session cookies carry `sessionId.hmac` where the HMAC-SHA256 signature (keyed by
> `SESSION_SECRET`) is verified in `optionalAuth` before any DB lookup. Tampered or
> unsigned cookies never reach the sessions table.

| ID | Scenario | Expected |
|----|----------|----------|
| V1 | GET `/auth/me` with a properly signed session cookie | 200; cookie value contains `.` separator |
| V2 | GET `/auth/me` with tampered signature (last char flipped) | 401 |
| V3 | GET `/auth/me` with raw session id, no signature | 401 |
| V4 | GET `/auth/me` with valid signature over a different session id | 401 |

---

## Group Y — Read-Access Matrix + Expiry (2026-07-11 hardening)

> Pins the consolidated access decision (`resolveAccessLevel` in `middleware/access.js`)
> across every document read endpoint, so refactors cannot silently reopen the
> `/lines` / `/text` / `/variants` hole. "All reads" = GET `/:id`, `/:id/lines`,
> `/:id/text`, `/:id/variants`.

| ID | Scenario | Expected |
|----|----------|----------|
| Y1 | Setup: open + draft docs, invited viewer, blocked viewer, superadmin (role via SQL) | 201s; sessions established |
| Y2 | Authenticated user with NO access record — all reads | 403 on all four |
| Y3 | Blocked user — all reads | 403 on all four |
| Y4 | Anonymous, no `allow_anonymous_view` — all reads | 403 on all four |
| Y5 | Invited viewer — all reads | 200 on all four |
| Y6 | Draft doc: viewer record → all reads + `/activity`; owner → all reads | viewer 403 everywhere; owner 200 |
| Y7 | `default_access = viewer` set | no-record user 200 on all reads of open doc; blocked user still 403; draft ignores default (403 incl. `/activity`) |
| Y8 | `allow_anonymous_view` on: anonymous reads + elevated ops | reads 200; POST `/hide` and POST `/vote` → 401 |
| Y8b | signed-in user without a record on an `allow_anonymous_view` document without `default_access` (UC-35) | GET 200 with `my_access_level: viewer` and the visitor payload (no `owner_organization`, no `settings.default_access`); POST variant → 403; `/activity` and `/resolved-text` → 403; `default_access: viewer` → full payload; `allow_anonymous_view` off → GET 403 |
| Y8c | anonymous reads of the proposal list, one proposal, its relations (a fork plus a hand-made `overlaps` relation, which records its author) and its comments on an `allow_anonymous_view` document (UC-35 names) | `proposer_name`/`author_name`/`created_by_name` match `^\S\*{5}$`, `proposer_org` null; the same reads with a member cookie carry the real names |
| Y9 | Superadmin without any access record | GET doc 200 with `my_access_level = 'admin'`; draft reads 200; hide/unhide 200; `/moderation` 200; PATCH doc 200 |
| Y10 | Verify OTP whose `expires_at` is in the past | 401 |
| Y11 | GET `/auth/me` after session `expires_at` set to past | 200 before, 401 after |

---

## Group Z — Comment Editing (UC-20)

> Authors edit within the 30-min window; editing a comment reopens the window for
> its direct replies (grace). `edited_at` is set only by author edits, never by
> moderation. Previous text is snapshotted into the activity log, not the payload.

| ID | Scenario | Expected |
|----|----------|----------|
| Z1 | Setup: open doc, voter comment, owner reply | 201s |
| Z2 | PATCH own comment within window | 200; `edited_at` set; `comment_updated` logged with `previous_text` = old text |
| Z3 | PATCH another user's comment (as doc owner) | 403 |
| Z4 | PATCH top-level comment after window (`created_at` backdated) | 422 |
| Z5 | Reply grace: reply past its own window, parent `edited_at` fresh | 200; reply `edited_at` set |
| Z6 | Reply grace expired: parent `edited_at` also backdated | 422 |
| Z7 | PATCH a hidden (author-deleted) comment | 422 |
| Z8 | Hide then unhide a comment | 204 each; `edited_at` stays NULL (marker not forgeable) |
| Z9 | GET `/variants/:id/comments` after an edit | listing exposes `edited_at`; payload never contains `previous_text` |

---

## Group AA — Review fixes (2026-10-02)

> Closes the gaps found in the 2026-10-02 review: the draft rule on variant
> sub-routes and the global feed, activity redaction, access checks on vote
> retract and relations, import limits, the withdraw guard, conflict nesting,
> the final-voting preview, the resolve gate, OTP attempts and sign-up mode.

| ID | Scenario | Expected |
|----|----------|----------|
| AA1 | Setup: draft doc with proposal + comment; open doc with four proposals (A and B overlap); voter and viewer invited | 201s; sessions established |
| AA2 | Draft doc, viewer record: GET `/variants/:id/comments`, `/votes`, `/relations`; POST `/comments` | 403 on all four; owner GET → 200 |
| AA3 | GET `/activity` as a viewer-level user on a draft | no rows for the draft doc; open-doc rows present; owner still sees the draft |
| AA4 | Activity metadata after a comment edit and invites | below supervisor: no `previous_text`, no `email`, other keys kept; owner on `/documents/:id/activity`: both present; global `/activity`: always redacted |
| AA5 | DELETE `/variants/:id/vote` — user without access; voter with no vote; voter with a vote | 403 and no log row; 204 and no log row; 204 and one `vote_retracted` row |
| AA6 | POST `/variants/:id/relations` — viewer, then voter | 403; 201 |
| AA7 | POST `/documents` — 6100 lines at 30 per page; `lines_per_page` 0, −3, `abc` | 400 (`max 200 pages`); 400 each |
| AA8 | DELETE `/variants/:id` by the proposer while the doc is `voting` | 422, status stays `pending` |
| AA9 | `conflict-order`: make B a child of A, then A a child of C; `vote_order` 0, −1, 1.5, `'first'` | 200; 400 (three levels); 400 each |
| AA10 | `final_voting` preview after A passes (10/1) and C fails (1/5) | text starts with A's replacement, C's text absent, A still `pending` (nothing written) |
| AA11 | Resolve with overlapping A and B both passing; then reject B and the untallied proposal | 422 with `overlaps: [[A, B]]`, status still `final_voting`, statuses unchanged; then 200 — A `approved`, C `rejected`, exactly one `resolved` status-change log row |
| AA12 | DELETE `/variants/:id` on the resolved doc | 422, variant stays `approved` |
| AA13 | Five wrong codes on `verify-otp`, then the real code, then a fresh code | 401 ×4, 429 on the fifth; real code → 401; fresh code → 200 |
| AA14 | `SIGNUP_MODE=invited`: unknown email, allowlisted email, allowlisted domain, existing user | unknown → 200 `Code sent` but no OTP row; the other three get an OTP row |
| AA15 | GET `/api/no-such-route`; GET `/healthz` | 404 `{ error: 'Not found' }`; 200 `{ ok: true }` |
| AA16 | POST `/documents/:id/variants` with non-integer offsets: an HTML string, `'3'`/`'5'`, 1.5, null, undefined | 400 each; no variant rows created (stored-XSS guard) |
| AA17 | B is a child of A, then A is marked rejected; D is a child of C, then C is hidden | B and D have `parent_variant_id = null`, `vote_order = null` |
| AA18 | `conflict-order` with `parent_variant_id` as a string equal to the variant's own id; B (whose only child is hidden) becomes a child | 400, nothing stored; 200 |
| AA19 | Hidden proposal as a voter: GET `/comments`, `/votes`, `/relations`; POST `/comments`, `/vote`; relations of a sibling; document and global activity | 404 on all five; hidden proposal absent from the sibling's relations and from both feeds; owner still sees everything |
| AA20 | Blocked proposer: PATCH own variant; PATCH `/share` | 403 both; share flag unchanged |
| AA21 | Four wrong codes, request a new code, one more wrong code | 401 ×4, then 429; both codes invalidated |
| AA22 | One address: 4 wrong codes for a victim + 16 for addresses with no code, then one more for the victim; victim verifies from another address | 401 ×20, then 429 "from this address"; victim's real code → 200 |
| AA23 | `RATE_LIMIT_MAX=3`: four sign-in requests from one address; email of 300+ chars; numeric code; array as email | 4th → 429 on both endpoints; 400 each |
| AA24 | Three proposals, withdraw the first, list and fetch | `proposal_num` is 2 and 3 for the remaining two — numbers are stable |
| AA26 | `POST /status { status: 'voting', countdown_minutes: 5 }` on a `final_voting` document | 400, no `voting_scheduled_at` set; the same transition without a countdown → 200 |
| AA25 | GET `/` | CSP with `default-src 'self'` and `frame-ancestors 'none'`, `X-Frame-Options: DENY`, nosniff, `Referrer-Policy: same-origin`, no `X-Powered-By` |

---

## Group AB — Activity log for previously unlogged mutations

> Seven actions added to the `activity_log` CHECK list on 2026-10-02. Each is
> written in the same transaction as the mutation and only when something changed.

| ID | Scenario | Expected |
|----|----------|----------|
| AB1 | PATCH `/variants/:id/share` on, on again, off | two `variant_share_changed` rows (1, 0) — the repeat logs nothing |
| AB2 | POST `/variants/:id/relations`, then the same again | 201 then 409; one `variant_relation_added` row with `{ to_variant_id, relation_type }` |
| AB3 | PATCH `/documents/:id/access/:userId` voter → supervisor, then supervisor again | one `user_access_changed` row `{ user_id, from: 'voter', to: 'supervisor' }` |
| AB4 | DELETE `/documents/:id/access/:userId` twice | 204 both; one `user_access_removed` row with the level that was removed |
| AB5 | Author deletes own comment twice; admin deletes another user's comment | one `comment_deleted` row; the admin delete logs `comment_hidden` instead |
| AB5b | Moderator hides a comment, then its author tries to delete it | 422; the comment is still on the moderation page |
| AB6 | POST `/copy-data` with nothing to copy, then with variants + comments | no row; then one `document_data_copied` row on the target with the source id and counts |
| AB7 | DELETE `/documents/:id` | 204; one `document_deleted` row `{ title }`; the document's activity leaves the feed |

---

## Group AC — Security hardening 2026-10-21 (site roles, caps, companions)

> Fixtures: alice (creator, owner of "AC doc", open), acuser (voter), acsup (supervisor),
> acblocked (commenter, later blocked), acsuper (superadmin via direct `UPDATE users`).

| # | Test | Expected |
|---|------|----------|
| AC1 | Setup | open doc, three invited users logged in, one proposal |
| AC2 | Plain user creates / copies | `POST /documents` 403, `copy-data` 403; superadmin creates 201 |
| AC3 | `PATCH /users/:id/role` | plain user 403; invalid role 400; own role 422; grant `creator` → 200, `user_role_changed` row with `{ target_user_id, role, previous_role }`; the user then creates 201; revoked → 403 again |
| AC4 | `scripts/grant-role.js` | invalid role exits 1; `creator` exits 0 and the row changes |
| AC5 | Text caps | 400 for title 201, description 2001, new_text 50001 (create, edit, fork), rationale 5001, comment 5001 (create, edit), display_name 101 / null, organization number; 200 for a normal name |
| AC6 | Settings | create with `default_access: admin` or bogus threshold → 400; unknown keys dropped on create and update |
| AC7 | `copy-data` onto itself | 422 |
| AC8 | Fork companions | hidden original → 404 for a proposer; withdrawn original → 422 |
| AC9 | Shared proposal | 403 while the document is a draft, 200 once open; 403 for a user with a blocked record, 200 for anonymous |
| AC10 | Blocked commenter | own comment PATCH 403, DELETE 403, text unchanged |
| AC11 | Hidden-comment placeholder | `text ''`, `user_id null`, `hidden_by null` below supervisor; supervisor sees the author |
| AC12 | Author of a hidden proposal | withdraw 404, share 404, status still pending |
| AC13 | Vote on a withdrawn proposal | 422 |
| AC14 | User search | voter 403 (with or without `document_id`); supervisor with `document_id` 200; creator and superadmin 200 |
| AC15 | Sign-in codes | a new request invalidates the earlier code (401), the new one signs in |
| AC16 | Anonymous reader | `/votes` → `votes []` with tallies; a voter sees identities; `GET /documents/:id` has no `resolved_text` / `owner_organization` / `default_access` |

## Group AD — Automatic page detection on import (2026-10-23)

> Fixtures: `AD_TEXT` — four pages: cover marker, contents page (unnumbered `##` lines), page 3 with a leftover contents line, a `#` heading line 1, lines 2–3 (3 empty), page 4 with a `##` heading line 4 and lines 5–6. acsuper (superadmin) and alice (creator) from group AC.

| ID | Scenario | Expected |
|----|----------|----------|
| AD1 | Creator posts `lines_per_page: "auto"`; superadmin posts `"automatic"` | 201 with 4 pages (creators may use it); 400 naming `lines_per_page` |
| AD2 | Superadmin auto import | 201, `total_pages` 4, `total_lines` 6, `import {skipped_unnumbered: 3, renumbered: 0}`, settings keep `"auto"`; `/lines?page=1` empty with `total_pages` 4; page 3 = lines 1–3 (`# Kapittel…`, text, empty); page 4 = lines 4–6 with `## 2.1…`; `/text` is the joined kept lines and `total_chars` matches |
| AD3 | `keep_unnumbered: true` | 9 lines, `import {skipped_unnumbered: 0, renumbered: 9}`; page 2 holds the two contents lines as lines 1–2 |
| AD4 | Auto without markers / without numbered lines | 400 "page markers" / 400 "numbered lines" |
| AD5 | `PATCH` settings | `lines_per_page: 30` on the auto doc → 422; same value plus `majority_threshold` → 200 and applied; `lines_per_page: 40` on a fixed-size doc → 422 |
| AD6 | Proposal on page 4 | list shows `line_start` 5, `page_start` 4, `page_end` 4 |
| AD8 | `*Page 999*` under auto | 400 "too long" (the `MAX_PAGES` cap applies to source page numbers) |
| AD7 | `GET /text?format=paged` | starts `*Page 1*` / `---` / `*Page 2*` / `---` / `*Page 3*` / `1  # Kapittel 1`; re-import as auto → 4 pages, 6 lines, nothing skipped or renumbered; `copy-data` onto it copies the proposal with `page_start` 4 |

Unit (`tests/unit.test.js`): `importPagedText` pages/skips/markers/offsets; `keepUnnumbered`; refusals and CRLF; `exportPagedText` → `importPagedText` round-trip equality.

## Group AE — `my_vote` in the proposal list (2026-10-30, UC-25)

| ID | Scenario | Expected |
|----|----------|----------|
| AE1 | Owner lists proposals before and after voting | `my_vote` `null`, then `1` after `POST /vote { vote_value: 1 }` |
| AE2 | A second voter (invited as `voter`) lists them | `null` until they vote, then `-1`; the owner's list still shows `1` (per user, never another's ballot) |

Also changed: the variants-list test no longer expects `top_percent` (setting retired).

## Group AF — Security review 2026-11-18 (plan-update.md § Security review, T1.1–T1.3)

| ID | Scenario | Expected |
|----|----------|----------|
| AF1 | Setup: open document, `proposer` and `voter` invited, the proposer proposes, status → `voting`, the voter votes `-1` | 201 for the proposal while open; vote 200 |
| AF2 | Activity feeds after the vote | proposer on `/documents/:id/activity`: the `vote_cast` row is listed but its metadata has no `vote_value`; owner: `vote_value: -1` present; global `/activity`: always redacted |
| AF3 | `POST /documents/:id/variants` while `voting` | proposer → 403 "Supervisor access required…", no row written; owner → 201; after `final_voting` the proposer gets 403 again |
| AF4 | `POST /documents/:id/access` with `42`, `null`, `"no-at-sign"`, a 255-character address, an array | 400 "Valid email required" each time and no `users` row; `" AF-Viewer@Test.com "` → 201, stored trimmed and lower-cased |

Also changed: "cross-document relation" now expects 404 (no existence oracle); the copy-data
ownership test grants bob `creator` first.

## Group AG — Lifecycle decisions after the 2026-11-18 review (plan-update.md T3, UC-27, UC-28)

| ID | Scenario | Expected |
|----|----------|----------|
| AG1 | Setup: open document, `proposer` (owns A) and `voter`, B by the owner | 201s |
| AG2 | voting → final_voting, tally on A, back to voting, then `open` without / with `tallies: 'later'` / with `'keep'` | 422 `{ tallied: 1 }` twice; 200 with keep, `final_yes` still 5, metadata `tallies: 'keep'`; proposer's `PATCH /variants/A` → 422 "locked", B edits normally |
| AG3 | voting → `open` with `tallies: 'clear'`; then voting → open with nothing tallied | `final_yes` NULL, A editable again; no choice required |
| AG4 | Hide B, resolve (A fails its tally), `POST /variants/B/unhide` | 422 mentioning resolved; B stays hidden |
| AG5 | Comment on the resolved document, archive it, read as voter / owner, reopen | comment 201; voter: resolved text 200, variants `[]` + `closed: true`, `GET /variants/:id`, `/comments`, `/votes`, `/relations` 403 "This document is closed", `POST /comments` 422 for voter and owner; owner lists the proposals; archived → resolved 200 and the voter sees them again, no proposal flipped to approved |
| AG6 | Block and unblock the voter | owner's document feed lists `user_blocked`/`user_unblocked`; proposer's feed and the global feed do not |
| AG7 | Any response | `Permissions-Policy` carries `microphone=()` |

Also changed: the duplicate-relation test now runs on a fresh open document (the shared document is archived by then and answers 422), and checks that a non-integer `to_variant_id` is a 400; "archived → any" became "archived → open 422, archived → resolved 200 and back".

## Group AH — Draft text editing and empty cover pages (UC-29, UC-23 amendment, 2026-12-15)

| ID | Scenario | Expected |
|----|----------|----------|
| AH1 | Draft with 2 lines, `PUT /documents/:id/text` with the same words on 3 lines | 200; `total_lines` 3, `total_chars` updated; `/lines` carries the new offsets; `/text` round-trips; `document_updated` metadata `{ text: true, lines_before: 2, lines_after: 3 }` |
| AH2 | Invite an editor and a supervisor; PUT as supervisor / anonymous / editor | 403, 401, 200 |
| AH3 | Blank text, missing text, 201 pages of text | 400, 400, 400 mentioning pages |
| AH4 | `draft → open`, PUT; propose, `open → draft`, PUT | 422 mentioning draft; 422 `{ proposals: 1 }`, stored lines untouched |
| AH5 | Auto-paged draft re-split from paged markdown with a loose line, then with `keep_unnumbered`, then plain text | 200 with 3 pages / 4 lines and `import: { skipped_unnumbered: 1, renumbered: 0 }`, page 2 holds lines 2–3; 200 with the loose line kept; 400 (no page markers) |
| AH7 | Member without a record: draft with `default_access: proposer`; then open; then `default_access: null`; then `viewer` + invited and blocked | not listed; listed with `access_level: 'proposer'` and its events in `GET /activity`; not listed; not listed |
| AH6 | Auto-paged document whose pages 1–2 are empty; `PATCH` settings `skip_empty_pages: 'yes'` / `false` | `GET /documents/:id` → `first_text_page: 3`, setting unset; 400; 200 and the setting reads `false`; a plain document reports `first_text_page: 1` |

## Group AI — Improvement suggestions (UC-32, 2026-12-15)

| ID | Scenario | Expected |
|----|----------|----------|
| AI1 | Anonymous POST; empty title; missing text; 5 001-character text; a valid suggestion with `page` | 401; 400; 400; 400 "suggestion is too long"; 201 with the row stored |
| AI2 | GET as a plain user; a superadmin sends one and lists | 403; 200, newest first, each row with `user_name`/`user_email`/`user_org` |
| AI3 | Eleven suggestions from one user within an hour | ten 201s, then 429 |

## Group AJ — Lockdown (scripts/lockdown.sh, 2026-12-19)

| ID | Scenario | Expected |
|----|----------|----------|
| AJ1 | `MAINTENANCE_FILE` written with `Tilbake kl. 18:00 <b>x</b>`; GET `/api/documents` and `/api/auth/me` as superadmin; GET `/`; GET `/healthz`; file removed | 503 with `The site is down for maintenance` for both API calls; the page is 503 with `Retry-After: 600`, both languages, the message escaped (`&lt;b&gt;`); `/healthz` 200; after removal `/auth/me` 200 at once |
| AJ2 | empty lock file | 503 notice without a `class="note"` block and without the `{{note}}` placeholder |

## Group AK — Voice studio (UC-36, scripts/studio.sh, 2026-12-21)

| ID | Scenario | Expected |
|----|----------|----------|
| AK1 | no `STUDIO_FILE`: GET `/studio/anything/`, GET `/studio/<token>/beats.json`, PUT a take; an empty and a whitespace-only token file; the token with CRLF; then the token: GET with a wrong, a longer, a same-length and a same-length non-ASCII token, the listing and a take with a wrong token; PUT with wrong and same-length tokens | every GET answers exactly like `/no/such/page/` (status, body, `Permissions-Policy` with `microphone=()`) — no 500 and no length oracle from the comparison; the empty files mean off; CRLF is trimmed (200); the PUTs 404 |
| AK2 | right token: GET `/studio/<token>/`, `/studio/<token>` without slash, `studio.js`, `studio.css`, `recorder-worklet.js`, `beats.json`, `nope.txt` | 200 html with `Permissions-Policy` containing `microphone=(self)`, `Cache-Control: no-store`, `X-Robots-Tag: noindex`, no inline script; 301 to the slash form; the three assets 200; beats with scenarios `garden` and `oslo`, Oslo chapter 6 starting at `ch06-1.wav` with text and a word count, `howto: [6]`; 404 for the unknown asset |
| AK3 | PUT a 1.5 s 48 kHz tone as `oslo/no/ch06-1.wav`; `takes.json?scenario=oslo&lang=no`; GET the take; PUT a 2 s 44.1 kHz take under the same name; `takes.json` for garden, for `mars`, `de`, `constructor`, `__proto__`, missing parameters; a take under scenario `constructor`, a PUT under lang `__proto__` | 200 `{ file, duration: 1.5, size }`; listed with the duration and size, one entry; `audio/wav` with the same bytes; replaced (duration 2, exactly `['ch06-1.wav']` in the folder, no temp file); garden lists `{}`; every unknown or prototype key 404 |
| AK4 | PUT to `ch99-1.wav`, `ch06-1.txt`, lang `de`, scenario `mars`; stereo, 22.05 kHz, text body, 0.1 s, a header claiming 1 s with 56 bytes of data, an empty body, 301 s, 8-bit | 404 `Not found` for the first four; 400 `The take must be mono` / `The take must be 44.1 or 48 kHz` / `Not a WAV file` / `The take is too short` (both) / `Not a WAV file` / `The take is too long` / `The take must be 16-bit PCM`; nothing stored; a `..%2F` file name is 404 |
| AK4b | PUT a WAV with a 2 KB `LIST` chunk before `data`; drop a garbage file named like a beat into the takes folder; `takes.json` | 200; the stored file is a canonical 44-byte header + the samples (LIST dropped, bytes intact); the listing shows the real take with duration 1 and skips the garbage file |
| AK5 | PUT a body of 40 MB + 100 bytes | 413 |
| AK6 | `MAINTENANCE_FILE` present; removed; then the token file removed | 503 while locked; 200 again; afterwards the page and a stored take answer like an unknown URL |

### Group AL — User-story step gaps (2026-12-24)

> The server behaviour behind steps the stories promise that no earlier group asserted. AL7 and AL9 pin decisions that are open as Q34 in `plan-update.md`.

| # | Scenario | Expected |
|---|----------|----------|
| AL1 | First `verify-otp` for a new address, then `GET /auth/me` | `display_name` is the email prefix, no organisation |
| AL2 | Proposer `PATCH /variants/:id` with `new_text` and `rationale` | 200; both stored, title untouched; exactly one `variant_updated` log row |
| AL3 | Resolve with a root and its child both tallied: parent passes / parent fails | parent passes → child `not_applicable`, parent text applied; parent fails, child passes → child `approved`, child text applied |
| AL4 | Block a voter, then `PATCH /access/:userId {blocked:false}` | 403 while blocked; 200 on `GET /documents/:id` after; level `voter` kept, `blocked = 0` |
| AL5 | `PATCH /review-status {withdrawn}` on an ordered root with a child | 200; status `withdrawn`, `vote_order` and `parent_variant_id` null; the child is released; one `variant_withdrawn` log row; gone from the list |
| AL6 | Anonymous `GET /documents/:id` on an `allow_anonymous_view` document | 200 with `owner_name`, no `owner_organization`; proposer names in the list masked |
| AL7 | Anonymous `GET /resolved-text` on a resolved visitor document; a plain voter and a visitor `GET /text?format=paged` | 401 (visitors get the text and proposals, not the result); 200 for both (the Export menu shows it to admins only, the server allows every reader) |
| AL8 | `POST /documents` with numbered source lines and `lines_per_page: 5` | 201, 3 lines on 1 page, text stored verbatim (the new-document modal strips the numbers — `document.spec.js`) |
| AL9 | `POST /status {final_voting}` with two overlapping pending proposals and no conflict order | 200 — the green *Ready* button is a client rule, the resolve gate catches overlapping passes later |
| AL10 | `GET /documents` entry; `GET /documents/:id/variants` after creating proposals out of order | `status` and `owner_name` present; proposals ordered by `char_start` |

### Group AM — Security audit (2026-12-24)

> Sessions, the cross-site posture, the file-system surface and the fixes from the audit in `plan-update.md` § Security audit. Q35 decisions are listed there.

| # | Scenario | Expected |
|---|----------|----------|
| AM1 | `Set-Cookie` of `verify-otp`; `POST /auth/logout`; the old cookie again | `session_id=<64 hex>.<64 hex>; Max-Age=3600; Path=/; HttpOnly; SameSite=Lax`; logout clears the cookie and deletes the row; 401 afterwards |
| AM2 | `is_active = 0` on a user with a live session; then a new code | 401 on `/auth/me` at once; `verify-otp` 403 `Account disabled` |
| AM3 | `POST /documents` and `POST /vote` with valid fields as `text/plain` and as a form body | 400, nothing written — only JSON bodies are parsed |
| AM4 | `GET /.env`, `/.git/config`, `/package.json`, `/schema.sql`, `/data/votetext.db`, `/src/server.js`; `GET /api/nope` | the app shell for each, never a file; `404 { error: 'Not found' }` |
| AM5 | studio `takes.json` with `scenario[]=oslo`, `lang[]=no`, `scenario[a]=oslo`, no `lang`, `scenario=../oslo` | 200 for a one-element array (coerced), 404 for the rest — never 500 |
| AM6 | `settings.allow_anonymous_view: 'yes'` on create; `1` on PATCH; a legacy string written straight into the row, then a title-only PATCH | 400 `allow_anonymous_view must be true or false`; `true` still opens the document to visitors; 200 and the stored value is now `true` |
| AM7 | bob invited as proposer proposes and edits; lowered to viewer; raised again | edit 200; then PATCH, share and DELETE on his own proposal → 403 `Access denied`, the row unchanged; 200 again as proposer |
| AM8 | a signed-in outsider on a private document: review-status, conflict-order, final-vote, edit, share, withdraw; again after the owner withdraws | 403 with the access message each time — no status or ownership answer |
| AM9 | `?page=abc`, `-3`, `[]=2`, `1e400`, a 20-digit page on activity and lines; `?line=abc`; `parent_comment_id` `{}`/`[]`/`'x'`/`1.5`/`true`; `target_doc_id` `{}`/`[]`/`'x'`/`null`; fork with `new_text: null` | 200 and page 1; 404; 422 `Invalid parent comment`; 404; 201 with the original text |
| AM10 | share flag `'false'`, `'yes'`, `1`, `0`, `true`, `'1'`; one comment | 0, 0, 1, 0, 1, 0; exactly one `comment_added` log row |

## Unit tests (`tests/unit.test.js`)

> 45 tests: the pure helpers in `src/lib/text.js` and `src/lib/wav.js`, the committed voice-studio beats, plus the tutorial-script and tutorial-toolkit contracts (including the `tutorial/tts/` dev tools: scripts parse, shared `jobs.json` contract, never in the deploy's shipped items) — no DB, no server. Run as
> part of `npm test` (which executes `tests/api.test.js`, `tests/unit.test.js`,
> `tests/frontend.test.js`, `tests/migrate.test.js` and `tests/deploy.test.js`).

- `applyVariantsToText` — replace/insert/delete, offset-order application, overlap-skip (first by `char_start` wins), adjacent ranges, end-of-text spans, empty list, multi-line
- `wavInfo` / `wavHeader` / `encodeWav` (`src/lib/wav.js`) — round trip with `dataOffset`, header-plus-total-length parsing, a header claiming more data than present is clamped, an odd-sized `LIST` chunk before `data` is skipped with its pad byte, rejection of stereo, 8-bit, float, `WAVE_FORMAT_EXTENSIBLE`, other rates and non-WAV data, clipping at ±32767
- `src/studio/beats.json` equals what `scripts/studio-beats.js` renders from the four scripts (fails with «run npm run studio:beats»); every scenario has chapter 6 in both languages, `chNN-N.wav` names, texts and word counts
- `passesThreshold` — boundary cases: exact ⅔ **passes**, exactly half on `absolute` **fails**, abstain in the denominator for non-simple thresholds only, zero/null/undefined votes fail, unknown threshold falls back to simple
- `importText` — contiguous char offsets across newlines, page rollover, join round-trip, import→apply offset round-trip
- `importPagedText` continuation — a line ending with `\` joins the next unnumbered line(s) as `<br>` (not counted as unnumbered), a typed `<br>` stays, `exportPagedText` writes the two-line form back and re-import reproduces lines and offsets, a backslash before an empty line is dropped
- `otpMail(code, minutes, lang)` — Norwegian subject/text/html for `no`, English for `en`, `undefined` and unknown values
- tutorial video names — the server (`VIDEO_NAME`), `tutorial/publish.js` and `tutorial/record.js` agree: `votetext-tutorial[-<scenario>]-<lang>.subtitled.mp4` and `votetext-howto-propose[-<scenario>]-<lang>.subtitled.mp4` are releases (`HOWTO_CHAPTERS = [6]`), working files (`.phone`, unburnt, `chNN-`) and other names are not; the server pattern captures kind, scenario and language
- `decideOutcomes` — pass/fail by document threshold, per-proposal override, child `not_applicable` when the parent passes, untallied reporting (children of a passed parent excluded), overlap pairs among passing proposals only, insert-inside vs insert-at-edge
- `applyVariantsToText` tie-break — an insert at the start of a replaced range is applied regardless of input order
- Inserts are points — an insert proposed over a selected range keeps the selected text, and only a change spanning the insertion point overlaps it
- `escapeHtml` — markup and quotes neutralised, null tolerated
- `maskName` — `sverre sal` → `s*****`, `Ål` → `Å*****`, surrounding spaces trimmed, empty/null/undefined → `''` (UC-35 names for visitors)
- Tutorial script — the `[screen: …]` cues of the EN and NO files are identical and in the same order (one action script per chapter drives both recordings)
- Tutorial toolkit (`tutorial/lib`, 2026-11-16) — the parser yields 14 chapters with one beat per cue and equal counts in EN and NO (Markdown `---` rules between chapters never reach a beat's text), `plainText` strips markdown, every action script in `tutorial/chapters/` has one function per cue of its chapter; WAV write/read round trip, a narration clip lands on the track at its beat offset with silence around it, the SRT block carries the beat's start time and silent beats get no subtitle; the ASS file for the burnt-in copy names the real picture size and carries the same timing; the concat plan lists the chapter files and writes one ffmetadata chapter per clip with escaped titles; a recorded take `audio/<lang>/chNN-<beat>.wav` replaces the synthesised voice, `--list-beats` lists the text and file per narrated beat, and a language without a Kokoro voice stops with the missing file names; the video-name pattern is the same in `src/routes/auth.js` (listing), `tutorial/publish.js` (copying) and `tutorial/record.js` (naming): the four release names are accepted, chapter clips, raw and phone videos are not, and the server pattern captures scenario and language for the label
- `tests/frontend.test.js` (20 tests) additionally asserts: the voice studio page (`src/studio/`) lives outside `public/`, links only files beside it, has no inline script, opens the microphone raw and names the worklet file it ships; the Propose rule in `app.js` (`canPropose`: supervisor during voting/final_voting, proposer otherwise, never resolved/archived) and the 403 check in `POST /documents/:id/variants` spell out the same statuses; the tutorial-video links are wired end to end (`#tutorial-links` in `index.html`, filled by `app.js` from `config.tutorial_videos`, the public `/auth/config` fallback for the signed-out login page, `auth.js` renders url and label through `esc()`, the route sends the list); every `t('…')` key in `public/` and every `data-i18n` key in `index.html` has a Norwegian entry in `i18n.js`, no entry is unused (status and operation words are declared in `I18N.dynamicKeys`), the `{placeholders}` of key and entry match, `app.js` declares `t()`, `theme.js` applies `vt_lang` and `i18n.js` loads after `app.js`; every static `error:` text in `src/` (plus the `return` texts of `limits.js`, `settingsError` and `errors.js`) has an entry and every dynamic one starts like the `sample` of a pattern in `I18N.patterns.no`, each sample matching its own regex; `style.css` has no hex colour or white/black rgba below its token block, a `light-dark()` pair on the core tokens and a `.status-*` rule for every document status in `schema.sql` (the design-token contract); `theme.js` loads from `<head>` before the stylesheet and `app.js` is the first body script; `selection.js` declares `wireSelectionToolbar`/`openForkModal` and the route table never references them; `env(safe-area-inset-*)` in `style.css` is matched by `viewport-fit=cover` in `index.html` (otherwise the insets are 0 on iPhones) and every fixed overlay (`.doc-bottom-bar`, `.selection-toolbar`, `#toast-container`, `#modal-overlay`) is hidden in the print stylesheet; the backend (`src/lib/text.js`) and frontend (`public/review.js`) copies of `passesThreshold` are textually identical; `ACCESS_LEVELS` has the same order in `public/app.js` and `src/middleware/access.js` (so `hasLevel()` ranks like the server); no inline event handlers, `javascript:` URLs, inline script bodies or external resources anywhere in `public/` (the CSP would block them)

---

## Migration tests (`tests/migrate.test.js`)

> 9 tests. Each builds a database, runs `scripts/migrate.js` as a child process and
> compares the result with a database created from the current `schema.sql`.
> `tests/fixtures/schema-*.sql` are `schema.sql` as committed on those dates — do not edit them.

| Scenario | Expected |
|----------|----------|
| Database from the 2026-05-23, 2026-06-07, 2026-07-11 and 2026-10-03 schema (the last proves the `users` rebuild for the role list), with rows in every table | exit 0; tables, columns, defaults, CHECKs and indexes equal a fresh database; every row and value kept; new NOT NULL columns take their default; the next user id does not reuse a deleted one; every action in the CHECK list can be inserted; no foreign-key violations; a second run reports "already matches" |
| Leftover `variants_new` table from a crashed earlier migration | exit 0, schema equals fresh |
| Columns previously added with `ALTER TABLE` in another order | rebuilt; values follow their column names |
| A row that violates the new schema (unknown document status) | exit 1, "nothing was changed", database byte-for-byte as before |
| A table with a column `schema.sql` does not define | exit 0 with a warning; table and data untouched (database newer than code) |
| Empty database file | exit 0, complete schema |

---

## Deploy tests

> `tests/deploy.test.js` (9 tests, part of `npm test`; the ninth checks that `scripts/backup-pull.sh`, `scripts/lockdown.sh` and `scripts/studio.sh` parse, read `deploy.env` like `deploy.sh`, only ever `sudo -n -u votetext`, answer `--help` from a `sed` range that covers exactly their header comment, are registered as `npm run backup:pull` / `npm run lockdown` / `npm run studio` (and `npm run studio:beats`), and that `public/maintenance.html` carries the `{{note}}` placeholder; the seventh checks that the video upload follows the `git archive` upload, collects `public/video/*.mp4` without symlinks, and that the videos are gitignored while the folder's README is tracked; the eighth the audit's data-dir modes and the simple template's HTTPS redirect) and `tests/deploy/run-local.sh` (`npm run test:deploy`, needs network, ~1 minute).

| Scenario | Expected |
|----------|----------|
| `scripts/deploy.sh`, the wrapper and both templates' embedded `first-deploy.sh` | parse with `bash -n` (placeholders filled) |
| Every `sudo …` the script runs | matches a `Cmnd_Alias` in the hardened sudoers; the deploy user may act as the service user |
| Hardened unit | `User=votetext`, `ProtectSystem=strict`, `ReadWritePaths` = data only, `InaccessiblePaths=-/opt/votetext/.ssh` (the offsite key), `NoNewPrivileges`, no `MemoryDenyWriteExecute`; the backup cron still writes `backups/` as the service user |
| Hardened sudoers | no `certbot *` (hooks run commands as root): the exact `certbot --nginx … --redirect …` line of `first-deploy.sh`; every `journalctl` rule carries `--no-pager`; `Defaults!VOTETEXT_SVC noexec` |
| Audit and videos | `--check` accepts data-dir modes 700/750/770/2750/2770 only; the video upload skips symlinks (`[ ! -L ]`); the simple template's certbot call has `--redirect` |
| Placeholders | every `<X>` in a template is explained in its header; `first-deploy.sh` no longer installs or creates the database |
| `deploy.env.example` | lists every `DEPLOY_*` variable the script reads; `deploy.env` is gitignored |
| Local run (`test:deploy`) | refused without `.env`; first deploy with `--env` healthy (the stand-in `.env` carries `VOTETEXT_URL`, mandatory in production), `.env` 600; redeploy keeps data; forced start failure restores code and database; older ref deploys without migration; dry run changes nothing; `--check` runs; separate service user → `.env` 640 and backups under the app dir. Runs in CI as the `deploy-harness` job |
| Audit allow-list | `.ssh` under the app directory (offsite rsync key of the service user) is not reported as an unmanaged file |

---

## Playwright E2E Suite

> Tests live in `tests/e2e/*.spec.js` (160 tests in 35 files). Run with `npm run test:e2e`. Three Playwright projects: `firefox` (desktop, every spec except `mobile.spec.js` and `studio-record.spec.js`), `studio` (Chromium with a fake microphone, `studio-record.spec.js` only) and `mobile` (Chromium, 375 px, touch — `mobile.spec.js` only, since Firefox cannot emulate touch).
> Requires system libs (`sudo npx playwright install-deps`) the first time; uses Firefox.
> The suite manages its own server lifecycle and isolated DB — does not touch `votetext.db`.
> Specs create their own documents via the API (`tests/e2e/helpers.js`) so they stay order-independent.
> The global setup refuses to start when port 3001 is busy: two runs share the port and the database and wreck each other (seen 2026-10-30).

### Coverage by file

| File | Story | Flows covered |
|------|-------|---------------|
| `auth.spec.js` | US-1 edges | Empty address → *Valid email required*; **Verify** without a code → *Code required*; a wrong six-digit code → *Invalid or expired code* with Verify re-enabled; the right code → **Skip for now** → the email prefix in the header; profile page: new name and organisation saved (`#profile-ok`), header renamed, values survive a reload; **Log out** → login card, user menu hidden, `#/documents` shows the login card again; the login card lists exactly the tutorial videos `GET /api/auth/config` reports (or none); the focused skip link is in view and Enter moves focus into `#app-main` without changing the route (the login card focuses its email field first, so reaching the link by Tab is on the manual checklist) |
| `crossfile.spec.js` | US-1 + smoke | Login page, full OTP login flow, profile page, unauth redirect, review/conflicts/final-vote/resolved-text render |
| `modal.spec.js` | all modals (Phase K) | `#propose-btn` by keyboard → `#modal-box` has `role="dialog"`, `aria-modal`, `aria-labelledby="modal-title"` and the first field is focused → Escape closes and focus is back on the opener; fork modal: Tab from Cancel wraps to the × button and Shift+Tab back, × returns focus to the Fork button; Manage access (content loaded after the dialog opened) keeps `#modal-title` so the label still resolves, Escape from a select returns focus to the opener; typed text → Escape and an overlay click ask `Discard what you typed?` (dismiss keeps the dialog and the text, accept closes), Cancel and an untouched form close without asking |
| `profile.spec.js` | US-1 | Profile completion modal: Save and continue stores the name; Skip proceeds (display name blanked in the DB first — see plan Q1) |
| `navigation.spec.js` | US-2 | Doc list → open doc → line highlights → filter select All (1) / This page → card click → detail → back button → Show 3 lines around (7 dimmed-context lines, Proposed view keeps them) → Go to document; on a 3-lines-per-page document the surrounding lines come from the neighbouring pages; an amber line's `title` names its proposals and a click opens the first; activity **All** shows bob's comment on the shared document, **Mine** only Alice's own actions |
| `norwegian.spec.js` | UC-33 | `vt_lang=no` → html lang, header labels, Forslag/Foreslå, selection toolbar, propose modal (Stryk, placeholders), Send inn forslag → toast «Forslag #1 lagt til», card meta (venter, linje 1, av Alice, nå nettopp); proposal page (Tilbake, Stemmer, Mot/Avstår, Vis 3 linjer rundt) → header toggle back to English, stored; L.2: document list (Dokumenter, linjer, av Alice), document header (Innstillinger, Eksporter, Om dokumentet), comments (Eldste, placeholder, Publiser kommentar → «akkurat nå»), activity (Aktivitet, «kommenterte»); signed out: the login card is Norwegian and the toggle works before signing in; L.3: `#/variants/999999` → «Fant ikke forslaget», the propose option reads Stryk while the comment button reads Slett, the choice survives a reload; a 201-character title → the pattern-translated «tittel er for lang (maks 200 tegn)», Export menu and share modal labels; the supervisor review page (Løs konflikter, Linje, Skjul uten stemmer, badge «avstemning») |
| `anonymous.spec.js` | UC-35 | signed out on an open document with anonymous viewing: no `#doc-export-btn`, no **Propose**, **Propose a change** → login card whose subtitle reads «log in or create a profile» → code → back on the document with **Export** visible and the visitor button gone; with `vt_lang=no` the button reads «Foreslå en endring» and the hint «logge inn eller opprette en profil»; Propose a change → back → header **Log in** shows the plain subtitle (hint cleared); a `voting` document shows neither button to a visitor; the card reads «by A\*\*\*\*\*» with the tooltip «Log in to see who proposed this», the proposal page «proposed by A\*\*\*\*\*», the comment author «A\*\*\*\*\*» with «Log in to see who wrote this», «Alice E2E» nowhere; after a login as a new reader the proposal page shows «proposed by Alice E2E»; a visitor sees the owner's name in Document info and *Log in to vote* on the vote card |
| `studio.spec.js` | UC-36 | token file written by the spec: the page shows 14 Oslo chapters in Norwegian, a non-empty beat text, progress «… av …», **Spill inn**, Save and Play disabled; a take uploaded through the API marks its beat green (chapter 0 opened by hand, since the page moves on to the next missing beat), «1 av» in the progress, the chapter count turns done, the beat shows «Et opptak finnes på serveren» and «Lengde 2.0 s» with Play enabled; `?lang=en` gives **Recording studio** / **Record** and the language select switches the URL; arrow keys move between beats and back, the chapter list jumps to `ch06-1.wav` whose cue notes the short guide, `?scenario=mars` falls back to garden; a wrong token and a removed token file show the app shell without `#chapters` |
| `maintenance.spec.js` | lockdown | the `MAINTENANCE_FILE` written by the spec: `/` answers 503 with both `<h1>`s of the bilingual notice, `/api/auth/me` 503, `/healthz` ok, the note text rendered; after removing the file the login card is back |
| `studio-record.spec.js` | UC-36 | `studio` project (Chromium, fake microphone): a take uploaded for `ch00-1.wav` is played from the page first (**Stop playback** → **Play**), then → next beat, **Record** (class `on`, **Stop**), 1.5 s, **Stop** → «Length», Save enabled, download link visible; a second take over it; **Save** → «Saved on the server», «2 of», the page moves on; the stored file is 48 kHz mono 16-bit between 1 and 4 s and `takes.json` lists both |
| `linkline.spec.js` | UC-34 | `#/documents/:id/line/7` → line 7 marked and in the viewport → pointer-down in the text clears; the theme toggle keeps the mark, a select in the view clears it; clicking a line number → toast «Link to line 4 copied» + mark; a line on page 3 of a paged document → «Page 3 of 3»; unknown line → document + toast «Line not found»; signed out: anonymous-view document → marked, login button shown; private document → login card → code → back to the line link, access message |
| `comment.spec.js` | US-3 | Post comment (author + "just now") → indented reply → edit own comment (edited marker asserted, UC-20) → delete own reply; bob (commenter) replies in his own context, the reply shows beneath the comment with his name and no Edit for alice |
| `proposal.spec.js` | US-4, US-5 | Programmatic text selection → propose modal → submit → stays on the document with card + amber line + toast "Proposal #1 added" → toast **Open** → proposal page; submit disabled without selection; edit the title; withdraw with confirm; Edit and Withdraw gone once voting starts; **Delete** operation hides the new-text field, the card starts **Pending** and the API holds `operation: delete` with no text; **Insert** carries its text to the proposal page and the API holds `operation: insert`; editing `#edit-newtext` + rationale persists through a reload; a withdrawn proposal shows the **Withdrawn** badge and neither Edit nor Withdraw |
| `vote.spec.js` | US-6 | Cast For → change to Against → click again retracts → Abstain; sidebar tally reflects votes; bob as a plain **voter** (not the owner) casts For on the proposal page and the sidebar card shows ▲ 1 ▼ 0 |
| `share.spec.js` | US-7 | Enable anonymous share via checkbox (persists) → anonymous visitor sees read-only proposal + login button → blocked after disable; **Copy** shows the *Link copied!* toast and closes the modal; bob (viewer) sees no anonymous-access checkbox |
| `review-flow.spec.js` | US-8 | Review cards + overlap badge; CONFLICT/NOT VOTING buttons; unresolved group gates Ready (alert); ordering (via API — HTML5 DnD not automatable) turns Ready green → transitions to final_voting; toolbar click path: **Review** in the document toolbar → VOTING active by default, **Not applicable** and **Withdrawn** take their cards out → **Resolve conflicts** → green **Ready for final voting** (no groups) → back on the document → **Review** → **Voting walkthrough** → progress *0 of 1* → tally 3/2/2 saved → *60% yes* passes → threshold **Absolute** → *43% yes* fails → **¾ majority** fails → **Simple** passes again, kept after reload |
| `final-voting.spec.js` | US-9 | Progress bar 0→1 of 3; tally save + ✓ Saved + majority label + persistence; threshold dropdown recalculates (70% simple → 64% needs ⅔); child greys when parent passes; audit trail; overall doc vote; **Export CSV** downloads a `.csv` naming every proposal, **Print HTML** opens a tab with *Overall document vote*; a failing parent leaves its child enabled, a passing one greys it with the skip note |
| `resolved.spec.js` | US-10 | Mark as Resolved (confirm) → PASSED banner + applied text; refused with the proposal named while a tally is missing; Export Markdown download; Print HTML popup; Resolved text toolbar button; a document vote 2/9/1 → red **FAILED at <date>** banner and no green one, then **Resolved text** clicked in the document toolbar shows the numbered lines (`.rt-linenum` 1, 2) with the applied text; two overlapping proposals that both pass → `#fv-blockers` names the overlap on the walkthrough, Mark as Resolved alerts with both titles and the status stays final_voting |
| `supervisor.spec.js` | US-8, US-9 as a non-owner supervisor | Start voting from the document page; no-conflict path to final voting; tallies clear the blocker banner; Mark as Resolved → RESOLVED banner (no overall vote); keyboard conflict ordering (+ root, child of…); a voter sees no supervisor controls and the review page refuses |
| `moderation.spec.js` | UC-18, US-17 | Hide a comment → placeholder → moderation page → unhide; hide a proposal → banner, gone for a voter → unhide; bob as a non-owner **supervisor** hides carol's comment (confirm text asserted), sees the text with **Unhide**, carol in her own browser context sees only *Comment hidden by moderator* and no Unhide, bob reaches the moderation page through the sidebar **Moderation** link and restores it, carol's API listing has the text again |
| `access.spec.js` | UC-5 | Invite by email → change level → block → remove, verified through the API; the **Default access** selector writes `proposer` (status text shown); Unblock removes the blocked row state and `blocked = 0` |
| `roles.spec.js` | UC-22 | A plain user (bob) sees the participation notice and no **New document** button; a creator (alice) sees the button and no notice; the superadmin (root) sets carol to creator from the Users page dropdown (absent on the superadmin's own row) → carol sees the button; back to user → notice again; the superadmin on `#/admin/users` toggles *protected* on carol and back (API confirms) |
| `paged.spec.js` | UC-23 | Superadmin (root) pastes paged markdown → notice "4 pages, 11 numbered lines, 2 unnumbered lines skipped", *Auto* preselected, keep-checkbox visible → create → "Page 1 of 4" with the empty-page note on pages 1–2, page 3 starts at line 1 with the `#` heading kept, page 4 runs 7–11; a creator (alice) gets *Auto* preselected too and creates a 4-page document; on an auto document with a proposal on page 4 the hover link reads "↗ p.4" and jumps there, and **Copy** prefills paged markdown with *Auto* preselected → the copy has 4 pages, the copied proposal on line 9, page 3 starting at line 1 |
| `document.spec.js` | UC-1, UC-6, UC-8 | Numbered-line detection and stripping; Copy prefills the modal; countdown banner appears and cancels; delete from the settings modal; a `.md` file set on the hidden file input fills the text and the document opens with it; bob (voter) sees neither the draft card nor its text until it opens |
| `fork.spec.js` | UC-16 | Fork → "based on #1" on the fork, "forked as #2" on the original |
| `selection.spec.js` | US-4 via UC-24 | Mouse selection → floating bar above it (`data-placement="above"`, bar bottom ≤ selection top) → **Propose** → modal with "chars 0–6" and the selected line marked `.line-selected` → submit → stays on the document, mark gone, card + toast, bar hidden; collapsing the selection hides the bar while `#propose-btn` stays, and a later selection outside the text panel drops the captured range for the sidebar button too ("No text selected"); selection over one pending proposal → **Variant of #1** → fork modal with the parent block and text prefilled → stays on the document, toast "Proposal #2 added" → **Open** → "based on #1"; over two → **Variant…** → chooser with both → fork modal of the chosen one; a selection right under the sticky header flips the bar below and Escape hides it; resolved document → no bar |
| `mobile.spec.js` | UC-24, UC-25 (phone) | Chromium `mobile` project: sidebar stacks below the text; programmatic selection + `touchend` → bar below the selection and inside the viewport → tap **Propose** → modal with the range; **Variant of #1** on a touch selection → fork modal; the modal is a bottom sheet (anchored to the bottom, full width, rounded, focused itself rather than a field) with the selected line marked → submit → stays on the document, toast above the bottom bar, bar reads "1 proposal"; sticky bottom bar fixed at the bottom reads "2 proposals" → sheet lists both, *Newest* reorders → tapping a card closes the sheet and opens the proposal; bottom-bar **Propose** opens the modal; the floating suggestion button sits above the bottom bar; with `vt_lang=no` the bar reads "0 forslag · Foreslå", the NO/EN button is inside the viewport and tapping it switches back to English; signed out on a public document the bottom bar reads **Propose a change**, there is no Export menu, and a tap opens the login card |
| `browse.spec.js` | UC-25 | Three proposals (one voted, one commented): order *Most voted* / *Most discussed* / *Newest* reorder the sidebar and *Newest* survives a reload; *Not yet voted by me (2)* hides the voted one; proposal page Next/Prev follow *Newest*, and under the voter filter Next skips the voted proposal; changing a selector keeps keyboard focus on it; once the document is in final voting the *Not yet voted by me* option is gone and a stored choice falls back to *All*; the **This page** filter survives a reload |
| `regression.spec.js` | guard rail | Bugs that only show on the second action in one page: Reply after the thread re-rendered; Change status touching a previously opened document; a document without overlapping proposals reaching final voting; selecting text inside a highlighted line; "Use different email" on the login form |
| `theme.spec.js` | dark mode (Phase D) | A dark system scheme shows the toggle pressed with no `data-theme`; a click sets `data-theme="light"`, flips `aria-pressed` and the label, changes the canvas colour and survives a reload (`localStorage.vt_theme`); a second click returns to dark; a light system stays light with nothing stored; the button sits at the right edge of the header |
| `xss.spec.js` | guard rail | Hostile `<img onerror>` / `<script>` payloads in document title, variant title/rationale/text, and comments render as inert text (`esc()` regression net for template changes); a user whose display name and organisation carry the payloads is inert in the comment thread, the activity feed and user search; the resolved-text print popup escapes the title |
| `access.spec.js` (member list) | UC-13 | a never-invited member sees no draft and no invite-only document in the list; once the owner sets default access to proposer and opens it, the card is listed, opens, and shows **Propose** |
| `mobile.spec.js` (fab) | UC-32 | on the phone the floating Suggest button sits above the bottom bar and inside the viewport, a tap opens the form, Cancel closes it |
| `feedback.spec.js` | UC-32 | a visitor sees no floating button; a signed-in user opens the form, cancels, is refused with empty fields, sends and gets the thank-you toast; the superadmin sees **Feedback** in the nav, the card with the text and the sending page, and downloads `votetext-feedback-<date>.md` containing the title and text |
| `export.spec.js` | UC-31 | the Export menu lists three items for the owner and two for a proposer (no markdown); *All proposals* downloads `Export_doc_proposals.csv` with the committee's header, an `Endre` row (lines 1–1, `Endre fra: "Line one" til: "First line"`, the rationale) and a `Legge til` row (line 2, blank *Til*); *My proposals* holds only the owner's row; *Text as markdown* downloads `Export_doc.md` equal to the stored text |
| `markdown.spec.js` | UC-30 | `# Heading` gets `md-h1`, `####` gets `md-h4`, `**bold**` renders a `strong` and `*italic*` an `em` while the line's text stays `Some **bold** and *italic* words.`; `snake_case_name` and `2*3*4` get no markup; `Break here<br>second half` renders one `br` with the text intact; a selection inside the `em` reports `chars 33–39` and one after the `br` reports `chars 117–123` in the propose modal |
| `lifecycle.spec.js` | UC-27, UC-28, UC-29, UC-30 | voting → open shows the tallies choice; *keep* leaves the proposal page with a *Locked* note and no Edit; the status modal explains closing; a voter on an archived document gets the resolved-text view with the closed notice, no proposal cards, and no proposal page; **Edit text** on a draft re-splits 2 lines into 3 and the button is gone once the document is open; a document with two empty cover pages opens on page 3 and on page 1 once *Open on the first page with text* is unticked; an auto-paged draft is edited as paged markdown with *Keep unnumbered lines*, a trailing `\` continuation lands as one line with a `br` on page 2; *Clear them* removes the tallies: Edit is back, no locked note, `final_yes` null |

### Known limitations

- **Touch selection handles** (UC-24) — Playwright cannot long-press-select or drag native handles; the specs build the `Range` themselves and dispatch `touchend`/`mouseup`. Real-phone behaviour (callout vs bar, handle dragging, keyboard) is on the manual list.
- **Conflict drag-and-drop** (US-8 steps 6–7) — HTML5 DnD events are not reliably automatable; ordering is set via `PATCH /conflict-order` and the UI badges are asserted after reload. Drag itself remains a manual-checklist item.
- **Step-by-step gaps** — the sweep of 2026-12-22 listed the story steps no browser test performed; on 2026-12-24 every one the browser can perform got a test (see the rows above and Group AL for the server side). Still untested in the browser: the comment edit-window expiry (needs clock control; API Z4/Z6 cover it), the review cards' own colour (the active button is asserted), focus and title announcements on route changes (not implemented), Norwegian text overflow at 375 px, real touch-target sizes on a device.
- *(resolved 2026-07-11)* Comment editing (US-3 step 7) now has full UI — inline Edit form, "edited" marker, reply-grace. Covered by Group Z and `comment.spec.js`.

### App fixes driven by this suite

- `viewLogin`/`viewProfile` lazy route references (app boot was broken in real browsers)
- "Mark as Resolved" on the resolved-text view now re-renders (identical-hash assignment fired no hashchange)
- Vote retract: clicking your active vote button now retracts via `DELETE /vote` (previously the UI only re-cast; retraction was API-only)
- App boot deferred to `DOMContentLoaded` — a fast `/auth/me` response could route before `auth.js`/`review.js` had executed (`viewResolvedText is not defined`)
- Router navigations serialized through a promise queue — two fast successive hash changes ran view handlers concurrently and the stale one clobbered the new view's DOM mid-render

> UC-18 moderation: API level in Group X, browser flows in `moderation.spec.js` (2026-10-03).

---

## Manual UI Checklist

Run `npm run dev` then open `http://localhost:3000`.

- [ ] Login flow: enter email → receive code → enter code → redirected to document list
- [ ] Create document: paste multi-page text → line numbers visible, correct page count
- [ ] Document view: lines highlighted when a variant targets them
- [ ] Proposal list: defaults to All, document order; This page shows only proposals overlapping the current page; the chosen order and filter are still set after a reload and on another document
- [ ] Propose variant: fill form → appears in sidebar on document view
- [ ] Vote buttons: clicking For/Against/Abstain updates count immediately
- [ ] Changing vote: count adjusts correctly
- [ ] Retract vote: clicking the currently active vote button retracts the vote; counts and highlight reset
- [ ] Comment thread: post comment → post reply → reply is indented; trying a 3rd level is blocked
- [ ] **Comment editing (UC-20):** within 30 min, Edit your own comment → inline textarea → Save → text updates and "· edited <time>" appears; edit a reply's parent → the reply shows "parent comment was edited" and its Edit button is available again even if its own window lapsed; the Edit button is absent on others' comments and on comments older than the window
- [ ] Activity feed: shows recent actions with correct labels; `voting_scheduled` events have amber highlight
- [ ] Profile: update display name → header reflects new name
- [ ] Logout: session cleared, redirected to login
- [ ] Mobile (375px): single-column layout, no overflow
- [ ] **Voting countdown:** open doc → Change status → voting → set 1 min → Schedule → amber banner appears with live countdown; other browser tab sees toast notification within 30 s
- [ ] **Cancel schedule:** banner [Cancel] button clears countdown and banner disappears
- [ ] **Auto-transition:** wait for countdown to reach 0 → page reloads and document is now in `voting` status
- [ ] **Review view:** document in voting → Review button → two-panel view → action buttons change proposal status; CONFLICT turns yellow, VOTING turns green
- [ ] **Resolve conflicts:** Review view toolbar → Resolve conflicts → conflict resolution view shows conflict groups; drag proposals to reorder; drag onto root to make child (amber numbered child badge, blue root badge, × to remove); vote_order badges appear on roots (blue circle)
- [ ] **Child ordering:** drag child drop zones between children of the same root → children reorder, amber number updates; hover proposal title → rationale tooltip appears
- [ ] **Multiple children:** drop two proposals onto same root → first gets amber [1], second gets [2]; drag between child drop zones to swap order
- [ ] **Ready for final voting:** all conflict groups resolved → button turns green; click → document transitions to `final_voting`; toolbar shows "Final voting" badge
- [ ] **Roll back to voting:** final_voting doc → Change status → voting → back in voting with "Resolve conflicts" button visible
- [ ] **Voting walkthrough:** final_voting doc → Review view → "Voting walkthrough" button → walkthrough view loads with proposals in document order; conflict groups labelled and indented
- [ ] **Export CSV:** click Export CSV → file downloads; open in spreadsheet — columns correct, encoding correct, semi-colon separated
- [ ] **Print HTML:** click Print HTML → new tab opens with clean tally sheet; print dialog renders cleanly
- [ ] **Record tally:** enter yes/no/abstain for a proposal → Save → "✓ Saved at HH:MM" appears; majority percentage shows below inputs with threshold label (e.g. "64% yes — needs ⅔ majority"); reload page → values persist
- [ ] **Threshold dropdown (walkthrough):** each proposal card has a "Threshold" selector defaulting to "Doc default (Simple)"; change to "⅔ majority" → percentage recalculates using yes+no+abstain as denominator; change back to doc default → uses doc default rule
- [ ] **Threshold dropdown (review list):** review view proposal cards show a compact "Threshold" selector; changing value immediately calls `PATCH /variants/:id/threshold`
- [ ] **Document default threshold (settings modal):** document settings modal shows a "Majority threshold" selector; set to "⅔ majority" → save → reopen modal shows persisted value; walkthrough proposals without an override now use it
- [ ] **Fork variant (UC-16):** open a proposal on an `open` doc → Fork button visible → click → modal pre-filled with "Your variant of {title}" and original proposed text → submit → navigates to new proposal; relations show "based on" link to original; on a `voting` doc the button works for editor/admin but the backend rejects proposer (403 toast)
- [ ] **Export CSV threshold:** Export CSV from final voting walkthrough → open in spreadsheet → last column is "Threshold" showing effective threshold label per proposal
- [ ] **Print HTML threshold:** Print HTML → each proposal's tally row shows "Threshold: X · Yes: __ No: __ Abstain: __"
- [ ] **Parent passes collapse:** record yes > no for a parent proposal → child cards grey out and collapse showing "Not voting on — parent passed"; parent card shows "✓ Passed" badge; record yes ≤ no → "✗ Failed" badge; children remain visible
- [ ] **Overall document vote:** fill yes/no/abstain at bottom → Save → persists on reload
- [ ] **Profile completion modal:** log in as new user with no display name → modal appears; fill in name + org → Save and continue → header shows new name; or click Skip → header shows email
- [ ] **Activity unread badge:** navigate away from Activity page; trigger some activity in another tab → red badge number appears next to "Activity" nav link; click Activity → badge disappears
- [ ] **Share proposal:** open any proposal → click Share button → modal shows link + Copy button; clicking Copy closes modal and shows toast; proposer sees "Allow anyone to view" checkbox; enable it → open link in private/incognito tab → simplified view appears with proposal and login link
- [ ] **Draft restriction:** create document (stays in Draft) → log in as viewer/non-editor user → document NOT visible in list and GET returns 403; open the document (→ Open status) → document now visible
- [ ] **Audit trail:** in Final voting walkthrough, click "View audit trail" on any proposal → collapsible panel shows all save events with timestamp, user, yes/no/abstain values; click again → collapses; save new tally → re-expand → new entry appears
- [ ] **Resolved text preview (final_voting):** in voting walkthrough, click "Resolved text" button → resolved-text view shows document with approved variants applied; Export Markdown downloads `.md`; Print HTML opens clean browser tab; "Mark as Resolved" button visible to owner
- [ ] **Mark as Resolved:** click Mark as Resolved → confirm → document transitions to `resolved`; resolved-text view reloads showing PASSED/FAILED banner with timestamp
- [ ] **Fork as new document:** on resolved doc resolved-text view, click "Fork as new document" → new draft document created; if PASSED it contains the resolved text, if FAILED it contains the original text
- [ ] **Resolved text on document page:** resolved/archived doc → "Resolved text" button appears in document viewer toolbar for every logged-in participant (viewer included); during final_voting only supervisor+ see it
- [ ] **Supervisor access modal:** invite a user as `supervisor` → they see Manage access button; modal is read-only (no Remove, no Default access selector); their invite dropdown caps at supervisor
- [ ] **Supervisor voting cycle:** as supervisor: open → voting → review buttons work → resolve conflicts → final voting → record tallies → Mark as Resolved; archiving the resolved doc is refused (admin only)
- [ ] **Hide proposal (UC-18):** as supervisor, open a proposal → Hide button in header → confirm → red "Hidden by moderator" banner; second browser (voter) no longer sees it in the sidebar and the direct link 404s; Unhide restores it
- [ ] **Hide comment (UC-18):** as supervisor, Hide on another user's comment → voter sees "Comment hidden by moderator" placeholder (no text/author); supervisor sees original text + Unhide inline
- [ ] **Moderation page (UC-18):** document sidebar → Moderation link (supervisor+ only) → hidden proposals and moderator-hidden comments listed with working Unhide buttons; author-deleted comments do NOT appear
- [ ] **User protection (UC-18):** set a user's `role` to `superadmin` in the DB → log in → "Users" link appears in header menu → Protect a user → that user no longer appears in access-invite search; Unprotect restores them
- [ ] **Resolve gate — overlap:** in the final voting walkthrough record passing tallies on two overlapping proposals → Mark as Resolved shows an error naming both; mark one NOT VOTING in the review view → resolve succeeds
- [ ] **Resolve gate — untallied:** leave one voteable proposal without a tally → Mark as Resolved shows an error naming it; record a tally or mark it NOT VOTING → resolve succeeds
- [ ] **Resolved text preview:** during final voting, after saving a passing tally, the Resolved text preview shows that change applied
- [ ] **Withdraw only before voting:** own pending proposal on an `open` doc shows Edit and Withdraw; once the doc is `voting` both buttons are gone
- [ ] **OTP attempt limit:** enter a wrong code five times → "Too many incorrect codes" and the emailed code no longer works; a newly requested code does
- [ ] **Selection toolbar on a real phone (UC-24):** long-press a word, drag the handles → after lifting the finger the Propose bar sits below the selection, under the OS callout; tapping Propose opens the modal with the right range; scrolling keeps the bar on the selection
- [ ] **Bottom sheet with the keyboard (UC-24):** on a real phone tap into the proposal form → the sheet rises above the keyboard and the Submit button stays reachable; rotate the phone → the sheet refits
- [ ] **Bottom bar (UC-25):** scrolled deep into a long document, the bar stays visible; "N proposals" opens the sheet; the footer is not hidden behind the bar when scrolled to the end; in landscape on a notched phone neither the bar nor the sheet sits under the notch
- [ ] **Draft text (UC-29):** on a draft, **Edit text** shows the text (paged markdown for an auto-paged import); save with a line split → the reader renumbers; open the document → the button is gone
- [ ] **First page with text:** a PDF import with picture pages first opens on the first page with text; Settings → untick *Open on the first page with text* → it opens on page 1
- [ ] **Markdown look (UC-30):** `# Heading`, `**bold**`, `*italic*` lines are styled with the markers dimmed; a proposal made on a selection inside a bold word targets the right characters
- [ ] **Export (UC-31):** *All proposals* opens in Norwegian Excel as columns; *My proposals* holds only yours; *Text as markdown* appears for the owner only
- [ ] **Dialogs with a screen reader (Phase K):** VoiceOver (iOS/macOS) and TalkBack announce the modal title when it opens; Escape (hardware keyboard) closes it; the next focus is on the button that opened it
- [ ] **Show N lines around:** proposal page → the button widens the Original and Proposed previews to the dimmed surrounding lines, fetches a neighbouring page when needed, *Go to document ↗* jumps to the line
- [ ] **Norwegian interface:** header **NO** → the proposing flow, cards and proposal page are Norwegian on desktop and phone; **EN** back; reload keeps the choice
- [ ] **Short guide first:** with the howto video published, the login card and footer list it before the long tutorials; `TUTORIAL_HIDE` removes a named video from the list
- [ ] Lockdown: `npm run lockdown -- on "Test"` → every page is the bilingual notice, API calls 503, `/healthz` 200; `off` reopens (see manual-validation.md)
- [ ] Voice studio: `npm run studio -- on`, open the printed URL, record and save one take, reload (the green mark stays, Play replays it), `npm run studio -- off` → the URL shows the app shell (see manual-validation.md)
