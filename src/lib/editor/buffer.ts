// The local buffer: every change is kept in the browser until the server has it, so a
// dropped connection or a closed tab loses nothing. (localStorage: one entry per file.)
export interface Buffered {
	text: string;
	base_commit: string;
	base_blob_sha: string;
	version: number;
	at: number;
}

const key = (set: string, branch: string, path: string) => `docver:buf:${set}:${branch}:${path}`;

export function readBuffer(set: string, branch: string, path: string): Buffered | null {
	try {
		const v = localStorage.getItem(key(set, branch, path));
		return v ? (JSON.parse(v) as Buffered) : null;
	} catch {
		return null;
	}
}

export function writeBuffer(set: string, branch: string, path: string, b: Buffered) {
	try {
		localStorage.setItem(key(set, branch, path), JSON.stringify(b));
	} catch {
		/* full or disabled: the server draft is the copy */
	}
}

export function clearBuffer(set: string, branch: string, path: string) {
	try {
		localStorage.removeItem(key(set, branch, path));
	} catch {
		/* ignore */
	}
}
