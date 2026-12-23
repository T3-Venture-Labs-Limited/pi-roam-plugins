// The engine as the server facet holds it: one child process (`engine.generated.mjs`, built from `core/`), its HTTP on a
// Unix socket in a private folder of the plugin's data, its news and its questions for keys on the child's IPC channel.
// It starts with the facet when there is a library, else at the first request; a crash starts it again after a backoff;
// `stop` ends it and resolves once it is gone. It leads a process group of its own, so whatever it started (ffmpeg, a
// HyperFrames preview) goes with it, and it ends by itself when its channel closes, should this process die first.

import { type ChildProcess, fork } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { Agent, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
	EngineConfig,
	Finished,
	FromEngine,
	SignInService,
	SignInStates,
	SignInToken,
	ToEngine,
} from "./core/src/protocol.ts";

/** What the engine asks and tells. */
export type EngineHost = {
	/** The value of key `ref`, `undefined` for none; refused in words for the person when it can't be read. */
	key(ref: string): Promise<string | undefined>;
	/** Whether there is a key `ref`. */
	has(ref: string): Promise<boolean>;
	/** A token of the subscription for one request; refused in words for the person. */
	token(service: SignInService): Promise<SignInToken>;
	/** A change for open pages. */
	frame(frame: unknown): void;
	/** Tells the session that asked that its job ended; resolves once it is told (else the engine says it again later). */
	finished(finished: Finished): Promise<void>;
	/** Why the engine does not run, `null` once it does. */
	trouble(text: string | null): void;
	log(text: string): void;
};

/** A call of the engine's HTTP. */
export type EngineCall = {
	readonly method: string;
	readonly path: string;
	readonly headers?: Readonly<Record<string, string>>;
	readonly body?: Uint8Array | string | AsyncIterable<Uint8Array>;
	readonly signal?: AbortSignal | undefined;
};

/** The engine can't answer now: it is starting again. */
export class EngineDown extends Error {}

/** What a request says whose engine is gone: no socket, nobody at it, or cut while it was asked (`EPIPE`: while it was written). */
const DOWN: ReadonlySet<string> = new Set(["ECONNREFUSED", "ENOENT", "ECONNRESET", "EPIPE"]);

const READY_MS = 30_000;
/** How long a request waits for a starting engine. */
const WAIT_MS = 20_000;
const BACKOFF_MS = [250, 500, 1000, 2000, 5000, 15_000, 30_000] as const;
/** A run this long counts as healthy: the next crash starts the backoff over. */
const HEALTHY_MS = 60_000;
/** The longest path a Unix socket takes on every system. */
const SOCKET_PATH_MAX = 100;

export class EngineProcess {
	readonly #script: string;
	readonly #root: string;
	readonly #host: EngineHost;
	readonly #env: Readonly<Record<string, string>>;
	#config: EngineConfig = {};
	#signIns: SignInStates = { grok: { state: "none" }, chatgpt: { state: "none" } };
	#child: ChildProcess | undefined;
	#socket: { readonly path: string; readonly folder?: string } | undefined;
	#agent: Agent | undefined;
	#ready: PromiseWithResolvers<void> | undefined;
	#gone: Promise<void> = Promise.resolve();
	#crashes = 0;
	#again: ReturnType<typeof setTimeout> | undefined;
	#stopped = false;
	#running = false;

	/** An engine running `script` over the library in `root`; `env`: more of its environment (tests). */
	constructor(script: string, root: string, host: EngineHost, env: Readonly<Record<string, string>> = {}) {
		this.#script = script;
		this.#root = root;
		this.#host = host;
		this.#env = env;
	}

	/** The engine's process id while it runs (tests). */
	get pid(): number | undefined {
		return this.#child?.pid;
	}

	/** Gives the engine the settings, now and at each start. */
	configure(config: EngineConfig): void {
		this.#config = config;
		this.#send({ kind: "config", config });
	}

	/** Tells the engine how the subscriptions stand, now and at each start. */
	setSignIns(signIns: SignInStates): void {
		this.#signIns = signIns;
		this.#send({ kind: "signIns", signIns });
	}

	/** Starts it when a library is there to go on with (jobs may wait); a new Pi's starts at the first use. */
	startIfUsed(): void {
		if (existsSync(join(this.#root, "studio.db"))) this.#start();
	}

	/**
	 * Answers `call` once its head came; the body is the caller's to read. A read the engine's end cut is asked again of
	 * the next one; anything else throws `EngineDown` then, as it may have been done.
	 */
	request(call: EngineCall): Promise<IncomingMessage> {
		return this.#asked(call, async (answer) => answer);
	}

	/** `call`'s whole answer, asked again as `request` says when its body was cut too. */
	whole(
		call: EngineCall,
	): Promise<{ readonly status: number; readonly headers: IncomingHttpHeaders; readonly body: Buffer }> {
		return this.#asked(call, async (answer) => ({
			status: answer.statusCode ?? 500,
			headers: answer.headers,
			body: await bodyOf(answer),
		}));
	}

