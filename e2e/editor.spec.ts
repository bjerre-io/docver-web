// Needs: the docver dev backend (DEV_JSON: its info file, set "demo" with an accepted
// change 1 and a branch feature/caching, and the direct set "library") and `DOCVER_DEV=1 vite dev` signed in as dan.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const dev = JSON.parse(readFileSync(process.env.DEV_JSON!, 'utf8'));
const branch = 'feature/caching';
const editURL = (p: string) => `/s/demo/edit/${p}?branch=${encodeURIComponent(branch)}`;

async function api(token: string, method: string, path: string, body?: unknown) {
	const r = await fetch(dev.api + '/v1' + path, {
		method,
		headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const text = await r.text();
	return { status: r.status, body: text ? JSON.parse(text) : null };
}

async function typeAtEnd(page: Page, text: string) {
	await page.locator('.cm-content').click();
	await page.keyboard.press('Control+End');
	// insertText: no auto-indent, so fences and paragraphs land as written.
	await page.keyboard.insertText(text);
}

const status = (page: Page) => page.locator('.status');

async function discardMine(page: Page) {
	await page.locator('.versions summary').click();
	await page.getByRole('button', { name: 'Discard my uncommitted edits' }).click();
}

// The editor opens alone (formatted); these tests read the preview pane beside it.
async function split(page: Page) {
	await page.getByRole('button', { name: 'Side by side', exact: true }).click();
}

test('type, autosave a draft, preview, Mermaid, commit', async ({ page }) => {
	await page.goto(editURL('spec/design.md'));
	await expect(page.locator('.cm-editor')).toBeVisible();
	await split(page);
	await typeAtEnd(page, '\n\nA paragraph typed in the browser.\n');
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });
	const drafts = await api(dev.dan, 'GET', `/sets/demo/drafts?branch=${encodeURIComponent(branch)}`);
	expect(drafts.body.mine.map((d: any) => d.path)).toEqual(['spec/design.md']);
	await expect(page.locator('.preview-pane .doc')).toContainText('A paragraph typed in the browser.');

	await typeAtEnd(page, '\n```mermaid\nflowchart LR\n  Web --> Docver\n```\n');
	await expect(page.locator('.preview-pane figure.mermaid svg').last()).toBeVisible({ timeout: 30_000 });

	// Mod-s: commit with a message.
	await page.keyboard.press('Control+s');
	await page.getByPlaceholder('What changed (optional)').fill('Typed in the browser');
	await page.keyboard.press('Enter');
	await expect(page.getByText(/Committed [0-9a-f]{7}/)).toBeVisible({ timeout: 30_000 });
	const file = await api(dev.dan, 'GET', `/sets/demo/files/spec/design.md?ref=${encodeURIComponent(branch)}`);
	expect(file.body.content).toContain('A paragraph typed in the browser.');
	expect(file.body.content).toContain('Web --> Docver');
	const after = await api(dev.dan, 'GET', `/sets/demo/drafts?branch=${encodeURIComponent(branch)}`);
	expect(after.body.mine).toEqual([]);
});

test('a draft that cannot be saved is sent again with pauses, and at once when one comes back', async ({ page }) => {
	const FILE = /\/drafts\/file\?/;
	let sent = 0;
	await page.route(FILE, (r) => {
		if (r.request().method() !== 'PUT') return r.fallback();
		sent++;
		return r.fulfill({ status: 401, json: { title: 'Sign in again' } });
	});
	await page.goto(editURL('spec/design.md'));
	await expect(page.locator('.cm-editor')).toBeVisible();
	await typeAtEnd(page, '\n\nTyped while signed out.\n');
	await expect(status(page)).toHaveText(/Offline, \d+ edits? kept/, { timeout: 15_000 });
	await page.waitForTimeout(12_000); // again after 5 seconds, then after 10 more
	expect(sent).toBe(2);

	await page.unroute(FILE);
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 4000 });
	await discardMine(page);
});

test('lint marks a broken wiki link', async ({ page }) => {
	await page.goto(editURL('spec/design.md'));
	await split(page);
	await typeAtEnd(page, '\nSee [[no-such-doc]].\n');
	await expect(page.locator('.cm-lint-marker-error').first()).toBeVisible({ timeout: 10_000 });
	await expect(page.locator('.preview-pane .wikilink.broken')).toHaveText('no-such-doc');
	// Leave nothing behind for the next test.
	page.on('dialog', (d) => d.accept());
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });
	await discardMine(page);
	await expect(status(page)).toHaveText('Saved', { timeout: 10_000 });
	await expect(page.locator('.cm-content')).not.toContainText('no-such-doc');
});

test('the editor is formatted by default, and Markdown on request', async ({ page }) => {
	await page.goto(editURL('spec/design.md'));
	const content = page.locator('.cm-content');
	// Not focused yet: the frontmatter is a card, not YAML.
	await expect(content.locator('.cm-lp-frontmatter table.frontmatter')).toBeVisible();
	await expect(content).not.toContainText('doc_type:');

	await typeAtEnd(
		page,
		'\n## Formatted heading\n\nSome **bold** and [[overview]].\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\nLast line.'
	);
	// The cursor is on the last line, so everything above it is drawn formatted.
	await expect(content.locator('.cm-line.cm-lp-h2').last()).toHaveText('Formatted heading');
	await expect(content.locator('.cm-lp-strong').last()).toHaveText('bold');
	await expect(content.locator('.cm-lp-wiki').last()).toHaveText('overview');
	await expect(content.locator('.cm-lp-table table')).toBeVisible();
	await expect(content.locator('.cm-lp-mermaid svg').last()).toBeVisible({ timeout: 30_000 });

	// The cursor in an element shows that element's Markdown; the rest stays formatted.
	await content.locator('.cm-lp-strong').last().click();
	await expect(content).toContainText('Some **bold** and overview.');
	// A click on a [[link]] opens it; the arrow keys go into it to edit.
	await page.keyboard.press('End');
	for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
	await expect(content).toContainText('Some bold and [[overview]].');
	await page.keyboard.press('End');
	await content.locator('.cm-lp-wiki').last().click();
	await expect(page).toHaveURL(/\/edit\/spec\/overview\.md\?branch=feature%2Fcaching$/);
	await page.goBack();
	// Back again, with the edits made before following the link.
	await expect(page).toHaveURL(/\/edit\/spec\/design\.md\?/);
	await expect(content).toContainText('Formatted heading');

	// Markdown: the plain text, for this page only; a reload opens formatted again.
	await page.getByRole('button', { name: 'Markdown', exact: true }).click();
	await expect(content).toContainText('## Formatted heading');
	await expect(content).toContainText('| 1 | 2 |');
	await expect(content.locator('.cm-lp-widget')).toHaveCount(0);
	await page.reload();
	await expect(page.locator('.cm-content .cm-lp-frontmatter')).toBeVisible();

	// Leave nothing behind for the next test.
	page.on('dialog', (d) => d.accept());
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });
	await discardMine(page);
	await expect(status(page)).toHaveText('Saved', { timeout: 10_000 });
});

