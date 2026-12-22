// Phone and tablet layouts: nothing scrolls sideways, and what the wide layout shows in
// columns is reachable from drawers. Same backend as editor.spec.ts.
import { test, expect, type Page } from '@playwright/test';

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function noSideScroll(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
}

test.describe('phone', () => {
	test.use(phone);

	test('pages fit the screen', async ({ page }) => {
		for (const url of ['/sets', '/s/demo', '/s/demo/history', '/s/demo/changes/1', '/search?q=design', '/s/library/view/spec/design.md', '/s/library/edit/spec/design.md']) {
			await page.goto(url);
			await page.waitForLoadState('networkidle');
			await noSideScroll(page);
		}
	});

	test('editor: documents and panel drawers', async ({ page }) => {
		// Other tests edit these documents: pick whatever heading and document there are.
		await page.goto('/s/library/edit/spec/design.md');
		await page.waitForLoadState('networkidle');
		const tree = page.getByRole('navigation', { name: 'Documents' });
		const side = page.getByRole('complementary', { name: 'About this document' });
		await expect(page.locator('.cm-content')).toBeVisible();
		await expect(tree).toBeHidden();
		await expect(side).toBeHidden();

		// The panel: the outline jumps to a heading and closes the drawer.
		await page.getByRole('button', { name: /^Panel/ }).click();
		await expect(side).toBeVisible();
		await side.locator('button.h').last().click();
		await expect(side).toBeHidden();

		// The uncommitted-edits pill is hidden here; History lives in the panel's tabs.
		await page.getByRole('button', { name: /^Panel/ }).click();
		await side.getByRole('tab', { name: 'History' }).click();
		await expect(side.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
		await page.getByRole('button', { name: 'Close' }).click({ position: { x: 10, y: 400 } });
		await expect(side).toBeHidden();

		// The documents list opens another document.
		await page.getByRole('button', { name: 'Documents', exact: true }).click();
		await expect(tree).toBeVisible();
		const other = tree.locator('a[title="spec/requirements.md"]');
		await other.click();
		await expect(page).toHaveURL(/spec\/requirements\.md/);
		await expect(page.getByRole('navigation', { name: 'Documents' })).toBeHidden();
		await noSideScroll(page);
	});

	test('read view: contents behind a button', async ({ page }) => {
		await page.goto('/s/library/view/spec/design.md');
		await page.waitForLoadState('networkidle'); // hydrated: the button works
		const docs = page.getByText('Documents', { exact: true });
		await expect(docs).toBeHidden();
		await page.getByRole('button', { name: 'Contents' }).click();
		await expect(docs).toBeVisible();
		await page.getByRole('link', { name: 'spec/requirements.md' }).click();
		await expect(page).toHaveURL(/spec\/requirements\.md/);
	});
});

test('tablet: the documents stay, the panel is a drawer', async ({ page }) => {
	await page.setViewportSize({ width: 900, height: 1000 });
	await page.goto('/s/library/edit/spec/design.md');
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('navigation', { name: 'Documents' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Documents', exact: true })).toBeHidden();
	const side = page.getByRole('complementary', { name: 'About this document' });
	await expect(side).toBeHidden();
	await page.getByRole('button', { name: /^Panel/ }).click();
	await expect(side).toBeVisible();
	await page.getByRole('button', { name: 'Close' }).click({ position: { x: 10, y: 500 } });
	await expect(side).toBeHidden();
});
