// A webhook call as an event: ohmydsh's packages/triggers `webhookEvent` (MIT, Superdao). The raw body is JSON or text;
// its delivery id header (GitHub, Standard Webhooks, common ones), else the body's hash, tells a repeated delivery.

import { createHash } from "node:crypto";
import type { TriggerEvent } from "./prompt.ts";
import { header } from "./util.ts";

/** A request's headers by lower-case name. */
export type WebhookHeaders = Record<string, string | string[] | undefined>;

/** The event of one authenticated webhook call: `body` as received, from `remote`, at `now`. */
export function webhookEvent(
	body: Buffer,
	headers: WebhookHeaders,
	remote: string | undefined,
	now: number,
): TriggerEvent {
	const text = body.toString("utf8");
	let data: Record<string, unknown>;
	try {
		const parsed = JSON.parse(text) as unknown;
		data =
			typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
				? (parsed as Record<string, unknown>)
				: { body: parsed };
	} catch {
		data = { text };
	}
	const read = (name: string) => header(headers, name)?.trim() || undefined;
	const bodyType = typeof data.type === "string" ? data.type : typeof data.event === "string" ? data.event : undefined;
	const eventType = (read("x-github-event") ?? read("x-event-type") ?? bodyType)?.slice(0, 200);
	const id = read("x-github-delivery") ?? read("webhook-id") ?? read("x-request-id") ?? read("idempotency-key");
	const eventId =
		id === undefined ? `sha256:${createHash("sha256").update(body).digest("hex")}` : `id:${id.slice(0, 160)}`;
	const via =
		read("x-github-event") !== undefined
			? "github"
			: read("webhook-id") !== undefined
				? "standard-webhooks"
				: undefined;
	const kind =
		via === undefined
			? eventType === undefined
				? ""
				: ` (${eventType})`
			: ` (${via}${eventType === undefined ? "" : `: ${eventType}`})`;
	return {
		source: "webhook",
		eventId,
		data,
		summary: `POST from ${remote ?? "unknown"}${kind}`.slice(0, 200),
		bytes: body.length,
		receivedAt: now,
		...(eventType === undefined ? {} : { eventType }),
	};
}
