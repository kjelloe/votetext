'use strict';

// Must be set before any project module is required — dotenv will not override existing env vars
process.env.DATABASE_PATH = './data/test_votetext.db';
process.env.MAINTENANCE_FILE = './data/test_MAINTENANCE';
process.env.STUDIO_FILE = './data/test_STUDIO';
process.env.STUDIO_TAKES_DIR = './data/test_studio';
process.env.PORT = '3099';
process.env.NODE_ENV = 'test';
process.env.OTP_WRONG_CODES_PER_IP = '20';   // AA22 proves the per-address protection at a small number; production defaults to 300 (Phase W.1)
process.env.SESSION_LIFETIME_HOURS = '1';
process.env.OTP_EXPIRY_MINUTES = '10';
process.env.RATE_LIMIT_MAX = '100000';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Initialise a fresh test database before loading any project module
const Database = require('better-sqlite3');
const DB_PATH = path.resolve('./data/test_votetext.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
const initDb = new Database(DB_PATH);
initDb.exec(schema);
initDb.close();

// Load project modules (they will use DATABASE_PATH already set above)
const app = require('../src/server');
const { db } = require('../src/db');

const BASE = 'http://localhost:3099/api';

// Shared test state — tests run sequentially and build on each other
let server;
let sessionCookie = '';  // alice
let viewerCookie = '';   // bob (viewer only)
let docId;
let variantId;
let commentId;

// ── Lifecycle ────────────────────────────────────────────────────────────────

before(async () => {
    await new Promise(resolve => { server = app.listen(3099, resolve); });
});

after(async () => {
    db.close();
    fs.rmSync(process.env.STUDIO_FILE, { force: true });
    fs.rmSync(process.env.STUDIO_TAKES_DIR, { recursive: true, force: true });
    await new Promise(resolve => server.close(resolve));
    if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
    // Also clean up WAL artefacts
    for (const ext of ['-shm', '-wal']) {
        const f = DB_PATH + ext;
        if (fs.existsSync(f)) fs.unlinkSync(f);
    }
});

// ── Helper ───────────────────────────────────────────────────────────────────

async function req(method, urlPath, opts = {}) {
    const { body, cookie, ip } = opts;
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers['Cookie'] = cookie;
    // The app trusts one proxy hop, so this sets req.ip — lets a test act as a distinct client address
    if (ip) headers['X-Forwarded-For'] = ip;

    const res = await fetch(BASE + urlPath, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const data = res.status === 204 ? null : await res.json();
    const setCookie = res.headers.get('set-cookie') || '';
    const m = setCookie.match(/session_id=([^;]+)/);

    return { status: res.status, data, sessionId: m ? m[1] : null };
}

// Read the most-recent unused OTP from the test DB directly
function latestOtp(email) {
    return db.prepare(
        "SELECT code FROM otp_codes WHERE email = ? AND used = 0 ORDER BY created_at DESC LIMIT 1"
    ).get(email.toLowerCase());
}

async function loginAs(email) {
    await req('POST', '/auth/request-otp', { body: { email } });
    const r = await req('POST', '/auth/verify-otp', { body: { email, code: latestOtp(email).code } });
    return `session_id=${r.sessionId}`;
}

// Resolve gate: proposals without a final tally block resolution. Asserts the
// 422, then marks the listed proposals as not voting so the caller can resolve.
async function rejectUntallied(documentId, cookie) {
    const r = await req('POST', `/documents/${documentId}/status`, { body: { status: 'resolved' }, cookie });
    assert.equal(r.status, 422, 'untallied proposals must block resolution');
    assert.ok(Array.isArray(r.data.untallied) && r.data.untallied.length > 0, '422 body lists the untallied proposals');
    for (const id of r.data.untallied) {
        const p = await req('PATCH', `/variants/${id}/review-status`, { body: { status: 'rejected' }, cookie });
        assert.equal(p.status, 200);
    }
}

// ── AUTH ─────────────────────────────────────────────────────────────────────

test('POST /auth/request-otp — missing email → 400', async () => {
    const r = await req('POST', '/auth/request-otp', { body: {} });
    assert.equal(r.status, 400);
});

test('POST /auth/request-otp — invalid email → 400', async () => {
    const r = await req('POST', '/auth/request-otp', { body: { email: 'notvalid' } });
    assert.equal(r.status, 400);
});

test('POST /auth/request-otp — lang: "no" is accepted and still stores a code (the mail text itself is covered by the otpMail unit test)', async () => {
    const r = await req('POST', '/auth/request-otp', { body: { email: 'lang-test@example.com', lang: 'no' } });
    assert.equal(r.status, 200);
    assert.ok(db.prepare('SELECT 1 FROM otp_codes WHERE email = ?').get('lang-test@example.com'), 'code stored');
});

test('POST /auth/request-otp — valid email → 200, OTP saved', async () => {
    const r = await req('POST', '/auth/request-otp', { body: { email: 'alice@test.com' } });
    assert.equal(r.status, 200);
    assert.equal(r.data.message, 'Code sent');
    const otp = latestOtp('alice@test.com');
    assert.ok(otp, 'OTP record should exist in DB');
    assert.match(otp.code, /^\d{6}$/, 'OTP should be 6 digits');
});

test('POST /auth/verify-otp — wrong code → 401', async () => {
    const r = await req('POST', '/auth/verify-otp', { body: { email: 'alice@test.com', code: '000000' } });
    assert.equal(r.status, 401);
});

test('POST /auth/verify-otp — correct code → 200, session cookie set', async () => {
    const otp = latestOtp('alice@test.com');
    const r = await req('POST', '/auth/verify-otp', { body: { email: 'alice@test.com', code: otp.code } });
    assert.equal(r.status, 200);
    assert.ok(r.data.user);
    assert.equal(r.data.user.email, 'alice@test.com');
    assert.ok(r.sessionId, 'session_id cookie should be present in response');
    sessionCookie = `session_id=${r.sessionId}`;
    // Site role: only creators may create documents (group AC covers the gate itself)
    db.prepare("UPDATE users SET role = 'creator' WHERE email = 'alice@test.com'").run();
});

test('POST /auth/verify-otp — used code → 401', async () => {
    // The OTP was marked used in the previous test
    const otp = db.prepare("SELECT code FROM otp_codes WHERE email = 'alice@test.com' ORDER BY created_at DESC LIMIT 1").get();
    const r = await req('POST', '/auth/verify-otp', { body: { email: 'alice@test.com', code: otp.code } });
    assert.equal(r.status, 401);
});

test('GET /auth/me — no cookie → 401', async () => {
    const r = await req('GET', '/auth/me');
    assert.equal(r.status, 401);
});

test('GET /auth/me — valid session → 200', async () => {
    const r = await req('GET', '/auth/me', { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.email, 'alice@test.com');
});

test('PATCH /auth/profile — update display name → 200', async () => {
    const r = await req('PATCH', '/auth/profile', { body: { display_name: 'Alice Test', organization: 'TestCo' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.display_name, 'Alice Test');
});

test('PATCH /auth/profile — set is_non_searchable → 200', async () => {
    const r = await req('PATCH', '/auth/profile', { body: { is_non_searchable: 1 }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.is_non_searchable, 1);
    // reset
    await req('PATCH', '/auth/profile', { body: { is_non_searchable: 0 }, cookie: sessionCookie });
});

// Set up a second user (Bob) with viewer access for access-control tests
test('Setup: create viewer user Bob', async () => {
    await req('POST', '/auth/request-otp', { body: { email: 'bob@test.com' } });
    const otp = latestOtp('bob@test.com');
    const r = await req('POST', '/auth/verify-otp', { body: { email: 'bob@test.com', code: otp.code } });
    assert.equal(r.status, 200);
    viewerCookie = `session_id=${r.sessionId}`;
});

// ── USER SEARCH ───────────────────────────────────────────────────────────────

test('GET /auth/search — query < 3 chars → empty', async () => {
    const r = await req('GET', '/auth/search?q=bo', { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.users, []);
});

test('GET /auth/search — matches bob by email prefix, excludes self → 200', async () => {
    const r = await req('GET', '/auth/search?q=bob', { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.users.some(u => u.email === 'bob@test.com'), 'bob found');
    assert.ok(!r.data.users.some(u => u.email === 'alice@test.com'), 'alice excluded (self)');
});

test('GET /auth/search — non-searchable user excluded', async () => {
    db.prepare("UPDATE users SET is_non_searchable = 1 WHERE email = 'bob@test.com'").run();
    const r = await req('GET', '/auth/search?q=bob', { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(!r.data.users.some(u => u.email === 'bob@test.com'), 'non-searchable bob not returned');
    db.prepare("UPDATE users SET is_non_searchable = 0 WHERE email = 'bob@test.com'").run();
});

test('GET /auth/search — unauthenticated → 401', async () => {
    const r = await req('GET', '/auth/search?q=bob');
    assert.equal(r.status, 401);
});

// ── DOCUMENTS ─────────────────────────────────────────────────────────────────

test('POST /documents — missing title → 400', async () => {
    const r = await req('POST', '/documents', { body: { text: 'some text' }, cookie: sessionCookie });
    assert.equal(r.status, 400);
});

test('POST /documents — missing text → 400', async () => {
    const r = await req('POST', '/documents', { body: { title: 'Test' }, cookie: sessionCookie });
    assert.equal(r.status, 400);
});

test('POST /documents — valid → 201, lines created', async () => {
    const text = 'First line\nSecond line\nThird line\nFourth line\nFifth line';
    const r = await req('POST', '/documents', {
        body: { title: 'Test Document', text, description: 'A test doc', settings: { lines_per_page: 3 } },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    assert.ok(r.data.document.id);
    assert.equal(r.data.document.title, 'Test Document');
    assert.equal(r.data.document.total_lines, 5);
    assert.equal(r.data.document.total_pages, 2); // 5 lines / 3 per page = 2 pages
    assert.equal(r.data.document.total_chars, text.length);
    docId = r.data.document.id;
});

test('GET /documents — lists user documents → 200', async () => {
    const r = await req('GET', '/documents', { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.documents));
    assert.ok(r.data.documents.some(d => d.id === docId));
});

test('GET /documents/:id — → 200 with metadata', async () => {
    const r = await req('GET', `/documents/${docId}`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.title, 'Test Document');
    assert.equal(r.data.document.status, 'draft');
});

test('GET /documents/:id — includes owner_organization field → 200', async () => {
    const r = await req('GET', `/documents/${docId}`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok('owner_organization' in r.data.document, 'owner_organization should be present');
});

test('GET /documents/:id/lines — page 1 returns lines with correct char offsets', async () => {
    const r = await req('GET', `/documents/${docId}/lines?page=1`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.page, 1);
    assert.equal(r.data.total_pages, 2);
    assert.equal(r.data.lines.length, 3);

    // Verify char offsets are contiguous
    const lines = r.data.lines;
    assert.equal(lines[0].char_offset_start, 0);
    assert.equal(lines[0].char_offset_end, 10);           // 'First line'
    assert.equal(lines[1].char_offset_start, 11);         // +1 for \n
    assert.equal(lines[1].char_offset_end, 22);           // 'Second line'
    assert.equal(lines[2].char_offset_start, 23);
});

test('GET /documents/:id/lines?line=N — answers with the page that holds line N; unknown line → 404', async () => {
    const r = await req('GET', `/documents/${docId}/lines?line=1`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.page, 1);
    assert.ok(r.data.lines.some(l => l.line_num === 1), 'the page contains the line');
    const last = db.prepare('SELECT MAX(line_num) AS n, MAX(page_num) AS p FROM document_lines WHERE document_id = ?').get(docId);
    const r2 = await req('GET', `/documents/${docId}/lines?line=${last.n}`, { cookie: sessionCookie });
    assert.equal(r2.data.page, last.p, 'the last line is on the last page');
    const r3 = await req('GET', `/documents/${docId}/lines?line=99999`, { cookie: sessionCookie });
    assert.equal(r3.status, 404);
    assert.equal(r3.data.error, 'Line not found');
});

test('GET /documents/:id/lines — page 2 returns remaining lines', async () => {
    const r = await req('GET', `/documents/${docId}/lines?page=2`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.lines.length, 2);
});

test('GET /documents/:id/text — returns full reconstructed text → 200', async () => {
    const r = await req('GET', `/documents/${docId}/text`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(typeof r.data.text === 'string' && r.data.text.length > 0);
    assert.ok(r.data.text.includes('First line'), 'contains first line text');
});

test('PATCH /documents/:id — update title and settings → 200', async () => {
    const r = await req('PATCH', `/documents/${docId}`, {
        body: { title: 'Updated Title', settings: { allow_anonymous_view: false } },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.title, 'Updated Title');
});

test('POST /documents/:id/status — invalid transition (draft → voting) → 422', async () => {
    const r = await req('POST', `/documents/${docId}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    assert.equal(r.status, 422);
});

test('POST /documents/:id/status — valid transition (draft → open) → 200', async () => {
    const r = await req('POST', `/documents/${docId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'open');
});

// ── VARIANTS ──────────────────────────────────────────────────────────────────

test('POST /documents/:id/variants — invalid char range → 400', async () => {
    const r = await req('POST', `/documents/${docId}/variants`, {
        body: { char_start: 10, char_end: 5, operation: 'replace', new_text: 'x', title: 'bad' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

test('POST /documents/:id/variants — replace → 201', async () => {
    const r = await req('POST', `/documents/${docId}/variants`, {
        body: { char_start: 0, char_end: 10, operation: 'replace', new_text: 'Changed line', title: 'Fix first line', rationale: 'Better wording' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    assert.ok(r.data.variant.id);
    assert.equal(r.data.variant.operation, 'replace');
    assert.equal(r.data.variant.status, 'pending');
    variantId = r.data.variant.id;
});

test('POST /documents/:id/variants — insert → 201', async () => {
    const r = await req('POST', `/documents/${docId}/variants`, {
        body: { char_start: 0, char_end: 0, operation: 'insert', new_text: 'PREAMBLE\n', title: 'Add preamble' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.variant.operation, 'insert');
});

test('POST /documents/:id/variants — delete → 201', async () => {
    const r = await req('POST', `/documents/${docId}/variants`, {
        body: { char_start: 11, char_end: 22, operation: 'delete', new_text: '', title: 'Remove second line' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.variant.operation, 'delete');
});

test('GET /documents/:id/variants — lists all variants → 200', async () => {
    const r = await req('GET', `/documents/${docId}/variants`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.variants.length >= 3);
    const v = r.data.variants[0];
    assert.ok('proposer_org' in v, 'proposer_org field present');
    assert.ok('line_start' in v, 'line_start field present');
    assert.ok('line_end' in v, 'line_end field present');
    assert.ok(v.line_start >= 1, 'line_start is a valid line number');
    // variants must be returned in document position order
    const charStarts = r.data.variants.map(x => x.char_start);
    for (let i = 1; i < charStarts.length; i++) {
        assert.ok(charStarts[i] >= charStarts[i - 1], 'variants ordered by char_start ASC');
    }
});

test('GET /variants/:id — → 200 with proposer name', async () => {
    const r = await req('GET', `/variants/${variantId}`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.variant.proposer_name);
});

test('PATCH /variants/:id — update title → 200', async () => {
    const r = await req('PATCH', `/variants/${variantId}`, {
        body: { title: 'Corrected first line' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.title, 'Corrected first line');
});

// ── VOTING ────────────────────────────────────────────────────────────────────

test('POST /variants/:id/vote — invalid value → 400', async () => {
    const r = await req('POST', `/variants/${variantId}/vote`, { body: { vote_value: 2 }, cookie: sessionCookie });
    assert.equal(r.status, 400);
});

test('POST /variants/:id/vote — cast for (1) → 200, tally updated', async () => {
    const r = await req('POST', `/variants/${variantId}/vote`, { body: { vote_value: 1 }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.tallies.votes_for, 1);
    assert.equal(r.data.tallies.votes_against, 0);
});

test('POST /variants/:id/vote — change to against (-1) → 200, tally recalculated', async () => {
    const r = await req('POST', `/variants/${variantId}/vote`, { body: { vote_value: -1 }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.tallies.votes_for, 0);
    assert.equal(r.data.tallies.votes_against, 1);
});

test('POST /variants/:id/vote — abstain (0) → 200', async () => {
    const r = await req('POST', `/variants/${variantId}/vote`, { body: { vote_value: 0 }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.tallies.votes_abstain, 1);
    assert.equal(r.data.tallies.votes_against, 0);
});

test('DELETE /variants/:id/vote — retract → 204', async () => {
    const r = await req('DELETE', `/variants/${variantId}/vote`, { cookie: sessionCookie });
    assert.equal(r.status, 204);
    // Verify tally is back to 0
    const check = await req('GET', `/variants/${variantId}/votes`, { cookie: sessionCookie });
    assert.equal(check.data.tallies.votes_abstain, 0);
});

test('GET /variants/:id/votes — → 200 with tallies', async () => {
    // Cast one vote first
    await req('POST', `/variants/${variantId}/vote`, { body: { vote_value: 1 }, cookie: sessionCookie });
    const r = await req('GET', `/variants/${variantId}/votes`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.votes));
    assert.equal(r.data.tallies.votes_for, 1);
});

// ── COMMENTS ──────────────────────────────────────────────────────────────────

test('POST /variants/:id/comments — empty text → 400', async () => {
    const r = await req('POST', `/variants/${variantId}/comments`, { body: { text: '' }, cookie: sessionCookie });
    assert.equal(r.status, 400);
});

test('POST /variants/:id/comments — top-level comment → 201', async () => {
    const r = await req('POST', `/variants/${variantId}/comments`, {
        body: { text: 'This looks good to me.' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    assert.ok(r.data.comment.id);
    commentId = r.data.comment.id;
});

test('POST /variants/:id/comments — reply to comment → 201', async () => {
    const r = await req('POST', `/variants/${variantId}/comments`, {
        body: { text: 'Agreed, I support this.', parent_comment_id: commentId },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.comment.parent_comment_id, commentId);
});

test('POST /variants/:id/comments — reply to reply → 422 (max 2 levels)', async () => {
    // Get the reply's ID
    const listR = await req('GET', `/variants/${variantId}/comments`, { cookie: sessionCookie });
    const top = listR.data.comments.find(c => c.id === commentId);
    const replyId = top && top.replies && top.replies[0] && top.replies[0].id;
    if (!replyId) return; // guard: if reply not found, skip gracefully

    const r = await req('POST', `/variants/${variantId}/comments`, {
        body: { text: 'Third level — should fail', parent_comment_id: replyId },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 422);
});

test('GET /variants/:id/comments — threaded structure → 200', async () => {
    const r = await req('GET', `/variants/${variantId}/comments`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.comments));
    const top = r.data.comments.find(c => c.id === commentId);
    assert.ok(top, 'Top-level comment should exist');
    assert.ok(Array.isArray(top.replies), 'Replies should be an array');
    assert.equal(top.replies.length, 1, 'Should have one reply');
});

test('DELETE /comments/:id — non-author → 403', async () => {
    // viewerCookie is Bob who did not post the comment
    const r = await req('DELETE', `/comments/${commentId}`, { cookie: viewerCookie });
    assert.equal(r.status, 403);
});

test('DELETE /comments/:id — author → 204', async () => {
    // Create a fresh comment to delete
    const c = await req('POST', `/variants/${variantId}/comments`, { body: { text: 'to be deleted' }, cookie: sessionCookie });
    const r = await req('DELETE', `/comments/${c.data.comment.id}`, { cookie: sessionCookie });
    assert.equal(r.status, 204);
});

// ── ACTIVITY FEED ─────────────────────────────────────────────────────────────

test('GET /activity — returns user activity → 200', async () => {
    const r = await req('GET', '/activity', { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.activity));
    assert.ok(r.data.activity.length > 0, 'Activity feed should not be empty');
});

test('GET /documents/:id/activity — document activity → 200', async () => {
    const r = await req('GET', `/documents/${docId}/activity`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.activity));
    const actions = r.data.activity.map(a => a.action);
    assert.ok(actions.includes('document_created'));
});

// ── ACCESS CONTROL ────────────────────────────────────────────────────────────

test('GET /documents/:id/access — includes my_access_level and default_access → 200', async () => {
    const r = await req('GET', `/documents/${docId}/access`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok('my_access_level' in r.data, 'my_access_level present');
    assert.ok('default_access' in r.data, 'default_access present');
    assert.equal(r.data.my_access_level, 'admin');
});

test('PATCH /documents/:id — set default_access grants implicit access to unregistered user → 200/403', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Default access doc', text: 'hello world' }, cookie: sessionCookie });
    const dId = d.data.document.id;

    // Bob has no explicit access — denied
    const before = await req('GET', `/documents/${dId}`, { cookie: viewerCookie });
    assert.equal(before.status, 403, 'denied before default_access set');

    // Set default_access to viewer and open the document (drafts require editor+)
    await req('PATCH', `/documents/${dId}`, { body: { settings: { default_access: 'viewer' } }, cookie: sessionCookie });
    await req('POST', `/documents/${dId}/status`, { body: { status: 'open' }, cookie: sessionCookie });

    // Bob can now access
    const after = await req('GET', `/documents/${dId}`, { cookie: viewerCookie });
    assert.equal(after.status, 200, 'accessible after default_access=viewer on open doc');
});

test('POST /documents/:id/access — cannot grant level above own → 403', async () => {
    // Alice is owner (admin). Grant Bob admin first so Bob can use access endpoint.
    await req('POST', `/documents/${docId}/access`, { body: { email: 'bob@test.com', access_level: 'admin' }, cookie: sessionCookie });
    // admin is the highest level — nothing higher exists, so test the validation message directly
    // by checking the endpoint rejects an invalid level
    const r = await req('POST', `/documents/${docId}/access`, {
        body: { email: 'other@test.com', access_level: 'superadmin' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400, 'invalid level rejected');
    // reset Bob back to viewer for subsequent tests
    const bobUser = db.prepare("SELECT id FROM users WHERE email = 'bob@test.com'").get();
    await req('PATCH', `/documents/${docId}/access/${bobUser.id}`, { body: { access_level: 'viewer' }, cookie: sessionCookie });
});

test('POST /documents/:id/access — grant viewer to Bob → 201', async () => {
    const r = await req('POST', `/documents/${docId}/access`, {
        body: { email: 'bob@test.com', access_level: 'viewer' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
});

test('POST /documents/:id/variants — viewer cannot propose → 403', async () => {
    const r = await req('POST', `/documents/${docId}/variants`, {
        body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'x', title: 'Bob proposes' },
        cookie: viewerCookie,
    });
    assert.equal(r.status, 403);
});

test('PATCH /documents/:id/access/:userId — upgrade Bob to proposer → 200', async () => {
    const bobUser = db.prepare("SELECT id FROM users WHERE email = 'bob@test.com'").get();
    const r = await req('PATCH', `/documents/${docId}/access/${bobUser.id}`, {
        body: { access_level: 'proposer' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
});

test('POST /documents/:id/variants — proposer can now propose → 201', async () => {
    const r = await req('POST', `/documents/${docId}/variants`, {
        body: { char_start: 0, char_end: 10, operation: 'replace', new_text: 'Bob\'s line', title: 'Bob proposes' },
        cookie: viewerCookie,
    });
    assert.equal(r.status, 201);
});

test('POST /documents/:id/access — block Bob → 200', async () => {
    const bobUser = db.prepare("SELECT id FROM users WHERE email = 'bob@test.com'").get();
    const r = await req('PATCH', `/documents/${docId}/access/${bobUser.id}`, {
        body: { blocked: true },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
});

test('GET /documents/:id — blocked user → 403', async () => {
    const r = await req('GET', `/documents/${docId}`, { cookie: viewerCookie });
    assert.equal(r.status, 403);
});

// ── STATUS LIFECYCLE ──────────────────────────────────────────────────────────

test('POST /documents/:id/status — full lifecycle: open → voting → resolved → archived', async () => {
    // Unblock Bob first for clean state
    const bobUser = db.prepare("SELECT id FROM users WHERE email = 'bob@test.com'").get();
    await req('PATCH', `/documents/${docId}/access/${bobUser.id}`, { body: { blocked: false }, cookie: sessionCookie });

    let r = await req('POST', `/documents/${docId}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'voting');

    await rejectUntallied(docId, sessionCookie);
    r = await req('POST', `/documents/${docId}/status`, { body: { status: 'resolved' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'resolved');

    r = await req('POST', `/documents/${docId}/status`, { body: { status: 'archived' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'archived');
});

test('POST /variants/:id/vote — resolved document → 422', async () => {
    const r = await req('POST', `/variants/${variantId}/vote`, { body: { vote_value: 1 }, cookie: sessionCookie });
    assert.equal(r.status, 422);
});

// ── VARIANT RELATIONS ─────────────────────────────────────────────────────────

test('POST /variants/:id/relations — add relation → 201', async () => {
    // Create a fresh doc/variants for relation test
    const doc = await req('POST', '/documents', { body: { title: 'Rel doc', text: 'abc def ghi' }, cookie: sessionCookie });
    const d = doc.data.document;
    await req('POST', `/documents/${d.id}/status`, { body: { status: 'open' }, cookie: sessionCookie });

    const v1 = await req('POST', `/documents/${d.id}/variants`, { body: { char_start: 0, char_end: 3, operation: 'replace', new_text: 'xyz', title: 'v1' }, cookie: sessionCookie });
    const v2 = await req('POST', `/documents/${d.id}/variants`, { body: { char_start: 4, char_end: 7, operation: 'replace', new_text: 'uvw', title: 'v2' }, cookie: sessionCookie });

    const r = await req('POST', `/variants/${v1.data.variant.id}/relations`, {
        body: { to_variant_id: v2.data.variant.id, relation_type: 'conflicts' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
});

test('POST /variants/:id/relations — duplicate → 409; closed (archived) document → 422', async () => {
    const vList = db.prepare('SELECT id FROM variants WHERE document_id = ? LIMIT 2').all(docId);
    if (vList.length < 2) return;
    const [a, b] = vList;
    const closed = await req('POST', `/variants/${a.id}/relations`, { body: { to_variant_id: b.id, relation_type: 'conflicts' }, cookie: sessionCookie });
    assert.equal(closed.status, 422, 'docId is archived at this point: closed to new relations');

    const d = await req('POST', '/documents', { body: { title: 'Dup relation', text: 'Alpha beta gamma delta' }, cookie: sessionCookie });
    await req('POST', `/documents/${d.data.document.id}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const mk = async (cs, ce) => (await req('POST', `/documents/${d.data.document.id}/variants`, { body: { char_start: cs, char_end: ce, operation: 'replace', new_text: 'X', title: 'dup' }, cookie: sessionCookie })).data.variant.id;
    const x = await mk(0, 5), y = await mk(6, 10);
    db.prepare("INSERT OR IGNORE INTO variant_relations (from_variant_id, to_variant_id, relation_type, created_by) VALUES (?, ?, 'conflicts', 1)").run(x, y);
    const r = await req('POST', `/variants/${x}/relations`, { body: { to_variant_id: y, relation_type: 'conflicts' }, cookie: sessionCookie });
    assert.equal(r.status, 409);
    const bad = await req('POST', `/variants/${x}/relations`, { body: { to_variant_id: { id: y }, relation_type: 'conflicts' }, cookie: sessionCookie });
    assert.equal(bad.status, 400, 'a non-integer id is refused, not a 500');
});

// ── SOFT DELETE (G14) ─────────────────────────────────────────────────────────

test('DELETE /documents/:id — soft-deletes; subsequent GET → 404', async () => {
    const newDoc = await req('POST', '/documents', { body: { title: 'To delete', text: 'temporary' }, cookie: sessionCookie });
    const newDocId = newDoc.data.document.id;

    const del = await req('DELETE', `/documents/${newDocId}`, { cookie: sessionCookie });
    assert.equal(del.status, 204);

    const get = await req('GET', `/documents/${newDocId}`, { cookie: sessionCookie });
    assert.equal(get.status, 404);
});

// ── PRIVATE DOCUMENT — UNAUTHENTICATED ACCESS (G11–G13) ──────────────────────
// docId has allow_anonymous_view = false (set in the PATCH test above)

test('GET /variants/:id/comments — private doc, no auth → 403', async () => {
    const r = await req('GET', `/variants/${variantId}/comments`);
    assert.equal(r.status, 403);
});

test('GET /variants/:id/votes — private doc, no auth → 403', async () => {
    const r = await req('GET', `/variants/${variantId}/votes`);
    assert.equal(r.status, 403);
});

test('GET /variants/:id/relations — private doc, no auth → 403', async () => {
    const r = await req('GET', `/variants/${variantId}/relations`);
    assert.equal(r.status, 403);
});

// ── WITHDRAW VARIANT (C10 / C11) ──────────────────────────────────────────────

let withdrawDocId, withdrawVarId;

test('DELETE /variants/:id — withdraw → status = withdrawn', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Withdraw test', text: 'abc def ghi' }, cookie: sessionCookie });
    withdrawDocId = d.data.document.id;
    await req('POST', `/documents/${withdrawDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });

    const v = await req('POST', `/documents/${withdrawDocId}/variants`, {
        body: { char_start: 0, char_end: 3, operation: 'replace', new_text: 'xyz', title: 'to withdraw' },
        cookie: sessionCookie,
    });
    withdrawVarId = v.data.variant.id;

    const r = await req('DELETE', `/variants/${withdrawVarId}`, { cookie: sessionCookie });
    assert.equal(r.status, 200);

    const check = await req('GET', `/variants/${withdrawVarId}`, { cookie: sessionCookie });
    assert.equal(check.data.variant.status, 'withdrawn');
});

test('GET /documents/:id/variants — withdrawn variant excluded from list', async () => {
    const r = await req('GET', `/documents/${withdrawDocId}/variants`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(!r.data.variants.some(v => v.id === withdrawVarId), 'Withdrawn variant must not appear in list');
});

// ── COMMENT PATCH (F5 / F6 / F8) ─────────────────────────────────────────────

let commentPatchVariantId, aliceCommentId, bobCommentId2;

test('Setup: doc + variant + comments for comment-patch tests', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Comment patch test', text: 'some text here' }, cookie: sessionCookie });
    const commentPatchDocId = d.data.document.id;
    await req('POST', `/documents/${commentPatchDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    await req('POST', `/documents/${commentPatchDocId}/access`, {
        body: { email: 'bob@test.com', access_level: 'commenter' },
        cookie: sessionCookie,
    });

    const v = await req('POST', `/documents/${commentPatchDocId}/variants`, {
        body: { char_start: 0, char_end: 4, operation: 'replace', new_text: 'other', title: 'patch variant' },
        cookie: sessionCookie,
    });
    commentPatchVariantId = v.data.variant.id;

    const ac = await req('POST', `/variants/${commentPatchVariantId}/comments`, { body: { text: 'original text' }, cookie: sessionCookie });
    aliceCommentId = ac.data.comment.id;

    const bc = await req('POST', `/variants/${commentPatchVariantId}/comments`, { body: { text: 'bob original' }, cookie: viewerCookie });
    bobCommentId2 = bc.data.comment.id;
});

test('PATCH /comments/:id — author within edit window → 200', async () => {
    const r = await req('PATCH', `/comments/${aliceCommentId}`, { body: { text: 'edited text' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.comment.text, 'edited text');
});

test('PATCH /comments/:id — non-author → 403', async () => {
    const r = await req('PATCH', `/comments/${aliceCommentId}`, { body: { text: 'bob hacking' }, cookie: viewerCookie });
    assert.equal(r.status, 403);
});

test('DELETE /comments/:id — document admin deletes another user\'s comment → 204', async () => {
    const r = await req('DELETE', `/comments/${bobCommentId2}`, { cookie: sessionCookie });
    assert.equal(r.status, 204);
});

// ── ACTIVITY MINE FILTER (I2) ─────────────────────────────────────────────────

test('GET /activity?since=<iso> — only rows newer than the client\'s newest, up to 100; a bad value is ignored (Phase W.5)', async () => {
    const all = await req('GET', '/activity', { cookie: sessionCookie });
    assert.equal(all.status, 200);
    assert.ok(all.data.activity.length >= 2, 'the shared state has produced activity');
    const newest = all.data.activity[0].created_at;
    const second = all.data.activity[1].created_at;
    const none = await req('GET', `/activity?since=${encodeURIComponent(newest)}`, { cookie: sessionCookie });
    assert.equal(none.status, 200);
    assert.deepStrictEqual(none.data.activity, [], 'nothing is newer than the newest');
    const some = await req('GET', `/activity?since=${encodeURIComponent(second)}`, { cookie: sessionCookie });
    assert.ok(some.data.activity.length >= 1);
    for (const e of some.data.activity) assert.ok(e.created_at > second, 'every row is newer than since');
    const bad = await req('GET', '/activity?since=yesterday', { cookie: sessionCookie });
    assert.equal(bad.status, 200);
    assert.equal(bad.data.activity.length, all.data.activity.length, 'a malformed since is ignored and the normal page is returned');
});

test('GET /activity?mine=true — returns only own actions', async () => {
    const all = await req('GET', '/activity', { cookie: sessionCookie });
    const mine = await req('GET', '/activity?mine=true', { cookie: sessionCookie });
    assert.equal(mine.status, 200);
    assert.ok(Array.isArray(mine.data.activity));
    assert.ok(all.data.activity.length >= mine.data.activity.length, 'Mine feed must be subset of all feed');
    const aliceUser = db.prepare("SELECT id FROM users WHERE email = 'alice@test.com'").get();
    assert.ok(
        mine.data.activity.every(a => a.user_id === aliceUser.id),
        'Every item in mine feed must belong to Alice'
    );
});

// ── STATUS LIFECYCLE EDGE CASES (H7 / H9) ────────────────────────────────────
// docId is archived at this point in the test sequence

test('POST /documents/:id/status — archived → open → 422; archived → resolved reopens (admin only) and back', async () => {
    let r = await req('POST', `/documents/${docId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    assert.equal(r.status, 422);
    r = await req('POST', `/documents/${docId}/status`, { body: { status: 'resolved' }, cookie: sessionCookie });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.document.status, 'resolved');
    r = await req('POST', `/documents/${docId}/status`, { body: { status: 'archived' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
});

test('POST /documents/:id/variants — propose on archived document → 422', async () => {
    const r = await req('POST', `/documents/${docId}/variants`, {
        body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'x', title: 'on archived' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 422);
});

// ── ANONYMOUS ACCESS (G7 / G8) ───────────────────────────────────────────────

let anonDocId;

test('Setup: create public + private doc for anonymous access tests', async () => {
    const priv = await req('POST', '/documents', { body: { title: 'Private doc', text: 'secret content' }, cookie: sessionCookie });
    // Leave allow_anonymous_view = false (default)

    const pub = await req('POST', '/documents', {
        body: { title: 'Public doc', text: 'open content', settings: { allow_anonymous_view: true } },
        cookie: sessionCookie,
    });
    // Open both docs — draft docs are only visible to editor+ even with allow_anonymous_view
    await req('POST', `/documents/${priv.data.document.id}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    await req('POST', `/documents/${pub.data.document.id}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    anonDocId = { priv: priv.data.document.id, pub: pub.data.document.id };
});

test('GET /documents/:id — private doc, no auth → 403', async () => {
    const r = await req('GET', `/documents/${anonDocId.priv}`);
    assert.equal(r.status, 403);
});

test('GET /documents/:id — public doc (allow_anonymous_view), no auth → 200', async () => {
    const r = await req('GET', `/documents/${anonDocId.pub}`);
    assert.equal(r.status, 200);
});

// ── ACCESS RECORD DELETION (G9) ──────────────────────────────────────────────

test('DELETE /documents/:id/access/:userId — revoke access → 204', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Access test', text: 'abc' }, cookie: sessionCookie });
    const dId = d.data.document.id;
    await req('POST', `/documents/${dId}/access`, { body: { email: 'bob@test.com', access_level: 'viewer' }, cookie: sessionCookie });
    const bobUser = db.prepare("SELECT id FROM users WHERE email = 'bob@test.com'").get();

    const r = await req('DELETE', `/documents/${dId}/access/${bobUser.id}`, { cookie: sessionCookie });
    assert.equal(r.status, 204);

    // Bob can no longer access the document
    const check = await req('GET', `/documents/${dId}`, { cookie: viewerCookie });
    assert.equal(check.status, 403);
});

// ── NON-OWNER DOCUMENT DELETE (G10) ──────────────────────────────────────────

test('DELETE /documents/:id — non-owner → 403', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Alice only', text: 'abc' }, cookie: sessionCookie });
    const r = await req('DELETE', `/documents/${d.data.document.id}`, { cookie: viewerCookie });
    assert.equal(r.status, 403);
});

// ── TWO USERS VOTING (E8) ─────────────────────────────────────────────────────

test('Two different users vote on same variant → count = 2', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Two voters', text: 'abc def' }, cookie: sessionCookie });
    const dId = d.data.document.id;
    await req('POST', `/documents/${dId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    await req('POST', `/documents/${dId}/access`, { body: { email: 'bob@test.com', access_level: 'voter' }, cookie: sessionCookie });

    const v = await req('POST', `/documents/${dId}/variants`, {
        body: { char_start: 0, char_end: 3, operation: 'replace', new_text: 'xyz', title: 'two voters variant' },
        cookie: sessionCookie,
    });
    const vId = v.data.variant.id;

    await req('POST', `/variants/${vId}/vote`, { body: { vote_value: 1 }, cookie: sessionCookie });
    const r = await req('POST', `/variants/${vId}/vote`, { body: { vote_value: 1 }, cookie: viewerCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.tallies.votes_for, 2);
});

// ── VARIANT RANGE VALIDATION (C4) ─────────────────────────────────────────────

test('POST /documents/:id/variants — char_end > total_chars → 400', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Range test', text: 'abc' }, cookie: sessionCookie });
    const dId = d.data.document.id;
    await req('POST', `/documents/${dId}/status`, { body: { status: 'open' }, cookie: sessionCookie });

    const r = await req('POST', `/documents/${dId}/variants`, {
        body: { char_start: 0, char_end: 999, operation: 'replace', new_text: 'x', title: 'out of range' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

// ── VARIANT PATCH GUARDS (C8 / C9) ────────────────────────────────────────────

test('PATCH /variants/:id — non-proposer → 403', async () => {
    const r = await req('PATCH', `/variants/${variantId}`, { body: { title: 'Bob hacking' }, cookie: viewerCookie });
    assert.equal(r.status, 403);
});

test('PATCH /variants/:id — already withdrawn → 422', async () => {
    const r = await req('PATCH', `/variants/${withdrawVarId}`, { body: { title: 'edit withdrawn' }, cookie: sessionCookie });
    assert.equal(r.status, 422);
});

// ── RELATION EDGE CASES (D3 / D4 / D5 / D6) ──────────────────────────────────

let relDocId, relV1Id, relV2Id;

test('Setup: fresh doc + two variants for relation edge-case tests', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Rel edge', text: 'abcdefghij' }, cookie: sessionCookie });
    relDocId = d.data.document.id;
    await req('POST', `/documents/${relDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const v1 = await req('POST', `/documents/${relDocId}/variants`, {
        body: { char_start: 0, char_end: 3, operation: 'replace', new_text: 'xyz', title: 'rel v1' },
        cookie: sessionCookie,
    });
    const v2 = await req('POST', `/documents/${relDocId}/variants`, {
        body: { char_start: 4, char_end: 7, operation: 'replace', new_text: 'uvw', title: 'rel v2' },
        cookie: sessionCookie,
    });
    relV1Id = v1.data.variant.id;
    relV2Id = v2.data.variant.id;
});

test('POST /variants/:id/relations — self-relation → 400', async () => {
    const r = await req('POST', `/variants/${relV1Id}/relations`, {
        body: { to_variant_id: relV1Id, relation_type: 'conflicts' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

test('POST /variants/:id/relations — invalid relation_type → 400', async () => {
    const r = await req('POST', `/variants/${relV1Id}/relations`, {
        body: { to_variant_id: relV2Id, relation_type: 'hates' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

test('POST /variants/:id/relations — cross-document → 404 (no existence oracle on other documents)', async () => {
    const r = await req('POST', `/variants/${relV1Id}/relations`, {
        body: { to_variant_id: variantId, relation_type: 'conflicts' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 404);
});

test('GET /variants/:id/relations → 200, both sides returned', async () => {
    await req('POST', `/variants/${relV1Id}/relations`, {
        body: { to_variant_id: relV2Id, relation_type: 'based_on' },
        cookie: sessionCookie,
    });
    const r = await req('GET', `/variants/${relV1Id}/relations`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.relations));
    assert.ok(r.data.relations.some(rel =>
        (rel.from_variant_id === relV1Id && rel.to_variant_id === relV2Id) ||
        (rel.from_variant_id === relV2Id && rel.to_variant_id === relV1Id)
    ));
});

// ── DOCUMENT SIZE LIMIT (B5) ──────────────────────────────────────────────────

test('POST /documents — text exceeding MAX_DOCUMENT_CHARS → 400', async () => {
    const maxChars = parseInt(process.env.MAX_DOCUMENT_CHARS || '1000000');
    const r = await req('POST', '/documents', {
        body: { title: 'Too big', text: 'x'.repeat(maxChars + 1) },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

// ── OTP RATE LIMIT (A9) ───────────────────────────────────────────────────────

test('POST /auth/request-otp — 6th request in window → 429', async () => {
    const email = 'ratelimit@test.com';
    const max = parseInt(process.env.OTP_MAX_ATTEMPTS || '5');
    for (let i = 0; i < max; i++) {
        await req('POST', '/auth/request-otp', { body: { email } });
    }
    const r = await req('POST', '/auth/request-otp', { body: { email } });
    assert.equal(r.status, 429);
});

// ── COMMENT / VARIANT COOLDOWN (NODE_ENV=test skips enforcement) ──────────────

test('GET /documents/:id/variants — includes comment_heat; top_percent retired with the Most voted order → 200', async () => {
    const r = await req('GET', `/documents/${docId}/variants`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.comment_heat, 'comment_heat present');
    assert.equal(typeof r.data.comment_heat.orange, 'number');
    assert.equal(typeof r.data.comment_heat.red, 'number');
    assert.equal(r.data.top_percent, undefined);
});

test('GET /documents/:id/variants — each variant has comment_count → 200', async () => {
    const r = await req('GET', `/documents/${docId}/variants`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.variants.length > 0);
    for (const v of r.data.variants) {
        assert.ok('comment_count' in v, `variant ${v.id} missing comment_count`);
    }
});

// ── VOTING TRANSITION ─────────────────────────────────────────────────────────

let votingDocId;

test('GET /api/auth/me — returns config with voting defaults → 200', async () => {
    const r = await req('GET', '/auth/me', { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.config, 'config present');
    assert.equal(typeof r.data.config.toast_dismiss_seconds, 'number');
    assert.equal(typeof r.data.config.voting_countdown_default_minutes, 'number');
    assert.ok(Array.isArray(r.data.config.tutorial_videos), 'tutorial_videos lists the files under public/video/ (empty until published)');
    assert.equal(r.data.config.default_lang, 'en', 'DEFAULT_LANG unset → English');
});

test('GET /api/auth/config — DEFAULT_LANG=no makes Norwegian the default for visitors, anything else is English', async () => {
    process.env.DEFAULT_LANG = 'no';
    try {
        const r = await req('GET', '/auth/config');
        assert.equal(r.status, 200);
        assert.equal(r.data.config.default_lang, 'no');
    } finally { delete process.env.DEFAULT_LANG; }
    process.env.DEFAULT_LANG = 'sv';
    try { assert.equal((await req('GET', '/auth/config')).data.config.default_lang, 'en', 'unknown values fall back to English'); }
    finally { delete process.env.DEFAULT_LANG; }
    assert.equal((await req('GET', '/auth/config')).data.config.default_lang, 'en');
});

test('GET /api/auth/config — the same settings without a session, for the login page → 200', async () => {
    const r = await req('GET', '/auth/config');
    assert.equal(r.status, 200);
    assert.equal(r.data.config.toast_dismiss_seconds, 30);
    assert.ok(Array.isArray(r.data.config.tutorial_videos));
    for (const v of r.data.config.tutorial_videos) assert.match(v.url, /^\/video\/votetext-(?:tutorial|howto-propose)-(?:[a-z]+-)?[a-z]{2}\.subtitled\.mp4$/);
    assert.equal(r.data.user, undefined, 'no user data for a visitor');
});

test('Setup: create fresh open doc for voting transition tests', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Voting test doc', text: 'line one\nline two' }, cookie: sessionCookie });
    votingDocId = d.data.document.id;
    const r = await req('POST', `/documents/${votingDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'open');
});

test('POST /documents/:id/status { status: voting, countdown_minutes: 5 } — schedules → 200', async () => {
    const r = await req('POST', `/documents/${votingDocId}/status`, {
        body: { status: 'voting', countdown_minutes: 5 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'open', 'status stays open while countdown runs');
    assert.ok(r.data.document.voting_scheduled_at, 'voting_scheduled_at should be set');
    const scheduled = new Date(r.data.document.voting_scheduled_at).getTime();
    assert.ok(scheduled > Date.now(), 'scheduled time should be in the future');
});

test('GET /documents/:id — returns voting_scheduled_at when scheduled → 200', async () => {
    const r = await req('GET', `/documents/${votingDocId}`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok('voting_scheduled_at' in r.data.document, 'voting_scheduled_at field present');
    assert.ok(r.data.document.voting_scheduled_at, 'voting_scheduled_at is set');
});

test('POST /documents/:id/status { cancel_schedule: true } — cancels → 200', async () => {
    const r = await req('POST', `/documents/${votingDocId}/status`, {
        body: { cancel_schedule: true },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'open');
    assert.equal(r.data.document.voting_scheduled_at, null, 'voting_scheduled_at should be cleared');
});

test('POST /documents/:id/status { cancel_schedule: true } — no schedule → 422', async () => {
    const r = await req('POST', `/documents/${votingDocId}/status`, {
        body: { cancel_schedule: true },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 422);
});

test('Voting auto-transition — past voting_scheduled_at triggers status change on GET', async () => {
    const past = new Date(Date.now() - 1000).toISOString();
    db.prepare("UPDATE documents SET voting_scheduled_at = ? WHERE id = ?").run(past, votingDocId);

    const r = await req('GET', `/documents/${votingDocId}`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'voting', 'should auto-transition to voting');
    assert.equal(r.data.document.voting_scheduled_at, null, 'voting_scheduled_at cleared after transition');
});

test('POST /documents/:id/status { countdown_minutes: 0 } — immediate transition → 200', async () => {
    // Create another fresh doc in 'open' for immediate transition test
    const d = await req('POST', '/documents', { body: { title: 'Immediate vote doc', text: 'text here' }, cookie: sessionCookie });
    const immedId = d.data.document.id;
    await req('POST', `/documents/${immedId}/status`, { body: { status: 'open' }, cookie: sessionCookie });

    const r = await req('POST', `/documents/${immedId}/status`, {
        body: { status: 'voting', countdown_minutes: 0 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'voting', 'immediate transition should go straight to voting');
    assert.equal(r.data.document.voting_scheduled_at, null, 'no schedule set for immediate transition');
});

// ── REVIEW VIEW ──────────────────────────────────────────────────────────────

let reviewVariantId;

test('Setup: create variant in voting document for review tests', async () => {
    const r = await req('POST', `/documents/${votingDocId}/variants`, {
        body: { char_start: 0, char_end: 4, operation: 'replace', new_text: 'TEST', title: 'Review test variant' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    reviewVariantId = r.data.variant.id;
    assert.equal(r.data.variant.status, 'pending');
});

test('PATCH /variants/:id/review-status — set conflict → 200', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/review-status`, {
        body: { status: 'conflict' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.status, 'conflict');
});

test('PATCH /variants/:id/review-status — change from conflict to rejected → 200', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/review-status`, {
        body: { status: 'rejected' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.status, 'rejected');
});

test('PATCH /variants/:id/review-status — restore to pending → 200', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/review-status`, {
        body: { status: 'pending' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.status, 'pending');
});

test('PATCH /variants/:id/review-status — set not_applicable → 200', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/review-status`, {
        body: { status: 'not_applicable' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.status, 'not_applicable');
});

test('PATCH /variants/:id/review-status — invalid status → 400', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/review-status`, {
        body: { status: 'approved' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

test('PATCH /variants/:id/review-status — doc not in voting status → 422', async () => {
    const r = await req('PATCH', `/variants/${variantId}/review-status`, {
        body: { status: 'conflict' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 422);
});

test('PATCH /variants/:id/review-status — viewer has no access → 403', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/review-status`, {
        body: { status: 'pending' },
        cookie: viewerCookie,
    });
    assert.equal(r.status, 403);
});

// ── CONFLICT ORDER ───────────────────────────────────────────────────────────

let conflictVariant2Id;

test('Setup: create second variant in voting doc for conflict-order tests', async () => {
    const r = await req('POST', `/documents/${votingDocId}/variants`, {
        body: { char_start: 0, char_end: 8, operation: 'replace', new_text: 'OVERLAP', title: 'Conflict order variant' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    conflictVariant2Id = r.data.variant.id;
});

test('PATCH /variants/:id/conflict-order — set vote_order → 200', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/conflict-order`, {
        body: { vote_order: 1, parent_variant_id: null },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.vote_order, 1);
    assert.equal(r.data.variant.parent_variant_id, null);
});

test('PATCH /variants/:id/conflict-order — make child of another → 200', async () => {
    const r = await req('PATCH', `/variants/${conflictVariant2Id}/conflict-order`, {
        body: { vote_order: null, parent_variant_id: reviewVariantId },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.parent_variant_id, reviewVariantId);
    assert.equal(r.data.variant.vote_order, null);
});

test('PATCH /variants/:id/conflict-order — self as parent → 400', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/conflict-order`, {
        body: { vote_order: null, parent_variant_id: reviewVariantId },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

test('PATCH /variants/:id/conflict-order — nest 3 levels (child of child) → 400', async () => {
    // conflictVariant2Id is already a child of reviewVariantId
    // Create a 3rd variant and try to make it a child of conflictVariant2Id
    const d = await req('POST', `/documents/${votingDocId}/variants`, {
        body: { char_start: 0, char_end: 3, operation: 'replace', new_text: 'X', title: '3rd level test' },
        cookie: sessionCookie,
    });
    const thirdId = d.data.variant.id;
    const r = await req('PATCH', `/variants/${thirdId}/conflict-order`, {
        body: { parent_variant_id: conflictVariant2Id },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

test('PATCH /variants/:id/conflict-order — remove child (back to unordered) → 200', async () => {
    const r = await req('PATCH', `/variants/${conflictVariant2Id}/conflict-order`, {
        body: { vote_order: null, parent_variant_id: null },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.parent_variant_id, null);
    assert.equal(r.data.variant.vote_order, null);
});

test('PATCH /variants/:id/conflict-order — doc not in voting → 422', async () => {
    const r = await req('PATCH', `/variants/${variantId}/conflict-order`, {
        body: { vote_order: 1, parent_variant_id: null },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 422);
});

test('PATCH /variants/:id/conflict-order — viewer access → 403', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/conflict-order`, {
        body: { vote_order: 2, parent_variant_id: null },
        cookie: viewerCookie,
    });
    assert.equal(r.status, 403);
});

test('POST /documents/:id/status — voting → final_voting → 200', async () => {
    const r = await req('POST', `/documents/${votingDocId}/status`, {
        body: { status: 'final_voting' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'final_voting');
});

test('POST /documents/:id/status — final_voting → voting (back) → 200', async () => {
    const r = await req('POST', `/documents/${votingDocId}/status`, {
        body: { status: 'voting' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'voting');
});

// ── GROUP N — Auto-assign child vote_order ────────────────────────────────────

test('PATCH /variants/:id/conflict-order — make child without vote_order → auto-assigned → 200', async () => {
    // Send only parent_variant_id, omitting vote_order → backend assigns MAX(children)+1
    const r = await req('PATCH', `/variants/${conflictVariant2Id}/conflict-order`, {
        body: { parent_variant_id: reviewVariantId },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.parent_variant_id, reviewVariantId);
    assert.equal(r.data.variant.vote_order, 1); // first child → 1
});

test('PATCH /variants/:id/conflict-order — explicit vote_order:null still clears it → 200', async () => {
    // K9 compatibility: if client explicitly sends null, honour it (no auto-assign)
    const r = await req('PATCH', `/variants/${conflictVariant2Id}/conflict-order`, {
        body: { vote_order: null, parent_variant_id: null },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.parent_variant_id, null);
    assert.equal(r.data.variant.vote_order, null);
});

// ── GROUP M — Gap Fixes ───────────────────────────────────────────────────────

test('Setup: assign vote_order to conflictVariant2Id for gap-11 test (doc in voting)', async () => {
    const r = await req('PATCH', `/variants/${conflictVariant2Id}/conflict-order`, {
        body: { vote_order: 2 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.vote_order, 2);
});

test('PATCH /variants/:id — proposer cannot edit after voting has started → 422', async () => {
    const r = await req('PATCH', `/variants/${conflictVariant2Id}`, {
        body: { title: 'Should not be allowed' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 422);
});

// ── GROUP L — Final Voting ────────────────────────────────────────────────────

test('Setup: transition votingDocId back to final_voting for final-vote tests', async () => {
    const r = await req('POST', `/documents/${votingDocId}/status`, {
        body: { status: 'final_voting' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'final_voting');
});

test('PATCH /variants/:id/final-vote — record yes/no/abstain → 200', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/final-vote`, {
        body: { yes: 12, no: 3, abstain: 2 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.final_yes, 12);
    assert.equal(r.data.variant.final_no, 3);
    assert.equal(r.data.variant.final_abstain, 2);
});

test('PATCH /variants/:id/final-vote — partial update preserves existing values → 200', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/final-vote`, {
        body: { yes: 15 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.final_yes, 15);
    assert.equal(r.data.variant.final_no, 3);
    assert.equal(r.data.variant.final_abstain, 2);
});

test('PATCH /variants/:id/final-vote — negative count → 400', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/final-vote`, {
        body: { yes: -1 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

test('PATCH /variants/:id/final-vote — doc not in final_voting → 422', async () => {
    const r = await req('PATCH', `/variants/${variantId}/final-vote`, {
        body: { yes: 1, no: 0, abstain: 0 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 422);
});

test('PATCH /variants/:id/final-vote — viewer access → 403', async () => {
    const r = await req('PATCH', `/variants/${reviewVariantId}/final-vote`, {
        body: { yes: 1, no: 0, abstain: 0 },
        cookie: viewerCookie,
    });
    assert.equal(r.status, 403);
});

test('PATCH /documents/:id/doc-vote — record overall vote → 200', async () => {
    const r = await req('PATCH', `/documents/${votingDocId}/doc-vote`, {
        body: { yes: 42, no: 1, abstain: 3 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.doc_vote_yes, 42);
    assert.equal(r.data.document.doc_vote_no, 1);
    assert.equal(r.data.document.doc_vote_abstain, 3);
});

test('PATCH /documents/:id/doc-vote — doc not in final_voting → 422', async () => {
    const r = await req('PATCH', `/documents/${docId}/doc-vote`, {
        body: { yes: 1, no: 0, abstain: 0 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 422);
});

test('PATCH /documents/:id/doc-vote — viewer access → 403', async () => {
    const r = await req('PATCH', `/documents/${votingDocId}/doc-vote`, {
        body: { yes: 1, no: 0, abstain: 0 },
        cookie: viewerCookie,
    });
    assert.equal(r.status, 403);
});

// M group continued — these run while votingDocId is still in final_voting

test('POST /variants/:id/vote — blocked during final_voting → 422', async () => {
    const r = await req('POST', `/variants/${reviewVariantId}/vote`, {
        body: { vote_value: 1 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 422);
});

test('PATCH /review-status — allowed in final_voting and clears vote_order → 200', async () => {
    const r = await req('PATCH', `/variants/${conflictVariant2Id}/review-status`, {
        body: { status: 'rejected' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.status, 'rejected');
    assert.equal(r.data.variant.vote_order, null);
});

test('PATCH /review-status — restore conflictVariant2Id to pending for resolve test', async () => {
    const r = await req('PATCH', `/variants/${conflictVariant2Id}/review-status`, {
        body: { status: 'pending' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.status, 'pending');
});

test('Setup: record final tally on pending variant for resolve test', async () => {
    const r = await req('PATCH', `/variants/${conflictVariant2Id}/final-vote`, {
        body: { yes: 5, no: 2, abstain: 1 },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.final_yes, 5);
});

test('POST /documents/:id/status — final_voting → resolved — processes tallies → 200', async () => {
    await rejectUntallied(votingDocId, sessionCookie);
    const r = await req('POST', `/documents/${votingDocId}/status`, {
        body: { status: 'resolved' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'resolved');
});

test('GET variant after resolve — yes > no → status = approved', async () => {
    const r = await req('GET', `/variants/${conflictVariant2Id}`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.status, 'approved');
});

// ── GROUP O — Share Proposal ──────────────────────────────────────────────────

let shareDocId, shareVarId;

test('Setup: create doc + variant for share tests', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Share test doc', text: 'some text here' }, cookie: sessionCookie });
    shareDocId = d.data.document.id;
    await req('POST', `/documents/${shareDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const v = await req('POST', `/documents/${shareDocId}/variants`, {
        body: { char_start: 0, char_end: 4, operation: 'replace', new_text: 'other', title: 'Share variant' },
        cookie: sessionCookie,
    });
    shareVarId = v.data.variant.id;
});

test('GET /variants/:id — anonymous on non-public doc without share → 403', async () => {
    const r = await req('GET', `/variants/${shareVarId}`);
    assert.equal(r.status, 403);
});

test('PATCH /variants/:id/share — by non-proposer → 403', async () => {
    const r = await req('PATCH', `/variants/${shareVarId}/share`, { body: { allow_anonymous_share: 1 }, cookie: viewerCookie });
    assert.equal(r.status, 403);
});

test('PATCH /variants/:id/share — enable anonymous share → 200', async () => {
    const r = await req('PATCH', `/variants/${shareVarId}/share`, { body: { allow_anonymous_share: 1 }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.allow_anonymous_share, 1);
});

test('GET /variants/:id — anonymous access after share enabled → 200', async () => {
    const r = await req('GET', `/variants/${shareVarId}`);
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.id, shareVarId);
});

test('PATCH /variants/:id/share — disable anonymous share → 200', async () => {
    const r = await req('PATCH', `/variants/${shareVarId}/share`, { body: { allow_anonymous_share: 0 }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.allow_anonymous_share, 0);
});

// ── GROUP P — Draft Document Restriction ─────────────────────────────────────

let draftDocId;

test('Setup: create draft doc and grant viewer access to Bob', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Draft restriction doc', text: 'draft content' }, cookie: sessionCookie });
    draftDocId = d.data.document.id;
    await req('POST', `/documents/${draftDocId}/access`, { body: { email: 'bob@test.com', access_level: 'viewer' }, cookie: sessionCookie });
});

test('GET /documents/:id — draft doc, viewer access → 403', async () => {
    const r = await req('GET', `/documents/${draftDocId}`, { cookie: viewerCookie });
    assert.equal(r.status, 403);
});

test('GET /documents — draft doc not visible in Bob\'s list → absent', async () => {
    const r = await req('GET', '/documents', { cookie: viewerCookie });
    assert.equal(r.status, 200);
    assert.ok(!r.data.documents.find(d => d.id === draftDocId), 'draft doc not in list');
});

test('GET /documents/:id — draft doc, owner → 200', async () => {
    const r = await req('GET', `/documents/${draftDocId}`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
});

test('GET /documents/:id — draft doc, anonymous → 403 even if allow_anonymous_view', async () => {
    await req('PATCH', `/documents/${draftDocId}`, { body: { settings: { allow_anonymous_view: true } }, cookie: sessionCookie });
    const r = await req('GET', `/documents/${draftDocId}`);
    assert.equal(r.status, 403);
});

// ── GROUP Q — Final Vote Log ──────────────────────────────────────────────────

test('GET /variants/:id/final-vote-log — no auth → 401', async () => {
    const r = await req('GET', `/variants/${conflictVariant2Id}/final-vote-log`);
    assert.equal(r.status, 401);
});

test('GET /variants/:id/final-vote-log — viewer → 403', async () => {
    const r = await req('GET', `/variants/${conflictVariant2Id}/final-vote-log`, { cookie: viewerCookie });
    assert.equal(r.status, 403);
});

test('GET /variants/:id/final-vote-log — owner on resolved doc → 200, entries present', async () => {
    const r = await req('GET', `/variants/${conflictVariant2Id}/final-vote-log`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data.logs), 'logs is an array');
    assert.ok(r.data.logs.length > 0, 'at least one log entry from final-vote test');
    const entry = r.data.logs[0];
    assert.ok(entry.recorded_at > 0, 'recorded_at is a positive unix ms timestamp');
    assert.ok(entry.user_name, 'user_name present');
});

// ── GROUP R — Resolved Text ───────────────────────────────────────────────────

let resolveDocId, resolveVarId;

test('Setup: create doc + variant for resolved-text tests', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Resolve test doc', text: 'Hello world\nLine two' }, cookie: sessionCookie });
    assert.equal(d.status, 201);
    resolveDocId = d.data.document.id;
    await req('POST', `/documents/${resolveDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    await req('POST', `/documents/${resolveDocId}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    await req('POST', `/documents/${resolveDocId}/status`, { body: { status: 'final_voting' }, cookie: sessionCookie });
    const v = await req('POST', `/documents/${resolveDocId}/variants`, {
        body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'Hi', title: 'Replace Hello', rationale: 'shorter' },
        cookie: sessionCookie,
    });
    assert.equal(v.status, 201);
    resolveVarId = v.data.variant.id;
    const fv = await req('PATCH', `/variants/${resolveVarId}/final-vote`, { body: { yes: 3, no: 1 }, cookie: sessionCookie });
    assert.equal(fv.status, 200);
});

test('GET /documents/:id/resolved-text — no auth → 401', async () => {
    const r = await req('GET', `/documents/${resolveDocId}/resolved-text`);
    assert.equal(r.status, 401);
});

test('GET /documents/:id/resolved-text — viewer during final_voting → 403', async () => {
    const invR = await req('POST', `/documents/${resolveDocId}/access`, {
        body: { email: 'bob@test.com', access_level: 'viewer' }, cookie: sessionCookie,
    });
    assert.equal(invR.status, 201);
    const r = await req('GET', `/documents/${resolveDocId}/resolved-text`, { cookie: viewerCookie });
    assert.equal(r.status, 403, 'preview stays supervisor+ until resolved');
});

test('GET /documents/:id/resolved-text — on-the-fly for final_voting → 200', async () => {
    const r = await req('GET', `/documents/${resolveDocId}/resolved-text`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.resolved_at, null);
    assert.equal(r.data.doc_vote_passed, null);
    assert.ok(typeof r.data.text === 'string', 'text is a string');
});

test('GET /documents/:id/resolved-text — wrong status → 422', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Open doc', text: 'test' }, cookie: sessionCookie });
    await req('POST', `/documents/${d.data.document.id}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const r = await req('GET', `/documents/${d.data.document.id}/resolved-text`, { cookie: sessionCookie });
    assert.equal(r.status, 422);
});

test('POST /documents/:id/status — final_voting → resolved stores resolved_text → 200', async () => {
    const r = await req('POST', `/documents/${resolveDocId}/status`, { body: { status: 'resolved' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'resolved');
    assert.ok(r.data.document.resolved_at, 'resolved_at set');
    assert.ok(typeof r.data.document.resolved_text === 'string', 'resolved_text stored');
});

test('GET /documents/:id/resolved-text — returns stored text with doc_vote_passed → 200', async () => {
    const r = await req('GET', `/documents/${resolveDocId}/resolved-text`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.resolved_at, 'resolved_at present');
    assert.equal(r.data.doc_vote_passed, null, 'null when no doc vote recorded');
    assert.ok(r.data.text.includes('Hi'), 'approved variant (replace Hello→Hi) applied to resolved text');
});

test('GET /documents/:id/resolved-text — invited viewer on resolved doc → 200 (US-10)', async () => {
    const r = await req('GET', `/documents/${resolveDocId}/resolved-text`, { cookie: viewerCookie });
    assert.equal(r.status, 200, 'any participant may read the outcome once resolved');
    assert.ok(r.data.text.includes('Hi'));
});

// ── GROUP S — Copy Document Data ─────────────────────────────────────────────

let copySrcId, copyTgtId, copySrcVarId, bobDocId;

test('Setup: source doc with variant, vote, comments, withdrawn variant + target doc', async () => {
    const d = await req('POST', '/documents', {
        body: { title: 'Copy source', text: 'Alpha bravo charlie\nDelta echo foxtrot' },
        cookie: sessionCookie,
    });
    assert.equal(d.status, 201);
    copySrcId = d.data.document.id;
    await req('POST', `/documents/${copySrcId}/status`, { body: { status: 'open' }, cookie: sessionCookie });

    const v1 = await req('POST', `/documents/${copySrcId}/variants`, {
        body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'Omega', title: 'First proposal' },
        cookie: sessionCookie,
    });
    assert.equal(v1.status, 201);
    copySrcVarId = v1.data.variant.id;

    const vt = await req('POST', `/variants/${copySrcVarId}/vote`, { body: { vote_value: 1 }, cookie: sessionCookie });
    assert.equal(vt.status, 200);

    const c = await req('POST', `/variants/${copySrcVarId}/comments`, { body: { text: 'top level' }, cookie: sessionCookie });
    assert.equal(c.status, 201);
    const rep = await req('POST', `/variants/${copySrcVarId}/comments`, {
        body: { text: 'a reply', parent_comment_id: c.data.comment.id },
        cookie: sessionCookie,
    });
    assert.equal(rep.status, 201);

    const v2 = await req('POST', `/documents/${copySrcId}/variants`, {
        body: { char_start: 6, char_end: 11, operation: 'delete', title: 'Withdraw me' },
        cookie: sessionCookie,
    });
    assert.equal(v2.status, 201);
    const w = await req('DELETE', `/variants/${v2.data.variant.id}`, { cookie: sessionCookie });
    assert.equal(w.status, 200);

    const t = await req('POST', '/documents', {
        body: { title: 'Copy target', text: 'Alpha bravo charlie\nDelta echo foxtrot' },
        cookie: sessionCookie,
    });
    assert.equal(t.status, 201);
    copyTgtId = t.data.document.id;
});

test('POST /documents/:id/copy-data — copy_votes without copy_variants → nothing copied', async () => {
    const r = await req('POST', `/documents/${copySrcId}/copy-data`, {
        body: { target_doc_id: copyTgtId, copy_votes: true },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.copied, { variants: 0, votes: 0, comments: 0 });
});

test('POST /documents/:id/copy-data — variants + votes + comments copied', async () => {
    const r = await req('POST', `/documents/${copySrcId}/copy-data`, {
        body: { target_doc_id: copyTgtId, copy_variants: true, copy_votes: true, copy_comments: true },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.copied.variants, 1, 'withdrawn variant excluded');
    assert.equal(r.data.copied.votes, 1);
    assert.equal(r.data.copied.comments, 2);
});

test('Copied variant on target — status pending, tallies match source', async () => {
    const r = await req('GET', `/documents/${copyTgtId}/variants`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.variants.length, 1);
    const v = r.data.variants[0];
    assert.equal(v.status, 'pending');
    assert.equal(v.title, 'First proposal');
    assert.equal(v.votes_for, 1);
    assert.equal(v.votes_against, 0);
});

test('Copied comments on target — reply parent remapped to new comment id', async () => {
    const lst = await req('GET', `/documents/${copyTgtId}/variants`, { cookie: sessionCookie });
    const newVarId = lst.data.variants[0].id;
    assert.notEqual(newVarId, copySrcVarId);
    const r = await req('GET', `/variants/${newVarId}/comments`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.comments.length, 1, 'one top-level comment');
    assert.equal(r.data.comments[0].text, 'top level');
    assert.equal(r.data.comments[0].replies.length, 1);
    assert.equal(r.data.comments[0].replies[0].text, 'a reply');
});

test('POST /documents/:id/copy-data — target not owned by requester → 403', async () => {
    db.prepare("UPDATE users SET role = 'creator' WHERE email = 'bob@test.com'").run();
    const d = await req('POST', '/documents', {
        body: { title: 'Bob target', text: 'Bob owns this' },
        cookie: viewerCookie,
    });
    assert.equal(d.status, 201);
    bobDocId = d.data.document.id;
    const r = await req('POST', `/documents/${copySrcId}/copy-data`, {
        body: { target_doc_id: bobDocId, copy_variants: true },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 403);
});

test('POST /documents/:id/copy-data — target does not exist → 404', async () => {
    const r = await req('POST', `/documents/${copySrcId}/copy-data`, {
        body: { target_doc_id: 999999, copy_variants: true },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 404);
});

test('POST /documents/:id/copy-data — requester lacks admin on source → 403', async () => {
    const r = await req('POST', `/documents/${copySrcId}/copy-data`, {
        body: { target_doc_id: bobDocId, copy_variants: true },
        cookie: viewerCookie,
    });
    assert.equal(r.status, 403);
});

// ── GROUP T — MAJORITY THRESHOLDS (UC-17) ─────────────────────────────────────

let threshDocId, threshVarId;

test('T1: Setup — create doc in voting status with a variant', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Threshold test doc', text: 'Original text here' }, cookie: sessionCookie });
    threshDocId = d.data.document.id;
    await req('POST', `/documents/${threshDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const v = await req('POST', `/documents/${threshDocId}/variants`, {
        body: { char_start: 0, char_end: 8, operation: 'replace', new_text: 'Changed', title: 'Threshold variant' },
        cookie: sessionCookie,
    });
    threshVarId = v.data.variant.id;
    const r = await req('POST', `/documents/${threshDocId}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'voting');
});

test('T2: PATCH /variants/:id/threshold — non-editor (viewer) → 403', async () => {
    const r = await req('PATCH', `/variants/${threshVarId}/threshold`, {
        body: { majority_threshold: 'absolute' },
        cookie: viewerCookie,
    });
    assert.equal(r.status, 403);
});

test('T3: PATCH /variants/:id/threshold — invalid value → 400', async () => {
    const r = await req('PATCH', `/variants/${threshVarId}/threshold`, {
        body: { majority_threshold: 'half_and_half' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

test('T4: PATCH /variants/:id/threshold — owner sets two_thirds → 200, value stored', async () => {
    const r = await req('PATCH', `/variants/${threshVarId}/threshold`, {
        body: { majority_threshold: 'two_thirds' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.majority_threshold, 'two_thirds');
});

test('T5: GET /variants/:id — majority_threshold persists across request', async () => {
    const r = await req('GET', `/variants/${threshVarId}`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.majority_threshold, 'two_thirds');
});

test('T6: PATCH /documents/:id settings — invalid majority_threshold → 400', async () => {
    const r = await req('PATCH', `/documents/${threshDocId}`, {
        body: { settings: { majority_threshold: 'consensus' } },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

test('T7: PATCH /documents/:id settings — valid majority_threshold stored in settings', async () => {
    const r = await req('PATCH', `/documents/${threshDocId}`, {
        body: { settings: { majority_threshold: 'absolute' } },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 200);
    const updatedSettings = JSON.parse(r.data.document.settings || '{}');
    assert.equal(updatedSettings.majority_threshold, 'absolute');
});

test('T8: Resolve — variant two_thirds threshold with 2/2/2 tally (6 total, needs ⅔) → rejected', async () => {
    const fvr = await req('POST', `/documents/${threshDocId}/status`, { body: { status: 'final_voting' }, cookie: sessionCookie });
    assert.equal(fvr.status, 200);
    // 2 yes of 6 total: 3*2=6, 2*6=12 → 6 < 12 → fails two_thirds
    await req('PATCH', `/variants/${threshVarId}/final-vote`, {
        body: { yes: 2, no: 2, abstain: 2 },
        cookie: sessionCookie,
    });
    const r = await req('POST', `/documents/${threshDocId}/status`, { body: { status: 'resolved' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    const vr = await req('GET', `/variants/${threshVarId}`, { cookie: sessionCookie });
    assert.equal(vr.data.variant.status, 'rejected', 'variant must be rejected — 2/6 does not meet ⅔ threshold');
});

// ── GROUP U — FORK VARIANT (UC-16) ───────────────────────────────────────────

let forkDocId, forkSrcId, forkNewId;

test('U1: Setup — create doc in open status with a variant to fork', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Fork test doc', text: 'Fork source text here' }, cookie: sessionCookie });
    forkDocId = d.data.document.id;
    await req('POST', `/documents/${forkDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const v = await req('POST', `/documents/${forkDocId}/variants`, {
        body: { char_start: 0, char_end: 4, operation: 'replace', new_text: 'Fork', title: 'Original proposal' },
        cookie: sessionCookie,
    });
    forkSrcId = v.data.variant.id;
    assert.ok(forkSrcId);
});

test('U2: POST /variants/:id/fork — unauthenticated → 401', async () => {
    const r = await req('POST', `/variants/${forkSrcId}/fork`, { body: { title: 'My fork' } });
    assert.equal(r.status, 401);
});

test('U3: POST /variants/:id/fork — doc in draft → 422', async () => {
    // create a draft doc with a variant
    const d = await req('POST', '/documents', { body: { title: 'Draft doc', text: 'some text' }, cookie: sessionCookie });
    const v = await req('POST', `/documents/${d.data.document.id}/variants`, {
        body: { char_start: 0, char_end: 4, operation: 'replace', new_text: 'x', title: 'Draft variant' },
        cookie: sessionCookie,
    });
    const r = await req('POST', `/variants/${v.data.variant.id}/fork`, { body: {}, cookie: sessionCookie });
    assert.equal(r.status, 422);
});

test('U4: POST /variants/:id/fork — viewer lacks proposer access → 403', async () => {
    const r = await req('POST', `/variants/${forkSrcId}/fork`, { body: { title: 'Viewer fork' }, cookie: viewerCookie });
    assert.equal(r.status, 403);
});

test('U5: POST /variants/:id/fork — owner on open doc → 201, new variant created', async () => {
    const r = await req('POST', `/variants/${forkSrcId}/fork`, {
        body: { title: 'My fork', new_text: 'Forked text', rationale: 'Slightly different take' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.variant.title, 'My fork');
    assert.equal(r.data.variant.new_text, 'Forked text');
    assert.equal(r.data.variant.char_start, 0);
    assert.equal(r.data.variant.char_end, 4);
    assert.equal(r.data.variant.document_id, forkDocId);
    forkNewId = r.data.variant.id;
    assert.notEqual(forkNewId, forkSrcId);
});

test('U6: Title pre-fills to "Your variant of …" when omitted', async () => {
    const r = await req('POST', `/variants/${forkSrcId}/fork`, { body: {}, cookie: sessionCookie });
    assert.equal(r.status, 201);
    assert.equal(r.data.variant.title, 'Your variant of Original proposal');
});

test('U7: GET /variants/:id/relations — fork has based_on relation to original', async () => {
    const r = await req('GET', `/variants/${forkNewId}/relations`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    const rel = r.data.relations.find(x => x.relation_type === 'based_on' && x.to_variant_id === forkSrcId);
    assert.ok(rel, 'based_on relation must exist from fork to original');
});

test('U8: POST /variants/:id/fork — doc in voting → viewer gets 403', async () => {
    await req('POST', `/documents/${forkDocId}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    const r = await req('POST', `/variants/${forkSrcId}/fork`, { body: {}, cookie: viewerCookie });
    assert.equal(r.status, 403);
});

test('U9: POST /variants/:id/fork — doc in voting → editor (owner) can fork → 201', async () => {
    const r = await req('POST', `/variants/${forkSrcId}/fork`, {
        body: { title: 'Voting-phase fork', rationale: 'Clarification during voting' },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.variant.title, 'Voting-phase fork');
});

// ── GROUP W: SUPERVISOR ROLE (UC-19) ─────────────────────────────────────────

let supCookie = '';   // supervisor user session
let supDocId;
let supVarId;

test('W1: setup — draft doc + supervisor invite; supervisor cannot see draft', async () => {
    const docR = await req('POST', '/documents', {
        body: { title: 'Supervisor test doc', text: 'First line of text.\nSecond line here.\nThird line ends.' },
        cookie: sessionCookie,
    });
    assert.equal(docR.status, 201);
    supDocId = docR.data.document.id;

    const invR = await req('POST', `/documents/${supDocId}/access`, {
        body: { email: 'sup@test.com', access_level: 'supervisor' },
        cookie: sessionCookie,
    });
    assert.equal(invR.status, 201);

    await req('POST', '/auth/request-otp', { body: { email: 'sup@test.com' } });
    const otp = latestOtp('sup@test.com');
    const loginR = await req('POST', '/auth/verify-otp', { body: { email: 'sup@test.com', code: otp.code } });
    assert.ok(loginR.sessionId);
    supCookie = `session_id=${loginR.sessionId}`;

    // Draft visibility stays editor+ — supervisor blocked
    const draftR = await req('GET', `/documents/${supDocId}`, { cookie: supCookie });
    assert.equal(draftR.status, 403);

    await req('POST', `/documents/${supDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const varR = await req('POST', `/documents/${supDocId}/variants`, {
        body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'Best', title: 'Sup var', rationale: 'r' },
        cookie: sessionCookie,
    });
    assert.equal(varR.status, 201);
    supVarId = varR.data.variant.id;
});

test('W2: GET /documents/:id — supervisor sees my_access_level', async () => {
    const r = await req('GET', `/documents/${supDocId}`, { cookie: supCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.my_access_level, 'supervisor');
});

test('W3: PATCH /documents/:id — supervisor cannot edit document → 403', async () => {
    const r = await req('PATCH', `/documents/${supDocId}`, { body: { title: 'Hijacked' }, cookie: supCookie });
    assert.equal(r.status, 403);
});

test('W4: POST /access — supervisor invites new user at supervisor level → 201', async () => {
    const r = await req('POST', `/documents/${supDocId}/access`, {
        body: { email: 'sup-invitee@test.com', access_level: 'supervisor' },
        cookie: supCookie,
    });
    assert.equal(r.status, 201);
});

test('W5: POST /access — supervisor cannot grant editor (above own level) → 403', async () => {
    const r = await req('POST', `/documents/${supDocId}/access`, {
        body: { email: 'sup-editor@test.com', access_level: 'editor' },
        cookie: supCookie,
    });
    assert.equal(r.status, 403);
});

test('W6: POST /access — supervisor cannot change existing access record → 403', async () => {
    const r = await req('POST', `/documents/${supDocId}/access`, {
        body: { email: 'sup-invitee@test.com', access_level: 'viewer' },
        cookie: supCookie,
    });
    assert.equal(r.status, 403);
});

test('W7: PATCH/DELETE /access/:userId — supervisor blocked → 403', async () => {
    const list = await req('GET', `/documents/${supDocId}/access`, { cookie: supCookie });
    assert.equal(list.status, 200);
    assert.equal(list.data.my_access_level, 'supervisor');
    const target = list.data.access.find(a => a.email === 'sup-invitee@test.com');
    assert.ok(target);
    const pR = await req('PATCH', `/documents/${supDocId}/access/${target.user_id}`, { body: { blocked: true }, cookie: supCookie });
    assert.equal(pR.status, 403);
    const dR = await req('DELETE', `/documents/${supDocId}/access/${target.user_id}`, { cookie: supCookie });
    assert.equal(dR.status, 403);
});

test('W8: POST /status — supervisor open → voting → 200', async () => {
    const r = await req('POST', `/documents/${supDocId}/status`, { body: { status: 'voting' }, cookie: supCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'voting');
});

test('W9: supervisor review-status + conflict-order → 200', async () => {
    const rs = await req('PATCH', `/variants/${supVarId}/review-status`, { body: { status: 'pending' }, cookie: supCookie });
    assert.equal(rs.status, 200);
    const co = await req('PATCH', `/variants/${supVarId}/conflict-order`, { body: { vote_order: 1 }, cookie: supCookie });
    assert.equal(co.status, 200);
});

test('W10: supervisor fork during voting → 201', async () => {
    const r = await req('POST', `/variants/${supVarId}/fork`, {
        body: { title: 'Sup fork', rationale: 'clarify' },
        cookie: supCookie,
    });
    assert.equal(r.status, 201);
});

test('W11: supervisor sets per-proposal threshold → 200', async () => {
    const r = await req('PATCH', `/variants/${supVarId}/threshold`, { body: { majority_threshold: 'two_thirds' }, cookie: supCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.majority_threshold, 'two_thirds');
});

test('W12: supervisor voting → final_voting → 200', async () => {
    const r = await req('POST', `/documents/${supDocId}/status`, { body: { status: 'final_voting' }, cookie: supCookie });
    assert.equal(r.status, 200);
});

test('W13: supervisor tallies, audit log, doc-vote, resolved-text → 200', async () => {
    const fv = await req('PATCH', `/variants/${supVarId}/final-vote`, { body: { yes: 8, no: 1, abstain: 0 }, cookie: supCookie });
    assert.equal(fv.status, 200);
    const log = await req('GET', `/variants/${supVarId}/final-vote-log`, { cookie: supCookie });
    assert.equal(log.status, 200);
    assert.ok(log.data.logs.length >= 1);
    const dv = await req('PATCH', `/documents/${supDocId}/doc-vote`, { body: { yes: 10, no: 2, abstain: 1 }, cookie: supCookie });
    assert.equal(dv.status, 200);
    const rt = await req('GET', `/documents/${supDocId}/resolved-text`, { cookie: supCookie });
    assert.equal(rt.status, 200);
});

test('W14: supervisor final_voting → resolved → 200', async () => {
    await rejectUntallied(supDocId, supCookie);
    const r = await req('POST', `/documents/${supDocId}/status`, { body: { status: 'resolved' }, cookie: supCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'resolved');
});

test('W15: supervisor resolved → archived → 403 (admin only)', async () => {
    const r = await req('POST', `/documents/${supDocId}/status`, { body: { status: 'archived' }, cookie: supCookie });
    assert.equal(r.status, 403);
});

test('W16: PATCH /documents/:id — default_access rejects supervisor → 400', async () => {
    const r = await req('PATCH', `/documents/${supDocId}`, {
        body: { settings: { default_access: 'supervisor' } },
        cookie: sessionCookie,
    });
    assert.equal(r.status, 400);
});

// ── GROUP V: HMAC SESSION SIGNING ────────────────────────────────────────────

test('V1: GET /auth/me — signed session cookie → 200', async () => {
    const signed = sessionCookie.replace('session_id=', '');
    assert.ok(signed.includes('.'), 'cookie value must be sessionId.signature');
    const r = await req('GET', '/auth/me', { cookie: sessionCookie });
    assert.equal(r.status, 200);
});

test('V2: GET /auth/me — tampered signature → 401', async () => {
    const signed = sessionCookie.replace('session_id=', '');
    const flipped = signed.slice(0, -1) + (signed.endsWith('a') ? 'b' : 'a');
    const r = await req('GET', '/auth/me', { cookie: `session_id=${flipped}` });
    assert.equal(r.status, 401);
});

test('V3: GET /auth/me — raw session id without signature → 401', async () => {
    const raw = sessionCookie.replace('session_id=', '').split('.')[0];
    const r = await req('GET', '/auth/me', { cookie: `session_id=${raw}` });
    assert.equal(r.status, 401);
});

test('V4: GET /auth/me — signature over a different session id → 401', async () => {
    const [, sig] = sessionCookie.replace('session_id=', '').split('.');
    const other = 'f'.repeat(64);
    const r = await req('GET', '/auth/me', { cookie: `session_id=${other}.${sig}` });
    assert.equal(r.status, 401);
});

// ── GROUP X: MODERATION (UC-18) ──────────────────────────────────────────────

let modSupCookie = '';    // supervisor on modDocId
let modVoterCookie = '';  // voter on modDocId
let modVoterId;
let modDocId;
let modVarId;
let modCommentId;

test('X1: setup — open doc, supervisor + voter invited, variant + comment created', async () => {
    const docR = await req('POST', '/documents', {
        body: { title: 'Moderation test doc', text: 'Line one here.\nLine two here.\nLine three here.' },
        cookie: sessionCookie,
    });
    assert.equal(docR.status, 201);
    modDocId = docR.data.document.id;
    await req('POST', `/documents/${modDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });

    for (const [email, level] of [['modsup@test.com', 'supervisor'], ['modvoter@test.com', 'voter']]) {
        const invR = await req('POST', `/documents/${modDocId}/access`, {
            body: { email, access_level: level }, cookie: sessionCookie,
        });
        assert.equal(invR.status, 201);
        await req('POST', '/auth/request-otp', { body: { email } });
        const otp = latestOtp(email);
        const loginR = await req('POST', '/auth/verify-otp', { body: { email, code: otp.code } });
        assert.ok(loginR.sessionId);
        if (level === 'supervisor') modSupCookie = `session_id=${loginR.sessionId}`;
        else modVoterCookie = `session_id=${loginR.sessionId}`;
    }
    modVoterId = db.prepare('SELECT id FROM users WHERE email = ?').get('modvoter@test.com').id;

    const varR = await req('POST', `/documents/${modDocId}/variants`, {
        body: { char_start: 0, char_end: 4, operation: 'replace', new_text: 'Row', title: 'Mod var', rationale: 'r' },
        cookie: sessionCookie,
    });
    assert.equal(varR.status, 201);
    modVarId = varR.data.variant.id;

    const comR = await req('POST', `/variants/${modVarId}/comments`, {
        body: { text: 'A comment to moderate' }, cookie: modVoterCookie,
    });
    assert.equal(comR.status, 201);
    modCommentId = comR.data.comment.id;
});

test('X2: POST /variants/:id/hide — voter → 403', async () => {
    const r = await req('POST', `/variants/${modVarId}/hide`, { cookie: modVoterCookie });
    assert.equal(r.status, 403);
});

test('X3: POST /variants/:id/hide — supervisor → 200, activity logged', async () => {
    const r = await req('POST', `/variants/${modVarId}/hide`, { cookie: modSupCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.is_hidden, 1);
    const logRow = db.prepare("SELECT id FROM activity_log WHERE action = 'variant_hidden' AND variant_id = ?").get(modVarId);
    assert.ok(logRow, 'variant_hidden activity should be logged');
});

test('X4: GET /variants/:id — hidden variant: voter 404, supervisor 200', async () => {
    const vr = await req('GET', `/variants/${modVarId}`, { cookie: modVoterCookie });
    assert.equal(vr.status, 404);
    const sr = await req('GET', `/variants/${modVarId}`, { cookie: modSupCookie });
    assert.equal(sr.status, 200);
    assert.equal(sr.data.variant.is_hidden, 1);
});

test('X5: GET /documents/:id/variants — hidden variant excluded from listing', async () => {
    const r = await req('GET', `/documents/${modDocId}/variants`, { cookie: modVoterCookie });
    assert.equal(r.status, 200);
    assert.ok(!r.data.variants.some(v => v.id === modVarId));
});

test('X6: GET /documents/:id/moderation — voter 403, supervisor sees hidden variant', async () => {
    const vr = await req('GET', `/documents/${modDocId}/moderation`, { cookie: modVoterCookie });
    assert.equal(vr.status, 403);
    const sr = await req('GET', `/documents/${modDocId}/moderation`, { cookie: modSupCookie });
    assert.equal(sr.status, 200);
    assert.ok(sr.data.hidden_variants.some(v => v.id === modVarId));
});

test('X7: POST /variants/:id/unhide — supervisor → 200, voter can see it again', async () => {
    const r = await req('POST', `/variants/${modVarId}/unhide`, { cookie: modSupCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.variant.is_hidden, 0);
    const vr = await req('GET', `/variants/${modVarId}`, { cookie: modVoterCookie });
    assert.equal(vr.status, 200);
    const again = await req('POST', `/variants/${modVarId}/unhide`, { cookie: modSupCookie });
    assert.equal(again.status, 422);
});

test('X8: POST /comments/:id/hide — supervisor 204; voter sees placeholder, supervisor sees text', async () => {
    const vetoed = await req('POST', `/comments/${modCommentId}/hide`, { cookie: modVoterCookie });
    assert.equal(vetoed.status, 403);
    const r = await req('POST', `/comments/${modCommentId}/hide`, { cookie: modSupCookie });
    assert.equal(r.status, 204);

    const voterList = await req('GET', `/variants/${modVarId}/comments`, { cookie: modVoterCookie });
    const voterC = voterList.data.comments.find(c => c.id === modCommentId);
    assert.ok(voterC, 'placeholder row should be present');
    assert.equal(voterC.is_hidden, 1);
    assert.equal(voterC.text, '');
    assert.equal(voterC.author_name, '');

    const supList = await req('GET', `/variants/${modVarId}/comments`, { cookie: modSupCookie });
    const supC = supList.data.comments.find(c => c.id === modCommentId);
    assert.equal(supC.text, 'A comment to moderate');
});

test('X9: POST /comments/:id/unhide — voter 403, supervisor 204, text restored', async () => {
    const vetoed = await req('POST', `/comments/${modCommentId}/unhide`, { cookie: modVoterCookie });
    assert.equal(vetoed.status, 403);
    const r = await req('POST', `/comments/${modCommentId}/unhide`, { cookie: modSupCookie });
    assert.equal(r.status, 204);
    const list = await req('GET', `/variants/${modVarId}/comments`, { cookie: modVoterCookie });
    const c = list.data.comments.find(cc => cc.id === modCommentId);
    assert.equal(c.is_hidden, 0);
    assert.equal(c.text, 'A comment to moderate');
});

test('X10: author delete — hidden_by NULL, gone from list, cannot be unhidden', async () => {
    const dr = await req('DELETE', `/comments/${modCommentId}`, { cookie: modVoterCookie });
    assert.equal(dr.status, 204);
    const row = db.prepare('SELECT is_hidden, hidden_by FROM comments WHERE id = ?').get(modCommentId);
    assert.equal(row.is_hidden, 1);
    assert.equal(row.hidden_by, null);

    const list = await req('GET', `/variants/${modVarId}/comments`, { cookie: modSupCookie });
    assert.ok(!list.data.comments.some(c => c.id === modCommentId), 'author-deleted comment stays gone');

    const ur = await req('POST', `/comments/${modCommentId}/unhide`, { cookie: modSupCookie });
    assert.equal(ur.status, 422);

    const modList = await req('GET', `/documents/${modDocId}/moderation`, { cookie: modSupCookie });
    assert.ok(!modList.data.hidden_comments.some(c => c.id === modCommentId));
});

test('X11: admin delete of another user\'s comment — recorded as moderation hide', async () => {
    const comR = await req('POST', `/variants/${modVarId}/comments`, {
        body: { text: 'Second comment' }, cookie: modVoterCookie,
    });
    assert.equal(comR.status, 201);
    const cid = comR.data.comment.id;

    const dr = await req('DELETE', `/comments/${cid}`, { cookie: sessionCookie });
    assert.equal(dr.status, 204);
    const row = db.prepare('SELECT is_hidden, hidden_by FROM comments WHERE id = ?').get(cid);
    assert.equal(row.is_hidden, 1);
    assert.ok(row.hidden_by, 'admin delete should record hidden_by');

    const modList = await req('GET', `/documents/${modDocId}/moderation`, { cookie: modSupCookie });
    assert.ok(modList.data.hidden_comments.some(c => c.id === cid));

    const ur = await req('POST', `/comments/${cid}/unhide`, { cookie: modSupCookie });
    assert.equal(ur.status, 204);
});

test('X12: GET /api/users — non-superadmin → 403', async () => {
    const r = await req('GET', '/users', { cookie: modSupCookie });
    assert.equal(r.status, 403);
});

test('X13: superadmin lists users and toggles is_protected; search respects it', async () => {
    db.prepare("UPDATE users SET role = 'superadmin' WHERE email = 'modsup@test.com'").run();

    const listR = await req('GET', '/users', { cookie: modSupCookie });
    assert.equal(listR.status, 200);
    assert.ok(listR.data.users.some(u => u.id === modVoterId));

    const pr = await req('PATCH', `/users/${modVoterId}/protection`, { body: { is_protected: 1 }, cookie: modSupCookie });
    assert.equal(pr.status, 200);
    assert.equal(pr.data.user.is_protected, 1);
    const logRow = db.prepare("SELECT id FROM activity_log WHERE action = 'user_protected'").get();
    assert.ok(logRow, 'user_protected activity should be logged');

    const s1 = await req('GET', '/auth/search?q=modvoter', { cookie: sessionCookie });
    assert.ok(!s1.data.users.some(u => u.id === modVoterId), 'protected user hidden from search');

    const ur = await req('PATCH', `/users/${modVoterId}/protection`, { body: { is_protected: 0 }, cookie: modSupCookie });
    assert.equal(ur.status, 200);
    const s2 = await req('GET', '/auth/search?q=modvoter', { cookie: sessionCookie });
    assert.ok(s2.data.users.some(u => u.id === modVoterId), 'unprotected user searchable again');
});

// ── GROUP Y: READ-ACCESS MATRIX + EXPIRY ─────────────────────────────────────
// Pins the access decision for every document read endpoint so the
// consolidation refactor cannot silently change behaviour.

let yMemberCookie = '';   // viewer record on yDocId and yDraftId
let yBlockedCookie = '';  // blocked record on yDocId
let ySadminCookie = '';   // role = superadmin, no access records
let yDocId, yDraftId, yVarId;

const Y_READS = id => [`/documents/${id}`, `/documents/${id}/lines`, `/documents/${id}/text`, `/documents/${id}/variants`];

test('Y1: setup — open + draft docs, member, blocked user, superadmin', async () => {
    const d1 = await req('POST', '/documents', { body: { title: 'Access matrix doc', text: 'Alpha line.\nBeta line.' }, cookie: sessionCookie });
    yDocId = d1.data.document.id;
    await req('POST', `/documents/${yDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const d2 = await req('POST', '/documents', { body: { title: 'Access matrix draft', text: 'Draft secret line.' }, cookie: sessionCookie });
    yDraftId = d2.data.document.id;

    const v = await req('POST', `/documents/${yDocId}/variants`, {
        body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'Omega', title: 'Y var', rationale: 'r' },
        cookie: sessionCookie,
    });
    yVarId = v.data.variant.id;

    for (const [email, docs] of [['ymember@test.com', [yDocId, yDraftId]], ['yblocked@test.com', [yDocId]]]) {
        for (const id of docs) {
            const r = await req('POST', `/documents/${id}/access`, { body: { email, access_level: 'viewer' }, cookie: sessionCookie });
            assert.equal(r.status, 201);
        }
        await req('POST', '/auth/request-otp', { body: { email } });
        const otp = latestOtp(email);
        const loginR = await req('POST', '/auth/verify-otp', { body: { email, code: otp.code } });
        if (email === 'ymember@test.com') yMemberCookie = `session_id=${loginR.sessionId}`;
        else yBlockedCookie = `session_id=${loginR.sessionId}`;
    }

    const list = await req('GET', `/documents/${yDocId}/access`, { cookie: sessionCookie });
    const blockedEntry = list.data.access.find(a => a.email === 'yblocked@test.com');
    const bR = await req('PATCH', `/documents/${yDocId}/access/${blockedEntry.user_id}`, { body: { blocked: true }, cookie: sessionCookie });
    assert.equal(bR.status, 200);

    await req('POST', '/auth/request-otp', { body: { email: 'ysadmin@test.com' } });
    const otp = latestOtp('ysadmin@test.com');
    const loginR = await req('POST', '/auth/verify-otp', { body: { email: 'ysadmin@test.com', code: otp.code } });
    ySadminCookie = `session_id=${loginR.sessionId}`;
    db.prepare("UPDATE users SET role = 'superadmin' WHERE email = 'ysadmin@test.com'").run();
});

test('Y2: authenticated user with NO access record → 403 on all read endpoints', async () => {
    for (const p of Y_READS(yDocId)) {
        const r = await req('GET', p, { cookie: viewerCookie });
        assert.equal(r.status, 403, `${p} should be 403 for a user without a record`);
    }
});

test('Y3: blocked user → 403 on all read endpoints', async () => {
    for (const p of Y_READS(yDocId)) {
        const r = await req('GET', p, { cookie: yBlockedCookie });
        assert.equal(r.status, 403, `${p} should be 403 for a blocked user`);
    }
});

test('Y4: anonymous without allow_anonymous_view → 403 on all read endpoints', async () => {
    for (const p of Y_READS(yDocId)) {
        const r = await req('GET', p);
        assert.equal(r.status, 403, `${p} should be 403 for anonymous`);
    }
});

test('Y5: invited viewer → 200 on all read endpoints', async () => {
    for (const p of Y_READS(yDocId)) {
        const r = await req('GET', p, { cookie: yMemberCookie });
        assert.equal(r.status, 200, `${p} should be 200 for an invited viewer`);
    }
});

test('Y6: draft doc — viewer record → 403 on all reads + /activity; owner → 200', async () => {
    for (const p of [...Y_READS(yDraftId), `/documents/${yDraftId}/activity`]) {
        const r = await req('GET', p, { cookie: yMemberCookie });
        assert.equal(r.status, 403, `${p} should be 403 for a viewer on a draft`);
    }
    for (const p of Y_READS(yDraftId)) {
        const r = await req('GET', p, { cookie: sessionCookie });
        assert.equal(r.status, 200, `${p} should be 200 for the owner on a draft`);
    }
});

test('Y7: default_access grants reads on open docs but never on drafts', async () => {
    await req('PATCH', `/documents/${yDocId}`, { body: { settings: { default_access: 'viewer' } }, cookie: sessionCookie });
    for (const p of Y_READS(yDocId)) {
        const r = await req('GET', p, { cookie: viewerCookie });
        assert.equal(r.status, 200, `${p} should be 200 via default_access`);
    }
    // Blocked users stay blocked even with default_access set
    const bR = await req('GET', `/documents/${yDocId}`, { cookie: yBlockedCookie });
    assert.equal(bR.status, 403);

    await req('PATCH', `/documents/${yDraftId}`, { body: { settings: { default_access: 'viewer' } }, cookie: sessionCookie });
    for (const p of [...Y_READS(yDraftId), `/documents/${yDraftId}/activity`]) {
        const r = await req('GET', p, { cookie: viewerCookie });
        assert.equal(r.status, 403, `${p} draft must ignore default_access`);
    }
});

test('Y8: anonymous with allow_anonymous_view → viewer reads only, never elevated ops', async () => {
    await req('PATCH', `/documents/${yDocId}`, { body: { settings: { allow_anonymous_view: true } }, cookie: sessionCookie });
    for (const p of Y_READS(yDocId)) {
        const r = await req('GET', p);
        assert.equal(r.status, 200, `${p} should be 200 for anonymous with allow_anonymous_view`);
    }
    const hideR = await req('POST', `/variants/${yVarId}/hide`);
    assert.equal(hideR.status, 401, 'anonymous supervisor op must be rejected');
    const voteR = await req('POST', `/variants/${yVarId}/vote`, { body: { vote_value: 1 } });
    assert.equal(voteR.status, 401, 'anonymous vote must be rejected');
});

test('Y8b: signed-in user without a record on an allow_anonymous_view document → viewer, never less than a visitor', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Public no default', text: 'Public line.', settings: { allow_anonymous_view: true } }, cookie: sessionCookie });
    const id = d.data.document.id;
    await req('POST', `/documents/${id}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const cookie = await loginAs('ynorecord@test.com');
    const dR = await req('GET', `/documents/${id}`, { cookie });
    assert.equal(dR.status, 200);
    assert.equal(dR.data.document.my_access_level, 'viewer');
    const propR = await req('POST', `/documents/${id}/variants`, { body: { title: 'x', char_start: 0, char_end: 6, original_text: 'Public', new_text: 'Open' }, cookie });
    assert.equal(propR.status, 403, 'viewer by anonymous fallback must not propose');
    assert.equal(dR.data.document.owner_organization, undefined, 'fallback reader gets the visitor payload');
    assert.equal(dR.data.document.settings.default_access, undefined);
    const actR = await req('GET', `/documents/${id}/activity`, { cookie });
    assert.equal(actR.status, 403, 'fallback reader gets no activity feed');
    const resR = await req('GET', `/documents/${id}/resolved-text`, { cookie });
    assert.equal(resR.status, 403, 'fallback reader gets no resolved text');
    await req('PATCH', `/documents/${id}`, { body: { settings: { default_access: 'viewer' } }, cookie: sessionCookie });
    const memberR = await req('GET', `/documents/${id}`, { cookie });
    assert.equal(memberR.data.document.owner_organization !== undefined, true, 'default_access viewer is a member: full payload');
    await req('PATCH', `/documents/${id}`, { body: { settings: { default_access: null } }, cookie: sessionCookie });
    await req('PATCH', `/documents/${id}`, { body: { settings: { allow_anonymous_view: false } }, cookie: sessionCookie });
    const closedR = await req('GET', `/documents/${id}`, { cookie });
    assert.equal(closedR.status, 403);
});

test('Y8c: anonymous readers see proposer, commenter and relation names masked; signed-in readers see them (UC-35)', async () => {
    const cR = await req('POST', `/variants/${yVarId}/comments`, { body: { text: 'Y8c comment' }, cookie: sessionCookie });
    assert.equal(cR.status, 201);
    const MASK = /^\S\*{5}$/;
    const list = await req('GET', `/documents/${yDocId}/variants`);
    assert.equal(list.status, 200);
    const row = list.data.variants.find(v => v.id === yVarId);
    assert.match(row.proposer_name, MASK);
    assert.equal(row.proposer_org, null);
    const one = await req('GET', `/variants/${yVarId}`);
    assert.match(one.data.variant.proposer_name, MASK);
    const comments = await req('GET', `/variants/${yVarId}/comments`);
    assert.equal(comments.status, 200);
    assert.ok(comments.data.comments.length >= 1);
    for (const c of comments.data.comments) assert.match(c.author_name, MASK);
    const fork = await req('POST', `/variants/${yVarId}/fork`, { body: { new_text: 'Y8c fork', title: 'Y8c fork' }, cookie: sessionCookie });
    assert.equal(fork.status, 201);
    const linked = await req('POST', `/variants/${yVarId}/relations`, { body: { to_variant_id: fork.data.variant.id, relation_type: 'overlaps' }, cookie: sessionCookie });
    assert.equal(linked.status, 201);
    const rel = await req('GET', `/variants/${yVarId}/relations`);
    assert.equal(rel.status, 200);
    const manual = rel.data.relations.find(r => r.relation_type === 'overlaps');
    assert.match(manual.created_by_name, MASK, 'a relation recorded with its author is masked');
    for (const r of rel.data.relations) assert.ok(!r.created_by_name || MASK.test(r.created_by_name), 'no real name on any relation (forks record no author)');
    const memberRel = await req('GET', `/variants/${yVarId}/relations`, { cookie: yMemberCookie });
    assert.doesNotMatch(memberRel.data.relations.find(r => r.relation_type === 'overlaps').created_by_name, MASK);
    const member = await req('GET', `/documents/${yDocId}/variants`, { cookie: yMemberCookie });
    const memberRow = member.data.variants.find(v => v.id === yVarId);
    assert.doesNotMatch(memberRow.proposer_name, MASK);
    const memberComments = await req('GET', `/variants/${yVarId}/comments`, { cookie: yMemberCookie });
    for (const c of memberComments.data.comments) assert.doesNotMatch(c.author_name, MASK);
});

test('Y9: superadmin acts as document admin everywhere', async () => {
    const dR = await req('GET', `/documents/${yDocId}`, { cookie: ySadminCookie });
    assert.equal(dR.status, 200);
    assert.equal(dR.data.document.my_access_level, 'admin');

    for (const p of Y_READS(yDraftId)) {
        const r = await req('GET', p, { cookie: ySadminCookie });
        assert.equal(r.status, 200, `${p} draft should be 200 for superadmin`);
    }

    const hideR = await req('POST', `/variants/${yVarId}/hide`, { cookie: ySadminCookie });
    assert.equal(hideR.status, 200, 'superadmin can moderate without an access record');
    await req('POST', `/variants/${yVarId}/unhide`, { cookie: ySadminCookie });

    const modR = await req('GET', `/documents/${yDocId}/moderation`, { cookie: ySadminCookie });
    assert.equal(modR.status, 200);

    const pR = await req('PATCH', `/documents/${yDocId}`, { body: { description: 'superadmin was here' }, cookie: ySadminCookie });
    assert.equal(pR.status, 200, 'superadmin passes requireDocumentAccess(editor)');
});

test('Y10: expired OTP → 401', async () => {
    await req('POST', '/auth/request-otp', { body: { email: 'yexpired@test.com' } });
    const otp = latestOtp('yexpired@test.com');
    db.prepare("UPDATE otp_codes SET expires_at = ? WHERE email = 'yexpired@test.com'")
        .run(new Date(Date.now() - 60000).toISOString());
    const r = await req('POST', '/auth/verify-otp', { body: { email: 'yexpired@test.com', code: otp.code } });
    assert.equal(r.status, 401);
});

test('Y11: expired session → 401 on /auth/me', async () => {
    await req('POST', '/auth/request-otp', { body: { email: 'ysession@test.com' } });
    const otp = latestOtp('ysession@test.com');
    const loginR = await req('POST', '/auth/verify-otp', { body: { email: 'ysession@test.com', code: otp.code } });
    const cookie = `session_id=${loginR.sessionId}`;
    const okR = await req('GET', '/auth/me', { cookie });
    assert.equal(okR.status, 200);

    const rawSid = loginR.sessionId.slice(0, loginR.sessionId.lastIndexOf('.'));
    db.prepare('UPDATE sessions SET expires_at = ? WHERE session_id = ?')
        .run(new Date(Date.now() - 60000).toISOString(), rawSid);
    const r = await req('GET', '/auth/me', { cookie });
    assert.equal(r.status, 401);
});

// ── GROUP Z: COMMENT EDITING (UC-20) ─────────────────────────────────────────

let zDocId, zCommentId, zReplyId;

test('Z1: setup — open doc, voter comment, owner reply', async () => {
    const d = await req('POST', '/documents', { body: { title: 'Comment edit doc', text: 'Editable line one.\nLine two.' }, cookie: sessionCookie });
    zDocId = d.data.document.id;
    await req('POST', `/documents/${zDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const inv = await req('POST', `/documents/${zDocId}/access`, { body: { email: 'modvoter@test.com', access_level: 'voter' }, cookie: sessionCookie });
    assert.equal(inv.status, 201);
    const v = await req('POST', `/documents/${zDocId}/variants`, {
        body: { char_start: 0, char_end: 8, operation: 'replace', new_text: 'Edited', title: 'Z var', rationale: 'r' },
        cookie: sessionCookie,
    });
    const c = await req('POST', `/variants/${v.data.variant.id}/comments`, { body: { text: 'Original comment text' }, cookie: modVoterCookie });
    assert.equal(c.status, 201);
    zCommentId = c.data.comment.id;
    const r = await req('POST', `/variants/${v.data.variant.id}/comments`, {
        body: { text: 'A reply to the original', parent_comment_id: zCommentId }, cookie: sessionCookie,
    });
    assert.equal(r.status, 201);
    zReplyId = r.data.comment.id;
});

test('Z2: PATCH own comment within window → 200, edited_at set, previous_text logged', async () => {
    const r = await req('PATCH', `/comments/${zCommentId}`, { body: { text: 'Fundamentally changed comment text' }, cookie: modVoterCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.comment.text, 'Fundamentally changed comment text');
    assert.ok(r.data.comment.edited_at, 'edited_at set by author edit');
    const log = db.prepare("SELECT metadata FROM activity_log WHERE action = 'comment_updated' ORDER BY id DESC LIMIT 1").get();
    const meta = JSON.parse(log.metadata);
    assert.equal(meta.comment_id, zCommentId);
    assert.equal(meta.previous_text, 'Original comment text', 'previous text snapshotted');
});

test('Z3: PATCH someone else\'s comment → 403 (even for the doc owner)', async () => {
    const r = await req('PATCH', `/comments/${zCommentId}`, { body: { text: 'hijack' }, cookie: sessionCookie });
    assert.equal(r.status, 403);
});

test('Z4: PATCH top-level comment after window → 422', async () => {
    const past = new Date(Date.now() - 2 * 3600000).toISOString();
    db.prepare('UPDATE comments SET created_at = ? WHERE id = ?').run(past, zCommentId);
    const r = await req('PATCH', `/comments/${zCommentId}`, { body: { text: 'too late' }, cookie: modVoterCookie });
    assert.equal(r.status, 422);
});

test('Z5: reply grace — expired reply editable while parent edited_at is fresh → 200', async () => {
    const past = new Date(Date.now() - 2 * 3600000).toISOString();
    db.prepare('UPDATE comments SET created_at = ? WHERE id = ?').run(past, zReplyId);
    const r = await req('PATCH', `/comments/${zReplyId}`, { body: { text: 'Adjusted reply after the parent edit' }, cookie: sessionCookie });
    assert.equal(r.status, 200, 'grace window via parent edited_at');
    assert.ok(r.data.comment.edited_at);
});

test('Z6: reply grace expired — parent edited_at also old → 422', async () => {
    const past = new Date(Date.now() - 2 * 3600000).toISOString();
    db.prepare('UPDATE comments SET edited_at = ? WHERE id = ?').run(past, zCommentId);
    const r = await req('PATCH', `/comments/${zReplyId}`, { body: { text: 'no window left' }, cookie: sessionCookie });
    assert.equal(r.status, 422);
});

test('Z7: PATCH a hidden (author-deleted) comment → 422', async () => {
    const c = await req('POST', `/variants/${db.prepare('SELECT variant_id FROM comments WHERE id = ?').get(zCommentId).variant_id}/comments`,
        { body: { text: 'delete me' }, cookie: modVoterCookie });
    const id = c.data.comment.id;
    await req('DELETE', `/comments/${id}`, { cookie: modVoterCookie });
    const r = await req('PATCH', `/comments/${id}`, { body: { text: 'zombie edit' }, cookie: modVoterCookie });
    assert.equal(r.status, 422);
});

test('Z8: moderation hide/unhide never sets edited_at', async () => {
    const varId = db.prepare('SELECT variant_id FROM comments WHERE id = ?').get(zCommentId).variant_id;
    const c = await req('POST', `/variants/${varId}/comments`, { body: { text: 'moderate me' }, cookie: modVoterCookie });
    const id = c.data.comment.id;
    const h = await req('POST', `/comments/${id}/hide`, { cookie: sessionCookie });
    assert.equal(h.status, 204);
    const u = await req('POST', `/comments/${id}/unhide`, { cookie: sessionCookie });
    assert.equal(u.status, 204);
    const row = db.prepare('SELECT edited_at FROM comments WHERE id = ?').get(id);
    assert.equal(row.edited_at, null, 'moderation must not forge the edited marker');
});

test('Z9: GET comments listing surfaces edited_at (the marker contract) and never leaks previous_text', async () => {
    const varId = db.prepare('SELECT variant_id FROM comments WHERE id = ?').get(zCommentId).variant_id;
    const r = await req('GET', `/variants/${varId}/comments`, { cookie: modVoterCookie });
    assert.equal(r.status, 200);
    const all = r.data.comments.flatMap(c => [c, ...(c.replies || [])]);
    const edited = all.find(c => c.id === zCommentId);
    assert.ok(edited && edited.edited_at, 'listing must expose edited_at so the UI can render the marker');
    assert.ok(!('previous_text' in edited), 'previous text stays in the activity log, never in the comment payload');
});

// ── GROUP AA: 2026-10 REVIEW FIXES ────────────────────────────────────────────
// Draft rule on variant sub-routes and the global feed, activity redaction,
// vote-retract/relations access, import limits, withdraw guard, nesting,
// final-voting preview, resolve gate, OTP attempt limit, signup mode, API 404.

let aaDraftId, aaDraftVarId, aaDocId, aaA, aaB, aaC, aaD, aaVoterCookie, aaCommentId;

test('AA1: setup — draft doc with proposal + comment, open doc, voter and viewer invited', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AA draft', text: 'Hello draft world' }, cookie: sessionCookie });
    aaDraftId = d.data.document.id;
    const v = await req('POST', `/documents/${aaDraftId}/variants`, {
        body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'Howdy', title: 'AA secret draft proposal' }, cookie: sessionCookie,
    });
    aaDraftVarId = v.data.variant.id;
    await req('POST', `/variants/${aaDraftVarId}/comments`, { body: { text: 'owner-only draft comment' }, cookie: sessionCookie });

    const o = await req('POST', '/documents', {
        body: { title: 'AA open', text: 'Alpha beta gamma delta epsilon\nSecond line of text\nThird line of text' }, cookie: sessionCookie,
    });
    aaDocId = o.data.document.id;
    await req('POST', `/documents/${aaDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });

    for (const [id, level] of [[aaDraftId, 'viewer'], [aaDocId, 'voter']]) {
        const r = await req('POST', `/documents/${id}/access`, { body: { email: 'aavoter@test.com', access_level: level }, cookie: sessionCookie });
        assert.equal(r.status, 201);
    }
    const b = await req('POST', `/documents/${aaDocId}/access`, { body: { email: 'aaviewer@test.com', access_level: 'viewer' }, cookie: sessionCookie });
    assert.equal(b.status, 201);
    aaVoterCookie = await loginAs('aavoter@test.com');

    const mk = async (cs, ce, text, title, cookie) => (await req('POST', `/documents/${aaDocId}/variants`, {
        body: { char_start: cs, char_end: ce, operation: 'replace', new_text: text, title }, cookie,
    })).data.variant.id;
    aaA = await mk(0, 10, 'AAAA', 'AA-A', sessionCookie);
    aaB = await mk(6, 16, 'BBBB', 'AA-B', sessionCookie);
    aaC = await mk(31, 37, 'CCCC', 'AA-C', sessionCookie);
    aaD = await mk(38, 42, 'DDDD', 'AA-D', aaVoterCookie);
    assert.ok(aaA && aaB && aaC && aaD);
});

test('AA2: draft doc — viewer record → 403 on variant sub-routes (comments, votes, relations)', async () => {
    for (const sub of ['comments', 'votes', 'relations']) {
        const r = await req('GET', `/variants/${aaDraftVarId}/${sub}`, { cookie: aaVoterCookie });
        assert.equal(r.status, 403, `GET /${sub} must honour the draft rule`);
    }
    const post = await req('POST', `/variants/${aaDraftVarId}/comments`, { body: { text: 'should not land' }, cookie: aaVoterCookie });
    assert.equal(post.status, 403);
    const owner = await req('GET', `/variants/${aaDraftVarId}/comments`, { cookie: sessionCookie });
    assert.equal(owner.status, 200);
});

test('AA3: global activity feed hides draft documents from viewer-level users', async () => {
    const r = await req('GET', '/activity', { cookie: aaVoterCookie });
    assert.equal(r.status, 200);
    assert.ok(!r.data.activity.some(a => a.document_id === aaDraftId), 'no draft activity for a viewer');
    assert.ok(r.data.activity.some(a => a.document_id === aaDocId), 'open doc activity still listed');
    const owner = await req('GET', '/activity', { cookie: sessionCookie });
    assert.ok(owner.data.activity.some(a => a.document_id === aaDraftId), 'owner still sees the draft');
});

test('AA4: activity metadata — previous_text and invitee email only for supervisor+', async () => {
    const c = await req('POST', `/variants/${aaA}/comments`, { body: { text: 'first wording' }, cookie: aaVoterCookie });
    aaCommentId = c.data.comment.id;
    const e = await req('PATCH', `/comments/${aaCommentId}`, { body: { text: 'second wording' }, cookie: aaVoterCookie });
    assert.equal(e.status, 200);

    const pick = rows => rows.filter(a => ['comment_updated', 'user_invited'].includes(a.action)).map(a => JSON.parse(a.metadata));
    const asVoter = pick((await req('GET', `/documents/${aaDocId}/activity`, { cookie: aaVoterCookie })).data.activity);
    assert.ok(asVoter.length >= 3);
    assert.ok(asVoter.every(m => !('previous_text' in m) && !('email' in m)), 'redacted below supervisor');
    assert.ok(asVoter.some(m => m.comment_id === aaCommentId), 'non-sensitive metadata is kept');

    const asOwner = pick((await req('GET', `/documents/${aaDocId}/activity`, { cookie: sessionCookie })).data.activity);
    assert.ok(asOwner.some(m => m.previous_text === 'first wording'));
    assert.ok(asOwner.some(m => m.email === 'aaviewer@test.com'));

    const feed = pick((await req('GET', '/activity', { cookie: sessionCookie })).data.activity);
    assert.ok(feed.every(m => !('previous_text' in m) && !('email' in m)), 'global feed is always redacted');
});

test('AA5: DELETE /vote — no access → 403 and nothing logged; retract without a vote logs nothing', async () => {
    const count = () => db.prepare("SELECT COUNT(*) n FROM activity_log WHERE document_id = ? AND action = 'vote_retracted'").get(aaDocId).n;
    const before = count();
    const stranger = await req('DELETE', `/variants/${aaA}/vote`, { cookie: viewerCookie });
    assert.equal(stranger.status, 403);
    const noVote = await req('DELETE', `/variants/${aaA}/vote`, { cookie: aaVoterCookie });
    assert.equal(noVote.status, 204);
    assert.equal(count(), before, 'no vote_retracted row without an actual retraction');

    await req('POST', `/variants/${aaA}/vote`, { body: { vote_value: 1 }, cookie: aaVoterCookie });
    const real = await req('DELETE', `/variants/${aaA}/vote`, { cookie: aaVoterCookie });
    assert.equal(real.status, 204);
    assert.equal(count(), before + 1);
});

test('AA6: POST /relations — viewer → 403, proposer+ → 201', async () => {
    const aaViewerCookie = await loginAs('aaviewer@test.com');
    const body = { to_variant_id: aaC, relation_type: 'supersedes' };
    const v = await req('POST', `/variants/${aaA}/relations`, { body, cookie: aaViewerCookie });
    assert.equal(v.status, 403);
    const p = await req('POST', `/variants/${aaA}/relations`, { body, cookie: aaVoterCookie });
    assert.equal(p.status, 201);
});

test('AA7: POST /documents — too many pages → 400; invalid lines_per_page → 400', async () => {
    const text = Array.from({ length: 6100 }, (_, i) => `line ${i}`).join('\n');
    const big = await req('POST', '/documents', { body: { title: 'Too long', text }, cookie: sessionCookie });
    assert.equal(big.status, 400);
    assert.match(big.data.error, /max 200 pages/);
    for (const lpp of [0, -3, 'abc']) {
        const r = await req('POST', '/documents', { body: { title: 'Bad lpp', text: 'x', settings: { lines_per_page: lpp } }, cookie: sessionCookie });
        assert.equal(r.status, 400, `lines_per_page ${lpp} must be rejected`);
    }
});

test('AA8: withdraw is only allowed before voting starts', async () => {
    await req('POST', `/documents/${aaDocId}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    const r = await req('DELETE', `/variants/${aaD}`, { cookie: aaVoterCookie });
    assert.equal(r.status, 422);
    assert.equal(db.prepare('SELECT status FROM variants WHERE id = ?').get(aaD).status, 'pending');
});

test('AA9: conflict-order — a root with children cannot become a child; vote_order must be ≥ 1', async () => {
    const child = await req('PATCH', `/variants/${aaB}/conflict-order`, { body: { parent_variant_id: aaA }, cookie: sessionCookie });
    assert.equal(child.status, 200);
    const nested = await req('PATCH', `/variants/${aaA}/conflict-order`, { body: { parent_variant_id: aaC }, cookie: sessionCookie });
    assert.equal(nested.status, 400);
    for (const bad of [0, -1, 1.5, 'first']) {
        const r = await req('PATCH', `/variants/${aaC}/conflict-order`, { body: { vote_order: bad }, cookie: sessionCookie });
        assert.equal(r.status, 400, `vote_order ${bad} must be rejected`);
    }
    // Leave A and B as two overlapping roots for the resolve-gate tests
    await req('PATCH', `/variants/${aaB}/conflict-order`, { body: { parent_variant_id: null, vote_order: 1 }, cookie: sessionCookie });
    await req('PATCH', `/variants/${aaA}/conflict-order`, { body: { parent_variant_id: null, vote_order: 2 }, cookie: sessionCookie });
});

test('AA10: final_voting preview applies passing tallies and leaves failing ones out', async () => {
    await req('POST', `/documents/${aaDocId}/status`, { body: { status: 'final_voting' }, cookie: sessionCookie });
    await req('PATCH', `/variants/${aaA}/final-vote`, { body: { yes: 10, no: 1, abstain: 0 }, cookie: sessionCookie });
    await req('PATCH', `/variants/${aaC}/final-vote`, { body: { yes: 1, no: 5, abstain: 0 }, cookie: sessionCookie });
    const r = await req('GET', `/documents/${aaDocId}/resolved-text`, { cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.ok(r.data.text.startsWith('AAAA gamma'), 'passing proposal is applied in the preview');
    assert.ok(!r.data.text.includes('CCCC'), 'failing proposal is not applied');
    assert.equal(db.prepare('SELECT status FROM variants WHERE id = ?').get(aaA).status, 'pending', 'preview writes nothing');
});

test('AA11: resolve gate — overlapping proposals that both pass block resolution', async () => {
    await req('PATCH', `/variants/${aaB}/final-vote`, { body: { yes: 9, no: 2, abstain: 0 }, cookie: sessionCookie });
    const blocked = await req('POST', `/documents/${aaDocId}/status`, { body: { status: 'resolved' }, cookie: sessionCookie });
    assert.equal(blocked.status, 422);
    assert.deepEqual(blocked.data.overlaps.map(pair => [...pair].sort((x, y) => x - y)), [[aaA, aaB]]);
    assert.match(blocked.data.error, /AA-A.*AA-B|AA-B.*AA-A/);
    assert.equal(db.prepare('SELECT status FROM documents WHERE id = ?').get(aaDocId).status, 'final_voting', 'nothing changed');
    assert.equal(db.prepare('SELECT status FROM variants WHERE id = ?').get(aaA).status, 'pending');

    const drop = await req('PATCH', `/variants/${aaB}/review-status`, { body: { status: 'rejected' }, cookie: sessionCookie });
    assert.equal(drop.status, 200);
    await rejectUntallied(aaDocId, sessionCookie);

    const ok = await req('POST', `/documents/${aaDocId}/status`, { body: { status: 'resolved' }, cookie: sessionCookie });
    assert.equal(ok.status, 200);
    assert.ok(ok.data.document.resolved_text.startsWith('AAAA gamma'));
    const status = id => db.prepare('SELECT status FROM variants WHERE id = ?').get(id).status;
    assert.equal(status(aaA), 'approved');
    assert.equal(status(aaC), 'rejected');
    const log = db.prepare("SELECT COUNT(*) n FROM activity_log WHERE document_id = ? AND action = 'document_status_changed' AND metadata LIKE '%resolved%'").get(aaDocId).n;
    assert.equal(log, 1, 'blocked attempts log no status change');
});

test('AA12: withdraw on a resolved document → 422, approved proposal untouched', async () => {
    const r = await req('DELETE', `/variants/${aaA}`, { cookie: sessionCookie });
    assert.equal(r.status, 422);
    assert.equal(db.prepare('SELECT status FROM variants WHERE id = ?').get(aaA).status, 'approved');
});

test('AA13: verify-otp — wrong codes invalidate the outstanding code at OTP_MAX_ATTEMPTS', async () => {
    const email = 'aaguess@test.com';
    await req('POST', '/auth/request-otp', { body: { email } });
    const real = latestOtp(email).code;
    const wrong = real === '111111' ? '222222' : '111111';
    for (let i = 1; i <= 4; i++) {
        const r = await req('POST', '/auth/verify-otp', { body: { email, code: wrong } });
        assert.equal(r.status, 401, `attempt ${i}`);
    }
    const fifth = await req('POST', '/auth/verify-otp', { body: { email, code: wrong } });
    assert.equal(fifth.status, 429);
    const late = await req('POST', '/auth/verify-otp', { body: { email, code: real } });
    assert.equal(late.status, 401, 'the real code no longer works after the limit');

    await req('POST', '/auth/request-otp', { body: { email } });
    const fresh = await req('POST', '/auth/verify-otp', { body: { email, code: latestOtp(email).code } });
    assert.equal(fresh.status, 200, 'a newly requested code works');
});

test('AA14: SIGNUP_MODE=invited — unknown emails get no code; existing and allowlisted ones do', async () => {
    const otpCount = email => db.prepare('SELECT COUNT(*) n FROM otp_codes WHERE email = ?').get(email).n;
    process.env.SIGNUP_MODE = 'invited';
    process.env.SIGNUP_ALLOWLIST = 'boss@allowed.test, @friends.test';
    try {
        const unknown = await req('POST', '/auth/request-otp', { body: { email: 'nobody@elsewhere.test' } });
        assert.equal(unknown.status, 200, 'same response, no account enumeration');
        assert.equal(unknown.data.message, 'Code sent');
        assert.equal(otpCount('nobody@elsewhere.test'), 0);

        for (const email of ['boss@allowed.test', 'anyone@friends.test']) {
            await req('POST', '/auth/request-otp', { body: { email } });
            assert.equal(otpCount(email), 1, `${email} is allowlisted`);
        }
        const before = otpCount('aaviewer@test.com');
        await req('POST', '/auth/request-otp', { body: { email: 'aaviewer@test.com' } });
        assert.equal(otpCount('aaviewer@test.com'), before + 1, 'invited users already have an account');
    } finally {
        delete process.env.SIGNUP_MODE;
        delete process.env.SIGNUP_ALLOWLIST;
    }
});

test('AA15: unknown API route → 404 JSON; /healthz → 200', async () => {
    const r = await req('GET', '/no-such-route');
    assert.equal(r.status, 404);
    assert.equal(r.data.error, 'Not found');
    const h = await fetch('http://localhost:3099/healthz');
    assert.equal(h.status, 200);
    assert.deepEqual(await h.json(), { ok: true });
});

test('AA16: POST variants — char offsets must be whole numbers (stored-XSS guard)', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AA offsets', text: 'Some text to change here' }, cookie: sessionCookie });
    const id = d.data.document.id;
    const payload = '<img src=x onerror=alert(1)>';
    for (const [cs, ce] of [[payload, payload], ['3', '5'], [1.5, 4], [null, 4], [2, undefined]]) {
        const r = await req('POST', `/documents/${id}/variants`, { body: { char_start: cs, char_end: ce, operation: 'replace', new_text: 'x', title: 'bad' }, cookie: sessionCookie });
        assert.equal(r.status, 400, `char_start=${JSON.stringify(cs)} char_end=${JSON.stringify(ce)} must be rejected`);
    }
    assert.equal(db.prepare('SELECT COUNT(*) n FROM variants WHERE document_id = ?').get(id).n, 0);
});

let aa2DocId, aa2A, aa2B, aa2C, aa2D;

test('AA17: a parent leaving the vote releases its children', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AA2 doc', text: 'Alpha beta gamma delta epsilon zeta eta theta' }, cookie: sessionCookie });
    aa2DocId = d.data.document.id;
    await req('POST', `/documents/${aa2DocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    await req('POST', `/documents/${aa2DocId}/access`, { body: { email: 'aavoter@test.com', access_level: 'voter' }, cookie: sessionCookie });
    const mk = async (cs, ce, title, cookie = sessionCookie) => (await req('POST', `/documents/${aa2DocId}/variants`, {
        body: { char_start: cs, char_end: ce, operation: 'replace', new_text: title, title }, cookie,
    })).data.variant.id;
    aa2A = await mk(0, 10, 'AA2-A');
    aa2B = await mk(5, 12, 'AA2-B');
    aa2C = await mk(20, 25, 'AA2-C');
    aa2D = await mk(22, 28, 'AA2-D', aaVoterCookie);
    await req('POST', `/documents/${aa2DocId}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    const link = id => db.prepare('SELECT parent_variant_id, vote_order FROM variants WHERE id = ?').get(id);

    await req('PATCH', `/variants/${aa2B}/conflict-order`, { body: { parent_variant_id: aa2A }, cookie: sessionCookie });
    assert.equal(link(aa2B).parent_variant_id, aa2A);
    const rej = await req('PATCH', `/variants/${aa2A}/review-status`, { body: { status: 'rejected' }, cookie: sessionCookie });
    assert.equal(rej.status, 200);
    assert.deepEqual(link(aa2B), { parent_variant_id: null, vote_order: null }, 'child of a rejected parent becomes an unordered root');

    await req('PATCH', `/variants/${aa2D}/conflict-order`, { body: { parent_variant_id: aa2C }, cookie: sessionCookie });
    assert.equal(link(aa2D).parent_variant_id, aa2C);
    const hide = await req('POST', `/variants/${aa2C}/hide`, { cookie: sessionCookie });
    assert.equal(hide.status, 200);
    assert.deepEqual(link(aa2D), { parent_variant_id: null, vote_order: null }, 'child of a hidden parent is released too');
});

test('AA18: conflict-order — parent id must be an integer; hidden children do not count as children', async () => {
    const self = await req('PATCH', `/variants/${aa2B}/conflict-order`, { body: { parent_variant_id: String(aa2B) }, cookie: sessionCookie });
    assert.equal(self.status, 400, 'a string id must not slip past the self-parent check');
    assert.equal(db.prepare('SELECT parent_variant_id FROM variants WHERE id = ?').get(aa2B).parent_variant_id, null);

    // aa2C is hidden (AA17). Make it a child of B directly, then B must still be allowed to become a child of D.
    db.prepare('UPDATE variants SET parent_variant_id = ? WHERE id = ?').run(aa2B, aa2C);
    const r = await req('PATCH', `/variants/${aa2B}/conflict-order`, { body: { parent_variant_id: aa2D }, cookie: sessionCookie });
    assert.equal(r.status, 200, 'a hidden child is not an active child');
    db.prepare('UPDATE variants SET parent_variant_id = NULL WHERE id IN (?, ?)').run(aa2B, aa2C);
});

test('AA19: a hidden proposal does not exist below supervisor — sub-routes, relations, activity', async () => {
    await req('POST', `/variants/${aa2B}/relations`, { body: { to_variant_id: aa2C, relation_type: 'conflicts' }, cookie: sessionCookie });

    for (const sub of ['comments', 'votes', 'relations']) {
        const r = await req('GET', `/variants/${aa2C}/${sub}`, { cookie: aaVoterCookie });
        assert.equal(r.status, 404, `GET /${sub} on a hidden proposal`);
        const o = await req('GET', `/variants/${aa2C}/${sub}`, { cookie: sessionCookie });
        assert.equal(o.status, 200, `supervisor+ still reads /${sub}`);
    }
    const c = await req('POST', `/variants/${aa2C}/comments`, { body: { text: 'into the void' }, cookie: aaVoterCookie });
    assert.equal(c.status, 404);
    const v = await req('POST', `/variants/${aa2C}/vote`, { body: { vote_value: 1 }, cookie: aaVoterCookie });
    assert.equal(v.status, 404);

    const rel = await req('GET', `/variants/${aa2B}/relations`, { cookie: aaVoterCookie });
    assert.ok(!rel.data.relations.some(x => x.to_variant_id === aa2C || x.from_variant_id === aa2C), 'relations to a hidden proposal are not listed');
    const relOwner = await req('GET', `/variants/${aa2B}/relations`, { cookie: sessionCookie });
    assert.ok(relOwner.data.relations.some(x => x.to_variant_id === aa2C));

    const feed = await req('GET', `/documents/${aa2DocId}/activity`, { cookie: aaVoterCookie });
    assert.ok(!feed.data.activity.some(a => a.variant_id === aa2C), 'no activity rows about the hidden proposal');
    const feedOwner = await req('GET', `/documents/${aa2DocId}/activity`, { cookie: sessionCookie });
    assert.ok(feedOwner.data.activity.some(a => a.variant_id === aa2C && a.action === 'variant_hidden'));
    const global = await req('GET', '/activity', { cookie: aaVoterCookie });
    assert.ok(!global.data.activity.some(a => a.variant_id === aa2C));
});

test('AA20: a blocked proposer can neither edit nor share their proposal', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AA blocked', text: 'Text for a blocked proposer' }, cookie: sessionCookie });
    const id = d.data.document.id;
    await req('POST', `/documents/${id}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    await req('POST', `/documents/${id}/access`, { body: { email: 'aavoter@test.com', access_level: 'proposer' }, cookie: sessionCookie });
    const v = await req('POST', `/documents/${id}/variants`, { body: { char_start: 0, char_end: 4, operation: 'replace', new_text: 'Word', title: 'mine' }, cookie: aaVoterCookie });
    const voterId = db.prepare("SELECT id FROM users WHERE email = 'aavoter@test.com'").get().id;
    await req('PATCH', `/documents/${id}/access/${voterId}`, { body: { blocked: true }, cookie: sessionCookie });

    const edit = await req('PATCH', `/variants/${v.data.variant.id}`, { body: { title: 'still mine?' }, cookie: aaVoterCookie });
    assert.equal(edit.status, 403);
    const share = await req('PATCH', `/variants/${v.data.variant.id}/share`, { body: { allow_anonymous_share: 1 }, cookie: aaVoterCookie });
    assert.equal(share.status, 403);
    assert.equal(db.prepare('SELECT allow_anonymous_share FROM variants WHERE id = ?').get(v.data.variant.id).allow_anonymous_share, 0);
});

test('AA21: requesting a new code does not reset the wrong-code count', async () => {
    const email = 'aacount@test.com', ip = '203.0.113.21';
    await req('POST', '/auth/request-otp', { body: { email }, ip });
    for (let i = 0; i < 4; i++) {
        const r = await req('POST', '/auth/verify-otp', { body: { email, code: '000000' }, ip });
        assert.equal(r.status, 401);
    }
    await req('POST', '/auth/request-otp', { body: { email }, ip });
    const fifth = await req('POST', '/auth/verify-otp', { body: { email, code: '000000' }, ip });
    assert.equal(fifth.status, 429, 'the fifth wrong code counts even though a new code was issued in between');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM otp_codes WHERE email = ? AND used = 0').get(email).n, 0, 'both codes are invalidated');
});

test('AA22: one client address cannot keep invalidating a victim\'s code', async () => {
    const victim = 'aavictim@test.com', attacker = '203.0.113.22';
    await req('POST', '/auth/request-otp', { body: { email: victim }, ip: '203.0.113.50' });
    const real = latestOtp(victim).code;
    const wrong = real === '111111' ? '222222' : '111111';
    for (let i = 0; i < 4; i++) await req('POST', '/auth/verify-otp', { body: { email: victim, code: wrong }, ip: attacker });
    for (let i = 0; i < 16; i++) {
        const r = await req('POST', '/auth/verify-otp', { body: { email: `nobody${i}@nowhere.test`, code: wrong }, ip: attacker });
        assert.equal(r.status, 401, 'wrong codes for addresses with no outstanding code are just 401');
    }
    const blocked = await req('POST', '/auth/verify-otp', { body: { email: victim, code: wrong }, ip: attacker });
    assert.equal(blocked.status, 429);
    assert.match(blocked.data.error, /from this address/);
    const ok = await req('POST', '/auth/verify-otp', { body: { email: victim, code: real }, ip: '203.0.113.50' });
    assert.equal(ok.status, 200, 'the victim\'s code survived: the blocked attempt was not counted against the email');
});

test('AA23: sign-in endpoints — RATE_LIMIT_MAX requests per client address, oversized input rejected', async () => {
    const ip = '203.0.113.23';
    const previous = process.env.RATE_LIMIT_MAX;
    process.env.RATE_LIMIT_MAX = '3';
    try {
        for (let i = 0; i < 3; i++) {
            const r = await req('POST', '/auth/request-otp', { body: { email: 'not-an-email' }, ip });
            assert.equal(r.status, 400);
        }
        const fourth = await req('POST', '/auth/request-otp', { body: { email: 'aaflood@test.com' }, ip });
        assert.equal(fourth.status, 429);
        const verify = await req('POST', '/auth/verify-otp', { body: { email: 'aaflood@test.com', code: '123456' }, ip });
        assert.equal(verify.status, 429, 'the limit covers both endpoints');
    } finally {
        process.env.RATE_LIMIT_MAX = previous;
    }

    const long = 'a'.repeat(300) + '@test.com';
    assert.equal((await req('POST', '/auth/request-otp', { body: { email: long } })).status, 400);
    assert.equal((await req('POST', '/auth/verify-otp', { body: { email: long, code: '123456' } })).status, 400);
    assert.equal((await req('POST', '/auth/verify-otp', { body: { email: 'aaflood@test.com', code: 123456 } })).status, 400);
    assert.equal((await req('POST', '/auth/request-otp', { body: { email: ['a@b.c'] } })).status, 400);
});

test('AA24: proposal numbers are assigned by creation order and survive hiding/withdrawing', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AA numbering', text: 'One two three four five six' }, cookie: sessionCookie });
    const id = d.data.document.id;
    await req('POST', `/documents/${id}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const ids = [];
    for (const [cs, ce] of [[0, 3], [4, 7], [8, 13]]) {
        ids.push((await req('POST', `/documents/${id}/variants`, { body: { char_start: cs, char_end: ce, operation: 'replace', new_text: 'x', title: `n${cs}` }, cookie: sessionCookie })).data.variant.id);
    }
    await req('DELETE', `/variants/${ids[0]}`, { cookie: sessionCookie });
    const list = await req('GET', `/documents/${id}/variants`, { cookie: sessionCookie });
    assert.deepEqual(list.data.variants.map(v => v.proposal_num), [2, 3], 'withdrawing #1 does not renumber the others');
    const one = await req('GET', `/variants/${ids[2]}`, { cookie: sessionCookie });
    assert.equal(one.data.variant.proposal_num, 3);
});

test('AA25: security headers on every response', async () => {
    const r = await fetch('http://localhost:3099/');
    assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
    assert.match(r.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('referrer-policy'), 'same-origin');
    assert.equal(r.headers.get('x-powered-by'), null);
    const api = await req('GET', '/healthz'.replace('/healthz', '/documents'));
    assert.equal(api.status, 200);
});

test('AA26: a voting countdown can only be scheduled on an open document', async () => {
    const r = await req('POST', `/documents/${aaDocId}/status`, { body: { status: 'voting', countdown_minutes: 5 }, cookie: sessionCookie });
    assert.equal(r.status, 422, 'resolved doc: the transition itself is invalid');
    const d = await req('POST', '/documents', { body: { title: 'AA countdown', text: 'Tick tock' }, cookie: sessionCookie });
    const id = d.data.document.id;
    await req('POST', `/documents/${id}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    await req('POST', `/documents/${id}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    await req('POST', `/documents/${id}/status`, { body: { status: 'final_voting' }, cookie: sessionCookie });
    const back = await req('POST', `/documents/${id}/status`, { body: { status: 'voting', countdown_minutes: 5 }, cookie: sessionCookie });
    assert.equal(back.status, 400);
    const doc = db.prepare('SELECT status, voting_scheduled_at FROM documents WHERE id = ?').get(id);
    assert.deepEqual(doc, { status: 'final_voting', voting_scheduled_at: null }, 'no dangling schedule');
    const plain = await req('POST', `/documents/${id}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    assert.equal(plain.status, 200);
});

// ── GROUP AB: ACTIVITY LOG — previously unlogged mutations ───────────────────

let abDocId, abVarId, abVoterId;
const abLog = (action, documentId = abDocId) => db.prepare(
    'SELECT * FROM activity_log WHERE action = ? AND document_id = ? ORDER BY id'
).all(action, documentId).map(r => ({ ...r, metadata: JSON.parse(r.metadata) }));

test('AB1: setup; share toggle logs variant_share_changed only when the value changes', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AB doc', text: 'Logging every mutation matters' }, cookie: sessionCookie });
    abDocId = d.data.document.id;
    await req('POST', `/documents/${abDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    await req('POST', `/documents/${abDocId}/access`, { body: { email: 'aaviewer@test.com', access_level: 'voter' }, cookie: sessionCookie });
    abVoterId = db.prepare("SELECT id FROM users WHERE email = 'aaviewer@test.com'").get().id;
    const v = await req('POST', `/documents/${abDocId}/variants`, { body: { char_start: 0, char_end: 7, operation: 'replace', new_text: 'Recording', title: 'AB proposal' }, cookie: sessionCookie });
    abVarId = v.data.variant.id;

    await req('PATCH', `/variants/${abVarId}/share`, { body: { allow_anonymous_share: 1 }, cookie: sessionCookie });
    await req('PATCH', `/variants/${abVarId}/share`, { body: { allow_anonymous_share: 1 }, cookie: sessionCookie });
    await req('PATCH', `/variants/${abVarId}/share`, { body: { allow_anonymous_share: 0 }, cookie: sessionCookie });
    assert.deepEqual(abLog('variant_share_changed').map(r => r.metadata.allow_anonymous_share), [1, 0]);
});

test('AB2: creating a relation logs variant_relation_added', async () => {
    const v2 = await req('POST', `/documents/${abDocId}/variants`, { body: { char_start: 8, char_end: 13, operation: 'replace', new_text: 'each', title: 'AB second' }, cookie: sessionCookie });
    const r = await req('POST', `/variants/${abVarId}/relations`, { body: { to_variant_id: v2.data.variant.id, relation_type: 'supersedes' }, cookie: sessionCookie });
    assert.equal(r.status, 201);
    const dup = await req('POST', `/variants/${abVarId}/relations`, { body: { to_variant_id: v2.data.variant.id, relation_type: 'supersedes' }, cookie: sessionCookie });
    assert.equal(dup.status, 409);
    const rows = abLog('variant_relation_added');
    assert.equal(rows.length, 1, 'the rejected duplicate logs nothing');
    assert.deepEqual(rows[0].metadata, { to_variant_id: v2.data.variant.id, relation_type: 'supersedes' });
    assert.equal(rows[0].variant_id, abVarId);
});

test('AB3: changing an access level logs user_access_changed with from/to', async () => {
    const r = await req('PATCH', `/documents/${abDocId}/access/${abVoterId}`, { body: { access_level: 'supervisor' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    await req('PATCH', `/documents/${abDocId}/access/${abVoterId}`, { body: { access_level: 'supervisor' }, cookie: sessionCookie });
    const rows = abLog('user_access_changed');
    assert.equal(rows.length, 1, 'setting the same level again logs nothing');
    assert.deepEqual(rows[0].metadata, { user_id: abVoterId, from: 'voter', to: 'supervisor' });
});

test('AB4: removing access logs user_access_removed once', async () => {
    const r = await req('DELETE', `/documents/${abDocId}/access/${abVoterId}`, { cookie: sessionCookie });
    assert.equal(r.status, 204);
    const again = await req('DELETE', `/documents/${abDocId}/access/${abVoterId}`, { cookie: sessionCookie });
    assert.equal(again.status, 204);
    const rows = abLog('user_access_removed');
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].metadata, { user_id: abVoterId, access_level: 'supervisor' });
});

test('AB5: author delete logs comment_deleted once; an admin deleting someone else\'s comment logs comment_hidden', async () => {
    const mine = await req('POST', `/variants/${abVarId}/comments`, { body: { text: 'my own remark' }, cookie: sessionCookie });
    await req('DELETE', `/comments/${mine.data.comment.id}`, { cookie: sessionCookie });
    await req('DELETE', `/comments/${mine.data.comment.id}`, { cookie: sessionCookie });
    const rows = abLog('comment_deleted');
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].metadata, { comment_id: mine.data.comment.id });

    await req('POST', `/documents/${abDocId}/access`, { body: { email: 'aavoter@test.com', access_level: 'commenter' }, cookie: sessionCookie });
    const theirs = await req('POST', `/variants/${abVarId}/comments`, { body: { text: 'a guest remark' }, cookie: aaVoterCookie });
    await req('DELETE', `/comments/${theirs.data.comment.id}`, { cookie: sessionCookie });
    assert.ok(abLog('comment_hidden').some(r => r.metadata.comment_id === theirs.data.comment.id));
    assert.equal(abLog('comment_deleted').length, 1);
});

test('AB5b: an author cannot delete a comment a moderator has hidden', async () => {
    const c = await req('POST', `/variants/${abVarId}/comments`, { body: { text: 'borderline remark' }, cookie: aaVoterCookie });
    const h = await req('POST', `/comments/${c.data.comment.id}/hide`, { cookie: sessionCookie });
    assert.equal(h.status, 204);
    const del = await req('DELETE', `/comments/${c.data.comment.id}`, { cookie: aaVoterCookie });
    assert.equal(del.status, 422);
    const mod = await req('GET', `/documents/${abDocId}/moderation`, { cookie: sessionCookie });
    assert.ok(mod.data.hidden_comments.some(x => x.id === c.data.comment.id), 'still restorable from the moderation page');
});

test('AB6: copy-data logs document_data_copied on the target document', async () => {
    const t = await req('POST', '/documents', { body: { title: 'AB copy target', text: 'Logging every mutation matters' }, cookie: sessionCookie });
    const targetId = t.data.document.id;
    const none = await req('POST', `/documents/${abDocId}/copy-data`, { body: { target_doc_id: targetId, copy_votes: true }, cookie: sessionCookie });
    assert.equal(none.status, 200);
    assert.equal(abLog('document_data_copied', targetId).length, 0, 'nothing copied, nothing logged');

    const r = await req('POST', `/documents/${abDocId}/copy-data`, { body: { target_doc_id: targetId, copy_variants: true, copy_comments: true }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    const rows = abLog('document_data_copied', targetId);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].metadata.source_document_id, abDocId);
    assert.equal(rows[0].metadata.variants, r.data.copied.variants);
});

test('AB7: deleting a document logs document_deleted and removes it from the feed', async () => {
    const r = await req('DELETE', `/documents/${abDocId}`, { cookie: sessionCookie });
    assert.equal(r.status, 204);
    const rows = abLog('document_deleted');
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].metadata, { title: 'AB doc' });
    const feed = await req('GET', '/activity', { cookie: sessionCookie });
    assert.ok(!feed.data.activity.some(a => a.document_id === abDocId), 'activity of a deleted document is no longer listed');
});


// ── GROUP AC — Security hardening 2026-10-21 (site roles, caps, companions) ──

const { spawnSync: acSpawn } = require('child_process');
const acPath = require('path');
let acDocId, acUserCookie, acSuperCookie, acSupCookie, acBlockedCookie, acVarId, acBlockedCommentId, acUserVarId, acWithdrawnVarId;

test('AC1: setup — open doc, plain user (voter), supervisor, commenter, superadmin', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AC doc', text: 'Alpha beta gamma delta\nSecond line here' }, cookie: sessionCookie });
    assert.equal(d.status, 201);
    acDocId = d.data.document.id;
    await req('POST', `/documents/${acDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    for (const [email, level] of [['acuser@test.com', 'voter'], ['acsup@test.com', 'supervisor'], ['acblocked@test.com', 'commenter']]) {
        const r = await req('POST', `/documents/${acDocId}/access`, { body: { email, access_level: level }, cookie: sessionCookie });
        assert.equal(r.status, 201);
    }
    acUserCookie = await loginAs('acuser@test.com');
    acSupCookie = await loginAs('acsup@test.com');
    acBlockedCookie = await loginAs('acblocked@test.com');
    acSuperCookie = await loginAs('acsuper@test.com');
    db.prepare("UPDATE users SET role = 'superadmin' WHERE email = 'acsuper@test.com'").run();
    const v = await req('POST', `/documents/${acDocId}/variants`, { body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'ALPHA', title: 'AC-1' }, cookie: sessionCookie });
    acVarId = v.data.variant.id;
});

test('AC2: a plain user cannot create documents or copy data (403); superadmin can create', async () => {
    const r = await req('POST', '/documents', { body: { title: 'Nope', text: 'text' }, cookie: acUserCookie });
    assert.equal(r.status, 403);
    const c = await req('POST', `/documents/${acDocId}/copy-data`, { body: { target_doc_id: acDocId }, cookie: acUserCookie });
    assert.equal(c.status, 403);
    const s = await req('POST', '/documents', { body: { title: 'Super doc', text: 'text' }, cookie: acSuperCookie });
    assert.equal(s.status, 201);
});

test('AC3: PATCH /users/:id/role — superadmin only, not self, logged; a creator can then create', async () => {
    const me = (await req('GET', '/auth/me', { cookie: acUserCookie })).data.user;
    const superMe = (await req('GET', '/auth/me', { cookie: acSuperCookie })).data.user;
    assert.equal((await req('PATCH', `/users/${me.id}/role`, { body: { role: 'creator' }, cookie: acUserCookie })).status, 403);
    assert.equal((await req('PATCH', `/users/${me.id}/role`, { body: { role: 'owner' }, cookie: acSuperCookie })).status, 400);
    assert.equal((await req('PATCH', `/users/${superMe.id}/role`, { body: { role: 'user' }, cookie: acSuperCookie })).status, 422);
    const g = await req('PATCH', `/users/${me.id}/role`, { body: { role: 'creator' }, cookie: acSuperCookie });
    assert.equal(g.status, 200);
    assert.equal(g.data.user.role, 'creator');
    const log = db.prepare("SELECT metadata FROM activity_log WHERE action = 'user_role_changed' ORDER BY id DESC LIMIT 1").get();
    assert.deepEqual(JSON.parse(log.metadata), { target_user_id: me.id, role: 'creator', previous_role: 'user' });
    assert.equal((await req('POST', '/documents', { body: { title: 'Now allowed', text: 'text' }, cookie: acUserCookie })).status, 201);
    const back = await req('PATCH', `/users/${me.id}/role`, { body: { role: 'user' }, cookie: acSuperCookie });
    assert.equal(back.data.user.role, 'user');
    assert.equal((await req('POST', '/documents', { body: { title: 'Denied again', text: 'text' }, cookie: acUserCookie })).status, 403);
});

test('AC4: scripts/grant-role.js sets a role from the shell', async () => {
    const script = acPath.join(__dirname, '..', 'scripts', 'grant-role.js');
    const bad = acSpawn(process.execPath, [script, 'acuser@test.com', 'owner'], { env: { ...process.env, DATABASE_PATH: DB_PATH }, encoding: 'utf8' });
    assert.equal(bad.status, 1);
    const r = acSpawn(process.execPath, [script, 'acuser@test.com', 'creator'], { env: { ...process.env, DATABASE_PATH: DB_PATH }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(db.prepare("SELECT role FROM users WHERE email = 'acuser@test.com'").get().role, 'creator');
    db.prepare("UPDATE users SET role = 'user' WHERE email = 'acuser@test.com'").run();
});

test('AC5: text caps — title, description, proposal, rationale, comment, profile', async () => {
    const big = n => 'x'.repeat(n);
    assert.equal((await req('POST', '/documents', { body: { title: big(201), text: 't' }, cookie: sessionCookie })).status, 400);
    assert.equal((await req('POST', '/documents', { body: { title: 'ok', description: big(2001), text: 't' }, cookie: sessionCookie })).status, 400);
    assert.equal((await req('PATCH', `/documents/${acDocId}`, { body: { title: big(201) }, cookie: sessionCookie })).status, 400);
    const v = { char_start: 0, char_end: 5, operation: 'replace' };
    assert.equal((await req('POST', `/documents/${acDocId}/variants`, { body: { ...v, new_text: big(50001) }, cookie: sessionCookie })).status, 400);
    assert.equal((await req('POST', `/documents/${acDocId}/variants`, { body: { ...v, new_text: 'ok', rationale: big(5001) }, cookie: sessionCookie })).status, 400);
    assert.equal((await req('PATCH', `/variants/${acVarId}`, { body: { new_text: big(50001) }, cookie: sessionCookie })).status, 400);
    assert.equal((await req('POST', `/variants/${acVarId}/fork`, { body: { new_text: big(50001) }, cookie: sessionCookie })).status, 400);
    assert.equal((await req('POST', `/variants/${acVarId}/comments`, { body: { text: big(5001) }, cookie: acUserCookie })).status, 400);
    const c = await req('POST', `/variants/${acVarId}/comments`, { body: { text: 'fine' }, cookie: acUserCookie });
    assert.equal((await req('PATCH', `/comments/${c.data.comment.id}`, { body: { text: big(5001) }, cookie: acUserCookie })).status, 400);
    assert.equal((await req('PATCH', '/auth/profile', { body: { display_name: big(101) }, cookie: acUserCookie })).status, 400);
    assert.equal((await req('PATCH', '/auth/profile', { body: { display_name: null }, cookie: acUserCookie })).status, 400);
    assert.equal((await req('PATCH', '/auth/profile', { body: { organization: 12345 }, cookie: acUserCookie })).status, 400);
    assert.equal((await req('PATCH', '/auth/profile', { body: { display_name: 'AC User' }, cookie: acUserCookie })).status, 200);
});

test('AC6: settings are validated on create and unknown keys are dropped', async () => {
    assert.equal((await req('POST', '/documents', { body: { title: 'S', text: 't', settings: { default_access: 'admin' } }, cookie: sessionCookie })).status, 400);
    assert.equal((await req('POST', '/documents', { body: { title: 'S', text: 't', settings: { majority_threshold: 'bogus' } }, cookie: sessionCookie })).status, 400);
    const d = await req('POST', '/documents', { body: { title: 'S', text: 't', settings: { lines_per_page: 20, junk: 'x'.repeat(1000) } }, cookie: sessionCookie });
    assert.equal(d.status, 201);
    const got = await req('GET', `/documents/${d.data.document.id}`, { cookie: sessionCookie });
    assert.deepEqual(got.data.document.settings, { lines_per_page: 20 });
    await req('PATCH', `/documents/${d.data.document.id}`, { body: { settings: { junk: 'y', majority_threshold: 'absolute' } }, cookie: sessionCookie });
    const again = await req('GET', `/documents/${d.data.document.id}`, { cookie: sessionCookie });
    assert.deepEqual(again.data.document.settings, { lines_per_page: 20, majority_threshold: 'absolute' });
});

test('AC7: copy-data onto the same document → 422', async () => {
    const r = await req('POST', `/documents/${acDocId}/copy-data`, { body: { target_doc_id: acDocId, copy_variants: true }, cookie: sessionCookie });
    assert.equal(r.status, 422);
});

test('AC8: fork — hidden original → 404; withdrawn original → 422', async () => {
    const h = await req('POST', `/documents/${acDocId}/variants`, { body: { char_start: 6, char_end: 10, operation: 'replace', new_text: 'SECRET-HIDDEN', title: 'hidden one' }, cookie: sessionCookie });
    const hiddenId = h.data.variant.id;
    assert.equal((await req('POST', `/variants/${hiddenId}/hide`, { cookie: sessionCookie })).status, 200);
    const f = await req('POST', `/variants/${hiddenId}/fork`, { body: {}, cookie: acUserCookie });
    assert.equal(f.status, 404);
    const w = await req('POST', `/documents/${acDocId}/variants`, { body: { char_start: 11, char_end: 16, operation: 'replace', new_text: 'gone', title: 'withdrawn one' }, cookie: sessionCookie });
    acWithdrawnVarId = w.data.variant.id;
    assert.equal((await req('DELETE', `/variants/${acWithdrawnVarId}`, { cookie: sessionCookie })).status, 200);
    assert.equal((await req('POST', `/variants/${acWithdrawnVarId}/fork`, { body: {}, cookie: acUserCookie })).status, 422);
});

test('AC9: a shared proposal is not readable on a draft document, nor by a blocked user', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AC draft share', text: 'Draft words here' }, cookie: sessionCookie });
    const draftId = d.data.document.id;
    const v = await req('POST', `/documents/${draftId}/variants`, { body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'Final', title: 'draft share' }, cookie: sessionCookie });
    const vid = v.data.variant.id;
    assert.equal((await req('PATCH', `/variants/${vid}/share`, { body: { allow_anonymous_share: true }, cookie: sessionCookie })).status, 200);
    assert.equal((await req('GET', `/variants/${vid}`)).status, 403, 'anonymous share link is dead while the document is a draft');
    await req('POST', `/documents/${draftId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    assert.equal((await req('GET', `/variants/${vid}`)).status, 200);

    const sv = await req('PATCH', `/variants/${acVarId}/share`, { body: { allow_anonymous_share: true }, cookie: sessionCookie });
    assert.equal(sv.status, 200);
    const blockedId = (await req('GET', '/auth/me', { cookie: acBlockedCookie })).data.user.id;
    const c = await req('POST', `/variants/${acVarId}/comments`, { body: { text: 'posted before the block' }, cookie: acBlockedCookie });
    assert.equal(c.status, 201);
    acBlockedCommentId = c.data.comment.id;
    assert.equal((await req('PATCH', `/documents/${acDocId}/access/${blockedId}`, { body: { blocked: true }, cookie: sessionCookie })).status, 200);
    assert.equal((await req('GET', `/variants/${acVarId}`, { cookie: acBlockedCookie })).status, 403, 'blocked users do not get the shared proposal');
    assert.equal((await req('GET', `/variants/${acVarId}`)).status, 200, 'anonymous still does');
});

test('AC10: a blocked user can no longer edit or delete their own comments', async () => {
    assert.equal((await req('PATCH', `/comments/${acBlockedCommentId}`, { body: { text: 'edited while blocked' }, cookie: acBlockedCookie })).status, 403);
    assert.equal((await req('DELETE', `/comments/${acBlockedCommentId}`, { cookie: acBlockedCookie })).status, 403);
    const list = await req('GET', `/variants/${acVarId}/comments`, { cookie: acUserCookie });
    assert.equal(list.data.comments.find(c => c.id === acBlockedCommentId).text, 'posted before the block');
});

test('AC11: a moderator-hidden comment placeholder carries no author or moderator id', async () => {
    assert.equal((await req('POST', `/comments/${acBlockedCommentId}/hide`, { cookie: sessionCookie })).status, 204);
    const list = await req('GET', `/variants/${acVarId}/comments`, { cookie: acUserCookie });
    const ph = list.data.comments.find(c => c.id === acBlockedCommentId);
    assert.ok(ph, 'placeholder is listed');
    assert.equal(ph.text, '');
    assert.equal(ph.user_id, null);
    assert.equal(ph.hidden_by, null);
    const mod = await req('GET', `/variants/${acVarId}/comments`, { cookie: acSupCookie });
    assert.ok(mod.data.comments.find(c => c.id === acBlockedCommentId).user_id, 'supervisors still see the author');
});

test('AC12: the author of a hidden proposal gets 404 on withdraw and share', async () => {
    const v = await req('POST', `/documents/${acDocId}/variants`, { body: { char_start: 17, char_end: 22, operation: 'replace', new_text: 'mine', title: 'user proposal' }, cookie: acUserCookie });
    acUserVarId = v.data.variant.id;
    assert.equal((await req('POST', `/variants/${acUserVarId}/hide`, { cookie: sessionCookie })).status, 200);
    assert.equal((await req('DELETE', `/variants/${acUserVarId}`, { cookie: acUserCookie })).status, 404);
    assert.equal((await req('PATCH', `/variants/${acUserVarId}/share`, { body: { allow_anonymous_share: true }, cookie: acUserCookie })).status, 404);
    assert.equal(db.prepare('SELECT status FROM variants WHERE id = ?').get(acUserVarId).status, 'pending');
});

test('AC13: voting on a withdrawn proposal → 422', async () => {
    const r = await req('POST', `/variants/${acWithdrawnVarId}/vote`, { body: { vote_value: 1 }, cookie: acUserCookie });
    assert.equal(r.status, 422);
});

test('AC14: user search needs invite rights — creator, superadmin, or supervisor on the given document', async () => {
    assert.equal((await req('GET', '/auth/search?q=acs', { cookie: acUserCookie })).status, 403);
    assert.equal((await req('GET', `/auth/search?q=acs&document_id=${acDocId}`, { cookie: acUserCookie })).status, 403, 'a voter cannot search even with the document');
    const sup = await req('GET', `/auth/search?q=acu&document_id=${acDocId}`, { cookie: acSupCookie });
    assert.equal(sup.status, 200);
    assert.ok(sup.data.users.some(u => u.email === 'acuser@test.com'));
    assert.equal((await req('GET', '/auth/search?q=acu', { cookie: sessionCookie })).status, 200, 'creators search without a document');
    assert.equal((await req('GET', '/auth/search?q=acu', { cookie: acSuperCookie })).status, 200);
});

test('AC15: requesting a new sign-in code invalidates the earlier one', async () => {
    await req('POST', '/auth/request-otp', { body: { email: 'acotp@test.com' } });
    const first = latestOtp('acotp@test.com').code;
    await req('POST', '/auth/request-otp', { body: { email: 'acotp@test.com' } });
    const second = latestOtp('acotp@test.com').code;
    assert.notEqual(first, second);
    assert.equal((await req('POST', '/auth/verify-otp', { body: { email: 'acotp@test.com', code: first } })).status, 401);
    assert.equal((await req('POST', '/auth/verify-otp', { body: { email: 'acotp@test.com', code: second } })).status, 200);
});

test('AC16: anonymous readers get tallies but no voter identities, and a trimmed document', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AC public', text: 'Public words here', settings: { allow_anonymous_view: true, default_access: 'voter' } }, cookie: sessionCookie });
    const pubId = d.data.document.id;
    await req('POST', `/documents/${pubId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const v = await req('POST', `/documents/${pubId}/variants`, { body: { char_start: 0, char_end: 6, operation: 'replace', new_text: 'Open', title: 'pub var' }, cookie: sessionCookie });
    const vid = v.data.variant.id;
    assert.equal((await req('POST', `/variants/${vid}/vote`, { body: { vote_value: 1 }, cookie: acUserCookie })).status, 200);

    const anon = await req('GET', `/variants/${vid}/votes`);
    assert.equal(anon.status, 200);
    assert.deepEqual(anon.data.votes, []);
    assert.equal(anon.data.tallies.votes_for, 1);
    const voter = await req('GET', `/variants/${vid}/votes`, { cookie: acUserCookie });
    assert.equal(voter.data.votes.length, 1, 'a voter sees who voted');

    const doc = (await req('GET', `/documents/${pubId}`)).data.document;
    assert.equal(doc.my_access_level, 'viewer');
    assert.ok(!('resolved_text' in doc) && !('owner_organization' in doc));
    assert.equal(doc.settings.allow_anonymous_view, true);
    assert.ok(!('default_access' in doc.settings), 'anonymous readers do not get the access configuration');
    const full = (await req('GET', `/documents/${pubId}`, { cookie: acUserCookie })).data.document;
    assert.equal(full.settings.default_access, 'voter');
});

// ── LOGOUT ────────────────────────────────────────────────────────────────────


// ============================================================================
// Group AD — Automatic page detection on import (superadmin only)
// ============================================================================

const AD_TEXT = [
    '*Page 1 - full screen picture*', '', '---', '*Page 2*', '', '## Innhold', '## Kapittel 1 ....', '', '---',
    '*Page 3*', '', '## 9.3 En by ....', '', '#   1  Kapittel 1: Mulighetenes by', '  2  Den handler om', '  3  ', '', '---',
    '*Page 4*', '', '##  4  2.1 Barnehagen', '  5  Fem', '  6  Seks', '',
].join('\n');
let adDocId;

test('AD1: a creator may use lines_per_page "auto" too; bad values are 400 for everyone', async () => {
    const r = await req('POST', '/documents', { body: { title: 'AD creator', text: AD_TEXT, settings: { lines_per_page: 'auto' } }, cookie: sessionCookie });
    assert.equal(r.status, 201);
    assert.equal(r.data.document.total_pages, 4);
    const bad = await req('POST', '/documents', { body: { title: 'AD bad', text: AD_TEXT, settings: { lines_per_page: 'automatic' } }, cookie: acSuperCookie });
    assert.equal(bad.status, 400);
    assert.match(bad.data.error, /lines_per_page/);
});

test('AD2: superadmin auto import — source page numbers, skipped title/contents lines, heading markers kept', async () => {
    const r = await req('POST', '/documents', { body: { title: 'AD auto', text: AD_TEXT, settings: { lines_per_page: 'auto' } }, cookie: acSuperCookie });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    adDocId = r.data.document.id;
    assert.equal(r.data.document.total_pages, 4);
    assert.equal(r.data.document.total_lines, 6);
    assert.deepEqual(r.data.import, { skipped_unnumbered: 3, renumbered: 0 });
    assert.equal(JSON.parse(r.data.document.settings).lines_per_page, 'auto');
    const p1 = await req('GET', `/documents/${adDocId}/lines?page=1`, { cookie: acSuperCookie });
    assert.deepEqual(p1.data.lines, []);
    assert.equal(p1.data.total_pages, 4);
    const p3 = await req('GET', `/documents/${adDocId}/lines?page=3`, { cookie: acSuperCookie });
    assert.deepEqual(p3.data.lines.map(l => [l.line_num, l.original_text]), [[1, '# Kapittel 1: Mulighetenes by'], [2, 'Den handler om'], [3, '']]);
    const p4 = await req('GET', `/documents/${adDocId}/lines?page=4`, { cookie: acSuperCookie });
    assert.deepEqual(p4.data.lines.map(l => [l.page_num, l.line_num, l.original_text]), [[4, 4, '## 2.1 Barnehagen'], [4, 5, 'Fem'], [4, 6, 'Seks']]);
    const t = await req('GET', `/documents/${adDocId}/text`, { cookie: acSuperCookie });
    assert.equal(t.data.text, '# Kapittel 1: Mulighetenes by\nDen handler om\n\n## 2.1 Barnehagen\nFem\nSeks');
    assert.equal(r.data.document.total_chars, t.data.text.length);
});

test('AD3: keep_unnumbered stores the title and contents lines on their own pages and reports the shifted numbering', async () => {
    const r = await req('POST', '/documents', { body: { title: 'AD keep', text: AD_TEXT, settings: { lines_per_page: 'auto' }, keep_unnumbered: true }, cookie: acSuperCookie });
    assert.equal(r.status, 201);
    assert.equal(r.data.document.total_lines, 9);
    assert.deepEqual(r.data.import, { skipped_unnumbered: 0, renumbered: 9 });
    const p2 = await req('GET', `/documents/${r.data.document.id}/lines?page=2`, { cookie: acSuperCookie });
    assert.deepEqual(p2.data.lines.map(l => [l.line_num, l.original_text]), [[1, '## Innhold'], [2, '## Kapittel 1 ....']]);
});

test('AD4: auto import without markers or numbered lines → 400', async () => {
    const a = await req('POST', '/documents', { body: { title: 'AD none', text: '1  one\n2  two', settings: { lines_per_page: 'auto' } }, cookie: acSuperCookie });
    assert.equal(a.status, 400);
    assert.match(a.data.error, /page markers/);
    const b = await req('POST', '/documents', { body: { title: 'AD none', text: '*Page 1*\nplain', settings: { lines_per_page: 'auto' } }, cookie: acSuperCookie });
    assert.equal(b.status, 400);
    assert.match(b.data.error, /numbered lines/);
});

test('AD5: lines_per_page cannot change after import (422); other settings still can', async () => {
    const r = await req('PATCH', `/documents/${adDocId}`, { body: { settings: { lines_per_page: 30 } }, cookie: acSuperCookie });
    assert.equal(r.status, 422);
    const same = await req('PATCH', `/documents/${adDocId}`, { body: { settings: { lines_per_page: 'auto', majority_threshold: 'two_thirds' } }, cookie: acSuperCookie });
    assert.equal(same.status, 200);
    assert.equal(JSON.parse(same.data.document.settings).majority_threshold, 'two_thirds');
    const fixed = await req('PATCH', `/documents/${acDocId}`, { body: { settings: { lines_per_page: 40 } }, cookie: sessionCookie });
    assert.equal(fixed.status, 422);
});

test('AD6: proposals carry page_start/page_end from the stored pages', async () => {
    await req('POST', `/documents/${adDocId}/status`, { body: { status: 'open' }, cookie: acSuperCookie });
    const text = '# Kapittel 1: Mulighetenes by\nDen handler om\n\n## 2.1 Barnehagen\nFem\nSeks';
    const start = text.indexOf('Fem');
    const v = await req('POST', `/documents/${adDocId}/variants`, { body: { char_start: start, char_end: start + 3, operation: 'replace', new_text: 'Five', title: 'AD-1' }, cookie: acSuperCookie });
    assert.equal(v.status, 201);
    const list = await req('GET', `/documents/${adDocId}/variants`, { cookie: acSuperCookie });
    const mine = list.data.variants.find(x => x.id === v.data.variant.id);
    assert.equal(mine.line_start, 5);
    assert.equal(mine.page_start, 4);
    assert.equal(mine.page_end, 4);
});

test('AD8: a source page number beyond MAX_PAGES is refused like a too-long document', async () => {
    const r = await req('POST', '/documents', { body: { title: 'AD huge', text: '*Page 999*\n1  one', settings: { lines_per_page: 'auto' } }, cookie: acSuperCookie });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /too long/);
});

test('AD7: GET /text?format=paged re-imports to the same pages and lines, so copy-data works on the copy', async () => {
    const e = await req('GET', `/documents/${adDocId}/text?format=paged`, { cookie: acSuperCookie });
    assert.equal(e.status, 200);
    assert.match(e.data.text, /^\*Page 1\*\n---\n\*Page 2\*\n---\n\*Page 3\*\n1  # Kapittel 1/);
    const c = await req('POST', '/documents', { body: { title: 'AD copy', text: e.data.text, settings: { lines_per_page: 'auto' } }, cookie: acSuperCookie });
    assert.equal(c.status, 201);
    assert.equal(c.data.document.total_pages, 4);
    assert.equal(c.data.document.total_lines, 6);
    assert.deepEqual(c.data.import, { skipped_unnumbered: 0, renumbered: 0 });
    const cp = await req('POST', `/documents/${adDocId}/copy-data`, { body: { target_doc_id: c.data.document.id, copy_variants: true }, cookie: acSuperCookie });
    assert.equal(cp.status, 200, JSON.stringify(cp.data));
    const list = await req('GET', `/documents/${c.data.document.id}/variants`, { cookie: acSuperCookie });
    assert.equal(list.data.variants.length, 1);
    assert.equal(list.data.variants[0].page_start, 4);
});

test('POST /auth/logout — clears session → 200', async () => {
    // Create a disposable session
    await req('POST', '/auth/request-otp', { body: { email: 'temp@test.com' } });
    const otp = latestOtp('temp@test.com');
    const loginR = await req('POST', '/auth/verify-otp', { body: { email: 'temp@test.com', code: otp.code } });
    const tempCookie = `session_id=${loginR.sessionId}`;

    const logoutR = await req('POST', '/auth/logout', { cookie: tempCookie });
    assert.equal(logoutR.status, 200);

    // Session should now be invalid
    const meR = await req('GET', '/auth/me', { cookie: tempCookie });
    assert.equal(meR.status, 401);
});

// ============================================================================
// Group AE — my_vote in the proposal list (Phase M.3, "Not yet voted by me")
// ============================================================================

let aeDocId, aeVarId, aeVoterCookie;

test('AE1: the proposal list carries my_vote — null before voting, the value after', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AE my_vote', text: 'Line one.\nLine two.' }, cookie: sessionCookie });
    assert.equal(d.status, 201);
    aeDocId = d.data.document.id;
    await req('POST', `/documents/${aeDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    const v = await req('POST', `/documents/${aeDocId}/variants`, { body: { char_start: 0, char_end: 4, operation: 'replace', new_text: 'Row', title: 'AE v' }, cookie: sessionCookie });
    assert.equal(v.status, 201);
    aeVarId = v.data.variant.id;

    let list = await req('GET', `/documents/${aeDocId}/variants`, { cookie: sessionCookie });
    assert.equal(list.data.variants[0].my_vote, null);

    const vote = await req('POST', `/variants/${aeVarId}/vote`, { body: { vote_value: 1 }, cookie: sessionCookie });
    assert.equal(vote.status, 200, JSON.stringify(vote.data));
    list = await req('GET', `/documents/${aeDocId}/variants`, { cookie: sessionCookie });
    assert.equal(list.data.variants[0].my_vote, 1);
});

test('AE2: my_vote is per user — another voter sees null until they vote, and never the owner\'s ballot', async () => {
    aeVoterCookie = await loginAs('ae-voter@test.com');
    const inv = await req('POST', `/documents/${aeDocId}/access`, { body: { email: 'ae-voter@test.com', access_level: 'voter' }, cookie: sessionCookie });
    assert.equal(inv.status, 201, JSON.stringify(inv.data));
    let list = await req('GET', `/documents/${aeDocId}/variants`, { cookie: aeVoterCookie });
    assert.equal(list.data.variants[0].my_vote, null);
    await req('POST', `/variants/${aeVarId}/vote`, { body: { vote_value: -1 }, cookie: aeVoterCookie });
    list = await req('GET', `/documents/${aeDocId}/variants`, { cookie: aeVoterCookie });
    assert.equal(list.data.variants[0].my_vote, -1);
    const owner = await req('GET', `/documents/${aeDocId}/variants`, { cookie: sessionCookie });
    assert.equal(owner.data.variants[0].my_vote, 1);
});

// ============================================================================
// Group AF — security review 2026-11-18 (T1.1–T1.3 in plan-update.md)
// ============================================================================

let afDocId, afVarId, afProposerCookie, afVoterCookie;

test('AF1: setup — voting document with a proposer and a voter who has voted', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AF review', text: 'Alpha beta gamma.\nDelta epsilon zeta.' }, cookie: sessionCookie });
    assert.equal(d.status, 201);
    afDocId = d.data.document.id;
    await req('POST', `/documents/${afDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    for (const [email, level] of [['af-proposer@test.com', 'proposer'], ['af-voter@test.com', 'voter']]) {
        const r = await req('POST', `/documents/${afDocId}/access`, { body: { email, access_level: level }, cookie: sessionCookie });
        assert.equal(r.status, 201, JSON.stringify(r.data));
    }
    afProposerCookie = await loginAs('af-proposer@test.com');
    afVoterCookie = await loginAs('af-voter@test.com');
    const v = await req('POST', `/documents/${afDocId}/variants`, { body: { char_start: 0, char_end: 5, operation: 'replace', new_text: 'Omega', title: 'AF v1' }, cookie: afProposerCookie });
    assert.equal(v.status, 201, 'a proposer may propose while the document is open');
    afVarId = v.data.variant.id;
    const s = await req('POST', `/documents/${afDocId}/status`, { body: { status: 'voting' }, cookie: sessionCookie });
    assert.equal(s.status, 200, JSON.stringify(s.data));
    const vote = await req('POST', `/variants/${afVarId}/vote`, { body: { vote_value: -1 }, cookie: afVoterCookie });
    assert.equal(vote.status, 200, JSON.stringify(vote.data));
});

test('AF2: vote_value in activity metadata is only readable by supervisor+ (T1.1)', async () => {
    const pick = rows => rows.filter(a => ['vote_cast', 'vote_changed'].includes(a.action) && a.document_id === afDocId).map(a => JSON.parse(a.metadata));
    const asProposer = pick((await req('GET', `/documents/${afDocId}/activity`, { cookie: afProposerCookie })).data.activity);
    assert.ok(asProposer.length >= 1, 'the vote event itself is still listed');
    assert.ok(asProposer.every(m => !('vote_value' in m)), 'how someone voted is hidden below supervisor');
    const asOwner = pick((await req('GET', `/documents/${afDocId}/activity`, { cookie: sessionCookie })).data.activity);
    assert.ok(asOwner.some(m => m.vote_value === -1), 'supervisor+ still sees the choice');
    const feed = pick((await req('GET', '/activity', { cookie: sessionCookie })).data.activity);
    assert.ok(feed.length >= 1 && feed.every(m => !('vote_value' in m)), 'the global feed is always redacted');
});

test('AF3: proposing during voting and final_voting needs supervisor (T1.2)', async () => {
    const body = { char_start: 6, char_end: 10, operation: 'replace', new_text: 'Beta', title: 'AF late' };
    let r = await req('POST', `/documents/${afDocId}/variants`, { body, cookie: afProposerCookie });
    assert.equal(r.status, 403);
    assert.match(r.data.error, /Supervisor/);
    const n = db.prepare('SELECT COUNT(*) n FROM variants WHERE document_id = ?').get(afDocId).n;
    assert.equal(n, 1, 'nothing written');
    r = await req('POST', `/documents/${afDocId}/variants`, { body, cookie: sessionCookie });
    assert.equal(r.status, 201, 'the owner (admin) may still add one');
    await req('PATCH', `/variants/${r.data.variant.id}/review-status`, { body: { status: 'not_applicable' }, cookie: sessionCookie });
    const fv = await req('POST', `/documents/${afDocId}/status`, { body: { status: 'final_voting' }, cookie: sessionCookie });
    assert.equal(fv.status, 200, JSON.stringify(fv.data));
    r = await req('POST', `/documents/${afDocId}/variants`, { body: { ...body, title: 'AF later' }, cookie: afProposerCookie });
    assert.equal(r.status, 403);
});

test('AF4: invite email must be a string with @ and at most 254 characters, and nothing is written otherwise (T1.3)', async () => {
    const users = () => db.prepare('SELECT COUNT(*) n FROM users').get().n;
    const before = users();
    for (const email of [42, null, 'no-at-sign', 'a'.repeat(250) + '@x.io', ['a@b.c']]) {
        const r = await req('POST', `/documents/${afDocId}/access`, { body: { email, access_level: 'viewer' }, cookie: sessionCookie });
        assert.equal(r.status, 400, `${JSON.stringify(email)} must be refused`);
        assert.equal(r.data.error, 'Valid email required');
    }
    assert.equal(users(), before, 'no user row for a refused invite');
    const ok = await req('POST', `/documents/${afDocId}/access`, { body: { email: ' AF-Viewer@Test.com ', access_level: 'viewer' }, cookie: sessionCookie });
    assert.equal(ok.status, 201);
    assert.equal(users(), before + 1);
    assert.ok(db.prepare('SELECT id FROM users WHERE email = ?').get('af-viewer@test.com'), 'trimmed and lower-cased');
});

// ============================================================================
// Group AG — lifecycle decisions after the 2026-11-18 review (T3 in plan-update.md)
// ============================================================================

let agDocId, agA, agB, agProposerCookie, agVoterCookie;

test('AG1: setup — open document, proposer and voter; the proposer owns proposal A', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AG lifecycle', text: 'Alpha beta gamma.\nDelta epsilon zeta.' }, cookie: sessionCookie });
    agDocId = d.data.document.id;
    await req('POST', `/documents/${agDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    for (const [email, level] of [['ag-proposer@test.com', 'proposer'], ['ag-voter@test.com', 'voter']]) {
        const r = await req('POST', `/documents/${agDocId}/access`, { body: { email, access_level: level }, cookie: sessionCookie });
        assert.equal(r.status, 201);
    }
    agProposerCookie = await loginAs('ag-proposer@test.com');
    agVoterCookie = await loginAs('ag-voter@test.com');
    const mk = async (cs, ce, title, cookie) => (await req('POST', `/documents/${agDocId}/variants`, { body: { char_start: cs, char_end: ce, operation: 'replace', new_text: 'X', title }, cookie })).data.variant.id;
    agA = await mk(0, 5, 'AG-A', agProposerCookie);
    agB = await mk(6, 10, 'AG-B', sessionCookie);
    assert.ok(agA && agB);
});

test('AG2: voting → open with recorded tallies needs a choice; keep locks the tallied proposal (T3.2)', async () => {
    const status = (s, extra = {}) => req('POST', `/documents/${agDocId}/status`, { body: { status: s, ...extra }, cookie: sessionCookie });
    assert.equal((await status('voting')).status, 200);
    assert.equal((await status('final_voting')).status, 200);
    const t = await req('PATCH', `/variants/${agA}/final-vote`, { body: { yes: 5, no: 1, abstain: 0 }, cookie: sessionCookie });
    assert.equal(t.status, 200, JSON.stringify(t.data));
    assert.equal((await status('voting')).status, 200);

    let r = await status('open');
    assert.equal(r.status, 422);
    assert.equal(r.data.tallied, 1);
    r = await status('open', { tallies: 'later' });
    assert.equal(r.status, 422);
    r = await status('open', { tallies: 'keep' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const kept = db.prepare('SELECT final_yes FROM variants WHERE id = ?').get(agA);
    assert.equal(kept.final_yes, 5);
    const log = db.prepare("SELECT metadata FROM activity_log WHERE document_id = ? AND action = 'document_status_changed' ORDER BY id DESC LIMIT 1").get(agDocId);
    assert.equal(JSON.parse(log.metadata).tallies, 'keep');

    const edit = await req('PATCH', `/variants/${agA}`, { body: { title: 'AG-A edited' }, cookie: agProposerCookie });
    assert.equal(edit.status, 422, 'a tallied proposal is locked while the tally is kept');
    assert.match(edit.data.error, /locked/);
    const other = await req('PATCH', `/variants/${agB}`, { body: { title: 'AG-B edited' }, cookie: sessionCookie });
    assert.equal(other.status, 200, 'untallied proposals edit as before');
});

test('AG3: voting → open with tallies: clear drops them and unlocks editing; no tallies → no choice needed', async () => {
    const status = (s, extra = {}) => req('POST', `/documents/${agDocId}/status`, { body: { status: s, ...extra }, cookie: sessionCookie });
    assert.equal((await status('voting')).status, 200);
    let r = await status('open', { tallies: 'clear' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(db.prepare('SELECT final_yes FROM variants WHERE id = ?').get(agA).final_yes, null);
    const edit = await req('PATCH', `/variants/${agA}`, { body: { title: 'AG-A edited' }, cookie: agProposerCookie });
    assert.equal(edit.status, 200);
    assert.equal((await status('voting')).status, 200);
    r = await status('open');
    assert.equal(r.status, 200, 'nothing tallied: the choice is not required');
});

test('AG4: unhide is refused once the document is resolved (T3.1)', async () => {
    const status = (s, extra = {}) => req('POST', `/documents/${agDocId}/status`, { body: { status: s, ...extra }, cookie: sessionCookie });
    const hide = await req('POST', `/variants/${agB}/hide`, { body: {}, cookie: sessionCookie });
    assert.equal(hide.status, 200, JSON.stringify(hide.data));
    assert.equal((await status('voting')).status, 200);
    assert.equal((await status('final_voting')).status, 200);
    const t = await req('PATCH', `/variants/${agA}/final-vote`, { body: { yes: 1, no: 5, abstain: 0 }, cookie: sessionCookie });
    assert.equal(t.status, 200);
    const r = await status('resolved');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const un = await req('POST', `/variants/${agB}/unhide`, { body: {}, cookie: sessionCookie });
    assert.equal(un.status, 422);
    assert.match(un.data.error, /resolved/);
    assert.equal(db.prepare('SELECT is_hidden FROM variants WHERE id = ?').get(agB).is_hidden, 1);
});

test('AG5: an archived document is closed — resolved text readable, proposals/discussion/votes supervisor-only, no new comments (UC-27)', async () => {
    const c = await req('POST', `/variants/${agA}/comments`, { body: { text: 'still open for discussion while resolved' }, cookie: agVoterCookie });
    assert.equal(c.status, 201, 'commenting on a resolved document stays allowed');
    let r = await req('POST', `/documents/${agDocId}/status`, { body: { status: 'archived' }, cookie: sessionCookie });
    assert.equal(r.status, 200);

    const text = await req('GET', `/documents/${agDocId}/resolved-text`, { cookie: agVoterCookie });
    assert.equal(text.status, 200);
    assert.ok(typeof text.data.text === 'string' && text.data.text.length > 0);
    const list = await req('GET', `/documents/${agDocId}/variants`, { cookie: agVoterCookie });
    assert.equal(list.status, 200);
    assert.deepEqual(list.data.variants, []);
    assert.equal(list.data.closed, true);
    for (const sub of ['', '/comments', '/votes', '/relations']) {
        const x = await req('GET', `/variants/${agA}${sub}`, { cookie: agVoterCookie });
        assert.equal(x.status, 403, `GET /variants/:id${sub} is closed`);
        assert.equal(x.data.error, 'This document is closed');
    }
    const post = await req('POST', `/variants/${agA}/comments`, { body: { text: 'too late' }, cookie: agVoterCookie });
    assert.equal(post.status, 422);
    const ownerPost = await req('POST', `/variants/${agA}/comments`, { body: { text: 'too late for the owner too' }, cookie: sessionCookie });
    assert.equal(ownerPost.status, 422);

    const owner = await req('GET', `/documents/${agDocId}/variants`, { cookie: sessionCookie });
    assert.ok(owner.data.variants.length >= 1, 'supervisor+ still sees the proposals');
    assert.equal((await req('GET', `/variants/${agA}/comments`, { cookie: sessionCookie })).status, 200);

    r = await req('POST', `/documents/${agDocId}/status`, { body: { status: 'resolved' }, cookie: sessionCookie });
    assert.equal(r.status, 200, 'the admin can reopen a closed document to resolved');
    const again = await req('GET', `/documents/${agDocId}/variants`, { cookie: agVoterCookie });
    assert.ok(again.data.variants.length >= 1 && !again.data.closed);
    const vote = db.prepare("SELECT COUNT(*) n FROM variants WHERE document_id = ? AND status = 'approved'").get(agDocId).n;
    assert.equal(vote, 0, 'reopening from archived does not re-run the resolve (A failed its tally)');
});

test('AG6: access-management actions are listed for supervisor+ only (T3.4)', async () => {
    const voter = db.prepare('SELECT id FROM users WHERE email = ?').get('ag-voter@test.com');
    const b = await req('PATCH', `/documents/${agDocId}/access/${voter.id}`, { body: { blocked: true }, cookie: sessionCookie });
    assert.equal(b.status, 200, JSON.stringify(b.data));
    await req('PATCH', `/documents/${agDocId}/access/${voter.id}`, { body: { blocked: false }, cookie: sessionCookie });
    const actions = rows => rows.filter(a => a.document_id === agDocId).map(a => a.action);
    const asOwner = actions((await req('GET', `/documents/${agDocId}/activity`, { cookie: sessionCookie })).data.activity);
    assert.ok(asOwner.includes('user_blocked') && asOwner.includes('user_unblocked'));
    const asProposer = actions((await req('GET', `/documents/${agDocId}/activity`, { cookie: agProposerCookie })).data.activity);
    assert.ok(asProposer.length > 0 && !asProposer.includes('user_blocked') && !asProposer.includes('user_unblocked'));
    const feed = actions((await req('GET', '/activity', { cookie: sessionCookie })).data.activity);
    assert.ok(!feed.includes('user_blocked'), 'the global feed is always redacted');
});

test('AG7: Permissions-Policy header is set', async () => {
    const r = await fetch('http://localhost:3099/');
    assert.match(r.headers.get('permissions-policy') || '', /microphone=\(\)/);
});

// Group AH — editing a draft's text (UC-29)
let ahDocId, ahEditorCookie, ahVoterCookie;

test('AH1: draft text is re-split on PUT /documents/:id/text and the change is logged', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AH draft', text: 'One two three four five six.\nSeven eight.' }, cookie: sessionCookie });
    assert.equal(d.status, 201);
    ahDocId = d.data.document.id;
    assert.equal(d.data.document.status, 'draft');
    assert.equal(d.data.document.total_lines, 2);

    const r = await req('PUT', `/documents/${ahDocId}/text`, { body: { text: 'One two three\nfour five six.\nSeven eight.' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.total_lines, 3);
    assert.equal(r.data.document.total_pages, 1);
    assert.equal(r.data.document.total_chars, 'One two three\nfour five six.\nSeven eight.'.length);
    const lines = await req('GET', `/documents/${ahDocId}/lines`, { cookie: sessionCookie });
    assert.deepEqual(lines.data.lines.map(l => [l.line_num, l.original_text, l.char_offset_start]), [[1, 'One two three', 0], [2, 'four five six.', 14], [3, 'Seven eight.', 29]]);
    const text = await req('GET', `/documents/${ahDocId}/text`, { cookie: sessionCookie });
    assert.equal(text.data.text, 'One two three\nfour five six.\nSeven eight.');
    const log = db.prepare("SELECT metadata FROM activity_log WHERE document_id = ? AND action = 'document_updated' ORDER BY id DESC LIMIT 1").get(ahDocId);
    assert.deepEqual(JSON.parse(log.metadata), { text: true, lines_before: 2, lines_after: 3 });
});

test('AH2: editing the text needs editor level', async () => {
    ahEditorCookie = await loginAs('ah-editor@test.com');
    ahVoterCookie = await loginAs('ah-voter@test.com');
    for (const [email, level] of [['ah-editor@test.com', 'editor'], ['ah-voter@test.com', 'supervisor']]) {
        const inv = await req('POST', `/documents/${ahDocId}/access`, { body: { email, access_level: level }, cookie: sessionCookie });
        assert.equal(inv.status, 201, `invite ${level}`);
    }
    const sup = await req('PUT', `/documents/${ahDocId}/text`, { body: { text: 'Nope.' }, cookie: ahVoterCookie });
    assert.equal(sup.status, 403, 'a supervisor cannot edit the text');
    const anon = await req('PUT', `/documents/${ahDocId}/text`, { body: { text: 'Nope.' } });
    assert.equal(anon.status, 401);
    const ed = await req('PUT', `/documents/${ahDocId}/text`, { body: { text: 'Editor line one.\nEditor line two.' }, cookie: ahEditorCookie });
    assert.equal(ed.status, 200, 'an editor can');
    assert.equal(ed.data.document.total_lines, 2);
});

test('AH3: empty or oversized text is a 400', async () => {
    const empty = await req('PUT', `/documents/${ahDocId}/text`, { body: { text: '   ' }, cookie: sessionCookie });
    assert.equal(empty.status, 400);
    const missing = await req('PUT', `/documents/${ahDocId}/text`, { body: {}, cookie: sessionCookie });
    assert.equal(missing.status, 400);
    const big = await req('PUT', `/documents/${ahDocId}/text`, { body: { text: 'x\n'.repeat(30 * 201) }, cookie: sessionCookie });
    assert.equal(big.status, 400);
    assert.match(big.data.error, /pages/);
});

test('AH4: not a draft → 422; a draft with proposals → 422 naming the count', async () => {
    let r = await req('POST', `/documents/${ahDocId}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    r = await req('PUT', `/documents/${ahDocId}/text`, { body: { text: 'Open now.' }, cookie: sessionCookie });
    assert.equal(r.status, 422);
    assert.match(r.data.error, /draft/);

    const v = await req('POST', `/documents/${ahDocId}/variants`, { body: { operation: 'replace', char_start: 0, char_end: 6, new_text: 'Owner', title: 'AH proposal', rationale: 'r' }, cookie: sessionCookie });
    assert.equal(v.status, 201);
    r = await req('POST', `/documents/${ahDocId}/status`, { body: { status: 'draft' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    r = await req('PUT', `/documents/${ahDocId}/text`, { body: { text: 'Draft again.' }, cookie: sessionCookie });
    assert.equal(r.status, 422);
    assert.equal(r.data.proposals, 1);
    const lines = await req('GET', `/documents/${ahDocId}/lines`, { cookie: sessionCookie });
    assert.equal(lines.data.lines[0].original_text, 'Editor line one.', 'nothing was written');
});

test('AH5: an auto-paged draft is re-split from paged markdown', async () => {
    const paged = '*Page 1*\n1  Alpha\n2  Beta\n\n*Page 2*\n3  Gamma\n';
    const d = await req('POST', '/documents', { body: { title: 'AH paged', text: paged, settings: { lines_per_page: 'auto' } }, cookie: sessionCookie });
    assert.equal(d.status, 201);
    assert.equal(d.data.document.total_pages, 2);
    const id = d.data.document.id;
    const r = await req('PUT', `/documents/${id}/text`, { body: { text: '*Page 1*\n1  Alpha\n\n*Page 2*\n2  Beta\n3  Gamma\nloose line\n\n*Page 3*\n4  Delta\n' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.total_pages, 3);
    assert.equal(r.data.document.total_lines, 4);
    assert.deepEqual(r.data.import, { skipped_unnumbered: 1, renumbered: 0 });
    const p2 = await req('GET', `/documents/${id}/lines?page=2`, { cookie: sessionCookie });
    assert.deepEqual(p2.data.lines.map(l => [l.line_num, l.original_text]), [[2, 'Beta'], [3, 'Gamma']]);
    const kept = await req('PUT', `/documents/${id}/text`, { body: { text: '*Page 1*\n1  Alpha\nloose line\n', keep_unnumbered: true }, cookie: sessionCookie });
    assert.equal(kept.status, 200);
    assert.equal(kept.data.document.total_lines, 2);
    const plain = await req('PUT', `/documents/${id}/text`, { body: { text: 'no markers at all' }, cookie: sessionCookie });
    assert.equal(plain.status, 400, 'an auto-paged document needs page markers');
});

test('AH6: skip_empty_pages — the document reports its first page with text; the setting must be boolean', async () => {
    const d = await req('POST', '/documents', { body: { title: 'AH cover pages', text: '*Page 1*\n\n*Page 2*\n\n*Page 3*\n1  First real line\n', settings: { lines_per_page: 'auto' } }, cookie: sessionCookie });
    assert.equal(d.status, 201);
    const id = d.data.document.id;
    let g = await req('GET', `/documents/${id}`, { cookie: sessionCookie });
    assert.equal(g.data.document.first_text_page, 3);
    assert.equal(g.data.document.settings.skip_empty_pages, undefined, 'unset means on');
    let r = await req('PATCH', `/documents/${id}`, { body: { settings: { skip_empty_pages: 'yes' } }, cookie: sessionCookie });
    assert.equal(r.status, 400);
    r = await req('PATCH', `/documents/${id}`, { body: { settings: { skip_empty_pages: false } }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    g = await req('GET', `/documents/${id}`, { cookie: sessionCookie });
    assert.equal(g.data.document.settings.skip_empty_pages, false);
    assert.equal(g.data.document.first_text_page, 3);
    const plain = await req('GET', `/documents/${ahDocId}`, { cookie: sessionCookie });
    assert.equal(plain.data.document.first_text_page, 1);
});

test('AH7: a document open to all members through default_access is listed and in the feed without an invitation', async () => {
    const member = await loginAs('ah-member@test.com');
    const d = await req('POST', '/documents', { body: { title: 'AH members doc', text: 'Members read this.' }, cookie: sessionCookie });
    const id = d.data.document.id;
    let r = await req('PATCH', `/documents/${id}`, { body: { settings: { default_access: 'proposer' } }, cookie: sessionCookie });
    assert.equal(r.status, 200);

    let list = await req('GET', '/documents', { cookie: member });
    assert.ok(!list.data.documents.some(x => x.id === id), 'a draft never lists through default_access');
    r = await req('POST', `/documents/${id}/status`, { body: { status: 'open' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    list = await req('GET', '/documents', { cookie: member });
    const row = list.data.documents.find(x => x.id === id);
    assert.ok(row, 'open + default_access lists the document');
    assert.equal(row.access_level, 'proposer');
    const feed = await req('GET', '/activity', { cookie: member });
    assert.ok(feed.data.activity.some(a => a.document_id === id), 'its events reach the member feed');

    r = await req('PATCH', `/documents/${id}`, { body: { settings: { default_access: null } }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    list = await req('GET', '/documents', { cookie: member });
    assert.ok(!list.data.documents.some(x => x.id === id), 'invite-only again → gone from the list');

    r = await req('PATCH', `/documents/${id}`, { body: { settings: { default_access: 'viewer' } }, cookie: sessionCookie });
    r = await req('POST', `/documents/${id}/access`, { body: { email: 'ah-member@test.com', access_level: 'commenter' }, cookie: sessionCookie });
    assert.equal(r.status, 201);
    const memberId = db.prepare("SELECT id FROM users WHERE email = 'ah-member@test.com'").get().id;
    r = await req('PATCH', `/documents/${id}/access/${memberId}`, { body: { blocked: true }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    list = await req('GET', '/documents', { cookie: member });
    assert.ok(!list.data.documents.some(x => x.id === id), 'a blocked member does not see it through default_access');
});

// Group AI — improvement suggestions (UC-32)
test('AI1: a signed-in user sends a suggestion; anonymous, empty and oversized ones are refused', async () => {
    const anon = await req('POST', '/suggestions', { body: { title: 'x', text: 'y' } });
    assert.equal(anon.status, 401);
    let r = await req('POST', '/suggestions', { body: { title: '', text: 'Something' }, cookie: sessionCookie });
    assert.equal(r.status, 400);
    r = await req('POST', '/suggestions', { body: { title: 'No text' }, cookie: sessionCookie });
    assert.equal(r.status, 400);
    r = await req('POST', '/suggestions', { body: { title: 'Too long', text: 'x'.repeat(5001) }, cookie: sessionCookie });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /suggestion is too long/);
    r = await req('POST', '/suggestions', { body: { title: 'Bigger buttons', text: 'On the phone the vote buttons are small.', page: '#/documents/1' }, cookie: sessionCookie });
    assert.equal(r.status, 201);
    assert.equal(r.data.suggestion.title, 'Bigger buttons');
    assert.equal(r.data.suggestion.page, '#/documents/1');
    const row = db.prepare('SELECT user_id, text FROM suggestions WHERE id = ?').get(r.data.suggestion.id);
    assert.equal(row.text, 'On the phone the vote buttons are small.');
});

test('AI2: only a superadmin lists suggestions, newest first with the sender', async () => {
    const forbidden = await req('GET', '/suggestions', { cookie: sessionCookie });
    assert.equal(forbidden.status, 403);
    const root = await loginAs('ai-root@test.com');
    db.prepare("UPDATE users SET role = 'superadmin' WHERE email = 'ai-root@test.com'").run();
    const second = await req('POST', '/suggestions', { body: { title: 'Second', text: 'Later one' }, cookie: root });
    assert.equal(second.status, 201);
    const list = await req('GET', '/suggestions', { cookie: root });
    assert.equal(list.status, 200);
    assert.equal(list.data.suggestions[0].title, 'Second');
    const first = list.data.suggestions.find(s => s.title === 'Bigger buttons');
    assert.ok(first && first.user_email === 'alice@test.com' && first.user_name, 'sender name and email are included');
});

test('AI3: at most 10 suggestions per hour per user', async () => {
    const user = await loginAs('ai-chatty@test.com');
    for (let i = 0; i < 10; i++) {
        const r = await req('POST', '/suggestions', { body: { title: `Idea ${i}`, text: 'Repeat' }, cookie: user });
        assert.equal(r.status, 201, `suggestion ${i + 1}`);
    }
    const r = await req('POST', '/suggestions', { body: { title: 'Idea 11', text: 'One too many' }, cookie: user });
    assert.equal(r.status, 429);
});

// ═══════════════════════════════════════════════════════════════════════════
// AJ. Lockdown — the MAINTENANCE file closes the site for everyone (scripts/lockdown.sh)
// ═══════════════════════════════════════════════════════════════════════════

test('AJ1: with the maintenance file present every API call is 503 with the maintenance error, pages are the notice with the escaped message, /healthz still answers', async () => {
    const fsMod = require('fs');
    fsMod.writeFileSync(process.env.MAINTENANCE_FILE, 'Tilbake kl. 18:00 <b>x</b>\n');
    try {
        const r = await req('GET', '/documents', { cookie: sessionCookie });
        assert.equal(r.status, 503);
        assert.equal(r.data.error, 'The site is down for maintenance');
        const me = await req('GET', '/auth/me', { cookie: sessionCookie });
        assert.equal(me.status, 503, 'superadmins are locked out too');
        const page = await fetch(BASE.replace(/\/api$/, '/') + '#/documents');
        assert.equal(page.status, 503);
        assert.equal(page.headers.get('retry-after'), '600');
        const html = await page.text();
        assert.match(html, /The site is down for maintenance/);
        assert.match(html, /Nettstedet er nede for vedlikehold/);
        assert.match(html, /Tilbake kl\. 18:00 &lt;b&gt;x&lt;\/b&gt;/);
        assert.ok(!html.includes('<b>x</b>'), 'message is escaped');
        const health = await fetch(BASE.replace(/\/api$/, '/healthz'));
        assert.equal(health.status, 200);
    } finally {
        fsMod.rmSync(process.env.MAINTENANCE_FILE, { force: true });
    }
    const back = await req('GET', '/auth/me', { cookie: sessionCookie });
    assert.equal(back.status, 200, 'removing the file reopens the site at once');
});

test('AJ2: an empty maintenance file shows the notice without a message block', async () => {
    const fsMod = require('fs');
    fsMod.writeFileSync(process.env.MAINTENANCE_FILE, '');
    try {
        const page = await fetch(BASE.replace(/\/api$/, '/'));
        assert.equal(page.status, 503);
        const html = await page.text();
        assert.ok(!html.includes('class="note"'));
        assert.ok(!html.includes('{{note}}'), 'placeholder replaced');
    } finally {
        fsMod.rmSync(process.env.MAINTENANCE_FILE, { force: true });
    }
});

// ── AK: voice studio (hidden page behind a token file; takes uploaded as WAV) ─────────────────────────────

const { encodeWav } = require('../src/lib/wav');
const STUDIO_TOKEN = 'ak-test-token-0123456789abcdef';
const SITE = BASE.replace(/\/api$/, '');
function tone(seconds, rate = 48000, channels = 1) {
    const n = Math.round(seconds * rate) * channels;
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) samples[i] = Math.sin(i / 20) * 0.5;
    return encodeWav(samples, rate, channels);
}
async function studio(method, p, body, type = 'audio/wav') {
    const r = await fetch(`${SITE}/studio/${p}`, { method, headers: body ? { 'Content-Type': type } : {}, body });
    return r;
}

async function unknownPath() {
    const r = await fetch(`${SITE}/no/such/page/`);
    return { status: r.status, body: await r.text(), policy: r.headers.get('permissions-policy') };
}
async function sameAsUnknown(p, label) {
    const want = await unknownPath();
    const r = await studio('GET', p);
    assert.equal(r.status, want.status, `${label}: same status as any unknown URL`);
    assert.equal(await r.text(), want.body, `${label}: same body as any unknown URL (the app shell)`);
    assert.equal(r.headers.get('permissions-policy'), want.policy, `${label}: microphone stays blocked`);
}

test('AK1: without the token file every studio URL behaves like any unknown URL, and so does a wrong token', async () => {
    fs.rmSync(process.env.STUDIO_FILE, { force: true });
    await sameAsUnknown('anything/', 'off');
    await sameAsUnknown(`${STUDIO_TOKEN}/beats.json`, 'off, right token');
    assert.equal((await studio('PUT', `${STUDIO_TOKEN}/takes/oslo/no/ch06-1.wav`, tone(1))).status, 404, 'off: uploads are refused');
    for (const content of ['', '   \n']) {
        fs.writeFileSync(process.env.STUDIO_FILE, content);
        await sameAsUnknown(`${STUDIO_TOKEN}/`, `token file ${JSON.stringify(content)} is off`);
        await sameAsUnknown('/', 'empty token segment');
    }
    fs.writeFileSync(process.env.STUDIO_FILE, STUDIO_TOKEN + '\r\n');
    assert.equal((await studio('GET', `${STUDIO_TOKEN}/beats.json`)).status, 200, 'CRLF in the token file is trimmed');
    fs.writeFileSync(process.env.STUDIO_FILE, STUDIO_TOKEN + '\n');
    await sameAsUnknown('wrong-token/', 'wrong token');
    await sameAsUnknown(`${STUDIO_TOKEN}x/`, 'longer token');
    await sameAsUnknown(`${STUDIO_TOKEN.slice(0, -1)}Z/`, 'same length, last character differs');
    await sameAsUnknown(`${STUDIO_TOKEN.slice(0, -1)}${encodeURIComponent('é')}/`, 'same character count with a non-ASCII character (no 500, no length oracle)');
    await sameAsUnknown('wrong-token/takes.json?scenario=oslo&lang=no', 'wrong token on the listing');
    await sameAsUnknown('wrong-token/takes/oslo/no/ch06-1.wav', 'wrong token on a take');
    assert.equal((await studio('PUT', 'wrong-token/takes/oslo/no/ch06-1.wav', tone(1))).status, 404);
    assert.equal((await studio('PUT', `${STUDIO_TOKEN.slice(0, -1)}Z/takes/oslo/no/ch06-1.wav`, tone(1))).status, 404);
});

test('AK2: with the right token the page, its assets and the beats are served with microphone allowed and no caching', async () => {
    const page = await studio('GET', `${STUDIO_TOKEN}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(page.headers.get('permissions-policy'), /microphone=\(self\)/);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.equal(page.headers.get('x-robots-tag'), 'noindex');
    const html = await page.text();
    assert.ok(html.includes('studio.js') && html.includes('studio.css'), 'page links its script and style');
    assert.ok(!/<script>[^<]/.test(html), 'no inline script (CSP)');
    const noSlash = await fetch(`${SITE}/studio/${STUDIO_TOKEN}`, { redirect: 'manual' });
    assert.equal(noSlash.status, 301, 'the token URL without a slash redirects to the directory form');
    for (const f of ['studio.js', 'studio.css', 'recorder-worklet.js']) assert.equal((await studio('GET', `${STUDIO_TOKEN}/${f}`)).status, 200, f);
    const beats = await (await studio('GET', `${STUDIO_TOKEN}/beats.json`)).json();
    assert.deepEqual(Object.keys(beats.scenarios).sort(), ['garden', 'oslo']);
    const ch6 = beats.scenarios.oslo.langs.no.find(c => c.number === 6);
    assert.ok(ch6 && ch6.beats.length >= 1 && ch6.beats[0].file === 'ch06-1.wav' && ch6.beats[0].text.length > 20 && ch6.beats[0].words > 3);
    assert.deepEqual(beats.howto, [6]);
    assert.equal((await studio('GET', `${STUDIO_TOKEN}/nope.txt`)).status, 404);
});

test('AK3: a valid take is stored, listed with its duration and replayed byte for byte; a new upload replaces it', async () => {
    const wav = tone(1.5);
    const put = await studio('PUT', `${STUDIO_TOKEN}/takes/oslo/no/ch06-1.wav`, wav);
    assert.equal(put.status, 200);
    const info = await put.json();
    assert.equal(info.file, 'ch06-1.wav');
    assert.equal(info.duration, 1.5);
    const list = await (await studio('GET', `${STUDIO_TOKEN}/takes.json?scenario=oslo&lang=no`)).json();
    assert.equal(list.takes['ch06-1.wav'].duration, 1.5);
    assert.equal(list.takes['ch06-1.wav'].size, wav.length);
    assert.equal(Object.keys(list.takes).length, 1);
    const get = await studio('GET', `${STUDIO_TOKEN}/takes/oslo/no/ch06-1.wav`);
    assert.equal(get.status, 200);
    assert.match(get.headers.get('content-type'), /audio\/wav/);
    assert.ok(Buffer.from(await get.arrayBuffer()).equals(wav), 'same bytes back');
    const again = await studio('PUT', `${STUDIO_TOKEN}/takes/oslo/no/ch06-1.wav`, tone(2, 44100));
    assert.equal((await again.json()).duration, 2);
    assert.deepEqual(fs.readdirSync(path.join(process.env.STUDIO_TAKES_DIR, 'oslo', 'no')), ['ch06-1.wav'], 'replaced, not duplicated, no temp file left');
    assert.equal((await studio('GET', `${STUDIO_TOKEN}/takes.json?scenario=garden&lang=no`)).status, 200);
    assert.deepEqual((await (await studio('GET', `${STUDIO_TOKEN}/takes.json?scenario=garden&lang=no`)).json()).takes, {});
    for (const q of ['scenario=mars&lang=no', 'scenario=oslo&lang=de', 'scenario=constructor&lang=no', 'scenario=oslo&lang=__proto__', 'scenario=oslo', '']) {
        assert.equal((await studio('GET', `${STUDIO_TOKEN}/takes.json?${q}`)).status, 404, `takes.json?${q}`);
    }
    assert.equal((await studio('GET', `${STUDIO_TOKEN}/takes/constructor/no/ch06-1.wav`)).status, 404);
    assert.equal((await studio('PUT', `${STUDIO_TOKEN}/takes/oslo/__proto__/ch06-1.wav`, tone(1))).status, 404);
});

test('AK4: uploads are rejected unless they are a known beat file of a known scenario and language, and 16-bit mono WAV at 44.1 or 48 kHz between 0.3 s and 5 min', async () => {
    const bad = async (p, body, status, text) => {
        const r = await studio('PUT', `${STUDIO_TOKEN}/takes/${p}`, body);
        assert.equal(r.status, status, `${p}: ${status}`);
        if (text) assert.equal((await r.json()).error, text);
    };
    await bad('oslo/no/ch99-1.wav', tone(1), 404, 'Not found');
    await bad('oslo/no/ch06-1.txt', tone(1), 404);
    await bad('oslo/de/ch06-1.wav', tone(1), 404);
    await bad('mars/no/ch06-1.wav', tone(1), 404);
    await bad('oslo/no/ch06-2.wav', tone(1, 48000, 2), 400, 'The take must be mono');
    await bad('oslo/no/ch06-2.wav', tone(1, 22050), 400, 'The take must be 44.1 or 48 kHz');
    await bad('oslo/no/ch06-2.wav', Buffer.from('not audio at all, just text that is long enough to pass the length check'), 400, 'Not a WAV file');
    await bad('oslo/no/ch06-2.wav', tone(0.1), 400, 'The take is too short');
    await bad('oslo/no/ch06-2.wav', tone(1).subarray(0, 100), 400, 'The take is too short');
    const empty = await fetch(`${SITE}/studio/${STUDIO_TOKEN}/takes/oslo/no/ch06-2.wav`, { method: 'PUT', headers: { 'Content-Type': 'audio/wav' } });
    assert.equal(empty.status, 400); assert.equal((await empty.json()).error, 'Not a WAV file');
    await bad('oslo/no/ch06-2.wav', tone(301), 400, 'The take is too long');
    const eightBit = tone(1); eightBit.writeUInt16LE(8, 34);
    await bad('oslo/no/ch06-2.wav', eightBit, 400, 'The take must be 16-bit PCM');
    assert.equal((await studio('GET', `${STUDIO_TOKEN}/takes/oslo/no/ch06-2.wav`)).status, 404, 'nothing was stored');
    assert.equal((await studio('GET', `${STUDIO_TOKEN}/takes/oslo/no/..%2Fch06-1.wav`)).status, 404);
});

test('AK4b: a take with other chunks before the samples is stored with a canonical 44-byte header, and a corrupt file in the folder is skipped by the listing', async () => {
    const { wavHeader } = require('../src/lib/wav');
    const plain = tone(1);
    const pcm = plain.subarray(44);
    const list = Buffer.alloc(8 + 2000); list.write('LIST', 0); list.writeUInt32LE(2000, 4);
    const withList = Buffer.concat([plain.subarray(0, 36), list, Buffer.from('data'), Buffer.from(new Uint32Array([pcm.length]).buffer), pcm]);
    withList.writeUInt32LE(withList.length - 8, 4);
    const r = await studio('PUT', `${STUDIO_TOKEN}/takes/oslo/no/ch06-4.wav`, withList);
    assert.equal(r.status, 200);
    const stored = fs.readFileSync(path.join(process.env.STUDIO_TAKES_DIR, 'oslo', 'no', 'ch06-4.wav'));
    assert.equal(stored.length, 44 + pcm.length, 'LIST chunk dropped, canonical header');
    assert.ok(stored.subarray(0, 44).equals(wavHeader(pcm.length, 48000)));
    assert.ok(stored.subarray(44).equals(pcm), 'samples intact');
    fs.writeFileSync(path.join(process.env.STUDIO_TAKES_DIR, 'oslo', 'no', 'ch06-5.wav'), 'garbage');
    const listed = (await (await studio('GET', `${STUDIO_TOKEN}/takes.json?scenario=oslo&lang=no`)).json()).takes;
    assert.equal(listed['ch06-4.wav'].duration, 1);
    assert.equal(listed['ch06-5.wav'], undefined, 'the corrupt file is skipped, not fatal');
    fs.rmSync(path.join(process.env.STUDIO_TAKES_DIR, 'oslo', 'no', 'ch06-5.wav'));
});

test('AK5: a take over the 40 MB cap is refused as 413', async () => {
    const huge = Buffer.alloc(40 * 1024 * 1024 + 100);
    const r = await studio('PUT', `${STUDIO_TOKEN}/takes/oslo/no/ch06-3.wav`, huge);
    assert.equal(r.status, 413);
});

test('AK6: the lockdown closes the studio too, and removing the token file closes it at once', async () => {
    fs.writeFileSync(process.env.MAINTENANCE_FILE, '');
    try {
        assert.equal((await studio('GET', `${STUDIO_TOKEN}/`)).status, 503);
    } finally { fs.rmSync(process.env.MAINTENANCE_FILE, { force: true }); }
    assert.equal((await studio('GET', `${STUDIO_TOKEN}/`)).status, 200);
    fs.rmSync(process.env.STUDIO_FILE, { force: true });
    await sameAsUnknown(`${STUDIO_TOKEN}/`, 'switched off');
    await sameAsUnknown(`${STUDIO_TOKEN}/takes/oslo/no/ch06-1.wav`, 'stored takes are unreachable while off');
});

// ── AL: user-story step gaps found on 2026-12-24 (server behaviour behind steps the stories promise) ──

async function alDoc(title, text, opts = {}) {
    const r = await req('POST', '/documents', { body: { title, text, ...(opts.settings ? { settings: opts.settings } : {}) }, cookie: sessionCookie });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const id = r.data.document.id;
    for (const s of opts.chain || ['open']) {
        const t = await req('POST', `/documents/${id}/status`, { body: { status: s }, cookie: sessionCookie });
        assert.equal(t.status, 200, `${title}: → ${s}: ${JSON.stringify(t.data)}`);
    }
    return id;
}
async function alVariant(documentId, fields) {
    const r = await req('POST', `/documents/${documentId}/variants`, { body: { operation: 'replace', rationale: 'AL', ...fields }, cookie: sessionCookie });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.variant.id;
}
const alStatus = id => db.prepare('SELECT status, vote_order, parent_variant_id FROM variants WHERE id = ?').get(id);
const AL_TEXT = 'Alpha beta gamma delta.\nSecond line of words.';

test('AL1: a first-time sign-in gets the email prefix as display name (US-1 step 4)', async () => {
    const cookie = await loginAs('al-newbie@test.com');
    const me = await req('GET', '/auth/me', { cookie });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.display_name, 'al-newbie');
    assert.ok(!me.data.user.organization, 'no organisation yet');
});

test('AL2: editing a proposal persists new_text and rationale, and is logged once (US-5)', async () => {
    const d = await alDoc('AL2 edit', AL_TEXT);
    const v = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'Omega', title: 'AL2 original' });
    const r = await req('PATCH', `/variants/${v}`, { body: { new_text: 'Sigma', rationale: 'Shorter word' }, cookie: sessionCookie });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const g = await req('GET', `/variants/${v}`, { cookie: sessionCookie });
    assert.equal(g.data.variant.new_text, 'Sigma');
    assert.equal(g.data.variant.rationale, 'Shorter word');
    assert.equal(g.data.variant.title, 'AL2 original', 'untouched field kept');
    const logged = db.prepare("SELECT COUNT(*) n FROM activity_log WHERE variant_id = ? AND action = 'variant_updated'").get(v).n;
    assert.equal(logged, 1);
});

test('AL3: at resolve a child of a passing parent is not applicable; a child of a failing parent can pass (US-9 step 5)', async () => {
    async function pair(title) {
        const d = await alDoc(title, AL_TEXT);
        const root = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'RRRR', title: `${title} root` });
        const child = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'CCCC', title: `${title} child` });
        const solo = await alVariant(d, { char_start: 24, char_end: 30, new_text: 'SSSS', title: `${title} solo` });
        assert.equal((await req('POST', `/documents/${d}/status`, { body: { status: 'voting' }, cookie: sessionCookie })).status, 200);
        assert.equal((await req('PATCH', `/variants/${root}/conflict-order`, { body: { vote_order: 1 }, cookie: sessionCookie })).status, 200);
        assert.equal((await req('PATCH', `/variants/${child}/conflict-order`, { body: { parent_variant_id: root }, cookie: sessionCookie })).status, 200);
        assert.equal((await req('POST', `/documents/${d}/status`, { body: { status: 'final_voting' }, cookie: sessionCookie })).status, 200);
        await req('PATCH', `/variants/${solo}/final-vote`, { body: { yes: 5, no: 1, abstain: 0 }, cookie: sessionCookie });
        return { d, root, child };
    }
    const a = await pair('AL3 parent passes');
    await req('PATCH', `/variants/${a.root}/final-vote`, { body: { yes: 9, no: 1, abstain: 0 }, cookie: sessionCookie });
    await req('PATCH', `/variants/${a.child}/final-vote`, { body: { yes: 8, no: 1, abstain: 0 }, cookie: sessionCookie });
    const ra = await req('POST', `/documents/${a.d}/status`, { body: { status: 'resolved' }, cookie: sessionCookie });
    assert.equal(ra.status, 200, JSON.stringify(ra.data));
    assert.equal(alStatus(a.root).status, 'approved');
    assert.equal(alStatus(a.child).status, 'not_applicable', 'the child is skipped when its parent passed, even with a passing tally');
    assert.ok(ra.data.document.resolved_text.startsWith('RRRR beta'), 'the parent text is applied, not the child');

    const b = await pair('AL3 parent fails');
    await req('PATCH', `/variants/${b.root}/final-vote`, { body: { yes: 1, no: 7, abstain: 0 }, cookie: sessionCookie });
    await req('PATCH', `/variants/${b.child}/final-vote`, { body: { yes: 6, no: 1, abstain: 0 }, cookie: sessionCookie });
    const rb = await req('POST', `/documents/${b.d}/status`, { body: { status: 'resolved' }, cookie: sessionCookie });
    assert.equal(rb.status, 200, JSON.stringify(rb.data));
    assert.equal(alStatus(b.root).status, 'rejected');
    assert.equal(alStatus(b.child).status, 'approved', 'the fallback wins when the parent failed');
    assert.ok(rb.data.document.resolved_text.startsWith('CCCC beta'));
});

test('AL4: unblocking a blocked member restores their access (US-18 step 3)', async () => {
    const d = await alDoc('AL4 unblock', AL_TEXT);
    const bob = db.prepare("SELECT id FROM users WHERE email = 'bob@test.com'").get();
    assert.equal((await req('POST', `/documents/${d}/access`, { body: { email: 'bob@test.com', access_level: 'voter' }, cookie: sessionCookie })).status, 201);
    assert.equal((await req('PATCH', `/documents/${d}/access/${bob.id}`, { body: { blocked: true }, cookie: sessionCookie })).status, 200);
    assert.equal((await req('GET', `/documents/${d}`, { cookie: viewerCookie })).status, 403);
    const un = await req('PATCH', `/documents/${d}/access/${bob.id}`, { body: { blocked: false }, cookie: sessionCookie });
    assert.equal(un.status, 200);
    assert.equal((await req('GET', `/documents/${d}`, { cookie: viewerCookie })).status, 200);
    const listing = await req('GET', `/documents/${d}/access`, { cookie: sessionCookie });
    const bobRow = listing.data.access.find(x => x.email === 'bob@test.com');
    assert.equal(bobRow.access_level, 'voter', 'the level survives the block');
    assert.equal(bobRow.blocked, 0);
    const row = db.prepare('SELECT blocked FROM user_document_access WHERE user_id = ? AND document_id = ?').get(bob.id, d);
    assert.equal(row.blocked, 0);
});

test('AL5: review-status withdrawn clears the vote order, releases the children and logs variant_withdrawn (US-8 step 4)', async () => {
    const d = await alDoc('AL5 withdrawn', AL_TEXT, { chain: ['open', 'voting'] });
    const root = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'RRRR', title: 'AL5 root' });
    const child = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'CCCC', title: 'AL5 child' });
    assert.equal((await req('PATCH', `/variants/${root}/conflict-order`, { body: { vote_order: 1 }, cookie: sessionCookie })).status, 200);
    assert.equal((await req('PATCH', `/variants/${child}/conflict-order`, { body: { parent_variant_id: root }, cookie: sessionCookie })).status, 200);
    const r = await req('PATCH', `/variants/${root}/review-status`, { body: { status: 'withdrawn' }, cookie: sessionCookie });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual(alStatus(root), { status: 'withdrawn', vote_order: null, parent_variant_id: null });
    assert.equal(alStatus(child).parent_variant_id, null, 'the child is released');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM activity_log WHERE variant_id = ? AND action = 'variant_withdrawn'").get(root).n, 1);
    const list = await req('GET', `/documents/${d}/variants`, { cookie: sessionCookie });
    assert.ok(!list.data.variants.some(v => v.id === root), 'withdrawn proposals leave the list');
});

test('AL6: a visitor sees the owner name in the document while proposer names stay masked (US-15 step 1)', async () => {
    const d = await alDoc('AL6 visitor', AL_TEXT, { settings: { allow_anonymous_view: true } });
    await alVariant(d, { char_start: 0, char_end: 5, new_text: 'Omega', title: 'AL6 proposal' });
    const doc = await req('GET', `/documents/${d}`);
    assert.equal(doc.status, 200);
    assert.ok(doc.data.document.owner_name && doc.data.document.owner_name.length > 1, 'owner name is written out');
    assert.equal(doc.data.document.owner_organization, undefined, 'organisation trimmed for visitors');
    const list = await req('GET', `/documents/${d}/variants`);
    assert.match(list.data.variants[0].proposer_name, /^\S\*{5}$/);
});

test('AL7: pinned decisions — a visitor gets no resolved text (401), any reader may take the paged markdown (US-10/US-12)', async () => {
    const d = await alDoc('AL7 pins', AL_TEXT, { settings: { allow_anonymous_view: true } });
    const v = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'Omega', title: 'AL7 proposal' });
    for (const s of ['voting', 'final_voting']) assert.equal((await req('POST', `/documents/${d}/status`, { body: { status: s }, cookie: sessionCookie })).status, 200);
    await req('PATCH', `/variants/${v}/final-vote`, { body: { yes: 5, no: 1, abstain: 0 }, cookie: sessionCookie });
    assert.equal((await req('POST', `/documents/${d}/status`, { body: { status: 'resolved' }, cookie: sessionCookie })).status, 200);
    assert.equal((await req('GET', `/documents/${d}/resolved-text`)).status, 401, 'visitors read the text and proposals, not the result (Q34a)');
    const voter = await loginAs('al-voter@test.com');
    assert.equal((await req('POST', `/documents/${d}/access`, { body: { email: 'al-voter@test.com', access_level: 'voter' }, cookie: sessionCookie })).status, 201);
    const paged = await req('GET', `/documents/${d}/text?format=paged`, { cookie: voter });
    assert.equal(paged.status, 200, 'the Export menu shows this to admins only; the server allows every reader (Q34b)');
    assert.match(paged.data.text, /Alpha beta gamma delta\./);
    assert.equal((await req('GET', `/documents/${d}/text?format=paged`)).status, 200, 'a visitor too, on an allow_anonymous_view document');
});

test('AL8: with a fixed page size the server stores the text verbatim — numbered-line detection and stripping are the client\'s job (US-19 step 2, document.spec.js)', async () => {
    const r = await req('POST', '/documents', { body: { title: 'AL8 numbered', text: '  1  Alpha line\n  2  Beta line\n  3  Gamma line', settings: { lines_per_page: 5 } }, cookie: sessionCookie });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.document.total_lines, 3);
    assert.equal(r.data.document.total_pages, 1);
    const text = await req('GET', `/documents/${r.data.document.id}/text`, { cookie: sessionCookie });
    assert.equal(text.status, 200);
    assert.equal(text.data.text, '  1  Alpha line\n  2  Beta line\n  3  Gamma line');
});

test('AL9: pinned decision — the server does not gate final_voting on resolved conflicts; the green Ready button is a client rule (US-8 step 8, Q34c)', async () => {
    const d = await alDoc('AL9 gate', AL_TEXT, { chain: ['open', 'voting'] });
    await alVariant(d, { char_start: 0, char_end: 5, new_text: 'RRRR', title: 'AL9 a' });
    await alVariant(d, { char_start: 2, char_end: 9, new_text: 'CCCC', title: 'AL9 b' });
    const r = await req('POST', `/documents/${d}/status`, { body: { status: 'final_voting' }, cookie: sessionCookie });
    assert.equal(r.status, 200);
    assert.equal(r.data.document.status, 'final_voting');
});

test('AL10: the document list carries the status; the proposal list is in document order (US-2 steps 1 and 5)', async () => {
    const d = await alDoc('AL10 order', AL_TEXT);
    const later = await alVariant(d, { char_start: 24, char_end: 30, new_text: 'SSSS', title: 'AL10 second line first' });
    const earlier = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'RRRR', title: 'AL10 first line second' });
    const list = await req('GET', '/documents', { cookie: sessionCookie });
    const entry = list.data.documents.find(x => x.id === d);
    assert.equal(entry.status, 'open');
    assert.ok(entry.owner_name, 'owner shown on the card');
    const vs = await req('GET', `/documents/${d}/variants`, { cookie: sessionCookie });
    assert.deepEqual(vs.data.variants.map(v => v.id), [earlier, later]);
});

// ============================================================================
// Group AM — Security audit 2026-12-24 (sessions, misuse posture, bad types)
// ============================================================================

const AM_TEXT = 'Alpha beta gamma delta.\nSecond line of words.';
async function amRaw(method, urlPath, { body, type, cookie } = {}) {
    const headers = {};
    if (type) headers['Content-Type'] = type;
    if (cookie) headers['Cookie'] = cookie;
    const r = await fetch(BASE + urlPath, { method, headers, body });
    return { status: r.status, text: await r.text(), setCookie: r.headers.get('set-cookie') || '' };
}

test('AM1: the session cookie is HttpOnly, SameSite=Lax and expires with the session; logout clears it and the old value is dead', async () => {
    await req('POST', '/auth/request-otp', { body: { email: 'am-cookie@test.com' } });
    const login = await amRaw('POST', '/auth/verify-otp', { body: JSON.stringify({ email: 'am-cookie@test.com', code: latestOtp('am-cookie@test.com').code }), type: 'application/json' });
    assert.equal(login.status, 200);
    assert.match(login.setCookie, /^session_id=[0-9a-f]{64}\.[0-9a-f]{64};/, 'random id plus HMAC signature');
    assert.match(login.setCookie, /; HttpOnly/);
    assert.match(login.setCookie, /; SameSite=Lax/);
    assert.match(login.setCookie, /; Max-Age=3600;/, 'SESSION_LIFETIME_HOURS=1 in the test environment');
    assert.match(login.setCookie, /; Path=\//);
    const cookie = login.setCookie.split(';')[0];
    assert.equal((await req('GET', '/auth/me', { cookie })).status, 200);
    const out = await amRaw('POST', '/auth/logout', { cookie });
    assert.equal(out.status, 200);
    assert.match(out.setCookie, /^session_id=;.*Expires=Thu, 01 Jan 1970/);
    assert.equal((await req('GET', '/auth/me', { cookie })).status, 401, 'the session row is gone, not just the cookie');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE session_id = ?").get(cookie.slice('session_id='.length).split('.')[0]).n, 0);
});

test('AM2: a deactivated account loses its live sessions at once and cannot sign in again', async () => {
    const cookie = await loginAs('am-off@test.com');
    assert.equal((await req('GET', '/auth/me', { cookie })).status, 200);
    db.prepare("UPDATE users SET is_active = 0 WHERE email = 'am-off@test.com'").run();
    assert.equal((await req('GET', '/auth/me', { cookie })).status, 401, 'is_active is checked on every request');
    await req('POST', '/auth/request-otp', { body: { email: 'am-off@test.com' } });
    const again = await req('POST', '/auth/verify-otp', { body: { email: 'am-off@test.com', code: latestOtp('am-off@test.com').code } });
    assert.equal(again.status, 403);
    assert.equal(again.data.error, 'Account disabled');
    db.prepare("UPDATE users SET is_active = 1 WHERE email = 'am-off@test.com'").run();
});

test('AM3: only JSON bodies are read — a cross-site form or text/plain post carrying valid fields writes nothing', async () => {
    const before = db.prepare('SELECT COUNT(*) AS n FROM documents').get().n;
    const asText = await amRaw('POST', '/documents', { body: JSON.stringify({ title: 'AM3', text: AM_TEXT }), type: 'text/plain', cookie: sessionCookie });
    assert.equal(asText.status, 400);
    const asForm = await amRaw('POST', '/documents', { body: 'title=AM3&text=hello', type: 'application/x-www-form-urlencoded', cookie: sessionCookie });
    assert.equal(asForm.status, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM documents').get().n, before);
    const d = await alDoc('AM3 doc', AM_TEXT);
    const v = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'AAAA', title: 'AM3 v' });
    const vote = await amRaw('POST', `/variants/${v}/vote`, { body: 'vote_value=1', type: 'application/x-www-form-urlencoded', cookie: sessionCookie });
    assert.equal(vote.status, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM votes WHERE variant_id = ?').get(v).n, 0);
});

test('AM4: dotfiles and files outside public/ are never served — the shell answers, and /api unknowns are JSON 404s', async () => {
    const site = BASE.replace(/\/api$/, '');
    const shell = await (await fetch(`${site}/no/such/page`)).text();
    assert.match(shell, /<title>/);
    for (const p of ['/.env', '/.git/config', '/package.json', '/schema.sql', '/data/votetext.db', '/src/server.js']) {
        const r = await fetch(`${site}${p}`);
        assert.equal(r.status, 200, p);
        assert.equal(await r.text(), shell, `${p} answers with the app shell, not the file`);
    }
    const api = await req('GET', '/nope', { cookie: sessionCookie });
    assert.equal(api.status, 404);
    assert.deepEqual(api.data, { error: 'Not found' });
});

test('AM5: studio listing with array or object query values is a 404, not a 500', async () => {
    const site = BASE.replace(/\/api$/, '');
    fs.writeFileSync(process.env.STUDIO_FILE, STUDIO_TOKEN + '\n');
    try {
        for (const [q, want] of [['scenario[]=oslo&lang=no', 200], ['scenario=oslo&lang[]=no', 200], ['scenario[a]=oslo&lang=no', 404], ['scenario=oslo', 404], ['scenario=../oslo&lang=no', 404]]) {
            const r = await fetch(`${site}/studio/${STUDIO_TOKEN}/takes.json?${q}`);
            assert.equal(r.status, want, q);
        }
        assert.equal((await fetch(`${site}/studio/${STUDIO_TOKEN}/takes.json?scenario=oslo&lang=no`)).status, 200);
    } finally {
        fs.rmSync(process.env.STUDIO_FILE, { force: true });
    }
});

test('AM6: allow_anonymous_view must be a boolean — a truthy string no longer opens a document to visitors', async () => {
    const r = await req('POST', '/documents', { body: { title: 'AM6', text: AM_TEXT, settings: { allow_anonymous_view: 'yes' } }, cookie: sessionCookie });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'allow_anonymous_view must be true or false');
    const d = await alDoc('AM6 ok', AM_TEXT, { settings: { allow_anonymous_view: true } });
    const p = await req('PATCH', `/documents/${d}`, { body: { settings: { allow_anonymous_view: 1 } }, cookie: sessionCookie });
    assert.equal(p.status, 400);
    assert.equal((await req('GET', `/documents/${d}`)).status, 200, 'still open to visitors with the boolean');
    db.prepare("UPDATE documents SET settings = json_set(settings, '$.allow_anonymous_view', 'yes') WHERE id = ?").run(d);
    const heal = await req('PATCH', `/documents/${d}`, { body: { title: 'AM6 healed' }, cookie: sessionCookie });
    assert.equal(heal.status, 200, 'a legacy string value does not block edits');
    assert.equal(JSON.parse(heal.data.document.settings).allow_anonymous_view, true, 'the stored value is now a boolean');
});

let amDocId, amBobVarId;
test('AM7: a proposer demoted to viewer can no longer edit, share or withdraw their own proposals', async () => {
    amDocId = await alDoc('AM7 demote', AM_TEXT);
    const bobMe = await req('GET', '/auth/me', { cookie: viewerCookie });
    const invite = await req('POST', `/documents/${amDocId}/access`, { body: { email: bobMe.data.user.email, access_level: 'proposer' }, cookie: sessionCookie });
    assert.equal(invite.status, 201);
    const v = await req('POST', `/documents/${amDocId}/variants`, { body: { operation: 'replace', char_start: 0, char_end: 5, new_text: 'BBBB', title: 'AM7 bob', rationale: 'AM7' }, cookie: viewerCookie });
    assert.equal(v.status, 201, JSON.stringify(v.data));
    amBobVarId = v.data.variant.id;
    assert.equal((await req('PATCH', `/variants/${amBobVarId}`, { body: { title: 'AM7 bob edit' }, cookie: viewerCookie })).status, 200);
    assert.equal((await req('PATCH', `/documents/${amDocId}/access/${bobMe.data.user.id}`, { body: { access_level: 'viewer' }, cookie: sessionCookie })).status, 200);
    for (const [method, p, body] of [['PATCH', `/variants/${amBobVarId}`, { title: 'AM7 after demotion' }], ['PATCH', `/variants/${amBobVarId}/share`, { allow_anonymous_share: 1 }], ['DELETE', `/variants/${amBobVarId}`, undefined]]) {
        const r = await req(method, p, { body, cookie: viewerCookie });
        assert.equal(r.status, 403, `${method} ${p}`);
        assert.equal(r.data.error, 'Access denied');
    }
    const row = db.prepare('SELECT title, status, allow_anonymous_share FROM variants WHERE id = ?').get(amBobVarId);
    assert.deepEqual(row, { title: 'AM7 bob edit', status: 'pending', allow_anonymous_share: 0 });
    assert.equal((await req('PATCH', `/documents/${amDocId}/access/${bobMe.data.user.id}`, { body: { access_level: 'proposer' }, cookie: sessionCookie })).status, 200);
    assert.equal((await req('PATCH', `/variants/${amBobVarId}`, { body: { title: 'AM7 back' }, cookie: viewerCookie })).status, 200);
});

test('AM8: a signed-in outsider learns nothing from the supervisor and proposer routes — 403 before any status or ownership answer', async () => {
    const outsider = await loginAs('am-outsider@test.com');
    const d = await alDoc('AM8 private', AM_TEXT);
    const v = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'CCCC', title: 'AM8 v' });
    const probes = [
        ['PATCH', `/variants/${v}/review-status`, { status: 'rejected' }, 'Supervisor access required'],
        ['PATCH', `/variants/${v}/conflict-order`, { vote_order: 1 }, 'Supervisor access required'],
        ['PATCH', `/variants/${v}/final-vote`, { yes: 1, no: 0 }, 'Supervisor access required'],
        ['PATCH', `/variants/${v}`, { title: 'x' }, 'Access denied'],
        ['PATCH', `/variants/${v}/share`, { allow_anonymous_share: 1 }, 'Access denied'],
        ['DELETE', `/variants/${v}`, undefined, 'Access denied'],
    ];
    for (const [method, p, body, msg] of probes) {
        const r = await req(method, p, { body, cookie: outsider });
        assert.equal(r.status, 403, `${method} ${p}: ${JSON.stringify(r.data)}`);
        assert.equal(r.data.error, msg, `${method} ${p} gives the access answer, not the document status or variant owner`);
    }
    const w = await req('DELETE', `/variants/${v}`, { cookie: sessionCookie });
    assert.equal(w.status, 200);
    const again = await req('DELETE', `/variants/${v}`, { cookie: outsider });
    assert.equal(again.status, 403, 'a withdrawn variant answers the same to an outsider');
});

test('AM9: malformed numbers and objects in queries and bodies are 4xx, never 500', async () => {
    const d = await alDoc('AM9 types', AM_TEXT);
    const v = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'DDDD', title: 'AM9 v' });
    for (const p of [`/documents/${d}/activity?page=abc`, `/documents/${d}/activity?page=-3`, `/documents/${d}/activity?page=99999999999999999999`, '/activity?page=99999999999999999999', `/documents/${d}/lines?page=abc`, `/documents/${d}/lines?page[]=2`, '/activity?page=abc', '/activity?page=1e400']) {
        const r = await req('GET', p, { cookie: sessionCookie });
        assert.equal(r.status, 200, p);
    }
    assert.equal((await req('GET', `/documents/${d}/lines?page=abc`, { cookie: sessionCookie })).data.page, 1);
    assert.equal((await req('GET', `/documents/${d}/lines?line=abc`, { cookie: sessionCookie })).status, 404);
    for (const parent of [{}, [], 'x', 1.5, true]) {
        const r = await req('POST', `/variants/${v}/comments`, { body: { text: 'AM9', parent_comment_id: parent }, cookie: sessionCookie });
        assert.equal(r.status, 422, JSON.stringify(parent));
        assert.equal(r.data.error, 'Invalid parent comment');
    }
    for (const target of [{}, [], 'x', null]) {
        const r = await req('POST', `/documents/${d}/copy-data`, { body: { target_doc_id: target, copy_variants: true }, cookie: sessionCookie });
        assert.equal(r.status, 404, JSON.stringify(target));
    }
    const fork = await req('POST', `/variants/${v}/fork`, { body: { new_text: null, title: 'AM9 fork' }, cookie: sessionCookie });
    assert.equal(fork.status, 201, JSON.stringify(fork.data));
    assert.equal(fork.data.variant.new_text, 'DDDD', 'null means "keep the original text"');
});

test('AM10: the share flag is only set by true or 1 — the string "false" does not open a proposal', async () => {
    const d = await alDoc('AM10 share', AM_TEXT);
    const v = await alVariant(d, { char_start: 0, char_end: 5, new_text: 'EEEE', title: 'AM10 v' });
    for (const [value, want] of [['false', 0], ['yes', 0], [1, 1], [0, 0], [true, 1], ['1', 0]]) {
        const r = await req('PATCH', `/variants/${v}/share`, { body: { allow_anonymous_share: value }, cookie: sessionCookie });
        assert.equal(r.status, 200);
        assert.equal(r.data.variant.allow_anonymous_share, want, JSON.stringify(value));
    }
    const comment = await req('POST', `/variants/${v}/comments`, { body: { text: 'AM10 logged in one transaction' }, cookie: sessionCookie });
    assert.equal(comment.status, 201);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM activity_log WHERE variant_id = ? AND action = 'comment_added'").get(v).n, 1);
});
