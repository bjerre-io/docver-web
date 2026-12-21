import { describe, expect, it } from 'vitest';
import { appendRun, runLine, setFrontmatter, stageOf } from './work.js';

describe('work in documents', () => {
	it('reads and sets a change stage', () => {
		expect(stageOf('---\nstatus: In Progress\n---\n# X\n')).toBe('in-progress');
		expect(stageOf('# X\n')).toBe('proposed');
		expect(setFrontmatter('---\nstatus: proposed\ntitle: X\n---\n\n# X\n', 'status', 'done')).toBe('---\nstatus: done\ntitle: X\n---\n\n# X\n');
		expect(setFrontmatter('---\ntitle: X\n---\n# X\n', 'status', 'done')).toBe('---\ntitle: X\nstatus: done\n---\n# X\n');
		expect(setFrontmatter('# X\n', 'status', 'done')).toBe('---\nstatus: done\n---\n\n# X\n');
		expect(setFrontmatter('---\nlist:\n  status: n\n---\n', 'status', 'done')).toBe('---\nlist:\n  status: n\nstatus: done\n---\n');
	});
	it('appends runs like docver', () => {
		const doc = '# QA\n\n## Runs\n\n- 2026-12-01 · fail · dan\n\n## Notes\n\nn\n';
		expect(appendRun(doc, '- 2026-12-21 · pass · dan')).toBe('# QA\n\n## Runs\n\n- 2026-12-01 · fail · dan\n- 2026-12-21 · pass · dan\n\n## Notes\n\nn\n');
		expect(appendRun('# QA\n\n## Runs\n', 'x')).toBe('# QA\n\n## Runs\n\nx\n');
		expect(appendRun('# QA\n', 'x')).toBe('# QA\n\n## Runs\n\nx\n');
		expect(appendRun('```\n## Runs\n```\n', 'x')).toBe('```\n## Runs\n```\n\n## Runs\n\nx\n');
		expect(runLine('pass', 'dan', ' build\n42 ', '2026-12-21')).toBe('- 2026-12-21 · pass · dan — build 42');
	});
});
