// The Worker's bindings and variables (cloudflare.config.ts; secrets set with cf).
import { env as cf } from 'cloudflare:workers';
import type { Fetcher, R2Bucket } from '@cloudflare/workers-types';

export interface AppEnv {
	ISSUER: string;
	OIDC_CLIENT_ID: string;
	OIDC_CLIENT_SECRET: string;
	SESSION_KEY: string; // base64 of 32 random bytes
	API_BASE: string;
	PUBLIC_URL: string;
	READ_GROUP: string;
	WRITE_GROUP: string;
	ACCEPT_GROUP: string;
	API?: Fetcher; // service binding to api-auth (production)
	IMAGES?: R2Bucket;
	/** Development only: call docver directly with plain fetch. */
	API_DIRECT?: string;
	/** Development only: the access token to use instead of signing in. */
	DEV_TOKEN?: string;
}

export const env = cf as unknown as AppEnv;
