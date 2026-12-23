// The change signal, asked for (docver changes/live-updates.md, 3. Asking): one poller
// per tab for the set on screen, shared by the editor, the read view and the boards.
// It asks GET /v1/sets/{set}/events?after=<cursor> every 12 s while the tab is visible,
// at once when the tab comes back (visibilitychange, focus, online), never while
// hidden. Errors back it off to 60 s, and only two minutes of them show (`down`, which
// the pages show as their offline status). Polling rather than a held connection: it
// passes the api-auth Worker and Cloudflare as any request does and survives sleep.
import { isDown, nextDelay, POLL_MS, type EventList, type LiveBatch } from './liveEvents.js';

export type { LiveBatch, SetEvent } from './liveEvents.js';
type Listener = (b: LiveBatch) => void;

/** The interval: 12 s. In `vite dev` only, window.__docverLivePoll (ms) shortens it for the e2e tests. */
function interval(): number {
	if (import.meta.env.DEV && typeof window !== 'undefined') {
		const n = Number((window as unknown as { __docverLivePoll?: number }).__docverLivePoll);
		if (n > 0) return n;
	}
	return POLL_MS;
}

class Poller {
	/** Failing for two minutes: the pages show it as offline. */
	down = $state(false);
	private cursor: number | null = null;
	private listeners = new Set<Listener>();
	private timer: ReturnType<typeof setTimeout> | undefined;
	private inFlight = false;
	private failures = 0;
	private failingSince = 0;
	private last = 0;

	constructor(private set: string) {}

	add(fn: Listener) {
		this.listeners.add(fn);
		if (this.listeners.size === 1) this.start();
	}
	remove(fn: Listener) {
		this.listeners.delete(fn);
		if (this.listeners.size === 0) this.stop();
	}

	private onVisible = () => {
		if (document.visibilityState === 'visible') this.soon();
	};
	private soon = () => {
		// focus and visibilitychange often come together: one request
		if (Date.now() - this.last < 1000) return;
		this.poll();
	};

	private start() {
		document.addEventListener('visibilitychange', this.onVisible);
		window.addEventListener('focus', this.soon);
		window.addEventListener('online', this.soon);
		this.poll();
	}
	// The cursor is kept: the next page of the same set (a navigation) carries on from it.
	private stop() {
		document.removeEventListener('visibilitychange', this.onVisible);
		window.removeEventListener('focus', this.soon);
		window.removeEventListener('online', this.soon);
		clearTimeout(this.timer);
		this.timer = undefined;
	}

	private async poll() {
		clearTimeout(this.timer);
		this.timer = undefined;
		if (this.inFlight || !this.listeners.size) return;
		if (document.visibilityState !== 'visible') return; // visibilitychange starts it again
		this.inFlight = true;
		this.last = Date.now();
		let batch: LiveBatch | null = null;
		try {
			const q = this.cursor === null ? '' : `?after=${this.cursor}`;
			const r = await fetch(`/api/v1/sets/${encodeURIComponent(this.set)}/events${q}`, { credentials: 'same-origin' });
			if (!r.ok) throw new Error(`HTTP ${r.status}`);
			const body = (await r.json()) as EventList;
			// Without a cursor the page starts from now: what it loaded is current.
			if (this.cursor !== null && (body.reset || body.events.length)) batch = { events: body.events ?? [], reset: !!body.reset };
			this.cursor = body.cursor;
			this.failures = 0;
			this.failingSince = 0;
		} catch {
			this.failures++;
			this.failingSince ||= Date.now();
		} finally {
			this.inFlight = false;
		}
		this.down = isDown(this.failingSince, Date.now());
		if (batch) {
			for (const fn of [...this.listeners]) {
				try {
					fn(batch);
				} catch (e) {
					console.error('live update', e);
				}
			}
		}
		if (this.listeners.size && this.timer === undefined) this.timer = setTimeout(() => this.poll(), nextDelay(this.failures, interval()));
	}
}

const pollers = new Map<string, Poller>();

function poller(set: string): Poller {
	let p = pollers.get(set);
	if (!p) pollers.set(set, (p = new Poller(set)));
	return p;
}

/** Follows a set's events; returns the function that stops following (an onMount's cleanup). */
export function follow(set: string, fn: Listener): () => void {
	const p = poller(set);
	p.add(fn);
	return () => p.remove(fn);
}

/** The set's poller state, for showing the offline status. */
export function liveStatus(set: string): { readonly down: boolean } {
	return poller(set);
}
