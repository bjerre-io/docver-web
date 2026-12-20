// See https://svelte.dev/docs/kit/types#app.d.ts
import type { User } from '#lib/server/session.js';

declare global {
	namespace App {
		interface Error {
			message: string;
			status?: number;
		}
		interface Locals {
			user: User | null;
			/** The signed-in user's access token, for calls to docver. */
			token: string | null;
		}
	}
}

export {};
