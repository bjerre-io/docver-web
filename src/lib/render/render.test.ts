import { describe, expect, it } from 'vitest';
import { render, resolveWiki, hash } from './index';

const link = (p: string, h?: string) => `/s/x/view/${p}?ref=main${h ? '#' + h : ''}`;
const paths = ['design.md', 'test-plan.md', 'notes/meeting.md'];

describe('render', () => {
	it('drops raw HTML and unsafe links', () => {
		const r = render('<script>alert(1)</script>\n\n[x](javascript:alert(1)) [y](data:text/html,hi) ![i](data:image/png;base64,AA)');
		expect(r.html).not.toContain('<script>');
		expect(r.html).toContain('&lt;script&gt;');
		expect(r.html).not.toContain('href="javascript');
		expect(r.html).not.toContain('href="data:');
		expect(r.html).not.toContain('src="data:');
	});

	it('keeps http, mailto and relative links; external ones open in a new tab', () => {
		const r = render('[a](https://e.com) [b](mailto:a@b.c) [c](./x.md)');
		expect(r.html).toContain('href="https://e.com" target="_blank" rel="noopener noreferrer"');
		expect(r.html).toContain('href="mailto:a@b.c"');
		expect(r.html).toContain('href="./x.md"');
	});

	it('resolves wiki links and reports broken ones', () => {
		const r = render('See [[design]], [[Meeting|the meeting]], [[test-plan#Cases]] and [[nope]].', { paths, link });
		expect(r.html).toContain('<a class="wikilink" href="/s/x/view/design.md?ref=main">design</a>');
		expect(r.html).toContain('href="/s/x/view/notes/meeting.md?ref=main">the meeting</a>');
		expect(r.html).toContain('href="/s/x/view/test-plan.md?ref=main#cases"');
		expect(r.html).toContain('class="wikilink broken"');
		expect(r.problems.map((p) => p.message)).toEqual(['[[nope]] doesn\'t match a document in this set']);
	});

	it('links [[bead:id]] to the bead, never as a broken document link', () => {
		const r = render('Done in [[bead:zz-9q1]] and [[bead:dv-a1b|the cache]].', { paths, link });
		expect(r.html).toContain('<a class="bead-link" data-bead="zz-9q1" href="/b/zz-9q1">zz-9q1</a>');
		expect(r.html).toContain('<a class="bead-link" data-bead="dv-a1b" href="/b/dv-a1b">the cache</a>');
		expect(r.problems).toEqual([]);
	});

	it('leaves [[ ]] inside code alone (Mermaid uses it)', () => {
		const r = render('```mermaid\nflowchart LR\n  A[[sub]] --> B\n```\n\n`[[x]]`', { paths, link });
		expect(r.problems).toEqual([]);
		expect(r.html).toContain('<figure class="mermaid" data-line="0"');
		expect(r.html).toContain(`data-src-hash="${hash('flowchart LR\n  A[[sub]] --> B\n')}"`);
		expect(r.html).toContain('A[[sub]] --&gt; B');
	});

	it('renders frontmatter as a card, offsets data-line, checks top-level documents', () => {
		const src = '---\ndoc_type: design\ntitle: The design\n---\n# Heading\n\ntext\n';
		const r = render(src, { path: 'design.md' });
		expect(r.frontmatter).toEqual({ doc_type: 'design', title: 'The design' });
		expect(r.title).toBe('The design');
		expect(r.html).toContain('<table class="frontmatter"');
		expect(r.html).toContain('<h1 id="heading" data-line="4">');
		expect(r.html).toContain('<p data-line="6">');
		expect(r.problems).toEqual([]);
		expect(render('# x', { path: 'design.md' }).problems[0].message).toMatch(/needs frontmatter/);
		expect(render('# x', { path: 'notes/a.md' }).problems).toEqual([]);
		expect(render('---\ntitle: [\n---\n', { path: 'a.md' }).problems[0].message).toMatch(/^frontmatter:/);
	});

	it('task lists, tables, footnotes, duplicate headings', () => {
		const r = render('- [ ] open\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nNote[^1]\n\n[^1]: here\n\n## A\n\n## A\n');
		expect(r.html).toContain('<input type="checkbox" disabled> open');
		expect(r.html).toContain('<input type="checkbox" disabled checked> done');
		expect(r.html).toMatch(/<table[^>]*class="table"/);
		expect(r.html).toContain('footnote');
		expect(r.problems.some((p) => p.message.startsWith('duplicate heading'))).toBe(true);
	});
});

describe('resolveWiki', () => {
	it('matches exact, .md, case and base name', () => {
		expect(resolveWiki('design.md', paths)).toBe('design.md');
		expect(resolveWiki('Test-Plan', paths)).toBe('test-plan.md');
		expect(resolveWiki('meeting', paths)).toBe('notes/meeting.md');
		expect(resolveWiki('x', paths)).toBeNull();
	});
});
