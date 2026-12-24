'use strict';

// US-1 beyond the happy path: an empty address, Verify without a code, a wrong
// code, the right code, the name in the header, editing the profile, logging out.

const { test, expect } = require('@playwright/test');

test.use({ storageState: { cookies: [], origins: [] } });

test('wrong code refused, Verify needs a code, profile rename updates the header, logout returns to the login card', async ({ page, request }) => {
    const email = 'playwright-auth@e2e.test';
    await page.goto('/#/login');
    await page.locator('#send-btn').click();
    await expect(page.locator('#email-err')).toHaveText('Valid email required');

    await page.locator('#email-input').fill(email);
    await page.locator('#send-btn').click();
    await expect(page.locator('#otp-email')).toHaveText(email);

    await page.locator('#verify-btn').click();
    await expect(page.locator('#otp-err')).toHaveText('Code required');

    const otpRes = await request.get(`http://localhost:3001/api/auth/test-otp?email=${encodeURIComponent(email)}`);
    test.skip(!otpRes.ok(), 'OTP debug endpoint not available — the server must run with NODE_ENV=test (see global-setup.js)');
    const { code } = await otpRes.json();

    await page.locator('#otp-input').fill(code === '000000' ? '111111' : '000000');
    await expect(page.locator('#otp-err')).toHaveText('Invalid or expired code');
    await expect(page.locator('#verify-btn')).toBeEnabled();
    await expect(page.locator('#verify-btn')).toHaveText('Verify');

    await page.locator('#otp-input').fill(code);
    await page.getByRole('button', { name: /skip/i }).click();
    await expect(page).toHaveURL(/#\/documents$/);
    await expect(page.locator('#user-name-display')).toHaveText('playwright-auth');

    await page.goto('/#/profile');
    await page.locator('#profile-name').fill('Pia Profile');
    await page.locator('#profile-org').fill('Profile Org');
    await page.locator('#save-profile-btn').click();
    await expect(page.locator('#profile-ok')).toBeVisible();
    await expect(page.locator('#user-name-display')).toHaveText('Pia Profile');
    await page.reload();
    await expect(page.locator('#profile-name')).toHaveValue('Pia Profile');
    await expect(page.locator('#profile-org')).toHaveValue('Profile Org');

    await page.locator('#logout-btn').click();
    await expect(page).toHaveURL(/#\/login$/);
    await expect(page.locator('#send-btn')).toBeVisible();
    await expect(page.locator('#user-menu')).toBeHidden();
    await page.goto('/#/documents');
    await expect(page.locator('#send-btn')).toBeVisible();
});

test('the login card links the tutorial videos the server ships, and nothing when there are none', async ({ page, request }) => {
    const body = await (await request.get('http://localhost:3001/api/auth/config')).json();
    const cfg = body.config || body;
    await page.goto('/#/login');
    await expect(page.locator('#send-btn')).toBeVisible();
    const links = page.locator('.login-tutorial a');
    if (cfg.tutorial_videos && cfg.tutorial_videos.length) {
        await expect(links).toHaveCount(cfg.tutorial_videos.length);
        await expect(links.first()).toHaveAttribute('href', /^\/video\//);
        await expect(links.first()).toHaveAttribute('target', '_blank');
    } else {
        await expect(page.locator('.login-tutorial')).toHaveCount(0);
    }
});

test('the skip link moves focus into the main area without changing the route', async ({ page }) => {
    await page.goto('/#/login');
    await expect(page.locator('#send-btn')).toBeVisible();
    await page.locator('#skip-link').focus();
    await expect(page.locator('#skip-link')).toBeFocused();
    await expect(page.locator('#skip-link')).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/login$/);
    await expect(page.locator('#app-main')).toBeFocused();
    await expect(page.locator('#send-btn')).toBeVisible();
});
