'use strict';

// Visitors on a document that allows anonymous viewing: no Export menu, and a "Propose a change"
// button that explains the login and brings them back to the document afterwards.

const { test, expect } = require('@playwright/test');
const path = require('path');
const Database = require('better-sqlite3');
const { apireq, aliceCookie, createDoc } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

const TEXT = 'Open to everyone line one.\nOpen to everyone line two.\nOpen to everyone line three.';
let docId;

test.beforeAll(async () => {
    docId = await createDoc('Anonymous doc', TEXT);
    await apireq('PATCH', `/documents/${docId}`, { body: { settings: { allow_anonymous_view: true } }, cookie: aliceCookie() });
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
