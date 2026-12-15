'use strict';

// UC-32: the floating "Suggest improvements?" button and the superadmin Feedback page.

const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { AUTH_DIR } = require('./helpers');

test('a signed-in user sends a suggestion from the floating button; a visitor sees no button', async ({ browser }) => {
    const anon = await browser.newContext();
    const anonPage = await anon.newPage();
    await anonPage.goto('/');
    await expect(anonPage.locator('#suggest-btn')).toBeHidden();
    await anon.close();

    const ctx = await browser.newContext({ storageState: path.join(AUTH_DIR, 'alice.json') });
    const page = await ctx.newPage();
    await page.goto('/#/documents');
    await expect(page.locator('#nav-feedback-link')).toBeHidden();
    const fab = page.locator('#suggest-btn');
    await expect(fab).toBeVisible();
    await fab.click();
    await expect(page.locator('#modal-title')).toHaveText('Suggest improvements');
    await page.locator('.modal-cancel').click();
    await expect(page.locator('#suggest-title')).toHaveCount(0);

    await fab.click();
    await page.locator('#suggest-send').click();
    await expect(page.locator('#suggest-err')).toBeVisible();
    await page.locator('#suggest-title').fill('Bigger vote buttons');
    await page.locator('#suggest-text').fill('On the phone the vote buttons are hard to hit.');
    await page.locator('#suggest-send').click();
    await expect(page.locator('.toast')).toContainText('Thank you');
    await expect(page.locator('#suggest-title')).toHaveCount(0);
    await ctx.close();
});

test('the superadmin reads suggestions on the Feedback page and downloads them as markdown', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: path.join(AUTH_DIR, 'root.json') });
    const page = await ctx.newPage();
    await page.goto('/#/documents');
    const link = page.locator('#nav-feedback-link');
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/#\/feedback$/);
    const card = page.locator('.suggestion-card', { hasText: 'Bigger vote buttons' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('hard to hit');
    await expect(card).toContainText('#/documents');

    const dl = page.waitForEvent('download');
    await page.locator('#feedback-download').click();
    const d = await dl;
    expect(d.suggestedFilename()).toMatch(/^votetext-feedback-\d{4}-\d{2}-\d{2}\.md$/);
    const body = fs.readFileSync(await d.path(), 'utf8');
    expect(body).toContain('# VoteText feedback');
    expect(body).toContain('## Bigger vote buttons');
    expect(body).toContain('hard to hit');
    await ctx.close();
});
