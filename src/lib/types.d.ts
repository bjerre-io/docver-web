declare module 'markdown-it-footnote' {
	import type { PluginSimple } from 'markdown-it';
	const footnote: PluginSimple;
	export default footnote;
}

declare module 'cloudflare:workers' {
	export const env: unknown;
}
