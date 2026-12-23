// The studio over HTTP: the media (`own.ts`' `MEDIA_PATH`) and the workbench's API (`/x/superdao.studio/v2/…`), of which
// the page uses only what has a file or an archive for a body (the rest goes over its link: the studio's `request`).
// Every request is a signed-in person's who holds the
// studio with Use at Pi (403 for anyone else, before the engine hears of it), then the engine's own handler answers it
// over its socket. A media file's bytes are read here, piece by piece as the browser pulls, from the path the engine
// names; an upload's body streams through; a ZIP is passed on as it is made. A change needs a same-origin request (the
// base's HTTP refuses foreign ones; checked again here, since a change may spend money).
import { open } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import {
	type Ctx,
	contribute,
	type FacetHost,
	isChordError,
	PI_WORKSPACE,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { abortWhenLost, Http, type HttpRequest, type HttpResponse, OneThing } from "@earendil-works/pi-roam/v1/server";
import { type StudioId, StudioKind } from "./contract.ts";
import { bodyOf, type EngineCall, EngineDown, type EngineProcess } from "./engine-process.ts";

/** What the route asks the engine through. */
type Engine = Pick<EngineProcess, "request" | "whole">;

import { API_PATH, MEDIA_PATH } from "./own.ts";
import { studioPlugin } from "./plugin.ts";

/** The largest upload (the engine's own limit for a file). */
const UPLOAD_MAX = 512 * 1024 * 1024;

/** The bodies of everything else are small JSON. */
const JSON_MAX = 8 * 1024 * 1024;

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** Where the page may frame and load from besides itself: HyperFrames' previews on this machine, Replicate's examples. */
const CSP: Readonly<Record<string, readonly string[]>> = {
	"frame-src": ["http://127.0.0.1:*"],
	"img-src": ["https://replicate.delivery", "https://*.replicate.delivery"],
};

/** Serves the API on `host` over `engine`. */
export function serveApi(host: FacetHost<PiRoamPrincipal>, engine: Engine): void {
	contribute(host, studioPlugin.id("api"), (self) => {
		const one = self.get(OneThing, { kind: StudioKind.name });
		self.contribute(Http, {
			csp: CSP,
			routes: Object.fromEntries([
				[
					`GET ${MEDIA_PATH}`,
					{
						handler: (request: HttpRequest, ctx: Ctx) =>
							answer(request, one.thing.value as StudioId, engine, ctx),
					},
				],
				...METHODS.map((method) => [
					`${method} ${API_PATH}/*`,
					{
						handler: (request: HttpRequest, ctx: Ctx) =>
							answer(request, one.thing.value as StudioId, engine, ctx),
					},
				]),
			]),
		});
	});
}

/** The answer to `request`, for a person with Use on `studio` only. */
async function answer(request: HttpRequest, studio: StudioId, engine: Engine, ctx: Ctx): Promise<HttpResponse> {
	if (request.method !== "GET" && request.method !== "HEAD" && !fromHere(request)) return NO;
	const held = await admitted(studio, ctx);
	if (held === undefined) return NO;
	// The engine's own settings name a program it runs: only who holds the studio's settings changes them.
	if (request.path === `${API_PATH}/settings` && request.method !== "GET" && held.configure === undefined) {
		held.release();
		return NO;
	}
	// Use taken back while a file is read or a ZIP is made cuts it.
	const lost = new AbortController();
	const release = () => {
		lost.abort();
		held.release();
	};
	abortWhenLost(held, "trouble", lost, ctx);
	const over = ctx.abortSignal;
	if (over === undefined || over.aborted) release();
	else over.addEventListener("abort", release, { once: true });
	const signal = over === undefined ? lost.signal : AbortSignal.any([over, lost.signal]);
	try {
		if (request.path === MEDIA_PATH) {
			const asset = request.query.get("asset") ?? "";
			const as = request.query.get("as") ?? "file";
			const width = Number(request.query.get("w") ?? 320) || 320;
			if (!FORMS.includes(as) || !/^[0-9A-Za-z_-]{8,64}$/.test(asset)) return { kind: "error", status: 400 };
			return await file(`${API_PATH}/assets/${asset}/${as}?w=${width}`, engine, signal);
		}
		const search = request.query.toString();
		const path = `${request.path}${search === "" ? "" : `?${search}`}`;
		if (FILE.test(request.path) && request.method !== "POST") return await file(path, engine, signal);
		const type = request.headers.get("content-type");
		const upload = request.method === "POST" && UPLOADS.test(request.path);
		const call: EngineCall = {
			method: request.method,
			path,
			headers: type === null ? {} : { "content-type": type },
			...(request.method === "GET" ? {} : { body: request.body(upload ? UPLOAD_MAX : JSON_MAX) }),
			signal,
		};
		if (request.path === `${API_PATH}/assets/zip`) {
			const said = await engine.request(call);
			if (said.headers["content-type"] === "application/zip") return zipped(said);
			return {
				kind: "json",
				status: said.statusCode ?? 500,
				value: JSON.parse((await bodyOf(said)).toString("utf8")),
			};
		}
		const { status, body } = await engine.whole(call);
		return { kind: "json", status, value: JSON.parse(body.toString("utf8")) };
	} catch (error) {
		if (lost.signal.aborted && over?.aborted !== true) return NO;
		if (error instanceof EngineDown) {
			return {
				kind: "json",
				status: 503,
				value: { error: "engine-down", message: "Studio is starting. Try again in a moment." },
			};
		}
		throw error;
	}
}

const NO: HttpResponse = {
	kind: "json",
	status: 403,
	value: { error: "forbidden", message: "Studio is not yours to use here." },
};

/** How the media route serves an asset. */
const FORMS: readonly string[] = ["file", "thumb", "poster"];

/** An asset's bytes, its thumbnail or its poster. */
const FILE = new RegExp(`^${API_PATH.replaceAll(".", "\\.")}/assets/[^/]+/(file|thumb|poster)$`);

/** The requests whose body is a file. */
const UPLOADS = new RegExp(`^${API_PATH.replaceAll(".", "\\.")}/(assets/import|masks)$`);

/** The studio held where it lives as the person `ctx` acts as, `undefined` for anyone it gives no Use. */
async function admitted(studio: StudioId, ctx: Ctx) {
	if ((ctx.principal as PiRoamPrincipal | undefined)?.kind !== "person" || studio === ("" as StudioId))
		return undefined;
	try {
		const held = await ctx.get(StudioKind.contract, { workspace: PI_WORKSPACE, thing: studio });
		if (held.trouble !== undefined) return held;
		held.release();
	} catch (error) {
		if (!isChordError(error) || error.code !== "forbidden") throw error;
	}
	return undefined;
}

/** Whether a change comes from the Pi's own page (or from no browser). */
function fromHere(request: HttpRequest): boolean {
	const site = request.headers.get("sec-fetch-site");
	const origin = request.headers.get("origin");
	return (
		(site === null || site === "same-origin" || site === "none") && (origin === null || origin === request.origin)
	);
}

/** An asset's file: the engine says which it is and its type; its bytes are read here, with ranges. */
async function file(path: string, engine: Engine, signal: AbortSignal): Promise<HttpResponse> {
	const said = await engine.request({ method: "HEAD", path, headers: { "x-studio-path": "1" }, signal });
	said.resume();
	const place = said.headers["x-studio-path"];
	if (said.statusCode !== 200 || typeof place !== "string") return { kind: "error", status: said.statusCode ?? 404 };
	const handle = await open(decodeURIComponent(place), "r");
	const close = () => void handle.close().catch(() => undefined);
	if (signal.aborted) close();
	else signal.addEventListener("abort", close, { once: true });
	const { size } = await handle.stat();
	return {
		kind: "bytes",
		mime: said.headers["content-type"] ?? "application/octet-stream",
		size,
		ranges: true,
		inline: true,
		headers: { "Cache-Control": "private, max-age=31536000, immutable" },
		read: async (offset, length) => {
			signal.throwIfAborted();
			const bytes = new Uint8Array(length);
			const { bytesRead } = await handle.read(bytes, 0, length, offset);
			return bytes.subarray(0, bytesRead);
		},
	};
}

/** A ZIP as the engine writes it: its length isn't known, so it is read until it ends. */
function zipped(said: IncomingMessage): HttpResponse {
	const chunks = said[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
	let rest: Buffer = Buffer.alloc(0);
	return {
		kind: "bytes",
		mime: "application/zip",
		download: "studio-assets.zip",
		headers: { "Cache-Control": "no-store" },
		// Pulled in order: each read goes on where the one before ended.
		read: async (_offset, length) => {
			while (rest.length === 0) {
				const next = await chunks.next();
				if (next.done === true) {
					// The engine aborts the connection when the archive failed: a short one is never passed off as whole.
					if (!said.complete) throw new Error("studio: the archive was cut short");
					return new Uint8Array();
				}
				rest = next.value;
			}
			const part = rest.subarray(0, length);
			rest = rest.subarray(part.length);
			return new Uint8Array(part);
		},
	};
}
