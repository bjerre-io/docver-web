export const short = (sha?: string | null) => (sha ? sha.slice(0, 7) : '');

export function ago(iso?: string | null): string {
	if (!iso) return '';
	const s = (Date.now() - new Date(iso).getTime()) / 1000;
	if (s < 60) return 'just now';
	if (s < 3600) return `${Math.floor(s / 60)} min ago`;
	if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
	if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
	return new Date(iso).toISOString().slice(0, 10);
}

export const stateLabel: Record<string, string> = {
	draft: 'draft',
	in_review: 'in review',
	changes_requested: 'changes requested',
	approved: 'approved',
	accepted: 'accepted',
	abandoned: 'abandoned'
};

/** URL path segments, keeping / (file paths and refs have them). */
export const enc = (s: string) => s.split('/').map(encodeURIComponent).join('/');
export const viewURL = (set: string, path: string, ref = 'main') =>
	`/s/${set}/view/${enc(path)}` + (ref && ref !== 'main' ? `?ref=${encodeURIComponent(ref)}` : '');
// main needs no ?branch= : a direct set's editor opens main.
export const editURL = (set: string, branch: string, path = '') =>
	`/s/${set}/edit/${enc(path)}` + (branch && branch !== 'main' ? `?branch=${encodeURIComponent(branch)}` : '');
