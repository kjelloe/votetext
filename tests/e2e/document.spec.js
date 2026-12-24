'use strict';

// UC-1, UC-6, UC-8 and document deletion in the browser.

const { test, expect } = require('@playwright/test');
const path = require('path');
const { apireq, aliceCookie, createDoc, setStatus, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

test('new document: numbered lines are detected and stripped', async ({ page }) => {
    await page.goto('/#/documents');
    await page.locator('#create-doc-btn').click();
    await page.locator('#new-doc-title').fill('Numbered import');
    await page.locator('#new-doc-text').fill('1 Alpha line\n2 Beta line\n3 Gamma line\n4 Delta line');
    await expect(page.locator('#new-doc-format-notice')).toBeVisible();
    await expect(page.locator('#new-doc-format-label')).toHaveText('Numbered lines detected');
    await page.locator('#create-doc-submit').click();
    await expect(page).toHaveURL(/#\/documents\/\d+$/);
    const first = page.locator('.line-text').first();
    await expect(first).toHaveText('Alpha line');
});

test('copy: the new-document modal is prefilled from the source', async ({ page }) => {
    const docId = await createDoc('Source for copy', 'Copy me verbatim.\nSecond copied line.');
    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-copy-btn').click();
    await expect(page.locator('#new-doc-title')).toHaveValue('Source for copy (copy)');
    await expect(page.locator('#new-doc-text')).toHaveValue('Copy me verbatim.\nSecond copied line.');
    await page.locator('#create-doc-submit').click();
    await expect(page).toHaveURL(new RegExp(`#/documents/(?!${docId}$)\\d+$`));
    await expect(page.getByRole('heading', { name: 'Source for copy (copy)' })).toBeVisible();
});

test('schedule voting shows the countdown banner; cancel removes it', async ({ page }) => {
    const docId = await createDoc('Countdown doc', 'Soon to be voted on.');
    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-status-btn').click();
    await page.locator('#voting-transition-btn').click();
    await page.locator('#countdown-input').fill('5');
    await page.locator('#schedule-voting-btn').click();
    await expect(page.locator('#voting-banner')).toContainText('Voting opens in');
    await page.locator('#voting-banner-cancel').click();
    await expect(page.locator('#voting-banner')).toHaveCount(0);
    const d = await apireq('GET', `/documents/${docId}`, { cookie: aliceCookie() });
    expect(d.document.status).toBe('open');
    expect(d.document.voting_scheduled_at).toBeNull();
});

test('delete document from the settings modal', async ({ page }) => {
    const docId = await createDoc('Doomed doc', 'Going away.');
    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-settings-btn').click();
    await page.locator('#delete-doc-btn').click();
    await page.locator('#delete-doc-ok').click();
    await expect(page).toHaveURL(/#\/documents$/);
    await expect(page.locator('.doc-card').first()).toBeVisible();
    await expect(page.locator('.doc-card', { hasText: 'Doomed doc' })).toHaveCount(0);
    const list = await apireq('GET', '/documents', { cookie: aliceCookie() });
    expect(list.documents.some(d => d.id === docId)).toBe(false);
});

test('new document: a .md file chosen in the modal fills the text', async ({ page }) => {
    await page.goto('/#/documents');
    await page.locator('#create-doc-btn').click();
    await page.locator('#new-doc-file').setInputFiles({ name: 'draft.md', mimeType: 'text/markdown', buffer: Buffer.from('# Heading\n\nBody line one.\nBody line two.') });
    await expect(page.locator('#new-doc-text')).toHaveValue(/Body line one\./);
    await page.locator('#new-doc-title').fill('From a file');
    await page.locator('#create-doc-submit').click();
    await expect(page).toHaveURL(/#\/documents\/\d+$/);
    await expect(page.locator('#doc-lines-container')).toContainText('Body line one.');
});

test('a draft is invisible to an invited voter until it opens', async ({ browser }) => {
    const docId = await createDoc('Hidden draft', 'Not yet for members.', []);
    await apireq('POST', `/documents/${docId}/access`, { body: { email: 'bob@e2e.test', access_level: 'voter' }, cookie: aliceCookie() });
    const bob = await browser.newContext({ storageState: path.join(AUTH_DIR, 'bob.json') });
    const p = await bob.newPage();
    await p.goto('/#/documents');
    await expect(p.getByRole('heading', { name: 'Documents' })).toBeVisible();
    await expect(p.locator('.doc-card', { hasText: 'Hidden draft' })).toHaveCount(0);
    await p.goto(`/#/documents/${docId}`);
    await expect(p.locator('.loading-spinner')).toHaveCount(0);
    await expect(p.locator('#doc-lines-container')).toHaveCount(0);
    await expect(p.locator('#app-main')).not.toContainText('Not yet for members.');

    await setStatus(docId, 'open');
    await p.goto('/#/documents');
    await expect(p.locator('.doc-card', { hasText: 'Hidden draft' })).toBeVisible();
    await bob.close();
});
