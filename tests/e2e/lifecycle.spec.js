'use strict';

// Lifecycle decisions after the 2026-11-18 review (plan-update.md T3): the
// tallies choice when voting goes back to open, the locked Edit on a tallied
// proposal, and the closed (archived) document as a participant sees it.

const { test, expect } = require('@playwright/test');
const path = require('path');
const { apireq, aliceCookie, bobCookie, createDoc, createVariant, setStatus, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

test('voting → open asks what to do with recorded tallies; keeping them locks the proposal', async ({ page }) => {
    const docId = await createDoc('Lifecycle tallies', 'Alpha beta gamma.\nDelta epsilon zeta.');
    const varId = await createVariant(docId, { char_start: 0, char_end: 5, new_text: 'Omega', title: 'Tallied proposal' });
    await setStatus(docId, 'voting');
    await setStatus(docId, 'final_voting');
    await apireq('PATCH', `/variants/${varId}/final-vote`, { body: { yes: 4, no: 1, abstain: 0 }, cookie: aliceCookie() });
    await setStatus(docId, 'voting');

    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-status-btn').click();
    const choice = page.locator('#modal-content #tallies-choice');
    await expect(choice).toBeVisible();
    await choice.locator('input[value="keep"]').check();
    await page.locator('#modal-content button[data-status="open"]').click();
    await expect(page.locator('.status-badge.status-open').first()).toBeVisible();

    await page.goto(`/#/variants/${varId}`);
    await expect(page.locator('#variant-locked-note')).toBeVisible();
    await expect(page.locator('#edit-variant-btn')).toHaveCount(0);
});

test('a closed (archived) document shows a participant the resolved text only', async ({ page, browser }) => {
    const docId = await createDoc('Lifecycle closed', 'Alpha beta gamma.\nDelta epsilon zeta.');
    const varId = await createVariant(docId, { char_start: 0, char_end: 5, new_text: 'Omega', title: 'Closed proposal' });
    await apireq('POST', `/documents/${docId}/access`, { body: { email: 'bob@e2e.test', access_level: 'voter' }, cookie: aliceCookie() });
    await setStatus(docId, 'voting');
    await setStatus(docId, 'final_voting');
    await apireq('PATCH', `/variants/${varId}/final-vote`, { body: { yes: 4, no: 1, abstain: 0 }, cookie: aliceCookie() });
    await setStatus(docId, 'resolved');

    // The owner closes it through the status modal, which explains what closing means
    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-status-btn').click();
    await expect(page.locator('#modal-content')).toContainText('closes the document');
    await page.locator('#modal-content button[data-status="archived"]').click();
    await expect(page.locator('.status-badge.status-archived').first()).toBeVisible();
    await expect(page.locator('.variant-card').first()).toBeVisible();

    const bobCtx = await browser.newContext({ storageState: path.join(AUTH_DIR, 'bob.json') });
    const bob = await bobCtx.newPage();
    await bob.goto(`/#/documents/${docId}`);
    await expect(bob.locator('#closed-notice')).toBeVisible();
    await expect(bob.locator('.page-title')).toContainText('Resolved text');
    await expect(bob.getByText('Omega beta gamma.')).toBeVisible();
    expect(await bob.locator('.variant-card').count()).toBe(0);
    await bob.goto(`/#/variants/${varId}`);
    await expect(bob.locator('.variant-layout')).toHaveCount(0);
    await bobCtx.close();
});

test('a draft\'s text can be edited until the line numbers match; the button goes away once it is open', async ({ page }) => {
    const docId = await createDoc('Draft text edit', 'One two three four five six.\nSeven eight.', []);
    await page.goto(`/#/documents/${docId}`);
    await expect(page.getByText('2 lines')).toBeVisible();
    await page.locator('#doc-edit-text-btn').click();
    const area = page.locator('#edit-doc-text');
    await expect(area).toHaveValue('One two three four five six.\nSeven eight.');
    await area.fill('One two three\nfour five six.\nSeven eight.');
    await page.locator('#save-doc-text').click();
    await expect(page.getByText('3 lines')).toBeVisible();
    await expect(page.locator('#doc-lines-container')).toContainText('four five six.');

    await setStatus(docId, 'open');
    await page.reload();
    await expect(page.getByText('3 lines')).toBeVisible();
    await expect(page.locator('#doc-edit-text-btn')).toHaveCount(0);
});

test('a document with empty cover pages opens on the first page with text unless the setting is off', async ({ page }) => {
    const d = await apireq('POST', '/documents', { body: { title: 'Cover pages', text: '*Page 1*\n\n*Page 2*\n\n*Page 3*\n1  First real line\n2  Second real line\n', settings: { lines_per_page: 'auto' } }, cookie: aliceCookie() });
    const docId = d.document.id;
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('#doc-lines-container')).toContainText('First real line');
    await expect(page.locator('.empty-page-note')).toHaveCount(0);

    await page.locator('#doc-settings-btn').click();
    await page.locator('#s-skip-empty').uncheck();
    await page.locator('#save-settings').click();
    await expect(page.locator('.empty-page-note')).toBeVisible();
    await expect(page.locator('#doc-lines-container')).not.toContainText('First real line');
});

