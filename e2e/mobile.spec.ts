// Phone and tablet layouts: nothing scrolls sideways, and what the wide layout shows in
// columns is reachable from drawers. Same backend as editor.spec.ts.
import { test, expect, type Page, type Locator } from '@playwright/test';
import { readFileSync } from 'node:fs';

const dev = JSON.parse(readFileSync(process.env.DEV_JSON!, 'utf8'));
async function api(method: string, path: string, body?: unknown) {
	const r = await fetch(dev.api + '/v1' + path, {
		method,
		headers: { authorization: `Bearer ${dev.dan}`, 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const text = await r.text();
	return { status: r.status, body: text ? JSON.parse(text) : null };
}

/** A finger: press on `from`, hold, slide to (x, y) of `to` and lift (Chromium's real touch input). */
async function longPressDrag(page: Page, from: Locator, to: Locator, at: { x: number; y: number }) {
	const cdp = await page.context().newCDPSession(page);
	const a = (await from.boundingBox())!;
	const b = (await to.boundingBox())!;
	const start = { x: a.x + 40, y: a.y + a.height / 2 };
	const end = { x: b.x + at.x, y: b.y + at.y };
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
	await page.waitForTimeout(600);
	for (let i = 1; i <= 8; i++) {
		const p = { x: start.x + ((end.x - start.x) * i) / 8, y: start.y + ((end.y - start.y) * i) / 8 };
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
		await page.waitForTimeout(30);
	}
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await cdp.detach();
}

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function noSideScroll(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
}

test.describe('phone', () => {
	test.use(phone);

	test('a tap on a bead id opens the pop-up; a second tap opens the bead', async ({ page }) => {
		// editor.spec.ts wrote dv-pay into spec/design.md.
		await page.goto('/s/library/view/spec/design.md');
		await page.waitForLoadState('networkidle');
		const link = page.locator('.doc a.bead-link[data-bead="dv-pay"]');
		await link.tap();
		await expect(page.locator('.bead-pop')).toContainText('Take payments');
		await expect(page).toHaveURL(/\/view\/spec\/design\.md/);
		await noSideScroll(page);
		await page.locator('.bead-pop').getByRole('button', { name: 'Open' }).tap();
		await expect(page).toHaveURL(/\/edit\/spec\/design\.md\?bead=dv-pay/);
	});

	test('the document board scrolls sideways inside itself, not the page', async ({ page }) => {
		await page.goto('/s/library/edit/spec/design.md?view=board');
		const board = page.locator('.board');
		await expect(board.getByLabel('Checkout: In progress')).toContainText('Take payments');
		await expect(board.locator('.lane-head .sec', { hasText: 'Checkout' })).toBeInViewport();
		await noSideScroll(page);
		expect(await board.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
		await expect(page.getByRole('button', { name: 'Full width' })).toBeHidden();
	});

	test('the graph fits the screen and opens a bead on tap', async ({ page }) => {
		await page.goto('/s/library/edit/spec/design.md?view=board&blayout=graph');
		// Closed beads are folded into a stack (board v2); a tap shows them.
		await page.locator('[data-stack]').tap();
		await expect(page.locator('.bead-node')).toHaveCount(5);
		await noSideScroll(page);
		await page.locator('.bead-node[data-bead="dv-ref"]').tap();
		await expect(page.locator('aside.side .bead-view h3')).toContainText('Refunds');
	});

	test('pages fit the screen', async ({ page }) => {
		for (const url of ['/s/library/board', '/s/library/board?pview=graph', '/s/library/board?pview=epics', '/s/library/board?pview=gaps', '/sets', '/s/demo', '/s/demo/history', '/s/demo/changes/1', '/search?q=design', '/s/library/view/spec/design.md', '/s/library/edit/spec/design.md']) {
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

	test('drag to organize by touch: long press, slide, lift', async ({ page }) => {
		const tree = await api('GET', '/sets/library/tree?ref=main');
		await api('POST', '/sets/library/commits', {
			branch: 'main',
			base_commit: tree.body.commit,
			message: 'Two to drag by touch',
			changes: [
				{ op: 'put', path: 'spec/tt-one.md', content: '# Touch one\n' },
				{ op: 'put', path: 'spec/tt-two.md', content: '# Touch two\n' }
			]
		});
		await page.goto('/s/library/edit/spec/design.md');
		await page.waitForLoadState('networkidle');
		const nav = page.getByRole('navigation', { name: 'Documents' });
		const row = (p: string) => nav.locator(`.row.file[data-file="${p}"]`);
		// Opens the drawer if it's closed, and waits until it has slid in.
		const openTree = async () => {
			if (!(await nav.isVisible())) await page.getByRole('button', { name: 'Documents', exact: true }).click();
			await expect.poll(async () => (await nav.boundingBox())?.x).toBe(0);
		};
		await openTree();
		await expect(row('spec/tt-two.md')).toBeVisible();

		// Two onto the top edge of One: before it.
		await longPressDrag(page, row('spec/tt-two.md'), row('spec/tt-one.md'), { x: 40, y: 3 });
		await expect
			.poll(async () => (await api('GET', '/sets/library/files/docver.yaml?ref=main')).body?.content ?? '', { timeout: 15_000 })
			.toMatch(/tt-two\.md, tt-one\.md/);
		await expect(page).toHaveURL(/spec\/design\.md/); // lifting the finger opened nothing

		// Two onto the Research heading: moved there.
		await openTree();
		await longPressDrag(page, row('spec/tt-two.md'), nav.locator('.head', { hasText: 'Research' }), { x: 30, y: 8 });
		await expect.poll(async () => (await api('GET', '/sets/library/files/research/tt-two.md?ref=main')).status, { timeout: 15_000 }).toBe(200);

		// A plain tap still opens a document (once the tree shows the move: until then
		// it is being drawn again, and a tap can land on a row on its way out).
		await openTree();
		await expect(row('research/tt-two.md')).toBeVisible();
		await row('spec/tt-one.md').locator('a').tap();
		await expect(page).toHaveURL(/spec\/tt-one\.md/);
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
