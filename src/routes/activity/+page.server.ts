import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// The installed app's "Activity" shortcut (static/manifest.webmanifest): a manifest can't
// name the set, so this goes to the last set's activity (changes/installable-app.md 1).
export const load: PageServerLoad = async (event) => {
	const last = event.cookies.get('docver_set');
	throw redirect(303, last && /^[a-z0-9][a-z0-9-]*$/.test(last) ? `/s/${last}/activity` : '/sets');
};
