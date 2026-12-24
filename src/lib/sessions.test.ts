import { describe, expect, it } from 'vitest';
import { duration, modelName, rollUp, usd } from './sessions.js';

describe('sessions', () => {
	it('formats cost, time and models', () => {
		expect([usd(undefined), usd(0), usd(0.004), usd(1.5), usd(1234.4)]).toEqual(['', '$0', '<$0.01', '$1.50', '$1,234']);
		expect(duration('2026-01-01T10:00:00Z', '2026-01-01T10:42:00Z')).toBe('42 min');
		expect(duration('2026-01-01T10:00:00Z', '2026-01-01T11:05:00Z')).toBe('1 h 5 min');
		expect(duration('2026-01-01T10:00:00Z')).toBe('');
		expect([modelName('claude-opus-5-5'), modelName('claude-fable-5'), modelName('gpt-9')]).toEqual(['Opus 5.5', 'Fable 5', 'gpt-9']);
	});
	it('rolls bead costs up to their epics, at any depth, once', () => {
		const parent = new Map([['e.1', 'e'], ['e.1.1', 'e.1'], ['e.2', 'e']]);
		const r = rollUp(new Map([['e.1.1', 2], ['e.2', 1], ['e', 0.5], ['x', 3]]), parent);
		expect(Object.fromEntries(r)).toEqual({ 'e.1.1': 2, 'e.1': 2, e: 3.5, 'e.2': 1, x: 3 });
	});
});