test('a draft whose file changed on the branch is merged', async ({ page }) => {
	await page.goto(editURL('spec/requirements.md'));
	await typeAtEnd(page, '\n\nDan wrote this.\n');
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });

	// Eve commits to the same file.
	const f = await api(dev.eve, 'GET', `/sets/demo/files/spec/requirements.md?ref=${encodeURIComponent(branch)}`);
	const tree = await api(dev.eve, 'GET', `/sets/demo/tree?ref=${encodeURIComponent(branch)}`);
	const c = await api(dev.eve, 'POST', '/sets/demo/commits', {
		branch,
		base_commit: tree.body.commit,
		message: "Eve's edit",
		changes: [{ op: 'put', path: 'spec/requirements.md', content: f.body.content + '\nEve wrote this.\n', blob_sha: f.body.blob_sha }]
	});
	expect(c.status).toBe(201);

	// Opening the file again finds the conflict and shows the merge view.
	await page.reload();
	await expect(page.getByText('This file changed since')).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('.cm-changedLine, .cm-deletedChunk').first()).toBeVisible();
	// Keep both: put Eve's line back, then finish.
	await typeAtEnd(page, '\nEve wrote this.\n');
	await page.getByRole('button', { name: 'Done merging' }).click();
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });
	const d = await api(dev.dan, 'GET', `/sets/demo/drafts?branch=${encodeURIComponent(branch)}`);
	expect(d.body.mine.find((x: any) => x.path === 'spec/requirements.md').status).toBe('clean');

	await page.keyboard.press('Control+s');
	await page.getByPlaceholder('What changed (optional)').fill('Merged with Eve');
	await page.keyboard.press('Enter');
	await expect(page.getByText(/Committed [0-9a-f]{7}/)).toBeVisible({ timeout: 30_000 });
	const after = await api(dev.dan, 'GET', `/sets/demo/files/spec/requirements.md?ref=${encodeURIComponent(branch)}`);
	expect(after.body.content).toContain('Dan wrote this.');
	expect(after.body.content).toContain('Eve wrote this.');
});

test('the read view draws Mermaid and copies Markdown', async ({ page }) => {
	await page.goto(`/s/demo/view/spec/design.md?ref=${encodeURIComponent(branch)}`);
	await expect(page.locator('figure.mermaid svg').first()).toBeVisible({ timeout: 30_000 });
	await page.getByRole('button', { name: 'Copy Markdown' }).click();
	const clip = await page.evaluate(() => navigator.clipboard.readText());
	expect(clip).toContain('A paragraph typed in the browser.');
	expect(clip).not.toMatch(/^---/); // frontmatter left out by default
});

test('pasting an image uploads it and inserts its fixed URL', async ({ page }) => {
	await page.goto(editURL('spec/design.md'));
	await page.locator('.cm-content').click();
	await page.keyboard.press('Control+End');
	await page.evaluate(() => {
		// A 1x1 GIF.
		const bytes = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='), (c) => c.charCodeAt(0));
		const dt = new DataTransfer();
		dt.items.add(new File([bytes], 'pixel.gif', { type: 'image/gif' }));
		document.querySelector('.cm-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
	});
	await expect(page.locator('.cm-content')).toContainText(/!\[pixel\]\(http:\/\/localhost:5173\/a\/[0-9a-f]{64}\.gif\)/, { timeout: 15_000 });
	page.on('dialog', (d) => d.accept());
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });
	await discardMine(page);
	await expect(status(page)).toHaveText('Saved', { timeout: 10_000 });
});

test('a direct set is edited in place on main', async ({ page }) => {
	// The read view of main offers Edit; the editor opens on main without a branch.
	await page.goto('/s/library/view/spec/overview.md');
	await page.getByRole('link', { name: 'Edit', exact: true }).click();
	await expect(page).toHaveURL(/\/s\/library\/edit\/spec\/overview\.md$/);
	await expect(page.locator('.cm-editor')).toBeVisible();
	await typeAtEnd(page, '\n\nWritten straight into main.\n');
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });
	await page.keyboard.press('Control+s');
	await page.getByPlaceholder('What changed (optional)').fill('Edited in place');
	await page.keyboard.press('Enter');
	await expect(page.getByText(/Committed [0-9a-f]{7}/)).toBeVisible({ timeout: 30_000 });
	const file = await api(dev.dan, 'GET', '/sets/library/files/spec/overview.md?ref=main');
	expect(file.body.content).toContain('Written straight into main.');
	// And it reads back on main.
	await page.goto('/s/library/view/spec/overview.md');
	await expect(page.locator('.doc')).toContainText('Written straight into main.');
	// Without a branch the editor goes to main too.
	await page.goto('/s/library/edit/spec/overview.md');
	await expect(page.locator('.cm-editor')).toBeVisible();
	// A reviewed set still refuses main.
	const r = await page.goto('/s/demo/edit/spec/design.md?branch=main');
	expect(r?.status()).toBe(400);
});

test('the workspace: tree, outline, links, organizing', async ({ page }) => {
	const tree = await api(dev.dan, 'GET', '/sets/library/tree?ref=main');
	const design = await api(dev.dan, 'GET', '/sets/library/files/spec/design.md?ref=main');
	await api(dev.dan, 'POST', '/sets/library/commits', {
		branch: 'main',
		base_commit: tree.body.commit,
		message: 'QA and research',
		changes: [
			{ op: 'put', path: 'spec/design.md', blob_sha: design.body.blob_sha,
				content: '---\ndoc_type: design\ntitle: Library design\nstatus: curated\n---\n# Design\n\nHow the library works.\n\n## Checkout\n\nPays.\n' },
			{ op: 'put', path: 'qa/checkout.md', content: '# Checkout QA\n\nSteps that verify [[design#Checkout]].\n' },
			{ op: 'put', path: 'research/providers.md', content: '# Payment providers\n\nWhich provider fits, per [[design]].\n' }
		]
	});

	// Search across sets.
	await page.goto('/search?q=provider');
	await expect(page.locator('.doclist')).toContainText('Payment providers');
	await expect(page.locator('.doclist')).toContainText('Which provider fits, per design.');

	// A set opens as its workspace; / reopens the last set.
	await page.goto('/s/library');
	await expect(page).toHaveURL(/\/s\/library\/edit\/[^?]+\.md$/);
	await page.goto('/');
	await expect(page).toHaveURL(/\/s\/library\/edit\//);

	// The tree: folders, documents by title.
	const nav = page.locator('nav.tree');
	await expect(nav.locator('.space', { hasText: 'QA' })).toBeVisible();
	await nav.getByRole('link', { name: 'Library design' }).click();
	await expect(page).toHaveURL(/\/s\/library\/edit\/spec\/design\.md$/);

	// Beside it: the outline, and in the Links tab who links here.
	const ctx = page.locator('aside.side .context');
	await expect(ctx.getByRole('button', { name: 'Checkout' })).toBeVisible();
	await page.getByRole('tab', { name: 'Links' }).click();
	await expect(ctx).toContainText('Verified by');
	await expect(ctx).toContainText('Cited by');
	await ctx.getByRole('link', { name: 'Checkout QA' }).click();
	await expect(page).toHaveURL(/\/edit\/qa\/checkout\.md$/);

	// A [[link]] in the document opens it, at the heading.
	await page.locator('.cm-content .cm-lp-wiki').first().click();
	await expect(page).toHaveURL(/\/edit\/spec\/design\.md#checkout$/);

	// Organize: move a document into another folder (committed at once).
	page.once('dialog', (d) => d.accept('research/old-providers.md'));
	const row = nav.locator('.row.file', { hasText: 'Payment providers' });
	await row.hover();
	await row.getByRole('button', { name: '⋯' }).click();
	await page.getByRole('button', { name: 'Rename or move…' }).click();
	await expect(nav.locator('a[title="research/old-providers.md"]')).toBeVisible({ timeout: 15_000 });
	const moved = await api(dev.dan, 'GET', '/sets/library/files/research/old-providers.md?ref=main');
	expect(moved.status).toBe(200);
	expect((await api(dev.dan, 'GET', '/sets/library/files/research/providers.md?ref=main')).status).toBe(404);
});

test('versions: uncommitted edits, commit from the panel, open, compare and restore', async ({ page }) => {
	await page.goto('/s/library/edit/spec/requirements.md');
	await expect(page.locator('.cm-editor')).toBeVisible();
	await expect(page.locator('button.pill')).toHaveText(/Live · all committed/);

	// An edit shows as uncommitted, and its changes can be marked in the editor.
	await typeAtEnd(page, '\n\nFirst requirement.\n');
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });
	await expect(page.locator('button.pill')).toHaveText(/1 uncommitted/);
	await page.locator('button.pill').click();
	const side = page.locator('aside.side');
	await side.getByRole('button', { name: 'Changes' }).click();
	await expect(page.getByText('Showing what changed since the committed version')).toBeVisible();
	await expect(page.locator('.cm-changedLine').first()).toBeVisible();

	// Commit from the panel.
	await side.getByPlaceholder('What changed (optional)').fill('First requirement');
	await side.getByRole('button', { name: 'Commit 1 file' }).click();
	await expect(page.getByText(/Committed [0-9a-f]{7}/)).toBeVisible({ timeout: 30_000 });
	await expect(page.locator('button.pill')).toHaveText(/all committed/);
	await expect(page.getByText('Showing what changed since')).toBeHidden();

	// History: the commit is there; the one before shows without it.
	await side.getByRole('tab', { name: 'History' }).click();
	await expect(side.locator('.c').first()).toContainText('First requirement');
	await side.locator('.c').nth(1).locator('button').click();
	await expect(page.getByText('An earlier version')).toBeVisible();
	await expect(page.locator('.version .doc')).not.toContainText('First requirement.');

	// Compare: the editor marks what changed since that version.
	await page.getByRole('button', { name: 'Compare with current' }).click();
	await expect(page.locator('.cm-editor')).toBeVisible();
	await expect(page.getByText(/Showing what changed since [0-9a-f]{7}/)).toBeVisible();
	await page.getByRole('button', { name: 'Done', exact: true }).click();

	// Restore it: a normal edit, then committed.
	await side.locator('.c').nth(1).locator('button').click();
	await page.getByRole('button', { name: 'Restore this version' }).click();
	await expect(page.locator('.cm-content')).not.toContainText('First requirement.');
	await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });
	await page.keyboard.press('Control+s');
	await page.getByPlaceholder('What changed (optional)').first().fill('Back to the template');
	await page.keyboard.press('Enter');
	await expect(page.locator('button.pill')).toHaveText(/all committed/, { timeout: 30_000 });
	await expect
		.poll(async () => (await api(dev.dan, 'GET', '/sets/library/files/spec/requirements.md?ref=main')).body.content, { timeout: 15_000 })
		.not.toContain('First requirement.');
});

