'use strict';

// Basic markdown look in the reader (headings, bold, italic) without touching the
// stored text: the markers stay visible and a selection inside a formatted line
// still maps to the stored character offsets.

const { test, expect } = require('@playwright/test');
const path = require('path');
const { createDoc, AUTH_DIR } = require('./helpers');

test.use({ storageState: path.join(AUTH_DIR, 'alice.json') });

const TEXT = '# Heading one\nSome **bold** and *italic* words.\n#### Fourth level\nsnake_case_name stays and 2*3*4 too.\nBreak here<br>second half';

test('headings, bold and italic render with their markers kept, and offsets survive', async ({ page }) => {
    const docId = await createDoc('Markdown reader', TEXT);
    await page.goto(`/#/documents/${docId}`);
    const lines = page.locator('#doc-lines-container .line-text');
    await expect(lines).toHaveCount(5);
    await expect(lines.nth(0)).toHaveClass(/md-h1/);
    await expect(lines.nth(0)).toHaveText('# Heading one');
    await expect(lines.nth(1).locator('strong')).toHaveText('bold');
    await expect(lines.nth(1).locator('em')).toHaveText('italic');
    await expect(lines.nth(1)).toHaveText('Some **bold** and *italic* words.');
    await expect(lines.nth(2)).toHaveClass(/md-h4/);
    await expect(lines.nth(3).locator('strong, em')).toHaveCount(0);
    await expect(lines.nth(4).locator('br')).toHaveCount(1);
    await expect(lines.nth(4)).toHaveText('Break here<br>second half');

    await page.evaluate(() => {
        const em = document.querySelectorAll('#doc-lines-container .line-text')[1].querySelector('em');
        const range = document.createRange();
        range.setStart(em.firstChild, 0);
        range.setEnd(em.firstChild, 6);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.querySelector('#doc-lines-container').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.locator('#propose-btn').click();
    await expect(page.getByText('Selected range: chars 33–39')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.evaluate(() => {
        const line = document.querySelectorAll('#doc-lines-container .line-text')[4];
        const after = line.lastChild;
        const range = document.createRange();
        range.setStart(after, 0);
        range.setEnd(after, 6);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.querySelector('#doc-lines-container').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.locator('#propose-btn').click();
    await expect(page.getByText('Selected range: chars 117–123')).toBeVisible();
});
