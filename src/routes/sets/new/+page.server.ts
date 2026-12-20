import { fail, redirect, error } from '@sveltejs/kit';
import { ApiError, post } from '#lib/server/api.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user?.canWrite) throw error(403, 'Creating a set needs the group docs-write.');
	return { design: url.searchParams.get('design') ?? '', devlog: url.searchParams.get('devlog') ?? '' };
};

const nums = (s: FormDataEntryValue | null) =>
	String(s ?? '')
		.split(/[\s,]+/)
		.filter(Boolean)
		.map(Number);

export const actions: Actions = {
	default: async (event) => {
		const f = await event.request.formData();
		const body = {
			kind: String(f.get('kind')),
			title: String(f.get('title') ?? '').trim(),
			slug: String(f.get('slug') ?? '').trim(),
			design: nums(f.get('design')),
			devlog: nums(f.get('devlog'))
		};
		if (!body.slug) {
			body.slug = body.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 63);
		}
		if (body.design.some((n) => !Number.isInteger(n) || n <= 0) || body.devlog.some((n) => !Number.isInteger(n) || n <= 0)) {
			return fail(400, { ...body, error: 'Numbers must be positive whole numbers, separated by commas.' });
		}
		let set: any;
		try {
			set = await post(event, '/sets', body);
		} catch (e) {
			if (e instanceof ApiError) return fail(e.status, { ...body, error: e.message });
			throw e;
		}
		throw redirect(303, `/s/${set.slug}`);
	}
};
