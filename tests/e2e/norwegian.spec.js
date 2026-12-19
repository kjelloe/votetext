'use strict';

// Phase L — the proposing flow in Norwegian (vt_lang=no in localStorage, as the header toggle stores it)

const { test, expect } = require('@playwright/test');
const path = require('path');
const { createDoc, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

let docId;

test.beforeAll(async () => {
    docId = await createDoc('Norsk dokument', 'Første linje i teksten.\nAndre linje i teksten.\nTredje linje i teksten.');
});

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('vt_lang', 'no'));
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

test('the header, the sidebar and the propose modal are in Norwegian, and a proposal is submitted', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'no');
    await expect(page.locator('#app-nav')).toContainText('Dokumenter');
    await expect(page.locator('#app-nav')).toContainText('Aktivitet');
    await expect(page.locator('#lang-toggle')).toHaveText('EN');
    await expect(page.locator('.doc-sidebar .sidebar-header').filter({ hasText: 'Forslag' })).toBeVisible();
    await expect(page.locator('#propose-btn')).toHaveText('Foreslå');
    await selectFirstWords(page, 6);
    await expect(page.locator('#sel-propose-btn')).toHaveText('Foreslå');
    await page.locator('#sel-propose-btn').click();
    await expect(page.locator('#modal-content')).toContainText('Foreslå endring');
    await expect(page.locator('#modal-content')).toContainText('Merket tekst');
    await expect(page.locator('#op-type option[value="delete"]')).toHaveText('Stryk');
    await expect(page.locator('#var-title')).toHaveAttribute('placeholder', 'Hva gjør denne endringen?');
    await page.locator('#new-text').fill('Fremste');
    await page.locator('#var-title').fill('Bytt første ord');
    await expect(page.locator('#propose-submit')).toHaveText('Send inn forslag');
    await page.locator('#propose-submit').click();
    await expect(page.locator('.toast')).toContainText('Forslag #1 lagt til');
    const card = page.locator('.variant-card', { hasText: 'Bytt første ord' });
    await expect(card.locator('.variant-card-meta')).toContainText('venter');
    await expect(card.locator('.variant-card-meta')).toContainText('linje 1');
    await expect(card.locator('.variant-card-meta')).toContainText('av Alice');
    await expect(card.locator('.variant-card-meta')).toContainText('akkurat nå');
    await expect(page.locator('.doc-sidebar .proposal-filter option[value="all"]')).toHaveText('Alle (1)');
    await expect(page.locator('#bottom-proposals-btn')).toHaveText('1 forslag');
});

test('the proposal page is in Norwegian and the header toggle switches back to English', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await page.locator('.variant-card', { hasText: 'Bytt første ord' }).click();
    await expect(page.locator('#back-to-doc-btn')).toHaveText('← Tilbake til dokumentet');
    await expect(page.locator('#vote-card')).toContainText('Stemmer');
    await expect(page.locator('.vote-btn[data-value="-1"]')).toContainText('Mot');
    await expect(page.locator('.vote-btn[data-value="0"]')).toContainText('Avstår');
    await expect(page.locator('#preview-context-btn')).toHaveText('Vis 3 linjer rundt');
    await expect(page.locator('#preview-goto-btn')).toHaveText('Gå til dokumentet ↗');
    await page.locator('#lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#lang-toggle')).toHaveText('NO');
    await expect(page.locator('#back-to-doc-btn')).toHaveText('← Back to document');
    await expect(page.locator('#app-nav')).toContainText('Documents');
    expect(await page.evaluate(() => localStorage.getItem('vt_lang'))).toBe('en');
});

test('L.2: the document list, the document header and the comments are Norwegian', async ({ page }) => {
    await page.goto('/#/documents');
    await expect(page.locator('.page-title')).toHaveText('Dokumenter');
    const card = page.locator('.doc-card', { hasText: 'Norsk dokument' });
    await expect(card.locator('.doc-card-meta')).toContainText('linjer');
    await expect(card.locator('.doc-card-meta')).toContainText('av Alice');
    await card.click();
    await expect(page.locator('#doc-settings-btn')).toHaveText('Innstillinger');
    await expect(page.locator('#doc-export-btn')).toHaveText('Eksporter');
    await expect(page.locator('.doc-sidebar')).toContainText('Om dokumentet');
    await page.locator('.variant-card', { hasText: 'Bytt første ord' }).click();
    await expect(page.locator('#comment-sort-bar')).toContainText('Eldste');
    await expect(page.locator('#comment-text')).toHaveAttribute('placeholder', 'Skriv en kommentar…');
    await expect(page.locator('#post-comment-btn')).toHaveText('Publiser kommentar');
    await page.locator('#comment-text').fill('En norsk kommentar');
    await page.locator('#post-comment-btn').click();
    await expect(page.locator('.comment', { hasText: 'En norsk kommentar' })).toContainText('akkurat nå');
    await page.goto('/#/activity');
    await expect(page.locator('.page-title')).toHaveText('Aktivitet');
    await expect(page.locator('.activity-list')).toContainText('kommenterte');
});

