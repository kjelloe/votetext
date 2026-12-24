'use strict';

// Lockdown (scripts/lockdown.sh): while the MAINTENANCE file exists every page is
// the bilingual 503 notice and /healthz still answers; removing it reopens the site.

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

test.use({ storageState: { cookies: [], origins: [] } });

test('the MAINTENANCE file closes the site with the bilingual notice and reopens it when removed', async ({ page }) => {
    const file = path.resolve('data/e2e_MAINTENANCE');
    fs.writeFileSync(file, 'e2e');
    try {
        const res = await page.goto('/');
        expect(res.status()).toBe(503);
        await expect(page.locator('h1', { hasText: 'Nettstedet er nede for vedlikehold' })).toBeVisible();
        await expect(page.locator('h1[lang="en"]')).toHaveText('The site is down for maintenance');
        await expect(page.locator('.note')).toContainText('e2e');
        expect((await page.request.get('/api/auth/me')).status()).toBe(503);
        expect((await page.request.get('/healthz')).ok()).toBeTruthy();
    } finally {
        fs.rmSync(file, { force: true });
    }
    await page.goto('/#/login');
    await page.reload();
    await expect(page.locator('#send-btn')).toBeVisible();
});