test('spaces: sections in the sidebar, templates, organizing an older layout', async ({ page }) => {
	// Documents laid out the old way, at the top of the set.
	const tree = await api(dev.dan, 'GET', '/sets/library/tree?ref=main');
	await api(dev.dan, 'POST', '/sets/library/commits', {
		branch: 'main',
		base_commit: tree.body.commit,
		message: 'Old layout',
		changes: [
			{ op: 'put', path: 'caching.md', content: '---\ndoc_type: research\ntitle: Caching\n---\n# Caching\n' },
			{ op: 'put', path: 'api.md', content: '---\ndoc_type: design\ntitle: API\n---\n# API\n\nSee [[caching]].\n' }
		]
	});
	await page.goto('/s/library/edit/spec/overview.md');
	const nav = page.locator('nav.tree');
	for (const s of ['Spec', 'Research', 'Changes', 'QA']) await expect(nav.locator('.space', { hasText: s })).toBeVisible();
	await expect(nav.locator('.organize')).toContainText('2 documents are outside the spaces');

	page.once('dialog', (d) => {
		expect(d.message()).toContain('api.md  →  spec/api.md');
		expect(d.message()).toContain('caching.md  →  research/caching.md');
		d.accept();
	});
	await nav.getByRole('button', { name: 'Organize into spaces…' }).click();
	await expect(nav.locator('.organize')).toBeHidden({ timeout: 15_000 });
	await expect(nav.locator('a[title="spec/api.md"]')).toBeVisible();
	expect((await api(dev.dan, 'GET', '/sets/library/files/research/caching.md?ref=main')).status).toBe(200);

	// New in a space starts from its template.
	page.once('dialog', (d) => d.accept('changes/add-search'));
	await nav.locator('section', { has: page.locator('.space', { hasText: 'Changes' }) }).getByRole('button', { name: '+' }).click();
	await expect(page).toHaveURL(/\/edit\/changes\/add-search\.md$/);
	await expect(page.locator('.cm-content')).toContainText('Spec updates');
});