	async #asked<T>(call: EngineCall, read: (answer: IncomingMessage) => Promise<T>): Promise<T> {
		const again = call.method === "GET" || call.method === "HEAD";
		for (let tries = 0; ; tries++) {
			await this.#up(call.signal);
			try {
				return await read(await this.#ask(call));
			} catch (error) {
				if (!again || tries >= 20 || !(error instanceof EngineDown)) throw error;
				// Its exit is noticed a moment after its socket went; then `#up` waits for the next one.
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
		}
	}

	async #ask(call: EngineCall): Promise<IncomingMessage> {
		const { body } = call;
		const whole = typeof body === "string" || body instanceof Uint8Array;
		return await new Promise<IncomingMessage>((resolve, reject) => {
			const sent = httpRequest(
				{
					socketPath: this.#socket!.path,
					agent: this.#agent!,
					method: call.method,
					path: call.path,
					headers: {
						host: "studio",
						...(whole ? { "content-length": Buffer.byteLength(body) } : {}),
						...call.headers,
					},
					...(call.signal === undefined ? {} : { signal: call.signal }),
				},
				resolve,
			);
			sent.on("error", (error: NodeJS.ErrnoException) => {
				const down = DOWN.has(error.code ?? "");
				reject(down && call.signal?.aborted !== true ? new EngineDown("studio: the engine went away") : error);
			});
			if (body === undefined || whole) {
				sent.end(body);
				return;
			}
			void (async () => {
				for await (const chunk of body) {
					if (!sent.write(chunk)) await new Promise<void>((go) => sent.once("drain", go).once("close", go));
					if (sent.destroyed) return;
				}
				sent.end();
			})().catch((error: unknown) => {
				// The upload was cut or is too large: the caller's own failure, not the engine's.
				sent.destroy();
				reject(error);
			});
		});
	}

	/** `call`'s answer as JSON, with its status. */
	async json(call: EngineCall): Promise<{ readonly status: number; readonly value: unknown }> {
		const { status, body } = await this.whole(call);
		return { status, value: body.length === 0 ? {} : JSON.parse(body.toString("utf8")) };
	}

