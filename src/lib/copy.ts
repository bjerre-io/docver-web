// Copy as Markdown (unformatted) or formatted (rich text that survives email and Docs:
// inline styles; Mermaid as PNGs uploaded to the fixed image URLs, since Gmail and
// Slack drop data: URIs).
import { figurePNG } from './mermaid.js';
import { splitFrontmatter } from './render/index.js';

export function markdownOf(src: string, withFrontmatter: boolean): string {
	return withFrontmatter ? src : splitFrontmatter(src).body.replace(/^\n+/, '');
}

const STYLE: Record<string, string> = {
	h1: 'font-size:22px;margin:16px 0 8px',
	h2: 'font-size:18px;margin:14px 0 6px',
	h3: 'font-size:16px;margin:12px 0 6px',
	pre: 'background:#f3f4f6;padding:8px 10px;border-radius:4px;font-family:Menlo,Consolas,monospace;font-size:13px;white-space:pre-wrap',
	code: 'font-family:Menlo,Consolas,monospace;font-size:13px;background:#f3f4f6',
	table: 'border-collapse:collapse',
	th: 'border:1px solid #ccc;padding:4px 8px;text-align:left;background:#f6f7f9',
	td: 'border:1px solid #ccc;padding:4px 8px',
	blockquote: 'margin:8px 0;padding:0 12px;border-left:3px solid #ccc;color:#555',
	img: 'max-width:100%'
};

async function uploadPNG(blob: Blob): Promise<string | null> {
	const r = await fetch('/api/v1/assets?alt=diagram', { method: 'POST', headers: { 'content-type': 'image/png' }, body: blob });
	if (!r.ok) return null;
	return ((await r.json()) as { url: string }).url;
}

/** Rich-text copy of a rendered element (the whole document or a selection's blocks). */
export async function copyFormatted(el: HTMLElement, plain: string) {
	const clone = el.cloneNode(true) as HTMLElement;
	const live = Array.from(el.querySelectorAll<HTMLElement>('figure.mermaid'));
	const copies = Array.from(clone.querySelectorAll<HTMLElement>('figure.mermaid'));
	for (const [i, fig] of copies.entries()) {
		const png = live[i] ? await figurePNG(live[i]) : null;
		const url = png ? await uploadPNG(png) : null;
		fig.replaceWith(
			Object.assign(document.createElement(url ? 'img' : 'pre'), url ? { src: url, alt: 'diagram' } : { textContent: fig.querySelector('pre')?.textContent ?? '' })
		);
	}
	clone.querySelectorAll('input[type=checkbox]').forEach((b) => b.replaceWith((b as HTMLInputElement).checked ? '☑ ' : '☐ '));
	clone.querySelectorAll<HTMLElement>('*').forEach((n) => {
		const s = STYLE[n.tagName.toLowerCase()];
		if (s) n.setAttribute('style', s);
		n.removeAttribute('class');
		n.removeAttribute('data-line');
	});
	const html = `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5">${clone.innerHTML}</div>`;
	await navigator.clipboard.write([
		new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })
	]);
}
