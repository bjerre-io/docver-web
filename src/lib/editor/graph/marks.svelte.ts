// What the Graph marks, shared by its nodes: the critical path and, while a bead is
// hovered, its blocks chain (the rest dims).
import { SvelteSet } from 'svelte/reactivity';

export class Marks {
	hover: string | null = $state(null);
	lit = new SvelteSet<string>();
	critical = new SvelteSet<string>();
}
