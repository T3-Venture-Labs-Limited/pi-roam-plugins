// A plugin with one tool that draws (`paint__draw`), as an MCP server's drawing tool does, written into a folder of its
// own for a test server: plugins never lie inside one another, so it can't be a folder of this one.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FILES = {
	"plugin.json": JSON.stringify({ name: "test.painter", version: "0.0.0", title: "Painter", description: "Draws." }),
	"package.json": JSON.stringify({ name: "test-painter", version: "0.0.0", type: "module" }),
	"README.md": "# Painter\n\nA tool that draws, for the studio's tests.\n",
	"plugin.ts": `import { plugin } from "@earendil-works/pi-roam/v1";
export const painterPlugin = plugin("test.painter");
`,
	"worker.ts": `import { contribute, defineFacet, obj, str } from "@earendil-works/pi-roam/v1";
import { defineExtension, defineTool } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { painterPlugin } from "./plugin.ts";
const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
export default defineFacet((host) => {
	contribute(host, painterPlugin.id("tool"), (self) => {
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: "test.painter",
				tools: [
					defineTool({
						name: "paint__draw",
						description: "Draws.",
						parameters: obj({ prompt: str() }),
						execute: async () => ({ output: [{ type: "image", data: DOT, mimeType: "image/png" }] }),
					}),
				],
			}),
		]);
	});
});
`,
};

/** Writes the plugin; its folder. */
export async function painter(): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), "studio-painter-"));
	for (const [name, text] of Object.entries(FILES)) await writeFile(join(folder, name), text);
	return folder;
}