	/** Ends it; resolves once its process and its socket's folder are gone. */
	async stop(): Promise<void> {
		this.#stopped = true;
		clearTimeout(this.#again);
		const child = this.#child;
		if (child?.connected === true) child.disconnect();
		const kill = setTimeout(() => {
			if (this.#child !== undefined) killGroup(this.#child);
		}, 5000);
		await this.#gone;
		clearTimeout(kill);
	}

	#send(message: ToEngine): void {
		if (this.#child?.connected === true) this.#child.send(message, () => undefined);
	}

	/** Resolves once the engine answers requests; starts it when it doesn't run. */
	async #up(signal: AbortSignal | undefined): Promise<void> {
		if (this.#stopped) throw new EngineDown("studio: the engine is stopped");
		if (!this.#running && this.#again === undefined) this.#start();
		const { promise: late, reject } = Promise.withResolvers<never>();
		const timer = setTimeout(() => reject(new EngineDown("studio: the engine is starting")), WAIT_MS);
		const cut = () => reject(signal?.reason);
		signal?.addEventListener("abort", cut, { once: true });
		try {
			signal?.throwIfAborted();
			// A start that failed leaves a new promise for the next one.
			while (this.#ready !== undefined && !(await Promise.race([settledOk(this.#ready.promise), late])));
		} finally {
			clearTimeout(timer);
			signal?.removeEventListener("abort", cut);
		}
	}

	#start(): void {
		if (this.#stopped || this.#running) return;
		this.#running = true;
		clearTimeout(this.#again);
		this.#again = undefined;
		this.#ready ??= pending();
		this.#gone = this.#run()
			.catch((error: unknown) => {
				this.#host.log(`the engine could not start: ${String(error)}`);
				return "could not start";
			})
			.then((how) => {
				this.#running = false;
				if (!this.#stopped) this.#later(how);
			});
	}

	/** One run of the process: resolves to how it ended once it exited and what it left is cleared. */
	async #run(): Promise<string> {
		const ready = this.#ready!;
		await mkdir(this.#root, { recursive: true, mode: 0o700 });
		const own = join(this.#root, "engine.sock");
		// A long data folder leaves no room for a socket's path: then a private folder of the system's.
		const folder =
			Buffer.byteLength(own) <= SOCKET_PATH_MAX ? undefined : await mkdtemp(join(tmpdir(), "pi-studio-"));
		const socket = folder === undefined ? { path: own } : { path: join(folder, "engine.sock"), folder };
		if (this.#stopped) return "stopped"; // `stop` ran while the folder was made
		const child = fork(this.#script, [], {
			cwd: this.#root,
			detached: process.platform !== "win32",
			env: { ...childEnv(process.env), ...this.#env, STUDIO_ROOT: this.#root, STUDIO_SOCKET: socket.path },
			execArgv: ["--disable-warning=ExperimentalWarning"],
			stdio: ["ignore", "ignore", "pipe", "ipc"],
		});
		const agent = new Agent({ keepAlive: true, maxSockets: 64 });
		this.#child = child;
		this.#socket = socket;
		this.#agent = agent;
		const began = Date.now();
		let last = "";
		child.stderr?.setEncoding("utf8").on("data", (text: string) => {
			last = (last + text).slice(-2000);
		});
		const exited = new Promise<string>((resolve) => {
			child.once("error", (error) => resolve(error.message));
			child.once("exit", (code, by) => resolve(`exit ${code ?? by}`));
		});
		const slow = setTimeout(() => killGroup(child), READY_MS);
		child.on("message", (message: FromEngine) => {
			if (message.kind === "ready") {
				clearTimeout(slow);
				this.#host.trouble(null);
				ready.resolve();
			} else this.#heard(message);
		});
		this.#send({ kind: "signIns", signIns: this.#signIns });
		this.#send({ kind: "config", config: this.#config });
		const how = await exited;
		clearTimeout(slow);
		agent.destroy();
		// Whatever it started and left behind (it was killed, or crashed) goes with it.
		killGroup(child);
		this.#child = undefined;
		await rm(folder ?? own, { recursive: true, force: true });
		if (Date.now() - began > HEALTHY_MS) this.#crashes = 0;
		if (!this.#stopped) this.#host.log(`the engine ended (${how})${last === "" ? "" : `: ${last.trim()}`}`);
		return how;
	}

	/** Starts it again after the backoff; who waits goes on waiting for that start. */
	#later(how: string): void {
		const wait = BACKOFF_MS[Math.min(this.#crashes++, BACKOFF_MS.length - 1)]!;
		if (this.#crashes > 2) this.#host.trouble(how);
		const before = this.#ready;
		this.#ready = pending();
		before?.reject(new EngineDown("studio: the engine is starting again"));
		this.#again = setTimeout(() => {
			this.#again = undefined;
			this.#start();
		}, wait);
	}

	#heard(message: Exclude<FromEngine, { kind: "ready" }>): void {
		switch (message.kind) {
			case "key":
				void this.#host.key(message.ref).then(
					(value) => this.#send({ kind: "key", id: message.id, ...(value === undefined ? {} : { value }) }),
					(error: unknown) => {
						this.#host.log(`key ${message.ref} could not be read: ${wordsOf(error)}`);
						this.#send({ kind: "key", id: message.id, error: wordsOf(error) });
					},
				);
				return;
			case "has":
				void this.#host.has(message.ref).then(
					(there) => this.#send({ kind: "has", id: message.id, there }),
					() => this.#send({ kind: "has", id: message.id, there: false }),
				);
				return;
			case "token":
				void this.#host.token(message.service).then(
					(token) => this.#send({ kind: "token", id: message.id, token }),
					(error: unknown) => this.#send({ kind: "token", id: message.id, error: wordsOf(error) }),
				);
				return;
			case "frame":
				this.#host.frame(message.frame);
				return;
			case "finished": {
				const { finished } = message;
				void this.#host.finished(finished).then(
					() => this.#send({ kind: "told", jobId: finished.jobId }),
					(error: unknown) => this.#host.log(`job ${finished.jobId} could not be told: ${String(error)}`),
				);
				return;
			}
			case "log":
				this.#host.log(message.text);
		}
	}
}

/** What `error` says, without the plugin's name in front. */
const wordsOf = (error: unknown): string =>
	(error instanceof Error ? error.message : String(error)).replace(/^\w+Error: /, "").replace(/^\w+: /, "");

/** The whole body of `answer`; `EngineDown` when the engine's end cut it. */
export async function bodyOf(answer: IncomingMessage): Promise<Buffer> {
	const chunks: Buffer[] = [];
	try {
		for await (const chunk of answer) chunks.push(chunk as Buffer);
	} catch (error) {
		throw answer.complete ? error : new EngineDown("studio: the engine went away");
	}
	return Buffer.concat(chunks);
}

/** A promise nobody need watch. */
function pending(): PromiseWithResolvers<void> {
	const made = Promise.withResolvers<void>();
	made.promise.catch(() => undefined);
	return made;
}

const settledOk = (promise: Promise<void>): Promise<boolean> =>
	promise.then(
		() => true,
		() => false,
	);

/** Kills `child`'s process group; nothing when it is gone. */
function killGroup(child: ChildProcess): void {
	if (child.pid === undefined) return;
	try {
		process.kill(process.platform === "win32" ? child.pid : -child.pid, "SIGKILL");
	} catch {
		// Gone already.
	}
}

/** The server's environment without what may be a secret: the engine asks for a key when it needs one. */
function childEnv(env: NodeJS.ProcessEnv): Record<string, string> {
	return Object.fromEntries(
		Object.entries(env).filter(
			(entry): entry is [string, string] =>
				entry[1] !== undefined &&
				!/KEY|TOKEN|SECRET|PASSW|CREDENTIAL|AUTH|NODE_OPTIONS|NODE_CHANNEL/i.test(entry[0]),
		),
	);
}
