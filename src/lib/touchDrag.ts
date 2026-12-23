// Dragging by touch (phones fire no drag events), shared by the sidebar tree and the
// bead boards so the app has one way of dragging: a long press picks an item up, so a
// swipe still scrolls and a tap still opens it; the finger then carries a ghost label,
// the drop target under it is reported as it moves, and lifting drops it there.

export const HOLD_MS = 400;

export interface TouchDragOptions<T> {
	/** The item a press on this element would pick up (its key and ghost label), or null. */
	pick: (target: HTMLElement) => { key: string; label: string } | null;
	/** The drop target under the finger, or null. */
	target: (x: number, y: number) => T | null;
	onPick: (key: string) => void;
	onGhost: (g: { label: string; x: number; y: number } | null) => void;
	onOver: (t: T | null) => void;
	/** Lifted over a target (null: over nothing; the drag ends without a drop). */
	onDrop: (key: string, t: T | null) => void;
	/** The press was a scroll, or the drag was cancelled. */
	onCancel: () => void;
	/** Scrolls this element near its top and bottom edges (default: el). */
	scroller?: HTMLElement;
	/** Also scroll sideways near the left and right edges. */
	sideways?: boolean;
}

/** Sets touch dragging up on el; returns the cleanup. */
export function touchDrag<T>(el: HTMLElement, o: TouchDragOptions<T>): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let start: { x: number; y: number; key: string; label: string } | null = null;
	let dragging = false;
	let ghost: { label: string; x: number; y: number } | null = null;
	const setGhost = (g: typeof ghost) => o.onGhost((ghost = g));
	const cancel = () => {
		clearTimeout(timer);
		const was = dragging;
		start = null;
		dragging = false;
		setGhost(null);
		if (was) o.onCancel();
	};
	const onStart = (e: TouchEvent) => {
		if (e.touches.length !== 1) return cancel();
		const t0 = e.target as HTMLElement;
		const p = o.pick(t0);
		if (!p) return;
		const t = e.touches[0];
		start = { x: t.clientX, y: t.clientY, ...p };
		timer = setTimeout(() => {
			if (!start) return;
			dragging = true;
			o.onPick(start.key);
			setGhost({ label: start.label, x: start.x, y: start.y });
			navigator.vibrate?.(15);
		}, HOLD_MS);
	};
	const onMove = (e: TouchEvent) => {
		if (!start) return;
		const t = e.touches[0];
		if (!dragging) {
			// Moved before the press counted: it's a scroll.
			if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > 8) cancel();
			return;
		}
		e.preventDefault(); // no scrolling while carrying an item
		setGhost({ label: start.label, x: t.clientX, y: t.clientY });
		o.onOver(o.target(t.clientX, t.clientY));
		const s = o.scroller ?? el;
		const r = s.getBoundingClientRect();
		if (t.clientY < r.top + 40) s.scrollBy(0, -12);
		else if (t.clientY > r.bottom - 40) s.scrollBy(0, 12);
		if (o.sideways) {
			if (t.clientX < r.left + 30) s.scrollBy(-14, 0);
			else if (t.clientX > r.right - 30) s.scrollBy(14, 0);
		}
	};
	const onEnd = (e: TouchEvent) => {
		if (!dragging || !start) return cancel();
		e.preventDefault(); // no click: what's under the finger stays put
		const t = e.changedTouches[0];
		const key = start.key;
		clearTimeout(timer);
		start = null;
		dragging = false;
		setGhost(null);
		o.onDrop(key, o.target(t.clientX, t.clientY));
	};
	// While a press may become a drag, the long-press menu would take it over.
	const onMenu = (e: Event) => {
		if (start || dragging) e.preventDefault();
	};
	el.addEventListener('touchstart', onStart, { passive: true });
	el.addEventListener('touchmove', onMove, { passive: false });
	el.addEventListener('touchend', onEnd, { passive: false });
	el.addEventListener('touchcancel', cancel);
	el.addEventListener('contextmenu', onMenu);
	return () => {
		cancel();
		el.removeEventListener('touchstart', onStart);
		el.removeEventListener('touchmove', onMove);
		el.removeEventListener('touchend', onEnd);
		el.removeEventListener('touchcancel', cancel);
		el.removeEventListener('contextmenu', onMenu);
	};
}
