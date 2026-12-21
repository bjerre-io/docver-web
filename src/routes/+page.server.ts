import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// Home is the set you were last in; the list of sets the first time.
export const load: PageServerLoad = async (event) => {
	const last = event.cookies.get('docver_set');
	throw redirect(303, last && /^[a-z0-9][a-z0-9-]*$/.test(last) ? `/s/${last}` : '/sets');
};
