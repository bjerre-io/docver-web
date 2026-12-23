<script lang="ts">
	// The document board, Lists (docver changes/bead-boards.md, 5. The document board):
	// a swimlane per section in document order (the whole document first); a lane's
	// heading goes back to the document at that heading.
	import BoardLists from '../components/BoardLists.svelte';
	import { boardLanes, type Bead, type BeadFilter, type Lane } from '../beads.js';
	interface Props {
		beads: Bead[];
		filter: BeadFilter;
		headings: { slug: string; text: string }[];
		open: string | null; // the id of the bead open in the panel
		onOpen: (b: Bead) => void;
		onSection: (slug: string) => void;
		onClearFilter: () => void;
		canWrite?: boolean;
		onChanged?: () => void | Promise<void>;
	}
	let { beads, filter, headings, open, onOpen, onSection, onClearFilter, canWrite = false, onChanged }: Props = $props();
	const headingText = $derived(new Map(headings.map((h) => [h.slug, h.text])));
	const lanes: Lane[] = $derived(
		boardLanes(beads, filter, headings.map((h) => h.slug)).map((l) => ({
			key: l.section, section: l.section, cols: l.cols, n: l.n,
			label: l.section ? (headingText.get(l.section) ?? (l.heading || l.section)) : 'Whole document',
			gone: !!l.section && !headingText.has(l.section)
		}))
	);
</script>

<BoardLists {beads} {filter} {lanes} {open} {onOpen} {onClearFilter} {canWrite} {onChanged} label="Beads of this document by status and section" lanePrefix="§ "
	onLane={(l) => onSection(l.section ?? '')} laneTitle={(l) => (l.gone ? 'This heading is gone from the document' : 'Show it in the document')} />
