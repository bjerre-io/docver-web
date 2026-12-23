import { describe, it, expect } from 'vitest';
import { columnMove, moveText } from './beadActions.js';

describe('columnMove', () => {
	const open = { status: 'open', ready: true, assignee: '' };
	it('does nothing in the same column, or between ready and open', () => {
		expect(columnMove(open, 'ready')).toBeNull();
		expect(columnMove(open, 'open')).toBeNull();
		expect(columnMove({ status: 'blocked' }, 'blocked')).toBeNull();
	});
	it('claims an unassigned bead moved to in progress, starts an assigned one', () => {
		expect(columnMove(open, 'in_progress')).toEqual({ kind: 'claim' });
		expect(columnMove({ ...open, assignee: 'rita' }, 'in_progress')).toEqual({ kind: 'update', change: { status: 'in_progress' } });
	});
	it('blocks, reopens and closes', () => {
		expect(columnMove(open, 'blocked')).toEqual({ kind: 'update', change: { status: 'blocked' } });
		expect(columnMove({ status: 'in_progress', assignee: 'dan' }, 'ready')).toEqual({ kind: 'update', change: { status: 'open' } });
		expect(columnMove({ status: 'closed' }, 'open')).toEqual({ kind: 'update', change: { status: 'open' } });
		expect(columnMove(open, 'closed')).toEqual({ kind: 'close' });
	});
	it('says what happened', () => {
		expect(moveText('dv-1', { kind: 'claim' }, 'in_progress')).toBe('dv-1 claimed');
		expect(moveText('dv-1', { kind: 'update', change: { status: 'open' } }, 'ready')).toBe('dv-1 moved to open');
		expect(moveText('dv-1', { kind: 'update', change: { status: 'in_progress' } }, 'in_progress')).toBe('dv-1 moved to in progress');
	});
});
