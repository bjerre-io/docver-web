// References into docver, as beads hold them in spec_id: docver:<set>/<path>[@<rev>][#<section>].
// No rev follows the live main; a section is a heading's anchor slug, as rendered.

export function docRef(set: string, path: string, rev?: string | null, section?: string | null): string {
	let r = `docver:${set}/${path}`;
	if (rev && rev !== 'main') r += `@${rev}`;
	if (section) r += `#${section}`;
	return r;
}
