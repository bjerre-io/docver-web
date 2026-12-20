// Mermaid in the browser only (it needs a DOM), loaded when a page has a diagram.
// SVGs are cached by the source's hash, so re-rendering a preview never redraws an
// unchanged diagram. A syntax error keeps the last good drawing, greyed, with the error.
import { hash } from './render/index.js';

type Mermaid = typeof import('mermaid').default;
let loading: Promise<Mermaid> | null = null;
const svgs = new Map<string, string>();
const lastGood = new Map<string, string>(); // by position on the page: keeps a drawing while its source is broken
let n = 0;

function dark() {
	return matchMedia('(prefers-color-scheme: dark)').matches;
}

function load(): Promise<Mermaid> {
	loading ??= import('mermaid').then((m) => {
		m.default.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark() ? 'dark' : 'default' });
		return m.default;
	});
	return loading;
}

/** Checks a diagram's syntax; null when it parses. */
export async function parseError(src: string): Promise<string | null> {
	const m = await load();
	try {
		await m.parse(src);
		return null;
	} catch (e) {
		return (e as Error).message ?? String(e);
	}
}

/** Draws every <figure class="mermaid"> in root that isn't drawn yet. */
export async function renderMermaid(root: HTMLElement) {
	const figs = Array.from(root.querySelectorAll<HTMLElement>('figure.mermaid'));
	if (figs.length === 0) return;
	const m = await load();
	for (const [i, fig] of figs.entries()) {
		const key = fig.dataset.srcHash ?? '';
		if (fig.dataset.drawn === key) continue;
		const src = fig.querySelector('pre.mermaid-src')?.textContent ?? '';
		if (hash(src) !== key) continue;
		let svg = svgs.get(key);
		let err: string | null = null;
		if (!svg) {
			try {
				svg = (await m.render(`mermaid-${++n}`, src)).svg;
				svgs.set(key, svg);
			} catch (e) {
				err = (e as Error).message ?? String(e);
				document.getElementById(`dmermaid-${n}`)?.remove(); // mermaid leaves an error box behind
			}
		}
		const slot = `${i}`;
		fig.querySelector('.mermaid-out')?.remove();
		fig.querySelector('.mermaid-error')?.remove();
		const out = document.createElement('div');
		out.className = 'mermaid-out';
		if (svg) {
			out.innerHTML = svg;
			lastGood.set(slot, svg);
			fig.classList.remove('stale');
		} else if (lastGood.has(slot)) {
			out.innerHTML = lastGood.get(slot)!;
			fig.classList.add('stale');
		}
		fig.prepend(out);
		if (err) {
			const e = document.createElement('div');
			e.className = 'mermaid-error';
			e.textContent = err.split('\n').slice(0, 4).join('\n');
			fig.append(e);
		}
		fig.classList.toggle('rendered', !!out.innerHTML);
		fig.dataset.drawn = key;
	}
}

/** SVG of a figure as a PNG (2×), for formatted copy. */
export async function figurePNG(fig: HTMLElement): Promise<Blob | null> {
	const svg = fig.querySelector('svg');
	if (!svg) return null;
	const box = svg.getBoundingClientRect();
	const w = Math.max(1, Math.round(box.width)),
		h = Math.max(1, Math.round(box.height));
	const clone = svg.cloneNode(true) as SVGElement;
	clone.setAttribute('width', String(w));
	clone.setAttribute('height', String(h));
	const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));
	const img = new Image();
	img.src = url;
	await img.decode();
	const c = document.createElement('canvas');
	c.width = w * 2;
	c.height = h * 2;
	const g = c.getContext('2d')!;
	g.fillStyle = '#fff';
	g.fillRect(0, 0, c.width, c.height);
	g.drawImage(img, 0, 0, c.width, c.height);
	return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
}
