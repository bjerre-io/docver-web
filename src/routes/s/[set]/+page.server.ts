import { redirect } from '@sveltejs/kit';
import { editURL, viewURL } from '#lib/format.js';
import type { PageServerLoad } from './$types';

// A set opens as its workspace: the living documents on main, in the editor (or the
// read view for readers and reviewed sets). History and changes are under Activity.
export const load: PageServerLoad = async (event) => {
	const { set } = await event.parent();
	const direct = set.policy?.editing !== 'reviewed';
	throw redirect(303, direct && event.locals.user?.canWrite ? editURL(set.slug, 'main') : viewURL(set.slug, ''));
};
