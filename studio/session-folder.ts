// Files between a session's folder and the studio, through the environment its conversation works in (this machine or
// another): the pictures an agent names by path, and the finished files, written into a folder inside the session's own.
import { type Context, PluginError } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import type { ToolAsset } from "./contract.ts";
import { studioPlugin } from "./plugin.ts";

/** The largest file taken from a session's folder. */
const SOURCE_MAX = 200 * 1024 * 1024;

/** The largest file written into one: a longer video stays in the gallery. */
export const SAVE_MAX = 200 * 1024 * 1024;

/** The bytes of the file at `path` (absolute, or from the session's folder). */
export async function readSource(env: ExecutionEnv, path: string, context: Context): Promise<Uint8Array> {
	const full = done(await env.absolutePath(path, context), path);
	const { size } = done(await env.fileInfo(full, context), path);
	if (size > SOURCE_MAX) throw refused(`${path} is larger than 200 MB`);
	return done(await env.readBinaryFile(full, context), path);
}

/**
 * Writes an asset into `folder` inside the session's own (an absolute path, `..` or a link leading out is refused),
 * named by its content as `image-1a2b3c4d.png`, so saving it again writes the same file; `read` answers its bytes from
 * an offset. Answers the full path.
 */
export async function saveAsset(
	env: ExecutionEnv,
	folder: string,
	asset: ToolAsset,
	read: (offset: number) => Promise<Uint8Array>,
	context: Context,
): Promise<string> {
	const parts = folder.split(/[/\\]+/).filter((part) => part !== "" && part !== ".");
	if (/^([/\\]|[A-Za-z]:)/.test(folder) || parts.includes(".."))
		throw refused(`the folder ${folder} must stay inside the session's own`);
	const root = done(await env.canonicalPath(env.cwd, context), env.cwd);
	const dir = done(await env.joinPath([root, ...parts], context), folder);
	done(await env.createDir(dir, { recursive: true }, context), dir);
	// Made: a link on the way shows only now.
	const real = done(await env.canonicalPath(dir, context), dir);
	if (real !== root && !real.startsWith(root.endsWith("/") ? root : `${root}/`))
		throw refused(`the folder ${folder} leads out of the session's own`);
	const name = `${asset.kind}-${asset.sha256.slice(0, 8)}.${asset.ext}`;
	const target = done(await env.joinPath([real, name], context), name);
	const partial = done(await env.joinPath([real, `.${name}.${asset.id}.part`], context), name);
	try {
		done(await env.writeFile(partial, new Uint8Array(), context), partial);
		for (let at = 0; at < asset.bytes; ) {
			const chunk = await read(at);
			if (chunk.length === 0) throw refused(`${asset.id} ended early`);
			done(await env.appendFile(partial, chunk, context), partial);
			at += chunk.length;
		}
		done(await env.renameFile(partial, target, context), target);
	} catch (error) {
		await env.remove(partial, { force: true }, context).catch(() => undefined);
		throw error;
	}
	return target;
}

/** `result`'s value; a failure as a refusal naming what it was about. */
function done<T>(
	result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error },
	about: string,
): T {
	if (result.ok) return result.value;
	throw refused(`${about}: ${result.error.message}`);
}

function refused(why: string): PluginError {
	return new PluginError(studioPlugin.id("file"), `studio: ${why}`);
}
