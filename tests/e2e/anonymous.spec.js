'use strict';

// Visitors on a document that allows anonymous viewing: no Export menu, and a "Propose a change"
// button that explains the login and brings them back to the document afterwards.

const { test, expect } = require('@playwright/test');
const path = require('path');
const Database = require('better-sqlite3');
const { apireq, aliceCookie, createDoc, createVariant } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

const TEXT = 'Open to everyone line one.\nOpen to everyone line two.\nOpen to everyone line three.';
let docId, variantId;

test.beforeAll(async () => {
    docId = await createDoc('Anonymous doc', TEXT);
    await apireq('PATCH', `/documents/${docId}`, { body: { settings: { allow_anonymous_view: true } }, cookie: aliceCookie() });
    variantId = await createVariant(docId, { title: 'Visitor sees initials', char_start: 0, char_end: 4, original_text: 'Open', new_text: 'Free' });
    await apireq('POST', `/variants/${variantId}/comments`, { body: { text: 'A comment by Alice' }, cookie: aliceCookie() });
});

test('a visitor sees no Export menu and a Propose a change button that leads to the login card and back', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('#doc-lines-container .line-text').first()).toBeVisible();
    await expect(page.locator('#doc-export-btn')).toHaveCount(0);
    await expect(page.locator('#propose-btn')).toHaveCount(0);
    const loginBtn = page.locator('#propose-login-btn');
    await expect(loginBtn).toHaveText('Propose a change');
    await loginBtn.click();
    await expect(page).toHaveURL(/#\/login$/);
    await expect(page.locator('.login-card .subtitle')).toHaveText(/log in or create a profile/);

    const email = 'visitor@e2e.test';
    await page.locator('#email-input').fill(email);
    await page.locator('#send-btn').click();
    await expect(page.locator('#otp-input')).toBeVisible();
    const db = new Database(path.resolve('data/e2e_votetext.db'));
    const otp = db.prepare('SELECT code FROM otp_codes WHERE email = ? ORDER BY id DESC LIMIT 1').get(email);
    db.close();
    await page.locator('#otp-input').fill(otp.code);
    await expect(page).toHaveURL(new RegExp(`#/documents/${docId}$`));
    await expect(page.locator('#doc-export-btn')).toBeVisible();
    await expect(page.locator('#propose-login-btn')).toHaveCount(0);
});

test('a visitor with Norwegian stored sees the button and the login hint in Norwegian', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('vt_lang', 'no'));
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('#propose-login-btn')).toHaveText('Foreslå en endring');
    await page.locator('#propose-login-btn').click();
    await expect(page.locator('.login-card .subtitle')).toHaveText(/logge inn eller opprette en profil/);
});

test('the hint is gone once the visitor leaves the login card; the header Log in shows the plain subtitle', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await page.locator('#propose-login-btn').click();
    await expect(page).toHaveURL(/#\/login$/);
    await page.goBack();
    await expect(page.locator('#propose-login-btn')).toBeVisible();
    await page.locator('#login-btn').click();
    await expect(page.locator('.login-card .subtitle')).toHaveText('Enter your email to get a login code');
});

test('no Propose a change while the document is voting', async ({ page }) => {
    const votingId = await createDoc('Anonymous voting doc', TEXT, ['open', 'voting']);
    await apireq('PATCH', `/documents/${votingId}`, { body: { settings: { allow_anonymous_view: true } }, cookie: aliceCookie() });
    await page.goto(`/#/documents/${votingId}`);
    await expect(page.locator('#doc-lines-container .line-text').first()).toBeVisible();
    await expect(page.locator('#propose-login-btn')).toHaveCount(0);
    await expect(page.locator('#propose-btn')).toHaveCount(0);
});

test('a visitor sees proposer and commenter names as an initial and asterisks, with a login hint; a signed-in reader sees the names', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    const card = page.locator('.variant-card').first();
    await expect(card.locator('.author-tip')).toHaveText(/by A\*\*\*\*\*/);
    await expect(card.locator('.author-tip')).toHaveAttribute('title', 'Log in to see who proposed this');
    await card.click();
    await expect(page.locator('#app-main')).toContainText('proposed by A*****');
    await expect(page.locator('.comment-author').first()).toHaveText('A*****');
    await expect(page.locator('.comment-author').first()).toHaveAttribute('title', 'Log in to see who wrote this');
    await expect(page.locator('#app-main')).not.toContainText('Alice E2E');

    await page.locator('#login-btn').click();
    const email = 'reader@e2e.test';
    await page.locator('#email-input').fill(email);
    await page.locator('#send-btn').click();
    await expect(page.locator('#otp-input')).toBeVisible();
    const db = new Database(path.resolve('data/e2e_votetext.db'));
    const otp = db.prepare('SELECT code FROM otp_codes WHERE email = ? ORDER BY id DESC LIMIT 1').get(email);
    db.close();
    await page.locator('#otp-input').fill(otp.code);
    await expect(page).toHaveURL(/#\/documents$/);
    await page.goto(`/#/variants/${variantId}`);
    await expect(page.locator('#app-main')).toContainText('proposed by Alice E2E');
    await expect(page.locator('.comment-author').first()).toHaveText('Alice E2E');
});

test('a visitor sees the owner\'s name in Document info and "Log in to vote" on the vote card', async ({ page }) => {
    const docId = await createDoc('Visitor vote card', 'Visitors read this line.');
    await apireq('PATCH', `/documents/${docId}`, { body: { settings: { allow_anonymous_view: true } }, cookie: aliceCookie() });
    const varId = await createVariant(docId, { char_start: 0, char_end: 8, new_text: 'Members', title: 'Visitor vote proposal' });
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('#doc-lines-container')).toContainText('Visitors read this line.');
    await expect(page.locator('#app-main')).toContainText('Alice E2E');
    await page.goto(`/#/variants/${varId}`);
    await expect(page.getByText('Log in to vote')).toBeVisible();
});
