'use strict';

// UC-34 — A link to a line: #/documents/:id/line/:n opens the page, scrolls to the line and marks it
// until the reader selects text or presses a control; clicking a line number copies such a link.

const { test, expect } = require('@playwright/test');
const path = require('path');
const Database = require('better-sqlite3');
const { apireq, aliceCookie, createDoc, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

const TEXT = Array.from({ length: 9 }, (_, i) => `Linked line ${i + 1} of the document.`).join('\n');
let docId, pagedId;

test.beforeAll(async () => {
    docId = await createDoc('US-2 Link doc', TEXT);
    const created = await apireq('POST', '/documents', { body: { title: 'US-2 Paged link doc', text: TEXT, settings: { lines_per_page: 3 } }, cookie: aliceCookie() });
    pagedId = created.document.id;
    await apireq('POST', `/documents/${pagedId}/status`, { body: { status: 'open' }, cookie: aliceCookie() });
});

test('a line link opens the document scrolled to the line and marks it; selecting text clears the mark', async ({ page }) => {
    await page.goto(`/#/documents/${docId}/line/7`);
    const line = page.locator('.doc-line[data-line-num="7"]');
    await expect(line).toHaveClass(/line-linked/);
    await expect(line).toBeInViewport();
    await expect(page.locator('.line-linked')).toHaveCount(1);
    await page.locator('.doc-line[data-line-num="3"] .line-text').dispatchEvent('pointerdown', { bubbles: true });
    await expect(page.locator('.line-linked')).toHaveCount(0);
});

test('pressing a control in the view clears the mark; the header toggles do not', async ({ page }) => {
    await page.goto(`/#/documents/${docId}/line/2`);
    await expect(page.locator('.doc-line[data-line-num="2"]')).toHaveClass(/line-linked/);
    await page.locator('#theme-toggle').click();
    await expect(page.locator('.doc-line[data-line-num="2"]')).toHaveClass(/line-linked/);
    await page.locator('.doc-sidebar .proposal-sort').dispatchEvent('pointerdown', { bubbles: true });
    await expect(page.locator('.line-linked')).toHaveCount(0);
});

test('clicking a line number copies a link to that line and marks it', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('.doc-line[data-line-num="4"] .line-num')).toHaveAttribute('title', 'Copy link to this line');
    await page.locator('.doc-line[data-line-num="4"] .line-num').click();
    await expect(page.locator('.toast')).toContainText('Link to line 4 copied');
    await expect(page.locator('.doc-line[data-line-num="4"]')).toHaveClass(/line-linked/);
});

test('a link to a line on another page switches to that page', async ({ page }) => {
    await page.goto(`/#/documents/${pagedId}/line/8`);
    await expect(page.locator('.pagination-info')).toHaveText('Page 3 of 3');
    await expect(page.locator('.doc-line[data-line-num="8"]')).toHaveClass(/line-linked/);
});

test('an unknown line shows the document and a message', async ({ page }) => {
    await page.goto(`/#/documents/${docId}/line/999`);
    await expect(page.locator('#doc-lines-container')).toBeVisible();
    await expect(page.locator('.toast')).toContainText('Line not found');
    await expect(page.locator('.line-linked')).toHaveCount(0);
});

test.describe('signed out', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('an anonymous visitor follows a line link into a document that allows anonymous viewing', async ({ page }) => {
        const anonId = await createDoc('US-2 Anonymous link doc', TEXT);
        await apireq('PATCH', `/documents/${anonId}`, { body: { settings: { allow_anonymous_view: true } }, cookie: aliceCookie() });
        await page.goto(`/#/documents/${anonId}/line/5`);
        await expect(page.locator('.doc-line[data-line-num="5"]')).toHaveClass(/line-linked/);
        await expect(page.locator('#login-btn')).toBeVisible();
    });

    test('a private line link asks for a login and returns to the line afterwards', async ({ page }) => {
        const email = 'linkline@e2e.test';
        await page.goto(`/#/documents/${docId}/line/6`);
        await expect(page).toHaveURL(/#\/login$/);
        await page.locator('#email-input').fill(email);
        await page.locator('#send-btn').click();
        await expect(page.locator('#otp-input')).toBeVisible();
        const db = new Database(path.resolve('data/e2e_votetext.db'));
        const otp = db.prepare('SELECT code FROM otp_codes WHERE email = ? ORDER BY id DESC LIMIT 1').get(email);
        db.close();
        await page.locator('#otp-input').fill(otp.code); // six digits submit the form by themselves
        await expect(page).toHaveURL(new RegExp(`#/documents/${docId}/line/6$`));
        // The new member has no access to Alice's private document: the document view reports it
        await expect(page.locator('.alert-error')).toBeVisible();
    });
});
