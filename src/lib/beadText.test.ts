import { describe, expect, it } from 'vitest';
import { acceptanceItems, beadMarkdown, eventText } from './beadText.js';

describe('bead text (board v2, 4)', () => {
	it('renders Markdown with HTML shown as text, no images, safe links only', () => {
		const h = beadMarkdown('**bold** <script>x()</script> ![i](https://e.x/i.png) [ok](https://a.b) [bad](javascript:alert(1)) [doc](/s/docver/view/a.md)');
		expect(h).toContain('<strong>bold</strong>');
		expect(h).toContain('&lt;script&gt;');
		expect(h).not.toContain('<img');
		expect(h).toContain('href="https://a.b"');
		expect(h).toContain('rel="noopener noreferrer nofollow"');
		expect(h).not.toContain('href="javascript'); // left as plain text
		expect(h).toContain('href="/s/docver/view/a.md"');
	});
	it('splits acceptance into list items, or sentences when there are none', () => {
		expect(acceptanceItems('Done when:\n- one\n- [x] two\n  continued\n3. three')).toEqual(['one', 'two continued', 'three']);
		expect(acceptanceItems('It parses. It ships on Friday! Tests pass')).toEqual(['It parses.', 'It ships on Friday!', 'Tests pass']);
		expect(acceptanceItems('')).toEqual([]);
	});
	it('puts events in words, leaving out bd’s whole-issue snapshots', () => {
		expect(eventText({ id: '1', event_type: 'status_changed', actor: 'dan', old_value: 'open', new_value: 'in_progress', created_at: '' })).toBe('status changed: open → in_progress');
		expect(eventText({ id: '2', event_type: 'claimed', actor: 'dan', old_value: '{"id":"x"}', new_value: '', created_at: '' })).toBe('claimed');
		expect(eventText({ id: '3', event_type: 'closed', actor: 'dan', new_value: 'shipped', created_at: '' })).toBe('closed: shipped');
	});
});
