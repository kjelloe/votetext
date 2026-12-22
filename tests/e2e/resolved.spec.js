'use strict';

// US-10 — Read the resolved document (banner, exports, Mark as Resolved)

const { test, expect } = require('@playwright/test');
const path = require('path');
const { apireq, aliceCookie, createDoc, createVariant, setStatus, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

async function docReadyToResolve(title) {
    const docId = await createDoc(title, 'Original leading words.\nA second sentence line.');
    const varId = await createVariant(docId, { char_start: 0, char_end: 8, new_text: 'Improved', title: `${title} variant` });
    await setStatus(docId, 'voting');
    await setStatus(docId, 'final_voting');
    const cookie = aliceCookie();
    await apireq('PATCH', `/variants/${varId}/final-vote`, { body: { yes: 5, no: 1, abstain: 0 }, cookie });
    await apireq('PATCH', `/documents/${docId}/doc-vote`, { body: { yes: 10, no: 1, abstain: 0 }, cookie });
    return docId;
}

test('Mark as Resolved from the UI → PASSED banner with timestamp', async ({ page }) => {
    const docId = await docReadyToResolve('US-10 UI resolve');
    await page.goto(`/#/documents/${docId}/resolved-text`);
    await expect(page.locator('.resolved-text-view')).toBeVisible();

    page.once('dialog', d => d.accept());
    await page.getByRole('button', { name: /mark as resolved/i }).click();

    await expect(page.getByText('PASSED').first()).toBeVisible();
    // Resolved text contains the applied variant
    await expect(page.locator('.resolved-text-view')).toContainText('Improved');
});

test('Mark as Resolved is refused while a proposal has no tally', async ({ page }) => {
    const docId = await createDoc('US-10 gate', 'Original leading words.\nA second sentence line.');
    const tallied = await createVariant(docId, { char_start: 0, char_end: 8, new_text: 'Improved', title: 'Gate tallied' });
    await createVariant(docId, { char_start: 24, char_end: 25, new_text: 'One', title: 'Gate forgotten' });
    await setStatus(docId, 'voting');
    await setStatus(docId, 'final_voting');
    await apireq('PATCH', `/variants/${tallied}/final-vote`, { body: { yes: 5, no: 1, abstain: 0 }, cookie: aliceCookie() });

    await page.goto(`/#/documents/${docId}/resolved-text`);
    await expect(page.locator('.resolved-text-view')).toContainText('Improved');

    const messages = [];
    page.on('dialog', async d => { messages.push(d.message()); await d.accept(); });
    await page.getByRole('button', { name: /mark as resolved/i }).click();
    await expect.poll(() => messages.length).toBe(2);
    expect(messages[1]).toMatch(/no recorded tally/);
    expect(messages[1]).toContain('Gate forgotten');
    await expect(page.getByRole('button', { name: /mark as resolved/i })).toBeVisible();
});

test('Export Markdown downloads a .md file', async ({ page }) => {
    const docId = await docReadyToResolve('US-10 export doc');
    await setStatus(docId, 'resolved');
    await page.goto(`/#/documents/${docId}/resolved-text`);
    await expect(page.locator('.resolved-text-view')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /export markdown/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.md$/);
});

test('Print HTML opens a printable tab with the resolved text', async ({ page }) => {
    const docId = await docReadyToResolve('US-10 print doc');
    await setStatus(docId, 'resolved');
    await page.goto(`/#/documents/${docId}/resolved-text`);
    await expect(page.locator('.resolved-text-view')).toBeVisible();

    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: /print html/i }).click();
    const popup = await popupPromise;
    await expect(popup.getByText('Improved').first()).toBeVisible();
});

test('resolved doc shows Resolved text button in the document toolbar', async ({ page }) => {
    const docId = await docReadyToResolve('US-10 toolbar doc');
    await setStatus(docId, 'resolved');
    await page.goto(`/#/documents/${docId}`);
    await expect(page.getByRole('link', { name: /resolved text/i }).or(page.getByRole('button', { name: /resolved text/i })).first()).toBeVisible();
});

test('a failed document vote → red FAILED banner with a timestamp; Resolved text reached from the toolbar shows numbered lines', async ({ page }) => {
    const docId = await createDoc('US-10 failed vote', 'Original leading words.\nA second sentence line.');
    const varId = await createVariant(docId, { char_start: 0, char_end: 8, new_text: 'Improved', title: 'Failed doc variant' });
    await setStatus(docId, 'voting');
    await setStatus(docId, 'final_voting');
    const cookie = aliceCookie();
    await apireq('PATCH', `/variants/${varId}/final-vote`, { body: { yes: 5, no: 1, abstain: 0 }, cookie });
    await apireq('PATCH', `/documents/${docId}/doc-vote`, { body: { yes: 2, no: 9, abstain: 1 }, cookie });

    await page.goto(`/#/documents/${docId}/resolved-text`);
    page.once('dialog', d => d.accept());
    await page.getByRole('button', { name: /mark as resolved/i }).click();
    const banner = page.locator('.alert-error', { hasText: 'FAILED' });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/FAILED at \d/);
    await expect(page.locator('.alert-success')).toHaveCount(0);

    await page.goto(`/#/documents/${docId}`);
    await page.getByRole('link', { name: 'Resolved text', exact: true }).click();
    await expect(page).toHaveURL(/\/resolved-text$/);
    await expect(page.locator('.rt-line').nth(0).locator('.rt-linenum')).toHaveText('1');
    await expect(page.locator('.rt-line').nth(1).locator('.rt-linenum')).toHaveText('2');
    await expect(page.locator('.resolved-text-view')).toContainText('Improved');
});

test('Mark as Resolved is refused while two overlapping proposals both pass', async ({ page }) => {
    const docId = await createDoc('US-10 overlap gate', 'Original leading words.\nA second sentence line.');
    const a = await createVariant(docId, { char_start: 0, char_end: 8, new_text: 'Improved', title: 'Overlap A' });
    const b = await createVariant(docId, { char_start: 4, char_end: 16, new_text: 'Changed', title: 'Overlap B' });
    await setStatus(docId, 'voting');
    await setStatus(docId, 'final_voting');
    const cookie = aliceCookie();
    await apireq('PATCH', `/variants/${a}/final-vote`, { body: { yes: 5, no: 1, abstain: 0 }, cookie });
    await apireq('PATCH', `/variants/${b}/final-vote`, { body: { yes: 6, no: 1, abstain: 0 }, cookie });

    await page.goto(`/#/documents/${docId}/final-vote`);
    await expect(page.locator('#fv-blockers')).toBeVisible();
    await expect(page.locator('#fv-blockers')).toContainText('overlap and both pass');

    await page.goto(`/#/documents/${docId}/resolved-text`);
    const messages = [];
    page.on('dialog', async d => { messages.push(d.message()); await d.accept(); });
    await page.getByRole('button', { name: /mark as resolved/i }).click();
    await expect.poll(() => messages.length).toBe(2);
    expect(messages[1]).toMatch(/overlap and both passed/);
    expect(messages[1]).toContain('Overlap A');
    expect(messages[1]).toContain('Overlap B');
    await expect(page.getByRole('button', { name: /mark as resolved/i })).toBeVisible();
    expect((await apireq('GET', `/documents/${docId}`, { cookie })).document.status).toBe('final_voting');
});