test('L.3: server messages arrive in Norwegian, the operation word keeps its own translation, and the choice survives a reload', async ({ page }) => {
    await page.goto('/#/variants/999999');
    await expect(page.locator('.alert-error')).toHaveText('Fant ikke forslaget');
    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-lines-container .line-text').first().waitFor();
    await selectFirstWords(page, 5);
    await page.locator('#sel-propose-btn').click();
    await expect(page.locator('#op-type option[value="delete"]')).toHaveText('Stryk');
    await page.locator('.modal-cancel').click();
    await page.locator('.variant-card', { hasText: 'Bytt første ord' }).click();
    await expect(page.locator('.delete-comment-btn').first()).toHaveText('Slett');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'no');
    await expect(page.locator('#back-to-doc-btn')).toHaveText('← Tilbake til dokumentet');
});

test.describe('signed out', () => {
    test.use({ storageState: { cookies: [], origins: [] } });
    test('L.2: the login card is Norwegian and the header toggle works before signing in', async ({ page }) => {
        await page.addInitScript(() => localStorage.setItem('vt_lang', 'no'));
        await page.goto('/#/login');
        await expect(page.locator('.login-card')).toContainText('Skriv inn e-postadressen din for å få en innloggingskode');
        await expect(page.locator('.login-card button.btn-primary').first()).toHaveText('Send kode');
        await expect(page.locator('#login-btn')).toHaveText('Logg inn');
        await page.locator('#lang-toggle').click();
        await expect(page.locator('.login-card button.btn-primary').first()).toHaveText('Send code');
        await expect(page.locator('#login-btn')).toHaveText('Log in');
    });
});

test('L.3: a server message with a number is translated through a pattern, and the share and export labels are Norwegian', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-lines-container .line-text').first().waitFor();
    await page.locator('#doc-export-btn').click();
    await expect(page.locator('#doc-export-menu')).toContainText('Alle forslag (CSV)');
    await expect(page.locator('#doc-export-menu')).toContainText('Mine forslag (CSV)');
    await page.keyboard.press('Escape');
    await selectFirstWords(page, 5);
    await page.locator('#sel-propose-btn').click();
    await page.locator('#new-text').fill('x');
    await page.locator('#var-title').fill('t'.repeat(201));
    await page.locator('#propose-submit').click();
    await expect(page.locator('#propose-err')).toHaveText('tittel er for lang (maks 200 tegn)');
    await page.locator('.modal-cancel').click();
    await page.locator('.variant-card', { hasText: 'Bytt første ord' }).click();
    await page.locator('#share-variant-btn').click();
    await expect(page.locator('#modal-content')).toContainText('Delingslenke');
    await expect(page.locator('#share-copy-btn')).toHaveText('Kopier');
});

test('L.2: the supervisor review page is Norwegian', async ({ page }) => {
    const reviewDoc = await createDoc('Norsk gjennomgang', 'En linje å stemme over.\nEn linje til.');
    const { apireq, aliceCookie, setStatus } = require('./helpers');
    await apireq('POST', `/documents/${reviewDoc}/variants`, { body: { char_start: 0, char_end: 2, operation: 'replace', new_text: 'Én', title: 'Norsk forslag' }, cookie: aliceCookie() });
    await setStatus(reviewDoc, 'voting');
    await page.goto(`/#/documents/${reviewDoc}/review`);
    await expect(page.locator('.review-toolbar')).toContainText('Forslag');
    await expect(page.locator('.review-toolbar a[href$="/conflicts"]')).toHaveText('Løs konflikter');
    await expect(page.locator('#rsort-line')).toHaveText('Linje');
    await expect(page.locator('.review-toolbar')).toContainText('Skjul uten stemmer');
    await expect(page.locator('.doc-text-header .status-badge')).toHaveText('avstemning');
});
