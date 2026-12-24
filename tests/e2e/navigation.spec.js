'use strict';

// US-2 — Find and read a document

const { test, expect } = require('@playwright/test');
const path = require('path');
const { apireq, aliceCookie, bobCookie, createDoc, createVariant, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

let docId, varId;

test.beforeAll(async () => {
    docId = await createDoc('US-2 Navigation doc', 'Alpha first line.\nBeta second line.\nGamma third line.');
    varId = await createVariant(docId, { char_start: 0, char_end: 5, new_text: 'Omega', title: 'US-2 proposal' });
});

test('document list shows title, status badge, and is clickable', async ({ page }) => {
    await page.goto('/#/documents');
    const card = page.locator('.doc-card', { hasText: 'US-2 Navigation doc' });
    await expect(card).toBeVisible();
    await expect(card.locator('.doc-card-meta')).toContainText(/open/i);
    await card.click();
    await expect(page).toHaveURL(new RegExp(`#/documents/${docId}$`));
    await expect(page.locator('#doc-lines-container')).toBeVisible();
});

test('lines covered by a proposal are highlighted', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('.line-highlighted-pending').first()).toBeVisible();
});

test('sidebar filter toggles between All and This page', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    const filter = page.locator('.doc-sidebar .proposal-filter');
    await expect(filter.locator('option[value="all"]')).toHaveText('All (1)');
    await filter.selectOption('page');
    await expect(page.locator('.doc-sidebar .proposal-filter')).toHaveValue('page');
    await expect(page.locator('.variant-card')).toHaveCount(1); // variant is on page 1
    await page.locator('.doc-sidebar .proposal-filter').selectOption('all');
    await expect(page.locator('.doc-sidebar .proposal-filter')).toHaveValue('all');
});

test('clicking a proposal card opens the proposal detail page', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await page.locator(`.variant-card[data-id="${varId}"]`).click();
    await expect(page).toHaveURL(new RegExp(`#/variants/${varId}$`));
    await expect(page.getByText('US-2 proposal').first()).toBeVisible();
});

test('back-to-document button returns to the document view', async ({ page }) => {
    await page.goto(`/#/variants/${varId}`);
    await page.locator('#back-to-doc-btn').click();
    await expect(page).toHaveURL(new RegExp(`#/documents/${docId}`));
    await expect(page.locator('#doc-lines-container')).toBeVisible();
});

test('a proposal page can show the lines around the change and jump to the document from there', async ({ page }) => {
    const ctxDoc = await createDoc('US-2 Context doc', Array.from({ length: 9 }, (_, i) => `Line ${i + 1} of the context document.`).join('\n'));
    const text = Array.from({ length: 9 }, (_, i) => `Line ${i + 1} of the context document.`).join('\n');
    const start = text.indexOf('Line 5'), end = start + 'Line 5'.length;
    const ctxVar = await createVariant(ctxDoc, { char_start: start, char_end: end, new_text: 'Row 5', title: 'US-2 context proposal' });
    await page.goto(`/#/variants/${ctxVar}`);
    const preview = page.locator('#line-preview-content');
    await expect(preview.locator('.preview-line')).toHaveCount(1);
    await expect(preview).toContainText('Line 5 of the context document.');
    const ctxBtn = page.locator('#preview-context-btn');
    await expect(ctxBtn).toHaveText('Show 3 lines around');
    await ctxBtn.click();
    await expect(preview.locator('.preview-line')).toHaveCount(7);
    await expect(preview.locator('.preview-line').first()).toContainText('Line 2 of');
    await expect(preview.locator('.preview-line').last()).toContainText('Line 8 of');
    await expect(preview.locator('.preview-line.preview-context')).toHaveCount(6);
    await expect(preview.locator('.preview-line:not(.preview-context)')).toContainText('Line 5 of');
    await expect(ctxBtn).toHaveText('Only the changed lines');
    await page.locator('#preview-prop-btn').click();
    await expect(preview.locator('.preview-line')).toHaveCount(7);
    await expect(preview.locator('mark.preview-ins')).toHaveText('Row 5');
    await expect(preview.locator('.preview-line.preview-context')).toHaveCount(6);
    await ctxBtn.click();
    await expect(preview.locator('.preview-line')).toHaveCount(1);
    await page.locator('#preview-goto-btn').click();
    await expect(page).toHaveURL(new RegExp(`#/documents/${ctxDoc}$`));
    await expect(page.locator('#doc-lines-container')).toBeVisible();
    await expect(page.locator('.line-highlighted-pending').first()).toBeVisible();
});

