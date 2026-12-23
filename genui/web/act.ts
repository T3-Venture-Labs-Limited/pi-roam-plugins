// A press in a block, as the message it sends to the agent.

/** The longest message a press sends: a form's texts beyond it are cut, and it says so. */
const ACT_MAX = 20_000;

/**
 * The message of action `action` with what the block holds: the action's name, then each value on a line of its own, so
 * a person reading the transcript follows it too (which component it was, `type`, is said by neither). The prompt tells the agent what `[genui-action]` is.
 */
export function actText(action: string, payload: Readonly<Record<string, unknown>>): string {
	const lines = Object.entries(payload).flatMap(([name, value]) => (name === "type" ? [] : linesOf(name, value)));
	const text = [`[genui-action] ${action}`, ...lines].join("\n");
	return text.length <= ACT_MAX ? text : `${text.slice(0, ACT_MAX)}\n… (cut: ${text.length} characters)`;
}

function linesOf(name: string, value: unknown): string[] {
	if (value === undefined) return [];
	// Nothing filled in is nothing to say.
	if (typeof value === "object" && value !== null && Object.keys(value).length === 0) return [];
	if (typeof value === "object" && value !== null && !Array.isArray(value))
		return Object.entries(value).flatMap(([inner, each]) => linesOf(`${name}.${inner}`, each));
	return [`${name}: ${shown(value)}`];
}

/** `value` as it reads on one line: a plain word as it is, everything else as JSON, so nothing passes for a line. */
function shown(value: unknown): string {
	if (typeof value === "string" && value !== "" && value === value.trim() && !/["\n\r]/.test(value)) return value;
	return JSON.stringify(value) ?? "null";
}
