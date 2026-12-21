import { describe, expect, it } from 'vitest';
import { locate, plainQuote } from './comments.js';

describe('comment anchors', () => {
	it('quotes as the reader sees it', () => {
		expect(plainQuote('## Check **out** [[spec/design|the design]]')).toBe('Check out the design');
		expect(plainQuote('- one\n- `two`')).toBe('one two');
	});
	it('finds the right occurrence', () => {
		const t = 'pay now. later we pay again.';
		expect(locate(t, { id: 1, quote: 'pay', prefix: 'we ', suffix: ' again' })).toEqual([18, 21]);
		expect(locate(t, { id: 1, quote: 'pay' })).toEqual([0, 3]);
		expect(locate(t, { id: 1, quote: 'nope' })).toBeNull();
	});
});
