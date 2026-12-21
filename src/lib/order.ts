// The order of documents in the sidebar, kept in docver.yaml at the set's root:
//
//   order:
//     spec: [overview.md, requirements.md, design.md]
//     /: [README.md]
//
// One list of names per folder ("/" is the top). Documents a list leaves out follow
// it, by title.
import { Document, isMap, isSeq, parse } from 'yaml';

export const ORDER_FILE = 'docver.yaml';
export type Order = Record<string, string[]>;

export const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '/');
export const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
export const join = (dir: string, name: string) => (dir === '/' || dir === '' ? name : `${dir}/${name}`);

export function readOrder(src: string | null | undefined): { doc: Record<string, any>; order: Order } {
	let doc: Record<string, any> = {};
	try {
		const d = src ? parse(src) : null;
		if (d && typeof d === 'object' && !Array.isArray(d)) doc = d;
	} catch {
		/* a broken file orders nothing */
	}
	const order: Order = {};
	const o = doc.order;
	if (o && typeof o === 'object')
		for (const [k, v] of Object.entries(o)) if (Array.isArray(v)) order[k] = v.filter((x) => typeof x === 'string');
	return { doc, order };
}

/** docver.yaml with the new order, keeping anything else in it. */
export function writeOrder(doc: Record<string, any>, order: Order): string {
	const clean = Object.fromEntries(Object.entries(order).filter(([, v]) => v.length).sort(([a], [b]) => a.localeCompare(b)));
	const out = { ...doc, order: clean };
	const d = new Document(out);
	const o = d.get('order', true);
	// One line per folder: spec: [overview.md, design.md]
	if (isMap(o)) for (const item of o.items) if (isSeq(item.value)) item.value.flow = true;
	return '# The order of documents in the sidebar, per folder ("/" is the top). Others follow by title.\n' + d.toString({ lineWidth: 0, flowCollectionPadding: false });
}

/** Sorts a folder's files: those in its list first, in that order, then by label. */
export function sortFiles(files: string[], order: Order, label: (p: string) => string): string[] {
	const list = order[files.length ? dirOf(files[0]) : '/'] ?? [];
	const rank = (p: string) => {
		const i = list.indexOf(nameOf(p));
		return i < 0 ? list.length : i;
	};
	return [...files].sort(
		(a, b) => rank(a) - rank(b) || Number(/readme\.md$/i.test(b)) - Number(/readme\.md$/i.test(a)) || label(a).localeCompare(label(b))
	);
}

/**
 * The order after dropping `from` into folder `dir`, before `before` (a path in that
 * folder) or at the end. `shown` is that folder's files as the sidebar shows them.
 * Returns the new order and the file's new path.
 */
export function drop(order: Order, from: string, dir: string, before: string | null, shown: string[]): { order: Order; to: string } {
	const to = join(dir, nameOf(from));
	const next: Order = { ...order };
	const oldDir = dirOf(from);
	if (oldDir !== dir && next[oldDir]) next[oldDir] = next[oldDir].filter((n) => n !== nameOf(from));
	const names = shown.filter((p) => p !== from).map(nameOf);
	const at = before ? names.indexOf(nameOf(before)) : -1;
	names.splice(at < 0 ? names.length : at, 0, nameOf(to));
	next[dir === '' ? '/' : dir] = names;
	return { order: next, to };
}