test('drag to organize: reorder within a space, move to another', async ({ page }) => {
	const tree = await api(dev.dan, 'GET', '/sets/library/tree?ref=main');
	await api(dev.dan, 'POST', '/sets/library/commits', {
		branch: 'main',
		base_commit: tree.body.commit,
		message: 'Two to drag',
		changes: [
			{ op: 'put', path: 'spec/aa-alpha.md', content: '# Alpha\n\nSee [[aa-beta]].\n' },
			{ op: 'put', path: 'spec/aa-beta.md', content: '# Beta\n' }
		]
	});
	await page.goto('/s/library/edit/spec/aa-alpha.md');
	const nav = page.locator('nav.tree');
	const row = (t: string) => nav.locator('.row.file', { hasText: t });
	const titles = async () => (await nav.locator('section').first().locator('.row.file a').allTextContents()).map((s) => s.trim());

	// Beta onto the top half of Alpha: before it.
	await expect(row('Beta')).toBeVisible();
	const box = (await row('Alpha').boundingBox())!;
	await row('Beta').dragTo(row('Alpha'), { targetPosition: { x: 20, y: 3 } });
	await expect.poll(titles).toEqual(expect.arrayContaining(['Beta', 'Alpha']));
	await expect.poll(async () => { const t = await titles(); return t.indexOf('Beta') < t.indexOf('Alpha'); }).toBe(true);
	await expect
		.poll(async () => (await api(dev.dan, 'GET', '/sets/library/files/docver.yaml?ref=main')).body?.content ?? '', { timeout: 15_000 })
		.toMatch(/spec: \[.*aa-beta\.md, aa-alpha\.md/);
	// The order file isn't a document in the sidebar.
	await expect(nav.locator('a[title="docver.yaml"]')).toHaveCount(0);
	expect(box.height).toBeGreaterThan(0);

	// Beta onto the Research header: moved there, and links to it still work.
	await row('Beta').dragTo(nav.locator('.head', { hasText: 'Research' }));
	await expect(nav.locator('a[title="research/aa-beta.md"]')).toBeVisible({ timeout: 15_000 });
	expect((await api(dev.dan, 'GET', '/sets/library/files/research/aa-beta.md?ref=main')).status).toBe(200);
	expect((await api(dev.dan, 'GET', '/sets/library/files/spec/aa-beta.md?ref=main')).status).toBe(404);
	await page.getByRole('tab', { name: 'Links' }).click();
	await expect(page.locator('aside.side .context')).toContainText('Beta'); // Alpha still links to it
});

test('work: a change moves through stages, a QA run is recorded, coverage shows', async ({ page }) => {
	const tree = await api(dev.dan, 'GET', '/sets/library/tree?ref=main');
	await api(dev.dan, 'POST', '/sets/library/commits', {
		branch: 'main',
		base_commit: tree.body.commit,
		message: 'Work to track',
		changes: [
			{ op: 'put', path: 'changes/add-search.md', content: '---\nstatus: proposed\n---\n\n# Add search\n\n## Affects\n\n[[design]]\n' },
			{ op: 'put', path: 'qa/zz-search.md', content: '# Search QA\n\n## Covers\n\n[[requirements]]\n\n## Runs\n' }
		]
	});
	const file = async (p: string) => (await api(dev.dan, 'GET', `/sets/library/files/${p}?ref=main`)).body?.content ?? '';
	const nav = page.locator('nav.tree');

	await page.goto('/s/library/edit/changes/add-search.md');
	const stage = page.locator('select.stage');
	await expect(stage).toHaveValue('proposed');
	await stage.selectOption('in-progress');
	await expect.poll(() => file('changes/add-search.md'), { timeout: 15_000 }).toContain('status: in-progress');
	await expect(nav.locator('.row.file', { hasText: 'Add search' }).locator('.stage')).toHaveText('In progress');

	// Done: the prompt points at the spec documents it links to, and it folds away.
	await stage.selectOption('done');
	const done = page.locator('.notice.done');
	await expect(done).toContainText('Bring the spec up to date');
	await expect(done.getByRole('link', { name: 'Library design' })).toBeVisible();
	await expect.poll(() => file('changes/add-search.md'), { timeout: 15_000 }).toContain('status: done');
	await expect(nav.locator('.row.file', { hasText: 'Add search' })).toHaveCount(0);
	await nav.getByRole('button', { name: /Show 1 done or dropped/ }).click();
	await expect(nav.locator('.row.file', { hasText: 'Add search' })).toBeVisible();

	// A QA run.
	await page.goto('/s/library/edit/qa/zz-search.md');
	await page.getByRole('button', { name: 'Record run…' }).click();
	await page.getByRole('button', { name: 'fail', exact: true }).click();
	await page.getByPlaceholder(/Note/).fill('no results for umlauts');
	await page.getByRole('button', { name: 'Record', exact: true }).click();
	await expect.poll(() => file('qa/zz-search.md'), { timeout: 15_000 }).toMatch(/## Runs\n\n- \d{4}-\d{2}-\d{2} · fail · dan — no results for umlauts\n$/);
	await expect(nav.locator('.row.file', { hasText: 'Search QA' }).locator('.run.fail')).toBeVisible();
	await expect(page.locator('.bar .run.fail')).toContainText('last run fail');

	// Coverage: spec documents no QA links to are listed under QA.
	const gap = nav.getByRole('button', { name: /spec documents? without QA/ });
	await expect(gap).toBeVisible();
	await gap.click();
	await expect(nav.locator('a.uncovered').first()).toBeVisible();
});

test('comments in the editor; a share link lets a guest comment; revoking ends it', async ({ page, browser }) => {
	await page.goto('/s/library/edit/spec/design.md');
	const line = page.locator('.cm-line', { hasText: 'How the library works.' });
	await line.click();
	await page.keyboard.press('Home');
	await page.keyboard.press('Shift+End');
	await page.getByRole('tab', { name: /Comments/ }).click();
	await page.getByRole('button', { name: 'Comment…' }).click();
	const panel = page.locator('aside.side .comments');
	await expect(panel.locator('.quote.static')).toHaveText('How the library works.');
	await panel.getByPlaceholder('Comment').fill('Which library?');
	await panel.getByRole('button', { name: 'Comment', exact: true }).click();
	await expect(panel.locator('article.thread')).toContainText('Which library?');
	await expect(page.locator('.cm-comment')).toHaveText('How the library works.');
	await expect(page.getByRole('tab', { name: 'Comments (1)' })).toBeVisible();

	// A share link, shown once.
	await panel.getByRole('button', { name: 'Make a link' }).click();
	const url = await panel.locator('.made input').inputValue();
	expect(url).toMatch(/\/shared\/[A-Za-z0-9_-]{30,}$/);

	// A guest: a fresh browser, never signed in.
	const guest = await (await browser.newContext()).newPage();
	await guest.goto(url);
	await expect(guest.locator('article.doc')).toContainText('How the library works.');
	await expect(guest.locator('mark.c')).toHaveText('How the library works.');
	await expect(guest.locator('aside')).toContainText('Which library?');
	await guest.locator('article.doc h2', { hasText: 'Checkout' }).evaluate((h) => {
		const r = document.createRange();
		r.selectNodeContents(h);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(r);
	});
	await expect(guest.locator('form .quote')).toHaveText('Checkout');
	await guest.getByPlaceholder('Your name').first().fill('Ann Guest');
	await guest.getByPlaceholder('Comment').fill('What does it cost?');
	await guest.getByRole('button', { name: 'Comment', exact: true }).click();
	await expect(guest.locator('.thread', { hasText: 'What does it cost?' })).toContainText('Ann Guest');
	await expect(guest.locator('mark.c', { hasText: 'Checkout' })).toBeVisible();

	// Back in the editor: the guest's comment, marked; resolve it; revoke the link.
	await page.reload();
	await page.getByRole('tab', { name: /Comments/ }).click();
	const theirs = panel.locator('article.thread', { hasText: 'What does it cost?' });
	await expect(theirs).toContainText('guest');
	await theirs.getByRole('button', { name: 'Resolve' }).click();
	await expect(page.getByRole('tab', { name: 'Comments (1)' })).toBeVisible();
	await expect(panel.locator('.link-row')).toContainText('1 comment');
	await panel.locator('.link-row').getByRole('button', { name: 'Revoke' }).click();
	await expect(panel.locator('.link-row')).toHaveCount(0);
	await guest.reload();
	await expect(guest.locator('body')).toContainText("This link doesn't work");
});

test('copy as reference: a heading in the outline, the document in the read view', async ({ page }) => {
	await page.goto('/s/library/edit/spec/design.md');
	const ctx = page.locator('aside.side .context');
	const row = ctx.locator('.hrow', { hasText: 'Checkout' });
	await row.hover();
	await row.getByRole('button', { name: 'ref' }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('docver:library/spec/design.md#checkout');
	await expect(row).toContainText('copied');

	// The server resolves what the editor copied.
	const r = await api(dev.dan, 'GET', '/resolve?ref=' + encodeURIComponent('docver:library/spec/design.md#checkout'));
	expect(r.status).toBe(200);
	expect(r.body.heading).toBe('Checkout');

	// The read view pins a tag and takes the #heading from the address.
	await page.goto('/s/demo/view/spec/design.md?ref=accepted/1#decisions');
	await page.waitForLoadState('networkidle'); // hydrated: the button works
	await page.getByRole('button', { name: 'Copy reference' }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('docver:demo/spec/design.md@accepted/1#decisions');
});

test('beads: the Beads tab and its filters, heading chips, task status, outline dots, sidebar progress, search', async ({ page }) => {
	// The dev backend seeds four beads into spec/design.md (Checkout and the whole
	// document); a task item for one of them.
	const tree = await api(dev.dan, 'GET', '/sets/library/tree?ref=main');
	const design = await api(dev.dan, 'GET', '/sets/library/files/spec/design.md?ref=main');
	await api(dev.dan, 'POST', '/sets/library/commits', {
		branch: 'main',
		base_commit: tree.body.commit,
		message: 'A plan item',
		changes: [{ op: 'put', path: 'spec/design.md', blob_sha: design.body.blob_sha,
			content: '---\ndoc_type: design\ntitle: Library design\nstatus: curated\n---\n# Design\n\nHow the library works.\n\n## Checkout\n\nPays through dv-pay; dv-zzz is no bead; `dv-ref` is code. Follows [[bead:zz-9q1]].\n\n* [ ] card form\n' }]
	});
	await page.goto('/s/library/edit/spec/design.md');
	// The outline's Checkout heading has a dot: it needs a rebase.
	const ctx = page.locator('aside.side .context');
	await expect(ctx.locator('.hrow', { hasText: 'Checkout' }).locator('.dot.rebase')).toBeVisible();
	// The Beads tab: its count, open beads by section, the changed one wants a rebase.
	const tab = page.getByRole('tab', { name: /^Beads/ });
	await expect(tab).toHaveText('Beads 2/4');
	await tab.click();
	const panel = page.locator('aside.side .beads-tab');
	await expect(panel.locator('.bead')).toHaveCount(2);
	await expect(panel.locator('.bead.in_progress')).toContainText('Take payments');
	await expect(panel.locator('.bead', { hasText: 'Refunds' }).locator('.drift')).toHaveText('⟲');
	// Closed ones too; then only what's ready. The filter is in the URL and survives a reload.
	await panel.getByRole('button', { name: '✓ closed' }).click();
	await expect(panel.locator('.bead')).toHaveCount(4);
	await expect(panel).toContainText('Whole document');
	await panel.getByRole('button', { name: 'ready', exact: true }).click();
	await expect(page).toHaveURL(/[?&]beads=open,in_progress,closed,ready/);
	await expect(panel.locator('.bead')).toHaveCount(1);
	await page.reload();
	await expect(page.getByRole('tab', { name: /^Beads/ })).toHaveAttribute('aria-selected', 'true');
	await expect(panel.locator('.bead')).toHaveCount(1);
	await expect(panel.locator('.bead')).toContainText('Refunds');
	await expect(panel).toContainText('3 hidden by the filters');
	await panel.getByRole('button', { name: 'clear' }).click();
	await expect(panel.locator('.bead')).toHaveCount(4);
	// The whole set, by document: a bead pointing nowhere is listed under its own heading.
	await panel.getByRole('radio', { name: 'This set' }).click();
	await expect(page).toHaveURL(/bscope=set/);
	await expect(panel.locator('.sec')).toHaveCount(2);
	await expect(panel.locator('.sec').last()).toContainText('Not in a document');
	await expect(panel.locator('.bead', { hasText: 'Tidy the build' })).toBeVisible();
	await panel.getByRole('radio', { name: 'This document' }).click();
	await expect(panel.locator('.bead', { hasText: 'Tidy the build' })).toHaveCount(0);
	// A row opens the bead view: text, labels, dependencies both ways; ?bead= in the URL.
	await panel.locator('.bead', { hasText: 'Refunds' }).getByRole('button', { name: /Refunds/ }).click();
	const view = page.locator('aside.side .bead-view');
	await expect(view.locator('h3')).toContainText('Refunds');
	await expect(view).toContainText('Refund a payment, whole or in part.');
	await expect(view.locator('.facts')).toContainText('payments');
	await expect(view).toContainText('spec/design.md › Checkout');
	await expect(page).toHaveURL(/[?&]bead=dv-ref/);
	await expect(view.locator('.dep-group', { hasText: 'Blocked by' })).toContainText('Take payments');
	// A dependency opens that bead, which shows the edge the other way.
	await view.locator('.dep-group', { hasText: 'Blocked by' }).getByRole('button', { name: /Take payments/ }).click();
	await expect(view.locator('h3')).toContainText('Take payments');
	await expect(view.locator('.dep-group', { hasText: 'Blocks' })).toContainText('Refunds');
	await expect(page).toHaveURL(/[?&]bead=dv-pay/);
	// Back to the list; ?bead= goes.
	await view.getByRole('button', { name: 'Back to the list' }).click();
	await expect(panel.locator('.bead')).toHaveCount(4);
	await expect(page).not.toHaveURL(/bead=/);
	// ?bead= on a document URL opens it, and /b/<id> lands on its section with it open.
	await page.goto('/s/library/edit/spec/design.md?bead=dv-ref');
	await expect(view.locator('h3')).toContainText('Refunds');
	await page.goto('/b/dv-pay');
	await expect(page).toHaveURL(/\/s\/library\/edit\/spec\/design\.md\?bead=dv-pay#checkout$/);
	await expect(view.locator('h3')).toContainText('Take payments');
	// A bead pointing nowhere has a page of its own.
	await page.goto('/b/dv-loose');
	await expect(page.locator('main .bead-view h3')).toContainText('Tidy the build');
	await expect(page.locator('main .bead-view')).toContainText('Nothing in docver: unplanned work.');
	await page.goto('/s/library/edit/spec/design.md');
	// Links have their own tab.
	await page.getByRole('tab', { name: 'Links' }).click();
	await expect(page.locator('aside.side .context h3').first()).toHaveText('Links to');
	// A chip after the heading in the editor, and the item's bead, closed on an open box.
	// The commit above reindexed the set, which recomputed drift against the seeded base
	// (abc, no such commit): both open Checkout beads read as changed.
	await expect(page.locator('.cm-bead-chip.rebase')).toHaveText('◐ 1  ○ 1  ✓ 1  ⟲ 2');
	await expect(page.locator('.cm-bead-chip.mismatch')).toHaveText('✓ dv-card');
	// A heading's chip opens the pop-up with its beads; one of them in full (what blocks
	// it, from the bead's edges); Open shows it in the Beads tab; Escape closes.
	await page.getByRole('tab', { name: 'Outline' }).click();
	const pop = page.locator('.bead-pop');
	await page.locator('.cm-bead-chip.rebase').click();
	await expect(pop).toContainText('3 beads');
	await pop.getByRole('button', { name: /Refunds/ }).click();
	await expect(pop).toContainText('Blocked by dv-pay Take payments');
	await expect(pop).toContainText('⟲ changed since it was planned');
	await pop.getByRole('button', { name: 'Open' }).click();
	await expect(pop).toHaveCount(0);
	await expect(page.locator('aside.side .bead-view h3')).toContainText('Refunds');
	await page.locator('.cm-bead-chip.rebase').click();
	await expect(pop).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(pop).toHaveCount(0);
	// Bead ids in the text are linked when the bead exists, not in code; [[bead:]] always.
	await expect(page.locator('.cm-bead-link[data-bead="dv-pay"]')).toHaveCount(1);
	await expect(page.locator('.cm-bead-link[data-bead="dv-ref"]')).toHaveCount(0);
	await expect(page.locator('.cm-bead-link')).toHaveCount(2);
	await expect(page.locator('.cm-bead-link[data-bead="zz-9q1"]')).toHaveText('zz-9q1');
	await expect(page.locator('.cm-lint-marker-error')).toHaveCount(0);
	await page.locator('.cm-bead-link[data-bead="dv-pay"]').hover();
	await expect(pop).toContainText('Take payments');
	await page.mouse.move(0, 0);
	await expect(pop).toHaveCount(0);
	// Doc | Board: the board replaces the document in the middle column, the tree and the
	// panel stay; ?view=board survives a reload and follows the tree's links.
	await page.getByRole('button', { name: 'Board', exact: true }).click();
	await expect(page).toHaveURL(/[?&]view=board/);
	const board = page.locator('.board');
	// Swimlanes per section, in document order: the whole document, then Checkout.
	await expect(board.locator('.lane-head .sec')).toHaveText(['§ Whole document', '§ Checkout']);
	await expect(board.locator('.col-head.closed')).toContainText('2');
	await expect(board.getByLabel('Checkout: Ready')).toContainText('Refunds');
	await expect(board.getByLabel('Checkout: In progress')).toContainText('Take payments');
	await expect(board.getByLabel('Checkout: Closed').locator('.card')).toHaveCount(1);
	await expect(board.getByLabel('Whole document: Closed')).toContainText('Write the library design');
	// A caret folds its lane.
	await board.getByRole('button', { name: 'Fold Whole document' }).click();
	await expect(board.getByLabel('Whole document: Closed')).toHaveCount(0);
	await board.getByRole('button', { name: 'Fold Whole document' }).click();
	await expect(board.getByLabel('Whole document: Closed')).toHaveCount(1);
	await expect(page.locator('.editor')).toBeHidden();
	await page.reload();
	await expect(page.locator('.board').getByLabel('Checkout: Ready')).toContainText('Refunds');
	await expect(page.locator('.tree a[title="spec/design.md"]')).toHaveAttribute('href', /\?view=board$/);
	await board.locator('.card', { hasText: 'Refunds' }).locator('button.main').click();
	await expect(page.locator('aside.side .bead-view h3')).toContainText('Refunds');
	await expect(board.locator('.card.open')).toContainText('Refunds');
	await page.getByRole('button', { name: 'Full width' }).click();
	await expect(page.locator('aside.side')).toBeHidden();
	await expect(page.locator('.tree')).toBeHidden();
	await page.getByRole('button', { name: 'Full width' }).click();
	await expect(page.locator('aside.side')).toBeVisible();
	// Graph: the blocks chain dv-loose (outside the document, faded) → dv-pay → dv-ref in
	// three columns, marked critical; closed beads folded into a stack until shown
	// (board v2, 3); the legend says what an arrow means; counts on the nodes; hover
	// lights the chain, a click traces it until Escape (board v2, 2); a node opens the bead.
	await page.getByRole('button', { name: 'Graph', exact: true }).click();
	await expect(page).toHaveURL(/blayout=graph/);
	const node = (id: string) => page.locator(`.bead-node[data-bead="${id}"]`);
	const stack = page.locator('[data-stack]');
	await expect(stack).toBeVisible();
	await expect(page.locator('.legend')).toContainText('B waits for A');
	const folded = await page.locator('.bead-node').count();
	expect(folded).toBeLessThan(5);
	await expect(stack).toContainText(`Closed (${5 - folded})`);
	await stack.click();
	await expect(page.locator('.bead-node')).toHaveCount(5);
	await expect(node('dv-loose')).toHaveClass(/outside/);
	await expect(node('dv-ref')).toHaveClass(/ready/);
	await expect(page.locator('.bead-node.critical')).toHaveCount(3);
	await expect(page.locator('.svelte-flow__edge.dep:not(.disc)')).toHaveCount(2);
	await expect(page.locator('.svelte-flow__edge.dep.from-open, .svelte-flow__edge.dep.from-in_progress, .svelte-flow__edge.dep.from-ready, .svelte-flow__edge.dep.from-blocked')).toHaveCount(2);
	await expect(node('dv-pay')).toContainText('waits for 1');
	await expect(node('dv-pay')).toContainText('unblocks 1');
	const x = async (id: string) => (await node(id).boundingBox())!.x;
	expect(await x('dv-loose')).toBeLessThan(await x('dv-pay'));
	expect(await x('dv-pay')).toBeLessThan(await x('dv-ref'));
	// Refunds is open in the panel from the Lists, so its chain is traced already.
	await page.mouse.move(5, 5); // off the bead that took the stack's place
	await expect(node('dv-ref')).toHaveClass(/traced/);
	await page.keyboard.press('Escape');
	await expect(page.locator('.bead-node.dim')).toHaveCount(0);
	await node('dv-pay').hover();
	await expect(node('dv-card')).toHaveClass(/dim/);
	await expect(node('dv-ref')).toHaveClass(/lit/);
	await page.mouse.move(5, 5);
	await expect(page.locator('.bead-node.dim')).toHaveCount(0);
	await node('dv-ref').click();
	await expect(page.locator('aside.side .bead-view h3')).toContainText('Refunds');
	await expect(node('dv-ref')).toHaveClass(/\bopen\b/);
	// Traced: the chain stays lit after the mouse leaves; Escape clears it.
	await page.mouse.move(5, 5);
	await expect(node('dv-ref')).toHaveClass(/traced/);
	await expect(node('dv-card')).toHaveClass(/dim/);
	await expect(node('dv-pay')).toHaveClass(/lit/);
	await page.keyboard.press('Escape');
	await expect(page.locator('.bead-node.dim')).toHaveCount(0);
	await page.locator('.legend').getByRole('button', { name: 'Fold closed beads' }).click();
	await expect(page.locator('.bead-node')).toHaveCount(folded);
	await page.reload();
	await expect(page.locator('.bead-node')).toHaveCount(folded);
	await page.getByRole('button', { name: 'Lists', exact: true }).click();
	await expect(page).not.toHaveURL(/blayout/);
	// A lane's section label goes back to the document at that heading.
	await board.locator('.lane-head .sec', { hasText: 'Checkout' }).click();
	await expect(page).not.toHaveURL(/view=board/);
	await expect(page.locator('.editor')).toBeVisible();
	await expect(page.locator('.cm-activeLine')).toContainText('Checkout');
	// The sidebar: 2 of 4 closed, behind the design.
	await expect(page.locator('.beads', { hasText: '2/4' })).toContainText('⟲');
	// The read view has the chip too.
	await page.goto('/s/library/view/spec/design.md');
	await expect(page.locator('.doc h2#checkout .bead-chip')).toHaveText('◐ 1  ○ 1  ✓ 1  ⟲ 2');
	// ... and links bead ids: to /b/<id>, with the status glyph, not in code.
	const link = page.locator('.doc a.bead-link[data-bead="dv-pay"]');
	await expect(link).toHaveAttribute('href', '/b/dv-pay');
	await expect(link).toHaveText('dv-pay◐');
	await expect(page.locator('.doc a.bead-link')).toHaveCount(2); // and [[bead:zz-9q1]]
	await expect(page.locator('.doc code', { hasText: 'dv-ref' }).locator('a')).toHaveCount(0);
	await link.hover();
	await expect(page.locator('.bead-pop')).toContainText('Take payments');
	await page.keyboard.press('Escape');
	await expect(page.locator('.bead-pop')).toHaveCount(0);
	// The keyboard: the chip is a button; focus opens the pop-up.
	await page.locator('.doc h2#checkout .bead-chip').focus();
	await expect(page.locator('.bead-pop')).toContainText('3 beads');
	await page.keyboard.press('Escape');
	// A bead id finds where it points.
	await page.goto('/search?q=dv-pay');
	await expect(page.locator('main')).toContainText('dv-pay: Take payments');
	await page.getByRole('link', { name: /spec\/design\.md › Checkout/ }).click();
	await expect(page).toHaveURL(/\/view\/spec\/design\.md#checkout$/);
});

test('the project board: lanes by epic or document, epics with progress, gaps, a bead beside it', async ({ page }) => {
	await page.goto('/s/library/board');
	await page.waitForLoadState('networkidle'); // the cards are server-rendered: wait for the page to take clicks
	const board = page.locator('.board');
	// By epic: Payments (its three Checkout beads), then the rest.
	await expect(board.locator('.lane-head .sec')).toHaveText(['Payments (dv-epic)', 'No epic']);
	await expect(board.locator('.col-head.open')).toContainText('0'); // the epic is the lane, not a card
	await expect(board.getByLabel('Payments (dv-epic): Ready')).toContainText('Refunds');
	await expect(board.getByLabel('Payments (dv-epic): In progress')).toContainText('Take payments');
	await expect(board.getByLabel('No epic: Ready')).toContainText('Tidy the build');
	// A card opens the bead beside the board; ?bead= survives a reload.
	await board.locator('.card', { hasText: 'Take payments' }).locator('button.main').click();
	await expect(page.locator('aside.side .bead-view h3')).toContainText('Take payments');
	await expect(page).toHaveURL(/[?&]bead=dv-pay/);
	await page.reload();
	await expect(page.locator('aside.side .bead-view h3')).toContainText('Take payments');
	// By document: its title links to it; beads pointing nowhere last.
	await page.getByLabel('Lanes').selectOption('doc');
	await expect(page).toHaveURL(/plane=doc/);
	await expect(board.locator('.lane-head .sec')).toHaveText([/^Library:? design$/, 'Not in docver']); // an earlier test retitles it
	await expect(board.locator('.lane-head a.sec')).toHaveAttribute('href', '/s/library/edit/spec/design.md');
	// Filters apply; the count says what they hide.
	await page.getByLabel('Filter by id or title').fill('refund');
	await expect(board.locator('.card')).toHaveCount(1);
	await expect(board).toContainText('5 hidden by the filters');
	await board.getByRole('button', { name: 'clear' }).click();
	await expect(board.locator('.card')).toHaveCount(6);
	// Graph: the epic collapsed to one node, its children's edges on it; a click
	// expands it into a box around its beads; its header collapses it.
	await page.getByRole('button', { name: 'Graph', exact: true }).click();
	await expect(page).toHaveURL(/pview=graph/);
	const epicNode = page.locator('.epic-node[data-epic="dv-epic"]');
	await expect(epicNode).toContainText('1/3');
	await page.locator('[data-stack]').click(); // show the closed beads too
	await expect(page.locator('.bead-node')).toHaveCount(2); // dv-doc, dv-loose
	await expect(page.locator('.svelte-flow__edge.dep:not(.disc)')).toHaveCount(1); // dv-loose blocks the epic (dv-pay)
	await epicNode.click();
	const box = page.locator('.epic-box[data-epic="dv-epic"]');
	await expect(box).toBeVisible();
	await expect(page.locator('.bead-node')).toHaveCount(5);
	await expect(page.locator('.svelte-flow__edge.dep:not(.disc)')).toHaveCount(2); // dv-loose → dv-pay → dv-ref
	const inBox = async (id: string) => {
		const b = (await box.boundingBox())!;
		const n = (await page.locator(`.bead-node[data-bead="${id}"]`).boundingBox())!;
		return n.x >= b.x && n.y >= b.y && n.x + n.width <= b.x + b.width && n.y + n.height <= b.y + b.height;
	};
	expect(await inBox('dv-ref')).toBe(true);
	expect(await inBox('dv-loose')).toBe(false);
	await page.locator('.bead-node[data-bead="dv-ref"]').click();
	await expect(page.locator('aside.side .bead-view h3')).toContainText('Refunds');
	await box.getByRole('button', { name: 'Collapse Payments' }).click();
	await expect(page.locator('.bead-node')).toHaveCount(2);
	// Epics: progress, what's ready, drift.
	await page.getByRole('button', { name: /^Epics/ }).click();
	await expect(page).toHaveURL(/pview=epics/);
	const epic = page.getByRole('region', { name: 'Epic Payments' });
	await expect(epic.locator('.facts')).toContainText('1/3 closed');
	await expect(epic.locator('.facts')).toContainText('1 ready');
	await expect(epic.locator('.facts')).toContainText(/⟲ [12]/); // dv-ref changed; dv-pay is behind once the bead test edits the document
	// Gaps: unplanned work and what needs a look.
	await page.getByRole('button', { name: /^Gaps/ }).click();
	await expect(page.getByRole('region', { name: 'Unplanned work' })).toContainText('Tidy the build');
	await expect(page.getByRole('region', { name: 'Unplanned work' })).not.toContainText('Payments');
	await expect(page.getByRole('region', { name: 'Needs a look' })).toContainText('Refunds');
});

test('board links: the set header opens the project board; ?pdoc= narrows it to one document', async ({ page }) => {
	await page.goto('/s/library/edit/spec/design.md');
	await page.waitForLoadState('networkidle');
	await page.locator('.bar a.board-link').click();
	await expect(page).toHaveURL(/\/s\/library\/board$/);
	await page.goto('/s/library/view/spec/design.md');
	await expect(page.getByRole('link', { name: 'Board', exact: true })).toHaveAttribute('href', '/s/library/board');

	await page.goto('/s/library/board?pdoc=spec/design.md');
	await page.waitForLoadState('networkidle');
	const board = page.locator('.board');
	await expect(page.locator('.chip')).toContainText(/only Library:? design/);
	await expect(board.locator('.card')).toHaveCount(4); // not Tidy the build
	await expect(board).not.toContainText('Tidy the build');
	await page.getByRole('button', { name: 'Show every bead' }).click();
	await expect(page).not.toHaveURL(/pdoc=/);
	await expect(board.locator('.card')).toHaveCount(5);
});

test('board v2: a card and the bead view explain a bead', async ({ page }) => {
	// tr-ship (the dev backend's tracker set): a Markdown description, acceptance as a
	// list, four labels, its base commit; blocked by tr-parse (docver changes/board-v2.md 4).
	await page.goto('/s/tracker/board');
	await page.waitForLoadState('networkidle');
	const board = page.locator('.board');
	const card = board.locator('.card', { hasText: 'Ship it' });
	await expect(card.locator('.sum')).toContainText('Tag and publish');
	await expect(card.locator('.label')).toHaveText(['area:release', 'docs', 'later', '+1']); // bd keeps labels sorted
	await expect(card.locator('.waits')).toContainText('waits for tr-parse');
	await expect(card.locator('.age')).toBeVisible();
	await card.locator('.waits').getByRole('button', { name: 'tr-parse' }).click();
	const view = page.locator('.bead-view');
	await expect(view.locator('h3')).toContainText('Parse the input');
	await card.locator('button.main').click();
	await expect(view.locator('h3')).toContainText('Ship it');
	await expect(view.getByRole('region', { name: "Why it isn't ready" })).toContainText('Parse the input');
	await expect(view.locator('.md strong')).toHaveText('v1');
	await expect(view.locator('div.md', { hasText: 'Tag and publish' })).toContainText('<b>not bold</b>'); // a tag stays text
	const checks = view.getByRole('list', { name: 'Acceptance criteria' }).locator('input[type=checkbox]');
	await expect(checks).toHaveCount(2);
	await expect(checks.first()).not.toBeChecked();
	await expect(view.getByRole('region', { name: 'The section it implements' })).toContainText('Ship it.');
	const timeline = view.getByRole('region', { name: 'Timeline' });
	await expect(timeline).toContainText('created');
	await expect(timeline).toContainText('dan');
});

test('agent runs: a bead’s sessions and cost, the session and its transcript, personal tokens', async ({ page }) => {
	// The dev backend's session dev-session-1 claimed tr-ship: 200k input and 20k output,
	// then 1M cache reads and 10k output on Opus 5.5 = $0.80 + $0.40 + $0.20 + $0.20 = $1.60.
	await page.goto('/s/tracker/board');
	await page.waitForLoadState('networkidle');
	const card = page.locator('.board .card', { hasText: 'Ship it' });
	await expect(card.locator('.cost')).toHaveText('$1.60');
	await card.locator('button.main').click();
	const sessions = page.locator('.bead-view').getByRole('region', { name: 'Sessions' });
	await expect(sessions.getByTestId('bead-cost')).toHaveText('$1.60');
	await expect(sessions).toContainText('Opus 5.5');
	await sessions.getByRole('link', { name: 'claude-code' }).click();
	await expect(page).toHaveURL(/\/sessions\/dev-session-1$/);
	await expect(page.getByTestId('session-cost')).toHaveText('$1.60');
	const beads = page.getByRole('region', { name: 'Beads' });
	await expect(beads).toContainText('tr-ship');
	await expect(beads).toContainText('claimed');
	await expect(beads).toContainText('tr-parse'); // mentioned
	const tr = page.getByRole('region', { name: 'Transcript' });
	await expect(tr).toContainText('Ship tr-ship: tag and publish v1.');
	await expect(tr).toContainText('→ Bash');
	await tr.getByLabel('Find in the transcript').fill('tagging');
	await expect(tr.locator('.items li')).toHaveCount(1);

	// Tokens: made once, shown once, revoked.
	await page.goto('/tokens');
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Name').fill('e2e laptop');
	await page.getByRole('button', { name: 'Make a token' }).click();
	await expect(page.getByTestId('new-token')).toHaveText(/^dvp_[A-Za-z0-9_-]{40,}$/);
	await page.reload();
	await expect(page.getByTestId('new-token')).toHaveCount(0);
	const row = page.getByRole('table', { name: 'Your tokens' }).getByRole('row', { name: /e2e laptop/ });
	await expect(row).toContainText('never');
	await row.getByRole('button', { name: 'Revoke e2e laptop' }).click();
	await expect(row).toContainText('revoked');
});

test('writing beads: drag a card to claim and close it, edit priority and assignee, draw and remove a dependency', async ({ page }) => {
	// The tracker set has real beads in Dolt (the dev backend with dolt and bd on PATH);
	// every action goes through docver's bead gateway as dan.
	await page.goto('/s/tracker/board');
	await page.waitForLoadState('networkidle');
	const board = page.locator('.board');
	const cell = (col: string) => board.getByLabel(`No epic: ${col}`, { exact: true });
	await expect(cell('Ready')).toContainText('Parse the input');
	await expect(cell('Open')).toContainText('Ship it'); // blocked by tr-parse
	// Dragged to In progress: claimed by dan.
	await board.locator('.card', { hasText: 'Parse the input' }).dragTo(cell('In progress'));
	await expect(board.getByRole('status')).toHaveText('tr-parse claimed');
	await expect(cell('In progress')).toContainText('Parse the input');
	await expect(cell('In progress').locator('.card', { hasText: 'Parse the input' })).toContainText('dan');
	// Dragged to Closed: a reason first; then what it blocked is ready.
	await board.locator('.card', { hasText: 'Parse the input' }).dragTo(cell('Closed'));
	const dialog = page.getByRole('dialog', { name: 'Close a bead' });
	await expect(dialog).toBeVisible();
	await dialog.getByLabel('Reason for closing').fill('parses everything');
	await dialog.getByRole('button', { name: 'Close bead' }).click();
	await expect(cell('Closed')).toContainText('Parse the input');
	await expect(cell('Closed')).toContainText('parses everything');
	await expect(cell('Ready')).toContainText('Ship it');

	// The bead view: priority and assignee.
	await board.locator('.card', { hasText: 'Write the docs' }).locator('button.main').click();
	const view = page.locator('aside.side .bead-view');
	await expect(view.locator('h3')).toContainText('Write the docs');
	await view.getByLabel('Priority').selectOption('0');
	await expect(view.locator('.facts')).toContainText('P0');
	await view.getByLabel('Assignee').fill('rita');
	await view.getByRole('button', { name: 'Assign' }).click();
	await expect(view.locator('.facts')).toContainText('rita');
	await expect(board.locator('.card', { hasText: 'Write the docs' })).toContainText('rita');

	// The Graph: drag from a bead's right handle to another to draw "blocks"; click
	// the arrow to remove it.
	await page.getByRole('button', { name: 'Graph', exact: true }).click();
	const edgesNow = page.locator('.svelte-flow__edge.dep:not(.disc)');
	await expect(page.locator('.bead-node[data-bead="tr-ship"]')).toBeVisible();
	const before = await edgesNow.count();
	const handle = (await page.locator('.bead-node[data-bead="tr-docs"] .svelte-flow__handle-right').boundingBox())!;
	const target = (await page.locator('.bead-node[data-bead="tr-ship"]').boundingBox())!;
	await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
	await page.mouse.down();
	await page.mouse.move(target.x + 20, target.y + target.height / 2, { steps: 10 });
	await page.mouse.move(target.x + 8, target.y + target.height / 2, { steps: 4 });
	await page.mouse.up();
	await expect(page.getByRole('status')).toHaveText('tr-docs now blocks tr-ship');
	await expect(edgesNow).toHaveCount(before + 1);
	page.once('dialog', (d) => d.accept());
	await page.locator('.svelte-flow__edge.dep[data-id*="tr-ship/tr-docs"] .svelte-flow__edge-interaction').click({ force: true });
	await expect(page.getByRole('status')).toHaveText('tr-docs no longer blocks tr-ship');
	await expect(edgesNow).toHaveCount(before);
});

// Live updates (docver changes/live-updates.md, Tests): the page follows the set's
// change signal. In `vite dev` the poll interval is shortened to 1 s for these tests
// (window.__docverLivePoll); production asks every 12 s.
test.describe('live updates', () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript(() => ((window as unknown as { __docverLivePoll: number }).__docverLivePoll = 1000));
	});
	const doc = 'research/live-one.md';
	/** Commits one file as someone else through the API, like an agent through the MCP would. */
	async function commitAs(token: string, path: string, content: string, message: string) {
		const f = await api(token, 'GET', `/sets/library/files/${path}?ref=main`);
		const tree = await api(token, 'GET', '/sets/library/tree?ref=main');
		const c = await api(token, 'POST', '/sets/library/commits', {
			branch: 'main',
			base_commit: tree.body.commit,
			message,
			changes: [{ op: 'put', path, content, ...(f.status === 200 ? { blob_sha: f.body.blob_sha } : {}) }]
		});
		expect(c.status).toBe(201);
		return f.status === 200 ? (f.body.content as string) : '';
	}

	test('an open document without edits takes a commit made elsewhere in place, with a note; a new document shows in the tree', async ({ page }) => {
		await commitAs(dev.eve, doc, '# Live one\n\nFirst text.\n', 'Live one');
		await page.goto(`/s/library/edit/${doc}`);
		await expect(page.locator('.cm-content')).toContainText('First text.');
		await expect(status(page)).toHaveText('Saved');
		await commitAs(dev.eve, doc, '# Live one\n\nFirst text.\n\nEve added this.\n', 'Eve adds a line');
		await expect(page.locator('.cm-content')).toContainText('Eve added this.', { timeout: 15_000 });
		const note = page.locator('.live-updated');
		await expect(note).toContainText('Updated by eve via web');
		await expect(note.getByRole('link', { name: 'What changed' })).toHaveAttribute('href', /\/s\/library\/compare\?base=[0-9a-f]{40}&head=[0-9a-f]{40}$/);
		// Taken in, not edited: no draft.
		await expect(status(page)).toHaveText('Saved');
		const d = await api(dev.dan, 'GET', '/sets/library/drafts?branch=main');
		expect(d.body.mine.map((x: { path: string }) => x.path)).not.toContain(doc);
		await note.getByRole('button', { name: 'Dismiss' }).click();
		await expect(note).toHaveCount(0);

		// A document someone else adds appears in the tree.
		await commitAs(dev.eve, 'research/live-two.md', '# Live two\n', 'Live two');
		await expect(page.locator('[data-file="research/live-two.md"]')).toBeVisible({ timeout: 15_000 });
	});

	test('an open document with edits opens the merge as soon as a commit comes in', async ({ page }) => {
		await page.goto(`/s/library/edit/${doc}`);
		await expect(page.locator('.cm-content')).toContainText('Eve added this.');
		await typeAtEnd(page, '\nDan types here.\n');
		await expect(status(page)).toHaveText(/Saved · not committed/, { timeout: 15_000 });
		const was = await commitAs(dev.eve, doc, '# Live one\n\nFirst text.\n\nEve added this.\n\nEve again.\n', 'Eve again');
		expect(was).toContain('Eve added this.');
		await expect(page.getByText('This file changed since')).toBeVisible({ timeout: 15_000 });
		await expect(page.locator('.cm-content')).toContainText('Dan types here.'); // my text stays
		// Leave nothing behind.
		await api(dev.dan, 'DELETE', `/sets/library/drafts/file?branch=main&path=${encodeURIComponent(doc)}`);
	});

	test('the read view offers a newer version and changes the text only on click', async ({ page }) => {
		await page.goto(`/s/library/view/${doc}`);
		await page.waitForLoadState('networkidle');
		await expect(page.locator('.doc')).toContainText('Eve again.');
		await commitAs(dev.eve, doc, '# Live one\n\nFirst text.\n\nEve added this.\n\nEve again.\n\nRead view news.\n', 'News');
		await expect(page.getByText('A newer version is in.')).toBeVisible({ timeout: 15_000 });
		await expect(page.locator('.doc')).not.toContainText('Read view news.');
		await page.getByRole('button', { name: 'Show it' }).click();
		await expect(page.locator('.doc')).toContainText('Read view news.');
		await expect(page.getByText('A newer version is in.')).toHaveCount(0);
	});

	test('a bead closed by someone else moves to Closed on an open board', async ({ page }) => {
		// Eve closes one through docver's bead gateway (as bd would): tr-ship, or tr-parse
		// when this runs alone (tr-parse blocks tr-ship until the bead-writing test closes it).
		const ps = await api(dev.eve, 'GET', '/beads/prefixes');
		const db = encodeURIComponent(ps.body.prefixes.find((p: { prefix: string }) => p.prefix === 'tr').database);
		const parse = await api(dev.eve, 'GET', `/beads/${db}/tr-parse`);
		const [id, title] = parse.body.status === 'closed' ? ['tr-ship', 'Ship it'] : ['tr-parse', 'Parse the input'];
		await page.goto('/s/tracker/board');
		await page.waitForLoadState('networkidle');
		const board = page.locator('.board');
		const cell = (col: string) => board.getByLabel(`No epic: ${col}`, { exact: true });
		await expect(board.locator('.card', { hasText: title })).toBeVisible();
		await expect(cell('Closed')).not.toContainText(title);
		const r = await api(dev.eve, 'POST', `/beads/${db}/${id}/close`, { reason: 'closed by eve' });
		expect(r.status).toBeLessThan(300);
		await expect(cell('Closed')).toContainText(title, { timeout: 15_000 });
		await expect(cell('Closed').locator('.card', { hasText: title })).toContainText('closed by eve');
	});
});
