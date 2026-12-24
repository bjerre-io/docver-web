// Agent sessions in docver-web (docver changes/agent-runs.md, Phase 1).

export interface SessionBead {
	database: string;
	bead_id: string;
	title?: string;
	how: 'run' | 'claim' | 'mention';
	from_at: string;
	to_at?: string;
	cost_usd?: number;
}

export interface Session {
	id: string;
	agent: string;
	actor: string;
	repo: string;
	models: string[];
	started_at: string;
	ended_at?: string;
	turns: number;
	cost_usd?: number;
	unpriced?: string[];
	index_only: boolean;
	has_transcript: boolean;
	beads: SessionBead[];
	bead_cost_usd?: number;
}

export interface BeadCost {
	bead_id: string;
	cost_usd: number;
	sessions: number;
	last: string;
}

/** "$0.42", "$12", "<$0.01"; '' for nothing. */
export function usd(n?: number | null): string {
	if (n == null) return '';
	if (n === 0) return '$0';
	if (n < 0.01) return '<$0.01';
	if (n < 100) return '$' + n.toFixed(2);
	return '$' + Math.round(n).toLocaleString('en-US');
}

/** "42 min", "1 h 5 min", "3 d". */
export function duration(from: string, to?: string): string {
	if (!to) return '';
	const min = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000));
	if (min < 60) return `${min} min`;
	if (min < 48 * 60) return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
	return `${Math.round(min / 1440)} d`;
}

/** A short model name: claude-opus-5-5 → Opus 5.5. */
export function modelName(m: string): string {
	const x = m.match(/^claude-([a-z]+)-(\d+)(?:-(\d+))?$/);
	if (!x) return m;
	return x[1][0].toUpperCase() + x[1].slice(1) + ' ' + x[2] + (x[3] ? '.' + x[3] : '');
}

/** Costs rolled up from beads to what contains them: each epic gets its own cost plus
 * its children's (any depth), counted once. */
export function rollUp(costs: Map<string, number>, parentOf: Map<string, string>): Map<string, number> {
	const out = new Map<string, number>();
	for (const [id, c] of costs) {
		const seen = new Set<string>();
		for (let cur: string | undefined = id; cur && !seen.has(cur); cur = parentOf.get(cur)) {
			seen.add(cur);
			out.set(cur, (out.get(cur) ?? 0) + c);
		}
	}
	return out;
}
