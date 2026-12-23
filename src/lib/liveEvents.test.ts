import { describe, it, expect } from 'vitest';
import { editorMeaning, readViewMeaning, movedTo, viaLabel, minimalChange, movedCards, nextDelay, isDown, type SetEvent } from './liveEvents.js';

let n = 0;
const ev = (e: Partial<SetEvent>): SetEvent => ({ id: ++n, kind: 'commit', branch: 'main', head: 'h' + n, paths: [], author: 'eve', via: 'web', database: '', at: '2026-12-23T21:40:01Z', ...e });
const ctx = { branch: 'main', path: 'spec/a.md', mine: new Set<string>(), me: 'dan' };

describe('editorMeaning', () => {
	it('finds the newest commit to the open document on its branch', () => {
		const a = ev({ paths: ['spec/a.md'] });
		const b = ev({ paths: ['spec/a.md', 'spec/b.md'], via: 'mcp' });
		const m = editorMeaning([a, b], ctx);
		expect(m.open).toBe(b);
		expect(m.tree).toBe(true);
		expect([...m.touched].sort()).toEqual(['spec/a.md', 'spec/b.md']);
	});
	it('ignores my own commits and other branches', () => {
		const mine = ev({ paths: ['spec/a.md'], author: 'dan' });
		const other = ev({ paths: ['spec/a.md'], branch: 'feature/x' });
		const m = editorMeaning([mine, other], { ...ctx, mine: new Set([mine.head]) });
		expect(m.open).toBeNull();
		expect(m.tree).toBe(true); // my commit still changes the tree
		expect(m.touched.size).toBe(0);
	});
	it('a commit to main reloads the titles of a branch editor, but is not its document', () => {
		const m = editorMeaning([ev({ paths: ['spec/a.md'] })], { ...ctx, branch: 'feature/x' });
		expect(m.open).toBeNull();
		expect(m.tree).toBe(true);
	});
	it('sorts beads, comments and drafts', () => {
		const m = editorMeaning(
			[ev({ kind: 'beads', database: 'tr' }), ev({ kind: 'comments', branch: '', paths: ['spec/a.md'] }), ev({ kind: 'drafts', paths: ['spec/b.md'] })],
			ctx
		);
		expect(m).toMatchObject({ beads: true, comments: true, commentsHere: true, drafts: true, tree: false, open: null });
	});
	it('my own comment is not news', () => {
		const m = editorMeaning([ev({ kind: 'comments', branch: '', paths: ['spec/a.md'], author: 'dan' })], ctx);
		expect(m.comments).toBe(true);
		expect(m.commentsHere).toBe(false);
	});
	it("drafts on another branch don't concern this one", () => {
		expect(editorMeaning([ev({ kind: 'drafts', branch: 'feature/x', paths: ['spec/a.md'] })], ctx).drafts).toBe(false);
	});
});

describe('readViewMeaning', () => {
	it('a commit to the document on the branch shown is newer; one at the same head is not', () => {
		expect(readViewMeaning([ev({ paths: ['spec/a.md'], head: 'abc' })], 'main', 'spec/a.md', 'old').newer).toBe(true);
		expect(readViewMeaning([ev({ paths: ['spec/a.md'], head: 'abc' })], 'main', 'spec/a.md', 'abc').newer).toBe(false);
		expect(readViewMeaning([ev({ paths: ['spec/b.md'] })], 'main', 'spec/a.md', 'old').newer).toBe(false);
		expect(readViewMeaning([ev({ kind: 'beads' })], 'main', 'spec/a.md', 'old')).toEqual({ newer: false, beads: true });
	});
});

describe('movedTo', () => {
	const before = ['spec/a.md', 'spec/b.md'];
	it('names the path that now exists', () => {
		expect(movedTo(ev({ paths: ['spec/a.md', 'design/a.md'] }), 'spec/a.md', before, ['spec/b.md', 'design/a.md'])).toBe('design/a.md');
	});
	it('null when deleted', () => {
		expect(movedTo(ev({ paths: ['spec/a.md'] }), 'spec/a.md', before, ['spec/b.md'])).toBeNull();
	});
	it('prefers the same name among several new files', () => {
		const after = ['spec/b.md', 'x/new.md', 'y/a.md'];
		expect(movedTo(ev({ paths: ['spec/a.md', 'x/new.md', 'y/a.md'] }), 'spec/a.md', before, after)).toBe('y/a.md');
	});
});

describe('minimalChange', () => {
	it('keeps the common start and end', () => {
		expect(minimalChange('one two three', 'one 2 three')).toEqual({ from: 4, to: 7, insert: '2' });
		expect(minimalChange('abc', 'abc')).toBeNull();
		expect(minimalChange('abc', 'abcd')).toEqual({ from: 3, to: 3, insert: 'd' });
		expect(minimalChange('aaa', 'aa')).toEqual({ from: 2, to: 3, insert: '' });
	});
	it('applied, gives the new text', () => {
		for (const [a, b] of [['', 'x'], ['hello\nworld\n', 'hello\nbig world\n'], ['xyx', 'x'], ['ab', 'ba']]) {
			const c = minimalChange(a, b)!;
			expect(a.slice(0, c.from) + c.insert + a.slice(c.to)).toBe(b);
		}
	});
});

describe('the rest', () => {
	it('viaLabel', () => {
		expect(viaLabel('mcp')).toBe('MCP');
		expect(viaLabel('web')).toBe('web');
		expect(viaLabel('')).toBe('git');
	});
	it('movedCards: only cards on both boards, in another column', () => {
		const a = new Map([['x', 'ready'], ['y', 'open']]);
		const b = new Map([['x', 'closed'], ['y', 'open'], ['z', 'ready']]);
		expect(movedCards(a, b)).toEqual(['x']);
		expect(movedCards(new Map(), b)).toEqual([]);
	});
	it('backs off to 60 s and goes quiet for two minutes', () => {
		expect(nextDelay(0)).toBe(12_000);
		expect(nextDelay(1)).toBe(24_000);
		expect(nextDelay(5)).toBe(60_000);
		expect(isDown(0, 1e9)).toBe(false);
		expect(isDown(1000, 1000 + 119_000)).toBe(false);
		expect(isDown(1000, 1000 + 120_000)).toBe(true);
	});
});
