'use strict';

// US-4 — Propose a text change (selection → modal → submit)
// US-5 — Edit or withdraw a proposal

const { test, expect } = require('@playwright/test');
const path = require('path');
const { apireq, aliceCookie, createDoc, createVariant, setStatus, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

let docId;

test.beforeAll(async () => {
    docId = await createDoc('US-4 Propose doc', 'Select this passage please.\nAnother plain line.\nAnd a third one.');
});

async function selectFirstWords(page, chars) {
    await page.evaluate((n) => {
        const span = document.querySelector('#doc-lines-container .line-text');
        const range = document.createRange();
        range.setStart(span.firstChild, 0);
        range.setEnd(span.firstChild, n);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.querySelector('#doc-lines-container').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    }, chars);
}

test('US-4: select text → propose modal → submit → proposal appears', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('#doc-lines-container')).toBeVisible();

    await selectFirstWords(page, 6); // "Select"
    await page.locator('#propose-btn').click();

    await expect(page.locator('#propose-submit')).toBeEnabled();
    await expect(page.getByText('Selected range: chars 0–6')).toBeVisible();
    await page.locator('#new-text').fill('Choose');
    await page.locator('#var-title').fill('US-4 proposed change');
    await page.locator('#var-rationale').fill('Clearer verb');
    await page.locator('#propose-submit').click();

    // The reader stays on the document: the sidebar shows the new card, the line is amber, a toast offers the page
    await expect(page).toHaveURL(new RegExp(`#/documents/${docId}$`));
    await expect(page.locator('.variant-card', { hasText: 'US-4 proposed change' })).toBeVisible();
    await expect(page.locator('.line-highlighted-pending').first()).toBeVisible();
    const toast = page.locator('.toast', { hasText: 'Proposal #1 added' });
    await expect(toast).toBeVisible();
    await toast.locator('.toast-link').click();
    await expect(page).toHaveURL(/#\/variants\/\d+$/);
    await expect(page.getByText('US-4 proposed change').first()).toBeVisible();
});

test('US-4: propose modal without selection keeps submit disabled', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('#doc-lines-container')).toBeVisible();
    await page.locator('#propose-btn').click();
    await expect(page.locator('#propose-submit')).toBeDisabled();
    await expect(page.getByText(/No text selected/)).toBeVisible();
});

test('US-5: edit own proposal — title and rationale update', async ({ page }) => {
    const varId = await createVariant(docId, {
        char_start: 28, char_end: 35, new_text: 'Different', title: 'US-5 original title',
    });
    await page.goto(`/#/variants/${varId}`);
    await page.locator('#edit-variant-btn').click();
    await page.locator('#edit-title').fill('US-5 refined title');
    await page.getByRole('button', { name: /^Save$/ }).click();
    await expect(page.getByText('US-5 refined title').first()).toBeVisible();
});

test('US-5: withdraw own proposal — confirms and disappears from sidebar', async ({ page }) => {
    const varId = await createVariant(docId, {
        char_start: 45, char_end: 50, new_text: 'Gone', title: 'US-5 withdraw me',
    });
    await page.goto(`/#/variants/${varId}`);
    page.on('dialog', d => d.accept());
    await page.locator('#withdraw-variant-btn').click();
    await expect(page).toHaveURL(new RegExp(`#/documents/${docId}`));
    await expect(page.locator('#doc-lines-container')).toBeVisible();
    await expect(page.locator('.variant-card', { hasText: 'US-5 withdraw me' })).toHaveCount(0);
});

test('US-5: Edit and Withdraw are gone once voting has started', async ({ page }) => {
    const votingDoc = await createDoc('US-5 voting doc', 'A line that someone wants to change.');
    const varId = await createVariant(votingDoc, { char_start: 2, char_end: 6, new_text: 'row', title: 'US-5 locked proposal' });
    await page.goto(`/#/variants/${varId}`);
    await expect(page.locator('#withdraw-variant-btn')).toBeVisible();

    await setStatus(votingDoc, 'voting');
    await page.reload();
    await expect(page.getByText('US-5 locked proposal').first()).toBeVisible();
    await expect(page.locator('#withdraw-variant-btn')).toHaveCount(0);
    await expect(page.locator('#edit-variant-btn')).toHaveCount(0);
});

