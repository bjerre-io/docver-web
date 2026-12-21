// Document kinds of the library, in the order collections show them.
export const kindOrder = ['spec', 'overview', 'product', 'design', 'requirements', 'change', 'qa', 'test-plan', 'research', 'note'];

const labels: Record<string, string> = {
	spec: 'Spec',
	change: 'Change',
	overview: 'Overview',
	product: 'Product',
	design: 'Design',
	requirements: 'Requirements',
	qa: 'QA instructions',
	'test-plan': 'Test plan',
	research: 'Research',
	note: 'Note'
};

export const kindLabel = (k: string) => labels[k] ?? k;

/** Groups documents by kind, known kinds first in kindOrder, others after, by name. */
export function byKind<T extends { kind: string }>(docs: T[]): [string, T[]][] {
	const groups = new Map<string, T[]>();
	for (const d of docs) groups.set(d.kind, [...(groups.get(d.kind) ?? []), d]);
	const rank = (k: string) => (kindOrder.includes(k) ? kindOrder.indexOf(k) : kindOrder.length);
	return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

/** How a backlink reads, from the kind of the document that links. */
export const linkedAs = (kind: string) => (kind === 'qa' ? 'Verified by' : kind === 'research' ? 'Cited by' : 'Linked from');

/** The four spaces of a project set, in order: each a top-level folder. */
export const spaces = [
	{ dir: 'spec', label: 'Spec', hint: 'The definitive description of the software: overview, requirements, design.' },
	{ dir: 'research', label: 'Research', hint: 'Explorations, spikes and comparisons. Conclusions get linked into the Spec.' },
	{ dir: 'changes', label: 'Changes', hint: 'One document per change: goal, what it affects, the plan, how to verify it.' },
	{ dir: 'qa', label: 'QA', hint: 'How to test the product: procedures, what they cover, their runs.' }
] as const;

export const spaceOf = (p: string) => spaces.find((s) => p.startsWith(s.dir + '/'))?.dir ?? '';

/** What a new document in a space starts with. */
export function templateFor(path: string): string {
	switch (spaceOf(path)) {
		case 'spec':
			return '---\ntitle: \n---\n\n# \n';
		case 'research':
			return '# \n\n## Question\n\n## Sources\n\n## Findings\n\n## Conclusion\n';
		case 'changes':
			return '---\nstatus: proposed\n---\n\n# \n\n## Goal\n\n## Affects\n\n## Plan\n\n- [ ] \n\n## Verify\n\n## Spec updates\n';
		case 'qa':
			return '# \n\n## Covers\n\n## Prerequisites\n\n## Steps\n\n| # | Action | Expected |\n| --- | --- | --- |\n| 1 |  |  |\n\n## Runs\n';
	}
	return !path.includes('/') && path.endsWith('.md') && !/^readme\.md$/i.test(path) ? '---\ndoc_type: \ntitle: \n---\n\n# \n' : '';
}
