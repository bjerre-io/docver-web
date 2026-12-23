// The installable app (changes/installable-app.md): the manifest, its icons and the
// offline page are plain static files; the shortcuts go to the last set.
import { test, expect } from '@playwright/test';

test('installable app: manifest, icons, head tags, offline page, shortcuts', async ({ page, request }) => {
	const m = await request.get('/manifest.webmanifest');
	expect(m.ok()).toBeTruthy();
	const man = await m.json();
	expect(man).toMatchObject({ name: 'docver', start_url: '/', scope: '/', display: 'standalone' });
	const sizes = man.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}/${i.purpose}`);
	expect(sizes).toEqual(expect.arrayContaining(['192x192/any', '512x512/any', '512x512/maskable']));
	for (const i of [...man.icons, { src: '/icons/apple-touch-icon.png' }]) {
		const r = await request.get(i.src);
		expect(r.ok(), i.src).toBeTruthy();
	}
	const off = await request.get('/offline.html');
	expect(await off.text()).toContain("You're offline");

	await page.goto('/s/demo');
	await page.waitForLoadState('networkidle');
	await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
	await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
	// No service worker under vite dev: it is registered by production builds only.
	expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))).toBe(0);

	// The shortcuts: the last set (demo, from the visit above) and its board or activity.
	await page.goto('/board');
	await expect(page).toHaveURL(/\/s\/demo\/board$/);
	await page.goto('/activity');
	await expect(page).toHaveURL(/\/s\/demo\/activity$/);
});