test('US-4: a delete proposal needs no new text and its card starts Pending', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('#doc-lines-container')).toBeVisible();
    await selectFirstWords(page, 6);
    await page.locator('#propose-btn').click();
    await page.locator('#op-type').selectOption('delete');
    await expect(page.locator('#new-text-group')).toBeHidden();
    await page.locator('#var-title').fill('US-4 remove the first word');
    await page.locator('#var-rationale').fill('Not needed');
    await page.locator('#propose-submit').click();
    const card = page.locator('.variant-card', { hasText: 'US-4 remove the first word' });
    await expect(card).toBeVisible();
    await expect(card.locator('.status-badge.status-pending')).toBeVisible();
    const stored = (await apireq('GET', `/documents/${docId}/variants`, { cookie: aliceCookie() })).variants.find(v => v.title === 'US-4 remove the first word');
    expect(stored.operation).toBe('delete');
    expect(stored.new_text || '').toBe('');
});

test('US-4: an insert proposal carries its text to the proposal page', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('#doc-lines-container')).toBeVisible();
    await selectFirstWords(page, 6);
    await page.locator('#propose-btn').click();
    await page.locator('#op-type').selectOption('insert');
    await expect(page.locator('#new-text-group')).toBeVisible();
    await page.locator('#new-text').fill('Inserted words');
    await page.locator('#var-title').fill('US-4 add two words');
    await page.locator('#var-rationale').fill('Something was missing');
    await page.locator('#propose-submit').click();
    const card = page.locator('.variant-card', { hasText: 'US-4 add two words' });
    await expect(card).toBeVisible();
    await card.click();
    await expect(page).toHaveURL(/#\/variants\/\d+$/);
    await expect(page.locator('#app-main')).toContainText('Inserted words');
    const stored = (await apireq('GET', `/documents/${docId}/variants`, { cookie: aliceCookie() })).variants.find(v => v.title === 'US-4 add two words');
    expect(stored.operation).toBe('insert');
    expect(stored.new_text).toBe('Inserted words');
});

test('US-5: edit changes the proposed text and the rationale', async ({ page }) => {
    const varId = await createVariant(docId, { char_start: 7, char_end: 11, new_text: 'that', title: 'US-5 edit text' });
    await page.goto(`/#/variants/${varId}`);
    await page.locator('#edit-variant-btn').click();
    await page.locator('#edit-newtext').fill('those');
    await page.locator('#edit-rationale').fill('Plural reads better');
    await page.locator('#save-edit-btn').click();
    await expect(page.locator('#edit-newtext')).toHaveCount(0);
    await expect(page.locator('#app-main')).toContainText('those');
    await expect(page.locator('#app-main')).toContainText('Plural reads better');
    await page.reload();
    await expect(page.locator('#app-main')).toContainText('Plural reads better');
});

test('US-5: a withdrawn proposal shows the Withdrawn status on its page and cannot be withdrawn again', async ({ page }) => {
    const varId = await createVariant(docId, { char_start: 12, char_end: 19, new_text: 'piece', title: 'US-5 status check' });
    await page.goto(`/#/variants/${varId}`);
    page.on('dialog', d => d.accept());
    await page.locator('#withdraw-variant-btn').click();
    await expect(page).toHaveURL(new RegExp(`#/documents/${docId}`));
    await page.goto(`/#/variants/${varId}`);
    await expect(page.locator('.status-badge.status-withdrawn').first()).toBeVisible();
    await expect(page.locator('#withdraw-variant-btn')).toHaveCount(0);
    await expect(page.locator('#edit-variant-btn')).toHaveCount(0);
});
