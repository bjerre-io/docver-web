import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// The home page's "go to design #" box.
export const GET: RequestHandler = ({ url }) => {
	const d = Number(url.searchParams.get('design'));
	const v = Number(url.searchParams.get('devlog'));
	if (d > 0) throw redirect(303, `/lookup/design/${d}`);
	if (v > 0) throw redirect(303, `/lookup/devlog/${v}`);
	throw redirect(303, '/sets');
};
