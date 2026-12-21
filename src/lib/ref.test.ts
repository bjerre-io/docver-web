import { describe, expect, it } from 'vitest';
import { docRef } from './ref.js';
import { render } from './render/index.js';

describe('docRef', () => {
	it('follows main unless pinned', () => {
		expect(docRef('fleet', 'spec/caching.md')).toBe('docver:fleet/spec/caching.md');
		expect(docRef('fleet', 'spec/caching.md', 'main', 'cache-invalidation')).toBe('docver:fleet/spec/caching.md#cache-invalidation');
		expect(docRef('fleet', 'spec/caching.md', 'accepted/3', 'x')).toBe('docver:fleet/spec/caching.md@accepted/3#x');
	});
	it('uses the rendered anchor ids, duplicates and links included', () => {
		const r = render('# Plan\n\n## Plan\n\n## See [the spec](http://x) and [[lib#Links]]\n\n## `read_doc` with **section**\n', {});
		expect(r.headings.map((h) => h.slug)).toEqual(['plan', 'plan-1', 'see-the-spec-and', 'read_doc-with-section'.replace('_', '')]);
	});
});
