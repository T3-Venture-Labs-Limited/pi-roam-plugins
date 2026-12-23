// The webhook route (`POST /x/superdao.automations/hook/<automation>`), the one door open to callers with no sign-in:
// each call proves itself with its automation's own secret over the raw body (`engine/auth.ts`). Order, as ohmydsh's:
// the body (at most 1 MiB: 413), the proof, then the event.
//
// One answer, 401, for everything unproven: an unknown id, an automation that isn't a webhook, is off or lives in an
// archived place, a wrong or missing secret. So nobody without the secret learns whether an automation is there. Only a
// proven call is told more (off 404, paused 503, a limit 429, a repeat 200). A refused call of a real automation leaves
// a row in its log, at most ten a minute.

import { type Ctx, contribute, type FacetHost, type PiRoamPrincipal, reportError } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import type { AutomationId } from "./contract.ts";
import { generateSecret, verifyWebhook } from "./engine/auth.ts";
import { RejectLimiter } from "./engine/limits.ts";
import { webhookEvent } from "./engine/webhook-event.ts";
import { HOOK_BASE } from "./own.ts";
import { AutomationPlaces } from "./places.ts";
import { automationsPlugin } from "./plugin.ts";
import { AutomationsStore } from "./store.ts";

/** The largest body a webhook takes. */
export const BODY_MAX = 1024 * 1024;

/** Serves the webhook route on `host`. */
export function serveHooks(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, automationsPlugin.id("hooks"), (self) => {
		const store = self.get(AutomationsStore, {});
		const places = self.get(AutomationPlaces, {});
		const secrets = self.get(Secrets, {});
		const runtime = self.registry(ServerRuntime);
		const rejects = new Map<AutomationId, RejectLimiter>();
		/** What an id that names nothing is checked against: as much work as a real one. */
		const nobody = generateSecret();

		const hook = async (request: HttpRequest, root: Ctx<PiRoamPrincipal>): Promise<HttpResponse> => {
			const body = await wholeBody(request);
			// Any text: it is looked up among the live ones, and an unknown one is refused as a wrong secret is.
			const automation = request.params.automation as AutomationId;
			const place = places.list.value.find((each) => each.automation === automation);
			const row =
				place === undefined ? undefined : (await store.automations.one.page({ automation }, 1, root)).items[0];
			const source = row?.settings.source;
			const hooked = source?.kind === "webhook" ? source : undefined;
			const headers = Object.fromEntries(request.headers);
			// A relay or a public address reaches the server from this machine: that is no local caller.
			const remoteAddress = request.provenance.kind === "local" ? request.remoteAddress : undefined;
			const now = Date.now();
			const verify = (secret: string | undefined, auth = hooked?.auth ?? "token") =>
				verifyWebhook({ auth, secret, headers, body, remoteAddress, now });
			const proof =
				hooked === undefined
					? { ...verify(nobody, "token"), ok: false as const, reason: "unknown" }
					: hooked.auth === "none" || row!.secret === ""
						? verify(undefined)
						: await withSecret(
								secrets,
								{ thing: automation, token: row!.secret },
								(bytes) => verify(new TextDecoder().decode(bytes)),
								root,
							);
			if (!proof.ok) {
				if (hooked !== undefined) {
					const limiter = rejects.get(automation) ?? new RejectLimiter();
					rejects.set(automation, limiter);
					if (limiter.allow(now)) {
						const summary = `POST from ${request.remoteAddress ?? "unknown"}`;
						await store.rejected({ automation, summary, bytes: body.length, reason: proof.reason }, root);
					}
				}
				return answer(401, { error: "unauthorized" });
			}
			const event = webhookEvent(body, headers, request.remoteAddress, now);
			const run = await store.start({ automation, name: place!.name, event, test: false, quiet: false }, root);
			if (run === null) return answer(401, { error: "unauthorized" });
			if (run.status === "pending") return answer(202, { accepted: true, run: run.run });
			switch (run.reason) {
				case "duplicate":
					return answer(200, { accepted: false, duplicate: true });
				case "filtered":
					return answer(202, { accepted: false, filtered: true });
				case "off":
					return answer(404, { error: "off" });
				case "paused":
					return answer(503, { accepted: false, reason: "paused" }, "600");
				default:
					return answer(429, { accepted: false, reason: run.reason }, "60");
			}
		};

		self.contribute(Http, {
			routes: {
				[`POST ${HOOK_BASE}/:automation`]: {
					// Called from anywhere, always without a principal: its secret is its proof.
					crossSite: true,
					handler: async (request, ctx) => {
						try {
							return await runtime.value.host.root((root) => hook(request, root), ctx);
						} catch (error) {
							// A body too large or cut short is the request's own answer (413, 400).
							if (typeof (error as { status?: unknown } | null)?.status === "number") throw error;
							reportError("automations: a webhook call failed", error, ctx);
							return answer(500, { error: "internal" });
						}
					},
				},
			},
		});
	});
}

/** A request's body as received, whole. */
async function wholeBody(request: HttpRequest): Promise<Buffer> {
	const chunks: Uint8Array[] = [];
	for await (const chunk of request.body(BODY_MAX)) chunks.push(chunk);
	return Buffer.concat(chunks);
}

function answer(status: number, value: Record<string, string | boolean>, retryAfter?: string): HttpResponse {
	return {
		kind: "json",
		status,
		value,
		headers: { "cache-control": "no-store", ...(retryAfter === undefined ? {} : { "retry-after": retryAfter }) },
	};
}
