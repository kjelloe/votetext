'use strict';

// UC-5 in the browser: invite by email, change a level, block, remove.

const { test, expect } = require('@playwright/test');
const path = require('path');
const { apireq, aliceCookie, createDoc, setStatus, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

test('manage access: invite → change level → block → remove', async ({ page }) => {
    const docId = await createDoc('Access doc', 'Who may do what.');
    const access = async () => (await apireq('GET', `/documents/${docId}/access`, { cookie: aliceCookie() })).access.find(r => r.email === 'bob@e2e.test');

    await page.goto(`/#/documents/${docId}`);
    await page.locator('#access-btn').click();
    await page.locator('#invite-search').fill('bob@e2e.test');
    await page.locator('#invite-level').selectOption('voter');
    await page.locator('#invite-submit').click();
    const row = page.locator('.access-row', { hasText: 'bob@e2e.test' });
    await expect(row).toBeVisible();
    expect((await access()).access_level).toBe('voter');

    await row.locator('.access-level-sel').selectOption('supervisor');
    await expect.poll(async () => (await access()).access_level).toBe('supervisor');

    await row.locator('button[data-block]').click();
    await expect(page.locator('.access-row-blocked', { hasText: 'bob@e2e.test' })).toBeVisible();
    expect((await access()).blocked).toBe(1);

    const rowAgain = page.locator('.access-row', { hasText: 'bob@e2e.test' });
    await rowAgain.locator('button[data-remove]').click();
    await rowAgain.locator('button[data-confirm-remove]').click();
    await expect(page.locator('.access-row', { hasText: 'bob@e2e.test' })).toHaveCount(0);
    expect(await access()).toBeUndefined();
});

test('a document opened to all members is listed for a member who was never invited', async ({ browser }) => {
    const docId = await createDoc('Members only by default', 'Open to every member.', []);
    const bob = await browser.newContext({ storageState: path.join(AUTH_DIR, 'bob.json') });
    const page = await bob.newPage();
    await page.goto('/#/documents');
    await expect(page.locator('.doc-card', { hasText: 'Members only by default' })).toHaveCount(0);

    await apireq('PATCH', `/documents/${docId}`, { body: { settings: { default_access: 'proposer' } }, cookie: aliceCookie() });
    await page.reload();
    await expect(page.locator('.doc-card', { hasText: 'Members only by default' })).toHaveCount(0, { timeout: 3000 });

    await setStatus(docId, 'open');
    await page.reload();
    const card = page.locator('.doc-card', { hasText: 'Members only by default' });
    await expect(card).toBeVisible();
    await card.click();
    await expect(page.locator('#doc-lines-container')).toContainText('Open to every member.');
    await expect(page.locator('#propose-btn')).toBeVisible();
    await bob.close();
});

test('manage access: the Default access selector opens the document to members; Unblock restores a blocked member', async ({ page }) => {
    const docId = await createDoc('Access defaults', 'Default level matters.');
    await apireq('POST', `/documents/${docId}/access`, { body: { email: 'bob@e2e.test', access_level: 'voter' }, cookie: aliceCookie() });
    const listing = async () => apireq('GET', `/documents/${docId}/access`, { cookie: aliceCookie() });

    await page.goto(`/#/documents/${docId}`);
    await page.locator('#access-btn').click();
    await page.locator('#default-access-select').selectOption('proposer');
    await expect(page.locator('#default-access-status')).not.toBeEmpty();
    await expect.poll(async () => (await listing()).default_access).toBe('proposer');

    const row = page.locator('.access-row', { hasText: 'bob@e2e.test' });
    await row.locator('button[data-block]').click();
    await expect(page.locator('.access-row-blocked', { hasText: 'bob@e2e.test' })).toBeVisible();
    await page.locator('.access-row', { hasText: 'bob@e2e.test' }).locator('button[data-block][data-blocked="1"]').click();
    await expect(page.locator('.access-row-blocked', { hasText: 'bob@e2e.test' })).toHaveCount(0);
    await expect.poll(async () => (await listing()).access.find(r => r.email === 'bob@e2e.test').blocked).toBe(0);
});
