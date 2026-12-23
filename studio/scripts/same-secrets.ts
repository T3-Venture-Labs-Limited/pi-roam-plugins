// Says whether the copy of the Secrets plugin's contract in `node_modules` is the one beside this folder (`.npmrc` says why
// there is a copy).
import { readFile } from "node:fs/promises";

for (const name of ["contract.server.ts", "contract.web.ts", "names.ts", "plugin.ts"]) {
	const [here, there] = await Promise.all(
		[`../node_modules/superdao-secrets/${name}`, `../../fnox-secrets/${name}`].map((path) =>
			readFile(new URL(path, import.meta.url), "utf8").catch(() => undefined),
		),
	);
	if (here !== there) {
		console.error(`${name} of the Secrets plugin changed: npm run secrets`);
		process.exit(1);
	}
}
