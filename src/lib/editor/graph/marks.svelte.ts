// What the Graph marks, shared by its nodes: the critical path, and the traced bead's
// blocks chain (the rest dims). A click or tap selects a bead and keeps its chain lit
// until another is selected, Escape or the background (changes/board-v2.md 2); on a
// mouse, hovering previews another bead's chain meanwhile.
import { SvelteSet } from 'svelte/reactivity';

export class Marks {
	hover: string | null = $state(null);
	selected: string | null = $state(null);
	lit = new SvelteSet<string>();
	critical = new SvelteSet<string>();
	/** The bead whose chain is lit: the one hovered, else the one selected. */
	get focus(): string | null {
		return this.hover ?? this.selected;
	}
}
