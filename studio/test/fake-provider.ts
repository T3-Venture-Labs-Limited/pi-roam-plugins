// A stand-in for the paid services, on this machine: an OpenAI-compatible image endpoint (`/v1/images/…`), OpenRouter's
// catalogs and video jobs, Pi's own image models' chat endpoint, Grok (`/xai/v1/…`) and ChatGPT's pictures (`/chatgpt/…`).
// Its pictures are PNGs it draws, its speech a made-up MP3 file; it notes each request's key and headers.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { deflateSync } from "node:zlib";

/** A picture of `width` by `height` in one colour with a lighter disc, as PNG. */
export function png(width: number, height: number, [r, g, b]: readonly [number, number, number]): Buffer {
	const raw = Buffer.alloc((width * 3 + 1) * height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const lit = (x - width / 2) ** 2 + (y - height / 2) ** 2 < (Math.min(width, height) / 3) ** 2 ? 70 : 0;
			raw.set(
				[Math.min(255, r + lit), Math.min(255, g + lit), Math.min(255, b + lit)],
				y * (width * 3 + 1) + 1 + x * 3,
			);
		}
	}
	const chunk = (type: string, data: Buffer): Buffer => {
		const body = Buffer.concat([Buffer.from(type), data]);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE(crc(body), body.length + 4);
		return out;
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(width, 0);
	head.writeUInt32BE(height, 4);
	head.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", head),
		chunk("IDAT", deflateSync(raw)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

function crc(bytes: Buffer): number {
	let value = ~0;
	for (const byte of bytes) {
		value ^= byte;
		for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
	}
	return ~value >>> 0;
}

export type FakeProvider = {
	/** The address of its OpenAI-compatible API. */
	readonly base: string;
	/** What was asked: the path, the bearer key and the JSON body (a multipart one's length). */
	readonly asked: { readonly path: string; readonly key: string; readonly body: unknown; readonly account?: string }[];
	/** How Grok and ChatGPT answer the next requests: as usual (`undefined`), or with this status and message. */
	refuse: { readonly status: number; readonly message: string } | undefined;
	/** Holds image answers until `go` resolves. */
	hold(go: Promise<void> | undefined): void;
	/** What a video job says at each poll: still running until it is `true`. */
	videoDone: boolean;
	close(): Promise<void>;
};

const COLOURS = [
	[190, 60, 40],
	[40, 110, 170],
	[60, 140, 80],
	[150, 90, 170],
	[200, 150, 50],
] as const;

/** Starts one on `port` (0: a free one); `video`: the bytes its video jobs deliver. */
export async function fakeProvider(port = 0, video?: Buffer): Promise<FakeProvider> {
	const asked: { path: string; key: string; body: unknown; account?: string }[] = [];
	let gate: Promise<void> | undefined;
	let made = 0;
	const state: { videoDone: boolean; refuse: FakeProvider["refuse"] } = { videoDone: true, refuse: undefined };
	const server: Server = createServer((request, response) => {
		void (async () => {
			const path = (request.url ?? "/").split("?")[0]!;
			const body = await bodyOf(request);
			const key = (request.headers.authorization ?? "").replace("Bearer ", "");
			const account = request.headers["chatgpt-account-id"];
			asked.push({ path, key, body, ...(typeof account === "string" ? { account } : {}) });
			const json = (status: number, value: unknown) => {
				response.writeHead(status, { "content-type": "application/json" });
				response.end(JSON.stringify(value));
			};
			const here = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
			if ((path.startsWith("/xai/") || path.startsWith("/chatgpt/")) && request.method === "POST" && state.refuse)
				return json(state.refuse.status, { error: { message: state.refuse.message.replace("TOKEN", key) } });
			if (path === "/xai/v1/tts/voices") return json(200, { voices: [{ voice_id: "eve" }, { voice_id: "castor" }] });
			if (path === "/xai/v1/tts") {
				response.writeHead(200, { "content-type": "audio/mpeg" });
				return response.end(await speech());
			}
			if (/^\/xai\/v1\/videos\/(generations|edits|extensions)$/.test(path))
				return json(200, { request_id: "grok-1" });
			if (path === "/xai/v1/videos/grok-1") {
				return json(
					200,
					state.videoDone
						? {
								status: "done",
								progress: 100,
								video: { url: `${here}/clip.mp4`, duration: 1, respect_moderation: true },
							}
						: { status: "pending", progress: 40 },
				);
			}
			if (path === "/clip.mp4") {
				response.writeHead(200, { "content-type": "video/mp4" });
				return response.end(video);
			}
			if (request.method === "POST" && /\/images(\/generations|\/edits)?$/.test(path)) {
				if (key === "" || key === "wrong") return json(401, { error: { message: "Incorrect API key provided" } });
				await gate;
				return json(200, {
					data: [{ b64_json: png(640, 480, COLOURS[made++ % COLOURS.length]!).toString("base64") }],
				});
			}
			if (path === "/v1/videos/models") return json(200, JSON.parse(await recorded("videos-models")));
			if (path === "/v1/images/models") return json(200, JSON.parse(await recorded("images-models")));
			if (path === "/v1/videos")
				return json(202, { id: "vid_1", status: "pending", polling_url: `${here}/v1/videos/vid_1` });
			if (path === "/v1/videos/vid_1") {
				return json(
					200,
					state.videoDone
						? {
								id: "vid_1",
								status: "completed",
								unsigned_urls: [`${here}/v1/videos/vid_1/content`],
								usage: { cost: 0.4 },
							}
						: { id: "vid_1", status: "in_progress" },
				);
			}
			if (path === "/v1/videos/vid_1/content") {
				response.writeHead(200, { "content-type": "video/mp4" });
				return response.end(video);
			}
			json(404, { error: { message: `no ${path}` } });
		})();
	});
	await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
	return {
		base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
		asked,
		hold: (go) => {
			gate = go;
		},
		get videoDone() {
			return state.videoDone;
		},
		set videoDone(done) {
			state.videoDone = done;
		},
		get refuse() {
			return state.refuse;
		},
		set refuse(refuse) {
			state.refuse = refuse;
		},
		close: () =>
			new Promise((resolve) => {
				server.closeAllConnections();
				server.close(() => resolve());
			}),
	};
}

/** Two seconds of a tone as MP3, made once by ffmpeg. */
let tone: Promise<Buffer> | undefined;
export function speech(): Promise<Buffer> {
	tone ??= new Promise((resolve, reject) => {
		const args = "-v error -f lavfi -i sine=frequency=330:duration=2 -b:a 64k -f mp3 -".split(" ");
		execFile("ffmpeg", args, { encoding: "buffer" }, (error, out) => (error === null ? resolve(out) : reject(error)));
	});
	return tone;
}

/** OpenRouter's catalogs as the original recorded them. */
const recorded = (name: string): Promise<string> =>
	readFile(new URL(`../core/tests/v2/fixtures/openrouter/${name}.json`, import.meta.url), "utf8");

async function bodyOf(request: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(chunk as Buffer);
	const bytes = Buffer.concat(chunks);
	if (bytes.length > 0 && (request.headers["content-type"] ?? "").includes("json"))
		return JSON.parse(bytes.toString("utf8"));
	return bytes.length;
}
