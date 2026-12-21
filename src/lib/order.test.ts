import { describe, expect, it } from 'vitest';
import { drop, readOrder, sortFiles, writeOrder } from './order.js';

const label = (p: string) => p;

describe('sidebar order', () => {
	it('reads, sorts listed first, writes back keeping other keys', () => {
		const { doc, order } = readOrder('other: 1\norder:\n  spec: [design.md, overview.md]\n');
		expect(sortFiles(['spec/a.md', 'spec/overview.md', 'spec/design.md'], order, label)).toEqual(['spec/design.md', 'spec/overview.md', 'spec/a.md']);
		const out = writeOrder(doc, order);
		expect(out).toContain('other: 1');
		expect(out).toContain('spec: [design.md, overview.md]');
		expect(readOrder(out).order).toEqual(order);
	});
	it('keeps a long list on one line', () => {
		const names = Array.from({ length: 12 }, (_, i) => `document-number-${i}.md`);
		const out = writeOrder({}, { spec: names });
		expect(out.split('\n').filter((l) => l.includes('spec:'))[0]).toBe(`  spec: [${names.join(', ')}]`);
	});
	it('a broken file orders nothing', () => {
		expect(readOrder('order: [').order).toEqual({});
		expect(readOrder(null).order).toEqual({});
	});
	it('reorders within a folder', () => {
		const shown = ['spec/a.md', 'spec/b.md', 'spec/c.md'];
		const r = drop({}, 'spec/c.md', 'spec', 'spec/a.md', shown);
		expect(r.to).toBe('spec/c.md');
		expect(r.order.spec).toEqual(['c.md', 'a.md', 'b.md']);
	});
	it('moves into another folder, out of the old list', () => {
		const r = drop({ research: ['x.md', 'y.md'] }, 'research/x.md', 'spec', null, ['spec/a.md']);
		expect(r.to).toBe('spec/x.md');
		expect(r.order.research).toEqual(['y.md']);
		expect(r.order.spec).toEqual(['a.md', 'x.md']);
	});
	it('moves to the top level', () => {
		const r = drop({}, 'spec/x.md', '/', 'README.md', ['README.md']);
		expect(r.to).toBe('x.md');
		expect(r.order['/']).toEqual(['x.md', 'README.md']);
	});
});
