import type { Follow } from "./contract.ts";

/** A desktop and a phone can share the same reverse proxy. The browser is a hint for styling, not proof of identity. */
export function followsHere(follow: Follow, hostname: string, userAgent: string): boolean {
	if (follow === "here") return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(hostname);
	if (follow === "linux") return /\bLinux\b/i.test(userAgent) && !/Android|Mobile|Tablet|Silk\//i.test(userAgent);
	return follow === "everywhere";
}
