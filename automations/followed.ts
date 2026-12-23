// A value kept by a scope of its own that follows other objects (`self.follow`'s runtime): for what a plain state
// member can't be derived from, lists read whole and holds that come and go. The scope runs as the server and ends when
// the object that follows it does.

import {
	BACKGROUND_CONTEXT,
	type Ctx,
	type FollowAttach,
	type Host,
	isChordError,
	type JsonValue,
	type PiRoamPrincipal,
	reportError,
	untilAborted,
	withCancel,
} from "@earendil-works/pi-roam/v1";

/**
 * Attaches `follow` on `host`: it runs once in a scope (`root`) that lasts until the follower goes, hands over each
 * new value with `tell` (the first one is what the follower waits for), and answers what to do at the end.
 */
export function followed<T extends JsonValue>(
	host: () => Pick<Host<PiRoamPrincipal>, "root">,
	what: string,
	follow: (root: Ctx<PiRoamPrincipal>, tell: (value: T) => void) => Promise<() => Promise<unknown>>,
): FollowAttach<T> {
	return (observer) => {
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		const first = Promise.withResolvers<T>();
		let told = false;
		const tell = (value: T) => {
			if (context.abortSignal?.aborted === true) return;
			if (told) observer.advance({ kind: "value", value, ops: [["r", value]], retired: false }, context);
			else first.resolve(value);
			told = true;
		};
		host()
			.root(async (root) => {
				const end = await follow(root, tell);
				try {
					await untilAborted(root);
				} finally {
					await end();
				}
			}, context)
			.catch((error: unknown) => {
				if (context.abortSignal?.aborted === true || isChordError(error, "released")) return;
				if (!told) return first.reject(error);
				reportError(`automations: ${what} is not followed any more`, error, context);
				observer.end({ kind: "failed", error });
			});
		return first.promise.then((value) => ({ value, detach: () => cancel() }));
	};
}
