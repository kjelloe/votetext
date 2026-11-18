'use strict';

// XSS guard rail — user-supplied content (document title, variant title,
// rationale, proposed text, comments) must render as inert text via esc(),
// never as live markup. Protects the innerHTML-template pattern through the
// visual design pass.

const { test, expect } = require('@playwright/test');
const path = require('path');
const Database = require('better-sqlite3');
const { apireq, aliceCookie, createDoc, createVariant, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

const IMG_PAYLOAD = '<img src=x onerror="window.__xss=1">';
const SCRIPT_PAYLOAD = '<script>window.__xss = 2;</script>';

let docId, varId, hostileCookie;

// A user whose display name and organisation carry the payload: those two fields
// reach the activity feed, the access list, user search and the print popups
async function hostileUser() {
    const email = 'mallory@e2e.test';
    await apireq('POST', '/auth/request-otp', { body: { email } });
    const db = new Database(path.resolve('data/e2e_votetext.db'));
    const otp = db.prepare('SELECT code FROM otp_codes WHERE email = ? ORDER BY id DESC LIMIT 1').get(email);
    db.close();
    const res = await fetch('http://localhost:3001/api/auth/verify-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, code: otp.code }) });
    const m = (res.headers.get('set-cookie') || '').match(/session_id=([^;]+)/);
    if (!m) throw new Error('hostile user login failed');
    const cookie = `session_id=${m[1]}`;
    await apireq('PATCH', '/auth/profile', { body: { display_name: `Mallory ${IMG_PAYLOAD}`, organization: `Org ${SCRIPT_PAYLOAD}` }, cookie });
    return cookie;
}

test.beforeAll(async () => {
    docId = await createDoc(`XSS doc ${IMG_PAYLOAD}`, 'Injection target line one.\nSecond line filler text.');
    varId = await createVariant(docId, {
        char_start: 0,
        char_end: 9,
        new_text: `replacement ${SCRIPT_PAYLOAD}`,
        title: `XSS variant ${IMG_PAYLOAD}`,
        rationale: `because ${SCRIPT_PAYLOAD}`,
    });
    await apireq('POST', `/variants/${varId}/comments`, {
        body: { text: `comment ${IMG_PAYLOAD} ${SCRIPT_PAYLOAD}` },
        cookie: aliceCookie(),
    });
    hostileCookie = await hostileUser();
    await apireq('POST', `/documents/${docId}/access`, { body: { email: 'mallory@e2e.test', access_level: 'commenter' }, cookie: aliceCookie() });
    await apireq('POST', `/variants/${varId}/comments`, { body: { text: 'hostile profile comment' }, cookie: hostileCookie });
});

test('document view renders a hostile title as text, not markup', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('.doc-text-header h2')).toContainText(`XSS doc ${IMG_PAYLOAD}`);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(await page.locator('.doc-text-header img').count()).toBe(0);
});

test('variant page renders hostile title, rationale, diff and comment as text', async ({ page }) => {
    await page.goto(`/#/variants/${varId}`);
    await expect(page.getByText(`XSS variant ${IMG_PAYLOAD}`)).toBeVisible();
    await expect(page.getByText(`because ${SCRIPT_PAYLOAD}`)).toBeVisible();
    await expect(page.locator('.comment', { hasText: 'comment <img' })).toBeVisible();
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(await page.locator('.variant-layout img, .variant-layout script').count()).toBe(0);
});

test('document list renders the hostile title inertly', async ({ page }) => {
    await page.goto('/#/documents');
    await expect(page.locator('.doc-card', { hasText: 'XSS doc <img' }).first()).toBeVisible();
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('a hostile display name and organisation render inertly in the comment thread, the activity feed and user search', async ({ page }) => {
    await page.goto(`/#/variants/${varId}`);
    await expect(page.locator('.comment', { hasText: 'hostile profile comment' })).toContainText('Mallory <img');
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();

    await page.goto('/#/activity');
    await expect(page.locator('.activity-item', { hasText: 'Mallory <img' }).first()).toBeVisible();
    expect(await page.locator('.activity-list img, .activity-list script').count()).toBe(0);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();

    // User search excludes members of the document it is scoped to, so search from a document Mallory is not on
    const other = await createDoc('XSS search target', 'Search target line.');
    await page.goto(`/#/documents/${other}`);
    await page.locator('#access-btn').click();
    await page.locator('#invite-search').fill('mallory');
    await page.locator('#invite-search-btn').click();
    const hit = page.locator('.user-search-result', { hasText: 'Mallory <img' });
    await expect(hit).toBeVisible();
    await expect(hit).toContainText('Org <script>');
    expect(await page.locator('#modal-content img, #modal-content script').count()).toBe(0);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('the resolved-text print popup escapes the hostile document title', async ({ page, context }) => {
    const rid = await createDoc(`XSS resolved ${IMG_PAYLOAD}`, 'Print target line.\nSecond line.');
    const rv = await createVariant(rid, { char_start: 0, char_end: 5, new_text: 'Paper', title: 'print variant' });
    await apireq('POST', `/documents/${rid}/status`, { body: { status: 'voting' }, cookie: aliceCookie() });
    await apireq('POST', `/documents/${rid}/status`, { body: { status: 'final_voting' }, cookie: aliceCookie() });
    await apireq('PATCH', `/variants/${rv}/final-vote`, { body: { yes: 3, no: 0, abstain: 0 }, cookie: aliceCookie() });
    await apireq('POST', `/documents/${rid}/status`, { body: { status: 'resolved' }, cookie: aliceCookie() });

    await page.goto(`/#/documents/${rid}/resolved-text`);
    await expect(page.locator('.page-title')).toContainText('Resolved text');
    const [popup] = await Promise.all([
        context.waitForEvent('page'),
        page.getByRole('button', { name: 'Print HTML' }).click(),
    ]);
    await popup.waitForLoadState('domcontentloaded');
    await expect(popup.locator('h1')).toContainText(`XSS resolved ${IMG_PAYLOAD}`);
    expect(await popup.locator('img, script').count()).toBe(0);
    expect(await popup.evaluate(() => window.__xss)).toBeUndefined();
    await popup.close();
});
