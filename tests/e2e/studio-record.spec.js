'use strict';

// The voice studio's recording path in Chromium with a fake microphone (the `studio` Playwright project): play a
// stored take first (which creates the audio context without the recorder), then record, stop, save, and move on.
// Firefox cannot fake a microphone, so this spec runs only in that project.

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { encodeWav, wavInfo } = require('../../src/lib/wav');

test.use({ storageState: { cookies: [], origins: [] } });

const TOKEN_FILE = path.resolve('data/e2e_STUDIO');
const TAKES_DIR = path.resolve('data/e2e_studio');
const TOKEN = 'e2e-studio-record-token';

test.beforeAll(() => {
    fs.writeFileSync(TOKEN_FILE, TOKEN + '\n');
    fs.rmSync(TAKES_DIR, { recursive: true, force: true });
});
test.afterAll(() => fs.rmSync(TOKEN_FILE, { force: true }));

test('play a server take, then record, stop, save: the take is stored as 48 kHz mono 16-bit and the page moves to the next beat', async ({ page, request }) => {
    const samples = new Float32Array(48000);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i / 12) * 0.3;
    const put = await request.put(`/studio/${TOKEN}/takes/garden/en/ch00-1.wav`, { headers: { 'Content-Type': 'audio/wav' }, data: encodeWav(samples, 48000) });
    expect(put.ok()).toBeTruthy();

    await page.goto(`/studio/${TOKEN}/?scenario=garden&lang=en`);
    await page.locator('#chapters button[data-chapter="0"]').click();
    await expect(page.locator('#card .where code')).toHaveText('ch00-1.wav');
    await page.locator('#play').click();
    await expect(page.locator('#play')).toHaveText('Stop playback');
    await expect(page.locator('#play')).toHaveText('Play', { timeout: 5000 });

    await page.keyboard.press('ArrowRight');
    const file = await page.locator('#card .where code').textContent();
    expect(file).not.toBe('ch00-1.wav');
    await page.locator('#rec').click();
    await expect(page.locator('#rec')).toHaveClass(/on/);
    await expect(page.locator('#rec')).toHaveText('Stop');
    await page.waitForTimeout(1500);
    await page.locator('#rec').click();
    await expect(page.locator('#rec')).toHaveText('Record');
    await expect(page.locator('#status')).toContainText('Length');
    await expect(page.locator('#save')).toBeEnabled();
    await expect(page.locator('#download')).toBeVisible();

    await page.locator('#rec').click();
    await expect(page.locator('#rec')).toHaveClass(/on/);
    await page.waitForTimeout(800);
    await page.locator('#rec').click();
    await expect(page.locator('#save')).toBeEnabled();

    await page.locator('#save').click();
    await expect(page.locator('#status')).toContainText('Saved on the server');
    await expect(page.locator('#progress')).toContainText('2 of');
    await expect(page.locator('#card .where code')).not.toHaveText(file);

    const stored = fs.readFileSync(path.join(TAKES_DIR, 'garden', 'en', file));
    const info = wavInfo(stored);
    expect(info.rate).toBe(48000);
    expect(info.channels).toBe(1);
    expect(info.duration).toBeGreaterThan(1);
    expect(info.duration).toBeLessThan(4);
    const listed = await (await request.get(`/studio/${TOKEN}/takes.json?scenario=garden&lang=en`)).json();
    expect(Object.keys(listed.takes).sort()).toEqual(['ch00-1.wav', file].sort());
});
