'use strict';

// UC-18 in the browser: hide a comment and a proposal, see them on the
// moderation page, restore them. Alice owns the document; bob commented.

const { test, expect } = require('@playwright/test');
const path = require('path');
const { apireq, aliceCookie, bobCookie, carolCookie, createDoc, createVariant, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

let docId, varId;

test.beforeAll(async () => {
    docId = await createDoc('Moderation doc', 'A line that attracts spam comments.');
    varId = await createVariant(docId, { char_start: 2, char_end: 6, new_text: 'row', title: 'Moderated proposal' });
    await apireq('POST', `/documents/${docId}/access`, { body: { email: 'bob@e2e.test', access_level: 'voter' }, cookie: aliceCookie() });
    await apireq('POST', `/variants/${varId}/comments`, { body: { text: 'Buy garden gnomes here' }, cookie: bobCookie() });
});

test('hide a comment, see it on the moderation page, unhide it', async ({ page }) => {
    await page.goto(`/#/variants/${varId}`);
    const comment = page.locator('.comment', { hasText: 'Buy garden gnomes here' });
    page.once('dialog', d => d.accept());
    await comment.locator('.hide-comment-btn').click();
    await expect(page.getByText('Comment hidden by moderator')).toBeVisible();

    await page.goto(`/#/documents/${docId}/moderation`);
    await expect(page.locator('#mod-comment-list')).toContainText('Buy garden gnomes here');
    await page.locator('.mod-unhide-comment').click();
    await expect(page.locator('#mod-comment-list')).toContainText('No moderator-hidden comments');
});

test('hide a proposal and restore it', async ({ page }) => {
    await page.goto(`/#/variants/${varId}`);
    page.once('dialog', d => d.accept());
    await page.locator('#mod-hide-btn').click();
    await expect(page.getByText(/hidden by moderator — participants cannot see/i)).toBeVisible();
    const list = await apireq('GET', `/documents/${docId}/variants`, { cookie: bobCookie() });
    expect(list.variants.some(v => v.id === varId)).toBe(false);

    await page.goto(`/#/documents/${docId}/moderation`);
    await expect(page.locator('#mod-variant-list')).toContainText('Moderated proposal');
    await page.locator('.mod-unhide-variant').click();
    await expect(page.locator('#mod-variant-list')).toContainText('No hidden proposals');
});

// US-17 as written: a supervisor (bob) hides, a voter (carol) sees the
// placeholder, the supervisor reaches the moderation page from the sidebar.
test.describe('a supervisor moderates while a voter watches', () => {
    test.use({ storageState: path.join(AUTH_DIR, 'bob.json') });
    let dId, vId;

    test.beforeAll(async () => {
        dId = await createDoc('Moderation by supervisor', 'A line that attracts spam comments.');
        vId = await createVariant(dId, { char_start: 2, char_end: 6, new_text: 'row', title: 'Supervised proposal' });
        await apireq('POST', `/documents/${dId}/access`, { body: { email: 'bob@e2e.test', access_level: 'supervisor' }, cookie: aliceCookie() });
        await apireq('POST', `/documents/${dId}/access`, { body: { email: 'carol@e2e.test', access_level: 'voter' }, cookie: aliceCookie() });
        await apireq('POST', `/variants/${vId}/comments`, { body: { text: 'Cheap gnomes, call now' }, cookie: carolCookie() });
    });

    test('Hide → voter sees the placeholder only, supervisor sees text + Unhide, Moderation link restores', async ({ page, browser }) => {
        await page.goto(`/#/variants/${vId}`);
        const dialogs = [];
        page.once('dialog', d => { dialogs.push(d.message()); d.accept(); });
        await page.locator('.comment', { hasText: 'Cheap gnomes, call now' }).locator('.hide-comment-btn').click();
        await expect(page.getByText('Comment hidden by moderator')).toBeVisible();
        expect(dialogs[0]).toMatch(/hide this comment for all participants/i);
        const hidden = page.locator('.comment', { hasText: 'Cheap gnomes, call now' });
        await expect(hidden.locator('.unhide-comment-btn')).toBeVisible();

        const voter = await browser.newContext({ storageState: path.join(AUTH_DIR, 'carol.json') });
        const vp = await voter.newPage();
        await vp.goto(`http://localhost:3001/#/variants/${vId}`);
        await expect(vp.getByText('Comment hidden by moderator')).toBeVisible();
        await expect(vp.locator('#app-main')).not.toContainText('Cheap gnomes');
        await expect(vp.locator('.unhide-comment-btn')).toHaveCount(0);
        await voter.close();

        await page.goto(`/#/documents/${dId}`);
        await page.getByRole('link', { name: 'Moderation', exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/documents/${dId}/moderation$`));
        await expect(page.locator('#mod-comment-list')).toContainText('Cheap gnomes, call now');
        await page.locator('.mod-unhide-comment').click();
        await expect(page.locator('#mod-comment-list')).toContainText('No moderator-hidden comments');

        const list = await apireq('GET', `/variants/${vId}/comments`, { cookie: carolCookie() });
        expect(list.comments.some(c => c.text === 'Cheap gnomes, call now')).toBe(true);
    });
});
