// What a secret may be called and how long its parts are, the same for the page, the server and the agents' tools.

/** The fnox profile that holds Pi's secrets. */
export const PROFILE = "pi-roam";

/** fnox's own rule: a secret's name is an environment variable's. */
export const NAME_PATTERN = "^[A-Za-z_][A-Za-z0-9_]*$";

export const NAME_MAX = 200;

/** The longest value, in characters: a private key fits, a file doesn't. */
export const VALUE_MAX = 64 * 1024;

export const DESCRIPTION_MAX = 500;

/** Whether `name` may name a secret. */
export function nameAllowed(name: string): boolean {
	return name.length <= NAME_MAX && new RegExp(NAME_PATTERN).test(name);
}