test('an auto-paged draft is edited as paged markdown with the keep-unnumbered choice', async ({ page }) => {
    const d = await apireq('POST', '/documents', { body: { title: 'Paged draft edit', text: '*Page 1*\n1  Alpha\n2  Beta\n', settings: { lines_per_page: 'auto' } }, cookie: aliceCookie() });
    const docId = d.document.id;
    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-edit-text-btn').click();
    const area = page.locator('#edit-doc-text');
    await expect(area).toHaveValue(/^\*Page 1\*\n1  Alpha\n2  Beta\n---/);
    await expect(page.locator('#edit-doc-keep')).toBeVisible();
    await area.fill('*Page 1*\n1  Alpha\nloose line\n\n*Page 2*\n2  Beta \\\n    continued\n');
    await page.locator('#edit-doc-keep').check();
    page.once('dialog', dlg => dlg.dismiss());
    await page.locator('#save-doc-text').click();
    await expect(page.getByText('3 lines')).toBeVisible();
    await expect(page.locator('.pagination-info')).toHaveText('Page 1 of 2');
    await expect(page.locator('#doc-lines-container')).toContainText('loose line');
    await page.locator('#doc-pagination button[data-page="2"]').click();
    const beta = page.locator('#doc-lines-container .line-text').first();
    await expect(beta).toHaveText('Beta<br>continued');
    await expect(beta.locator('br')).toHaveCount(1);
});

test('voting → open with "Clear them" removes the tallies and unlocks editing', async ({ page }) => {
    const docId = await createDoc('Lifecycle clear', 'Alpha beta gamma.\nDelta epsilon zeta.');
    const varId = await createVariant(docId, { char_start: 0, char_end: 5, new_text: 'Omega', title: 'Cleared proposal' });
    await setStatus(docId, 'voting');
    await setStatus(docId, 'final_voting');
    await apireq('PATCH', `/variants/${varId}/final-vote`, { body: { yes: 4, no: 1, abstain: 0 }, cookie: aliceCookie() });
    await setStatus(docId, 'voting');

    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-status-btn').click();
    const choice = page.locator('#modal-content #tallies-choice');
    await expect(choice).toBeVisible();
    await choice.locator('input[value="clear"]').check();
    await page.locator('#modal-content button[data-status="open"]').click();
    await expect(page.locator('.status-badge.status-open').first()).toBeVisible();

    await page.goto(`/#/variants/${varId}`);
    await expect(page.locator('#edit-variant-btn')).toBeVisible();
    await expect(page.locator('#variant-locked-note')).toHaveCount(0);
    const v = (await apireq('GET', `/variants/${varId}`, { cookie: aliceCookie() })).variant;
    expect(v.final_yes).toBeNull();
});
