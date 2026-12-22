'use strict';

// The voice studio: a hidden page behind the token file. Recording itself needs a microphone, so the browser
// test covers what the page shows: the chapters, the beat text, the recorded marks from the server, and the
// controls' state before and after a take exists.

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { encodeWav } = require('../../src/lib/wav');

test.use({ storageState: { cookies: [], origins: [] } });

const TOKEN_FILE = path.resolve('data/e2e_STUDIO');
const TOKEN = 'e2e-studio-token';
const samples = new Float32Array(48000 * 2);
for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i / 15) * 0.4;

test.beforeAll(() => fs.writeFileSync(TOKEN_FILE, TOKEN + '\n'));
test.afterAll(() => fs.rmSync(TOKEN_FILE, { force: true }));

test('the page shows the Oslo chapters in Norwegian, the first beat text, progress, and a saved take marks its beat', async ({ page, request }) => {
    await page.goto(`/studio/${TOKEN}/?scenario=oslo&lang=no`);
    await expect(page.locator('#title')).toHaveText('Innspillingsstudio');
    await expect(page.locator('#chapters li')).toHaveCount(14);
    await expect(page.locator('#chapters li.current .beats button')).not.toHaveCount(0);
    await expect(page.locator('#card .text')).not.toBeEmpty();
    await expect(page.locator('#progress')).toContainText('av');
    await expect(page.locator('#rec')).toHaveText('Spill inn');
    await expect(page.locator('#save')).toBeDisabled();
    await expect(page.locator('#play')).toBeDisabled();

    const first = await page.locator('#card .where code').textContent();
    const put = await request.put(`/studio/${TOKEN}/takes/oslo/no/${first}`, { headers: { 'Content-Type': 'audio/wav' }, data: encodeWav(samples, 48000) });
    expect(put.ok()).toBeTruthy();
    await page.reload();
    await expect(page.locator('#progress')).toContainText('1 av');
    await expect(page.locator('#chapters li.current button[data-chapter]')).toHaveAttribute('data-chapter', '1');
    await page.locator('#chapters button[data-chapter="0"]').click();
    await expect(page.locator(`#chapters .beats button[data-file="${first}"]`)).toHaveClass(/rec/);
    await expect(page.locator('#chapters .count.done')).toHaveCount(1);
    await expect(page.locator('#status')).toContainText('Et opptak finnes på serveren');
    await expect(page.locator('#play')).toBeEnabled();
    await expect(page.locator('#status')).toContainText('Lengde 2.0 s');
});

test('English labels follow ?lang=en, and the garden scenario is selectable', async ({ page }) => {
    await page.goto(`/studio/${TOKEN}/?scenario=garden&lang=en`);
    await expect(page.locator('#title')).toHaveText('Recording studio');
    await expect(page.locator('#scenario')).toHaveValue('garden');
    await expect(page.locator('#rec')).toHaveText('Record');
    await page.selectOption('#lang', 'no');
    await expect(page).toHaveURL(/scenario=garden&lang=no/);
    await expect(page.locator('#rec')).toHaveText('Spill inn');
});

test('arrow keys move between beats, the chapter list jumps, and an unknown scenario falls back to the first one', async ({ page }) => {
    await page.goto(`/studio/${TOKEN}/?scenario=oslo&lang=no`);
    const first = await page.locator('#card .where code').textContent();
    await page.keyboard.press('ArrowRight');
    const second = await page.locator('#card .where code').textContent();
    expect(second).not.toBe(first);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#card .where code')).toHaveText(first);
    await page.locator('#chapters button[data-chapter="6"]').click();
    await expect(page.locator('#card .where code')).toHaveText('ch06-1.wav');
    await expect(page.locator('#card .cue')).toContainText('korte veiledningen');
    await page.goto(`/studio/${TOKEN}/?scenario=mars&lang=no`);
    await expect(page.locator('#scenario')).toHaveValue('garden');
});

test('a wrong token, and no token file at all, show the ordinary app shell like any unknown URL', async ({ page }) => {
    await page.goto(`/studio/not-the-token/`);
    await expect(page.locator('#user-area')).toBeAttached();
    await expect(page.locator('#chapters')).toHaveCount(0);
    fs.rmSync(TOKEN_FILE, { force: true });
    await page.goto(`/studio/${TOKEN}/`);
    await expect(page.locator('#user-area')).toBeAttached();
    await expect(page.locator('#chapters')).toHaveCount(0);
    fs.writeFileSync(TOKEN_FILE, TOKEN + '\n');
});
