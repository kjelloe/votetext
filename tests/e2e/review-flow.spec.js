'use strict';

// US-8 — Supervisor: review proposals and resolve conflicts.
// Drag-and-drop ordering uses HTML5 DnD (flaky under automation), so ordering
// is set via the API and the UI is asserted to reflect it.

const { test, expect } = require('@playwright/test');
const path = require('path');
const { apireq, aliceCookie, createDoc, createVariant, setStatus, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

let docId, varA, varB, varC;

test.beforeAll(async () => {
    docId = await createDoc('US-8 Review doc', 'Overlapping target text.\nAn unrelated second line.\nA third line.');
    // varA and varB overlap (chars 0–11 vs 5–15); varC is separate
    varA = await createVariant(docId, { char_start: 0, char_end: 11, new_text: 'AAA', title: 'US-8 overlap A' });
    varB = await createVariant(docId, { char_start: 5, char_end: 15, new_text: 'BBB', title: 'US-8 overlap B' });
    varC = await createVariant(docId, { char_start: 25, char_end: 27, new_text: 'CC', title: 'US-8 standalone C' });
    await setStatus(docId, 'voting');
});

test('review view lists proposals with action buttons and overlap badge', async ({ page }) => {
    await page.goto(`/#/documents/${docId}/review`);
    await expect(page.locator('.review-layout')).toBeVisible();
    const cardA = page.locator('.review-card', { hasText: 'US-8 overlap A' }).first();
    await expect(cardA).toBeVisible();
    await expect(page.locator('.review-overlap-badge').first()).toBeVisible();
    await expect(cardA.locator('.review-btn-conflict')).toBeVisible();
});

test('CONFLICT and NOT VOTING buttons update proposal status', async ({ page }) => {
    await page.goto(`/#/documents/${docId}/review`);

    // Mark both overlapping proposals as CONFLICT
    for (const title of ['US-8 overlap A', 'US-8 overlap B']) {
        const card = page.locator('.review-card', { hasText: title }).first();
        await card.locator('.review-btn-conflict').click();
        await expect(card.locator('.review-btn-conflict')).toHaveClass(/review-btn-active/);
    }

    // Mark the standalone proposal NOT VOTING
    const cardC = page.locator('.review-card', { hasText: 'US-8 standalone C' }).first();
    await cardC.locator('.review-btn-danger', { hasText: 'NOT VOTING' }).click();
    await expect(cardC.locator('.review-btn-danger', { hasText: 'NOT VOTING' })).toHaveClass(/review-btn-active/);
});

test('conflict resolution view shows the unresolved group; Ready is gated', async ({ page }) => {
    await page.goto(`/#/documents/${docId}/conflicts`);
    await expect(page.locator('.conflict-group').first()).toBeVisible();
    await expect(page.locator('.conflict-badge-warn').first()).toBeVisible();

    const readyBtn = page.locator('.conflict-ready-btn');
    await expect(readyBtn).toHaveClass(/btn-warning/);
    page.once('dialog', d => d.accept());
    await readyBtn.click(); // refuses with an alert while unresolved
    // Still in voting: conflicts view stays put
    await expect(page).toHaveURL(new RegExp(`#/documents/${docId}/conflicts`));
});

test('ordered group turns Ready green; clicking transitions to final voting', async ({ page }) => {
    // Order the group via API (drag-equivalent): A root #1, B child of A
    await apireq('PATCH', `/variants/${varA}/conflict-order`, { body: { vote_order: 1 }, cookie: aliceCookie() });
    await apireq('PATCH', `/variants/${varB}/conflict-order`, { body: { parent_variant_id: varA }, cookie: aliceCookie() });

    await page.goto(`/#/documents/${docId}/conflicts`);
    await expect(page.locator('.conflict-badge-ok')).toBeVisible();
    await expect(page.locator('.conflict-order-badge').first()).toHaveText('1');
    await expect(page.locator('.conflict-child-badge')).toContainText(`child of`);

    const readyBtn = page.locator('.conflict-ready-btn');
    await expect(readyBtn).toHaveClass(/btn-success/);
    await readyBtn.click();
    await expect(page).toHaveURL(new RegExp(`#/documents/${docId}$`));

    // Review toolbar now shows the final-voting state
    await page.goto(`/#/documents/${docId}/review`);
    await expect(page.getByText(/final voting/i).first()).toBeVisible();
});

// US-8/US-9 by the buttons the supervisor really presses: Review in the document
// toolbar, the three "out" states, Resolve conflicts, Ready for final voting,
// Voting walkthrough, and the threshold dropdown changing the verdict live.
test.describe('toolbar click path', () => {
    let dId;

    test.beforeAll(async () => {
        dId = await createDoc('US-8 click path', 'Alpha words here.\nBeta words there.\nGamma words too.\nDelta last.');
        await createVariant(dId, { char_start: 0, char_end: 5, new_text: 'A1', title: 'Click keep' });
        await createVariant(dId, { char_start: 18, char_end: 22, new_text: 'B1', title: 'Click not applicable' });
        await createVariant(dId, { char_start: 36, char_end: 41, new_text: 'G1', title: 'Click withdrawn' });
        await setStatus(dId, 'voting');
    });

    test('Review → Not applicable / Withdrawn → Resolve conflicts → Ready → Voting walkthrough → thresholds', async ({ page }) => {
        await page.goto(`/#/documents/${dId}`);
        await page.getByRole('link', { name: 'Review', exact: true }).click();
        await expect(page).toHaveURL(/\/review$/);

        const keep = page.locator('.review-card', { hasText: 'Click keep' }).first();
        await expect(keep.locator('.review-btn-voting')).toHaveClass(/review-btn-active/);

        const na = page.locator('.review-card', { hasText: 'Click not applicable' }).first();
        await na.locator('.review-btn', { hasText: 'Not applicable' }).click();
        await expect(na.locator('.review-btn', { hasText: 'Not applicable' })).toHaveClass(/review-btn-active/);
        await expect(na.locator('.review-btn-voting')).not.toHaveClass(/review-btn-active/);

        const wd = page.locator('.review-card', { hasText: 'Click withdrawn' }).first();
        await wd.locator('.review-btn', { hasText: 'Withdrawn' }).click();
        await expect(wd.locator('.review-btn', { hasText: 'Withdrawn' })).toHaveClass(/review-btn-active/);

        await page.getByRole('link', { name: 'Resolve conflicts', exact: true }).click();
        await expect(page).toHaveURL(/\/conflicts$/);
        const ready = page.locator('.conflict-ready-btn');
        await expect(ready).toHaveClass(/btn-success/);
        await ready.click();
        await expect(page).toHaveURL(new RegExp(`#/documents/${dId}$`));

        await page.getByRole('link', { name: 'Review', exact: true }).click();
        await page.getByRole('link', { name: 'Voting walkthrough', exact: true }).click();
        await expect(page).toHaveURL(/\/final-vote$/);
        await expect(page.locator('#fv-progress')).toContainText('0 of 1');

        const card = page.locator('.fv-card', { hasText: 'Click keep' }).first();
        await card.locator('input[name="yes"]').fill('3');
        await card.locator('input[name="no"]').fill('2');
        await card.locator('input[name="abstain"]').fill('2');
        await card.locator('.fv-save-btn').click();
        await expect(card.locator('.fv-saved-indicator')).toBeVisible();
        await expect(page.locator('#fv-progress')).toContainText('1 of 1');
        const maj = card.locator('.fv-majority');
        await expect(maj).toHaveClass(/fv-majority-pass/);
        await expect(maj).toContainText('60% yes');

        await card.locator('.fv-threshold-sel').selectOption('absolute');
        await expect(maj).toHaveClass(/fv-majority-fail/);
        await expect(maj).toContainText('43% yes');
        await expect(maj).toContainText(/absolute/);

        await card.locator('.fv-threshold-sel').selectOption('three_quarters');
        await expect(maj).toHaveClass(/fv-majority-fail/);
        await expect(maj).toContainText('¾');

        await card.locator('.fv-threshold-sel').selectOption('simple');
        await expect(maj).toHaveClass(/fv-majority-pass/);
        await page.reload();
        await expect(page.locator('.fv-card', { hasText: 'Click keep' }).first().locator('.fv-threshold-sel')).toHaveValue('simple');
    });
});
