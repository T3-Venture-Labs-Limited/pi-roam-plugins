// A shell example of one webhook call, by how it proves itself (ohmydsh's packages/triggers `curlExample`, MIT,
// Superdao). The secret is read from `$SECRET`, never written into it.

import type { WebhookAuth } from "./contract.ts";

/** The commands that call `url` once, as an event of the first kind of `events` it takes, if it takes only some. */
export function curlExample(url: string, auth: WebhookAuth, events: readonly string[] = []): string {
	const to = `'${url.replace(/'/g, `'\\''`)}'`;
	// The time makes each call another event: the same body twice counts as one.
	const body = String.raw`"{\"type\":\"test\",\"at\":$(date +%s)}"`;
	const [event] = events;
	const kind =
		event === undefined
			? ""
			: ` -H '${auth === "hmac-sha256" ? "X-GitHub-Event" : "X-Event-Type"}: ${event.replace(/'/g, "")}'`;
	const json = `-H 'Content-Type: application/json'${kind}`;
	switch (auth) {
		case "token":
			return `curl -X POST ${to} \\\n  -H "Authorization: Bearer $SECRET" \\\n  ${json} \\\n  --data ${body}`;
		case "hmac-sha256":
			return (
				`BODY=${body}; SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | sed 's/^.* //')\n` +
				`curl -X POST ${to} ${json} -H "X-Hub-Signature-256: sha256=$SIG" --data "$BODY"`
			);
		case "standard-webhooks":
			return (
				`ID=msg_$(date +%s); TS=$(date +%s); BODY=${body}\n` +
				`KEY=$(printf '%s' "\${SECRET#whsec_}" | base64 -d | od -An -tx1 | tr -d ' \\n')\n` +
				`SIG=$(printf '%s' "$ID.$TS.$BODY" | openssl dgst -sha256 -mac HMAC -macopt hexkey:$KEY -binary | base64)\n` +
				`curl -X POST ${to} ${json} \\\n  -H "webhook-id: $ID" -H "webhook-timestamp: $TS" -H "webhook-signature: v1,$SIG" --data "$BODY"`
			);
		case "none":
			return `curl -X POST ${to} ${json} --data ${body}`;
	}
}
