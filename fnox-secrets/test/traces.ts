// Looks for a value in every file below a folder: as it is, and in the ways a store or a log might write it.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/** The files below `root` that hold `value` (as text, UTF-16, hex or base64 at any offset). */
export async function tracesOf(value: string, root: string): Promise<string[]> {
	const plain = Buffer.from(value, "utf8");
	const wanted = [plain, Buffer.from(value, "utf16le"), Buffer.from(plain.toString("hex"))];
	// Base64 depends on where in its text the value starts: its middle for each of the three offsets.
	for (let shift = 0; shift < 3; shift++) {
		const text = Buffer.concat([Buffer.alloc(shift), plain]).toString("base64");
		wanted.push(Buffer.from(text.slice(shift === 0 ? 0 : 4, -4)));
	}
	const found: string[] = [];
	for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const path = join(entry.parentPath, entry.name);
		const bytes = await readFile(path).catch(() => Buffer.alloc(0));
		if (wanted.some((piece) => bytes.includes(piece))) found.push(path);
	}
	return found;
}
