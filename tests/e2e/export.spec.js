'use strict';

// UC-31: the Export menu in the document header — proposals as CSV in the
// programme committee's column form (all, or mine) and the text as markdown for admins.

const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { apireq, aliceCookie, bobCookie, createDoc, createVariant, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

const TEXT = 'Line one text.\nLine two text.\nLine three.';
let docId;

test.beforeAll(async () => {
    docId = await createDoc('Export doc', TEXT);
    await createVariant(docId, { char_start: 0, char_end: 8, new_text: 'First line', title: 'Alice change', rationale: 'Because "one" is vague' });
    await apireq('POST', `/documents/${docId}/access`, { body: { email: 'bob@e2e.test', access_level: 'proposer' }, cookie: aliceCookie() });
    await apireq('POST', `/documents/${docId}/variants`, { body: { operation: 'insert', char_start: 29, char_end: 29, new_text: 'More.', title: 'Bob addition', rationale: 'r' }, cookie: bobCookie() });
});

async function downloaded(page, item) {
    await page.locator('#doc-export-btn').click();
    const dl = page.waitForEvent('download');
    await page.locator(`#doc-export-menu [data-export="${item}"]`).click();
    const d = await dl;
    return { name: d.suggestedFilename(), body: fs.readFileSync(await d.path(), 'utf8') };
}

test('All proposals, My proposals and Text as markdown download what they say', async ({ page }) => {
    await page.goto(`/#/documents/${docId}`);
    await expect(page.locator('#doc-export-menu')).toBeHidden();
    await page.locator('#doc-export-btn').click();
    await expect(page.locator('#doc-export-menu .menu-item')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(page.locator('#doc-export-menu')).toBeHidden();

    const all = await downloaded(page, 'all');
    expect(all.name).toBe('Export_doc_proposals.csv');
    const lines = all.body.replace(/^﻿/, '').split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^"Jeg sender inn forslag som";"Ditt navn \/ navn på forslagsstillere";"Din forening";"Jeg sender inn forslag på vegne av";"Kapittel i programmet \(oppgi kun hovedkapittel\)";"Type endring";"Fra linje nummer";"Til linje nummer";"Skriv inn ditt endringsforslag";"Eventuell begrunnelse til redaksjonskomiteen"/);
    expect(lines[1]).toContain('"Enkeltmedlem(mer)";"Alice');
    expect(lines[1]).toContain('"Meg selv";"Export doc";"Endre";"1";"1";"Endre fra: ""Line one"" til: ""First line""";"Because ""one"" is vague"');
    expect(lines[2]).toContain('"Legge til";"2";"";"More.";"r"');

    const mine = await downloaded(page, 'mine');
    expect(mine.name).toBe('Export_doc_my_proposals.csv');
    const myLines = mine.body.replace(/^﻿/, '').split('\r\n');
    expect(myLines).toHaveLength(2);
    expect(myLines[1]).toContain('First line');

    const md = await downloaded(page, 'markdown');
    expect(md.name).toBe('Export_doc.md');
    expect(md.body).toBe(TEXT);
});

test('a proposer sees no markdown export', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: path.join(AUTH_DIR, 'bob.json') });
    const page = await ctx.newPage();
    await page.goto(`/#/documents/${docId}`);
    await page.locator('#doc-export-btn').click();
    await expect(page.locator('#doc-export-menu .menu-item')).toHaveCount(2);
    await expect(page.locator('#doc-export-menu [data-export="markdown"]')).toHaveCount(0);
    await ctx.close();
});
