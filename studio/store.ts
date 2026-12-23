// What the studio thing keeps in the Pi's store: its settings. One row a studio; writes change only the fields they name. It
// checks no caller. The keys are the owner's Secrets.
import {
	arr,
	checkValue,
	type FacetHost,
	invalid,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { KeyRef, StudioConfig, StudioId } from "./contract.ts";
import { messages } from "./messages.ts";
import { studioPlugin } from "./plugin.ts";

/** A key as Studio kept it before Secrets did: none is written any more, the column stays so that no store migrates. */
const StoredKey = obj({ ref: KeyRef, token: str({ max: 200 }) });

const Settings = studioPlugin.table("settings", {
	version: 1,
	columns: {
		studio: StudioId,
		config: json(StudioConfig, { version: 1 }),
		keys: json(arr(StoredKey), { version: 1 }),
	},
	key: ["studio"],
});

const Row = obj({ studio: StudioId, config: StudioConfig });

/** The studio's settings row: the one studio's (`all`: there is one), and its partial writes. */
export const StudioStore = studioPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		rows: queries(Row, { all: obj({}) }),
		/** Writes the fields `patch` names in one commit, a `null` one back to its default; answers the settings then. */
		patch: method(obj({ studio: StudioId, patch: unknown() }), StudioConfig),
		remove: method(obj({ studio: StudioId })),
	},
});

/** One studio's row while none is written: every setting its default. */
const EMPTY = { config: {}, keys: [] };

/** Serves `StudioStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(StudioStore, (_params, self) => {
		const rows = self.table(Settings);
		return {
			rows: self.queries(
				rows,
				{ map: ({ studio, config }) => ({ studio, config }), reads: ["studio", "config"] },
				{
					// The key: the one studio's row.
					all: (_args: Record<never, never>) => query(Settings).orderBy((row) => row.studio),
				},
			),
			patch: ({ studio, patch }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(rows, { studio })) ?? { studio, ...EMPTY };
					if (typeof patch !== "object" || patch === null || Array.isArray(patch)) throw badSetting("no object");
					const config = merged(row.config, patch);
					const problem = checkValue(StudioConfig, config);
					if (problem !== undefined) throw badSetting(problem);
					checkAddresses(config);
					tx.put(rows, { ...row, config });
					return config;
				}, ctx),
			remove: ({ studio }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { studio });
					return null;
				}, ctx),
		};
	});
}

/** `config` with `patch`'s fields written, a `null` one left out. */
function merged(config: StudioConfig, patch: object): StudioConfig {
	const fields = { ...config, ...patch };
	return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null)) as StudioConfig;
}

/** Refuses an address that is neither https nor this machine's: a key goes with each request to it. */
function checkAddresses(config: StudioConfig): void {
	const addresses = [
		config.openrouterBaseURL,
		config.replicateBaseURL,
		config.googleBaseURL,
		config.openaiBaseURL,
		config.xaiBaseURL,
		...(config.channels ?? []).map((channel) => channel.baseURL),
	];
	for (const address of addresses) {
		if (address === undefined || address === "") continue;
		const url = URL.parse(address);
		const here = url !== null && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
		if (url?.protocol === "https:" || (url?.protocol === "http:" && here)) continue;
		throw invalid("args", "studio: an address must be https, or http on this machine", {
			message: messages.message("badAddress"),
		});
	}
}

function badSetting(why: string) {
	return invalid("args", `studio: a setting is refused: ${why}`, { message: messages.message("badSetting") });
}
