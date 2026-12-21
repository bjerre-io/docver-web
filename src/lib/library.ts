// Document kinds of the library, in the order collections show them.
export const kindOrder = ['overview', 'product', 'design', 'requirements', 'qa', 'test-plan', 'research', 'note'];

const labels: Record<string, string> = {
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
