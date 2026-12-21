import { describe, expect, it } from 'vitest';
import { bySection, chip, glyph, isBeadID, type Bead } from './beads.js';

const b = (id: string, section: string, status = 'open', drift: Bead['drift'] = 'current'): Bead => ({
	database: 'docver',
	id,
	title: id,
	status,
	issue_type: 'task',
	ready: false,
	updated_at: '',
	ref: '',
	path: 'spec/x.md',
	section,
	role: 'spec',
	drift
});

describe('beads', () => {
	it('groups by section in heading order, whole document first', () => {
		const g = bySection([b('a', 'plan'), b('b', ''), b('c', 'design'), b('d', 'gone'), b('a', 'plan')], ['design', 'plan']);
		expect(g.map((x) => x.section)).toEqual(['', 'design', 'plan', 'gone']);
		expect(g[2].beads.map((x) => x.id)).toEqual(['a']);
	});
	it('chips count by status and rebase', () => {
		const c = chip([b('a', 's', 'in_progress'), b('b', 's'), b('c', 's'), b('d', 's', 'closed'), b('e', 's', 'open', 'changed'), b('f', 's', 'closed', 'changed')]);
		expect(c.map((x) => `${x.glyph}${x.n}`).join(' ')).toBe('◐1 ○3 ✓2 ⟲1');
	});
	it('knows glyphs and bead ids', () => {
		expect(glyph('closed')).toBe('✓');
		expect(isBeadID('dv-a1b')).toBe(true);
		expect(isBeadID('dv-qtv.1')).toBe(true);
		expect(isBeadID('checkout flow')).toBe(false);
	});
});