test('the lines around a change are fetched from the neighbouring pages of a paged document', async ({ page }) => {
    // 3 lines per page: page 1 = lines 1-3, page 2 = lines 4-6, page 3 = lines 7-9; the change is on line 4
    const text = Array.from({ length: 9 }, (_, i) => `Paged line ${i + 1} here.`).join('\n');
    const { apireq, aliceCookie } = require('./helpers');
    const created = await apireq('POST', '/documents', { body: { title: 'US-2 Paged context doc', text, settings: { lines_per_page: 3 } }, cookie: aliceCookie() });
    const pagedDoc = created.document.id;
    await apireq('POST', `/documents/${pagedDoc}/status`, { body: { status: 'open' }, cookie: aliceCookie() });
    const start = text.indexOf('Paged line 4'), end = start + 'Paged line 4'.length;
    const pagedVar = await createVariant(pagedDoc, { char_start: start, char_end: end, new_text: 'Paged row 4', title: 'US-2 paged context proposal' });
    await page.goto(`/#/variants/${pagedVar}`);
    const preview = page.locator('#line-preview-content');
    await expect(preview.locator('.preview-line')).toHaveCount(1);
    await page.locator('#preview-context-btn').click();
    await expect(preview.locator('.preview-line')).toHaveCount(7);
    await expect(preview.locator('.preview-line').first()).toContainText('Paged line 1 here');
    await expect(preview.locator('.preview-line').last()).toContainText('Paged line 7 here');
    await expect(preview.locator('.preview-line:not(.preview-context)')).toContainText('Paged line 4 here');
});

test('US-2 step 4: an amber line names its proposals in the tooltip and opens the first one on click', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    const line = page.locator('.line-text[data-variant-id]').first();
    await expect(line).toHaveAttribute('title', /Proposal #\d+/);
    await line.click();
    await expect(page).toHaveURL(new RegExp(`#/variants/${varId}$`));
});

test('activity feed: All shows other members, Mine only my own actions', async ({ page }) => {
    const actDoc = await createDoc('Activity toggle doc', 'Something happens here.');
    const actVar = await createVariant(actDoc, { char_start: 0, char_end: 9, new_text: 'Nothing', title: 'Activity toggle proposal' });
    await apireq('POST', `/documents/${actDoc}/access`, { body: { email: 'bob@e2e.test', access_level: 'commenter' }, cookie: aliceCookie() });
    await apireq('POST', `/variants/${actVar}/comments`, { body: { text: 'Bob was here' }, cookie: bobCookie() });

    await page.goto('/#/activity');
    await expect(page.locator('#act-all-btn')).toHaveClass(/btn-primary/);
    await expect(page.locator('.activity-item', { hasText: 'Activity toggle doc' }).filter({ hasText: 'bob' }).first()).toBeVisible();

    await page.locator('#act-mine-btn').click();
    await expect(page.locator('#act-mine-btn')).toHaveClass(/btn-primary/);
    await expect(page.locator('.activity-item').first()).toBeVisible();
    await expect(page.locator('.activity-item', { hasText: 'Activity toggle doc' }).filter({ hasText: 'bob' })).toHaveCount(0);
    await expect(page.locator('.activity-item', { hasText: 'Activity toggle doc' }).filter({ hasText: 'Alice E2E' }).first()).toBeVisible();
});
