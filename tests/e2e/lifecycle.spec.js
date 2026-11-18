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
