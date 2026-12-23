// The workbench on the page: the studio's own view and the pane beside a session, both one component over
// the studio held where it lives (at Pi: what comes down into a session is capped at Participant, which has no Use). It
// feeds the original page what the Pi pushes (`frames`), what its reader's places and sessions are called, and its piece
// of the address (`place.ts`).
import { EmptyState } from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	type JsonValue,
	PI_WORKSPACE,
	reportError,
	type Schema,
	type SessionId,
	unknown,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	type AppProps,
	ErrorLine,
	type Held,
	type PageSlot,
	slotOf,
	useEvents,
	useHeld,
	useHost,
	useLinks,
	useLocate,
	useMessages,
	useNames,
	useSelection,
	useTargetNames,
	useThing,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StudioHere, type StudioId, StudioKind } from "./contract.ts";
import { hostNames, placeRoot } from "./core/src/client/page/names.ts";
import type { HostData, SessionRow } from "./core/src/client/page/scope-resolve.ts";
import {
	bridgeStore,
	keepIn,
	openedIn,
	type StudioPlace,
	useStudio as useWorkbench,
} from "./core/src/client/page/studio-store.ts";
import { studioBus } from "./core/src/client/studio-bus.ts";
import { provideTransport } from "./core/src/client/workbench/api.ts";
import { StudioPage } from "./core/src/client/workbench/index.ts";
import { setConnected, takeFrame } from "./core/src/client/workbench/live.ts";
import { useStore } from "./core/src/client/workbench/store.ts";
import { messages } from "./messages.ts";
import { RecentSessions } from "./own.ts";
import { studioRoute } from "./place.ts";
import { studioWeb } from "./web-plugin.ts";

/** What the workbench reads of the studio: why its engine doesn't run. */
export const STUDIO_READ = ["trouble"] as const;

type StudioHeld = Held<typeof StudioKind.contract, typeof STUDIO_READ>;

/** The studio's view, beside the sidebar: what is made there is filed under no session until the person picks one. */
export function StudioMainView({ route }: { readonly route: ViewRoute<StudioPlace> }) {
	useLayoutEffect(() => openedIn(undefined), []);
	return <Hosted route={route} />;
}

/** Where `place` of the studio is, for a link or a move: its view beside the sidebar. */
export function inStudio(studio: { readonly studio: StudioId; readonly pi: WorkspaceId }, place: StudioPlace) {
	return {
		target: { kind: "thing", workspace: studio.pi, thing: studio.studio },
		to: { kind: "app", app: CodingApp, piece: studioRoute.format(place) },
	} as const;
}

/** The app Studio was before 0.2: an old bookmark goes on to the same page or picture beside the sidebar. */
export function OldAddress({ route }: AppProps<StudioPlace>) {
	const studio = useStudio();
	const links = useLinks();
	const { value } = route;
	const { studio: thing, pi } = studio.kind === "ready" ? studio : {};
	useEffect(() => {
		if (thing === undefined || pi === undefined) return;
		const { target, to } = inStudio({ studio: thing, pi }, value);
		links.replace(target, to);
	}, [thing, pi, links, value]);
	return thing === undefined ? <Hosted route={route} /> : null;
}

/** The workbench beside a session's conversation, whose media it files under that session. */
export function StudioPaneView({ route, session }: SidePartProps<StudioPlace>) {
	useLayoutEffect(() => openedIn(session), [session]);
	return <Hosted home={session} route={route} />;
}

/** What the workbench keeps of a person's on their device, a part each (`KEPT`); `null`: nothing yet. */
const Kept: PageSlot<JsonValue> = studioWeb.pageSlot<JsonValue>("workbench", {
	initial: null,
	stored: { version: 1, schema: unknown() as Schema<JsonValue> },
});

/** Keeps the workbench's state in `Kept` while a caller shows. */
function useKept(): void {
	const host = useHost();
	useLayoutEffect(() => {
		if (keepers++ === 0) {
			stopKeeping = keepIn({
				read: (part) => slotOf(host, Kept, part).read(),
				write: (part, value) => void slotOf(host, Kept, part).set(value as JsonValue),
				subscribe: (part, changed) => slotOf(host, Kept, part).subscribe(changed),
			});
		}
		return () => {
			if (--keepers === 0) stopKeeping?.();
		};
	}, [host]);
}

let keepers = 0;
let stopKeeping: (() => void) | undefined;

/** The studio, held where it lives: `none` for a reader without a role on it. */
export function useStudio() {
	const here = useHeld(StudioHere, {}, HERE_READ);
	const studio =
		here.kind === "ready" && here.held.data.studio !== "" ? (here.held.data.studio as StudioId) : undefined;
	const hold = useThing(StudioKind, PI_WORKSPACE, studio, STUDIO_READ);
	if (here.kind === "unavailable" || hold.kind === "unavailable") return { kind: "none" } as const;
	if (hold.kind === "failed") return { kind: "failed", error: hold.error } as const;
	if (hold.kind !== "ready" || studio === undefined) return { kind: "loading" } as const;
	return {
		kind: "ready",
		studio,
		pi: here.kind === "ready" ? here.held.data.pi : PI_WORKSPACE,
		held: hold.held,
	} as const;
}

const HERE_READ = ["studio", "pi"] as const;

function Hosted({ route, home }: { readonly route: ViewRoute<StudioPlace>; readonly home?: SessionId }) {
	const { t } = useMessages(messages);
	const studio = useStudio();
	if (studio.kind === "loading") return null;
	if (studio.kind === "failed") return <ErrorLine text={studio.error} />;
	if (studio.kind === "none") {
		return (
			<EmptyState.Root data-studio-none="">
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={2}>{t("kindTitle")}</EmptyState.Title>
						<EmptyState.Description>{t("noStudio")}</EmptyState.Description>
					</EmptyState.Copy>
				</EmptyState.Body>
			</EmptyState.Root>
		);
	}
	return <Workbench held={studio.held} home={home} pi={studio.pi} route={route} studio={studio.studio} />;
}

function Workbench({
	held,
	studio,
	pi,
	route,
	home,
}: {
	readonly held: StudioHeld;
	readonly pi: WorkspaceId;
	readonly studio: StudioId;
	readonly route: ViewRoute<StudioPlace>;
	/** The chat it is open beside. */
	readonly home: SessionId | undefined;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { use, manage } = held.can;
	useKept();
	const media = useConnected(use);
	const host = useHostData();
	useEffect(() => {
		const open = (session: string) =>
			void links.open({ kind: "workspace", workspace: session as SessionId }, undefined);
		studioBus.setChatOpener(open);
		return () => studioBus.setChatOpener(undefined);
	}, [links]);
	const here = () => {
		if (bridgeStore.get().sessionId !== home) openedIn(home);
	};
	return (
		<div
			className="studio-host"
			data-studio=""
			// Two may be open at once, in a split screen: the one in use says where its media go.
			onFocusCapture={here}
			onPointerDownCapture={here}
		>
			{held.data.trouble === null ? null : <p className="st-error">{t("engineDown")}</p>}
			{media === undefined ? null : (
				<StudioPage
					host={host}
					// Its media at another address is another page: every picture is asked again.
					key={media}
					onPlace={(place, how) => (how === "go" ? route.go(place) : route.replace(place))}
					openSettings={
						manage === undefined
							? undefined
							: () => links.open({ kind: "thing", workspace: pi, thing: studio }, { kind: "settings" })
					}
					place={route.value}
				/>
			)}
		</div>
	);
}

/** The sessions the workbench may file under and what it says of places and sessions: names its reader may know only. */
function useHostData(): HostData {
	const names = useNames();
	const recent = useSelection(RecentSessions, { workspace: PI_WORKSPACE, screen: SCREEN });
	const picked = useWorkbench((state) => state.scope.sessionId);
	const from = useStore(bridgeStore, (state) => state.sessionId);
	const one = useSession(picked);
	const other = useSession(from === picked ? undefined : from);
	const asked = useStore(hostNames, (state) => state.asked);
	const rows = recent.kind === "ready" ? recent.rows : undefined;
	const places = useMemo(() => [...new Set(rows?.map(({ parent }) => parent) ?? [])], [rows]);
	const answered = useTargetNames({ workspaces: [...new Set([...places, ...(asked as readonly WorkspaceId[])])] });
	useEffect(() => {
		const named = [...answered.workspaces.values()].map(
			({ workspace, kind, name }) => [workspace, names.place(kind, name)] as const,
		);
		hostNames.set((state) => ({
			...state,
			names: Object.fromEntries(named),
			settled: answered.loading ? state.settled.filter((id) => asked.includes(id)) : asked,
		}));
	}, [answered, asked, names]);
	return useMemo(() => {
		const byId: Record<string, SessionRow> = {};
		for (const row of rows ?? []) {
			byId[row.row] = {
				id: row.row,
				title: row.name,
				cwd: placeRoot(row.parent),
				running: row.attention === "working",
				updatedAt: row.touchedAt,
			};
		}
		const items = new Map(
			places.flatMap((place) => {
				const said = answered.workspaces.get(place);
				return said === undefined ? [] : [[place as string, names.place(said.kind, said.name)] as const];
			}),
		);
		const settled: string[] = [];
		for (const found of [one, other]) {
			if (found === undefined) continue;
			settled.push(found.id);
			if (found.title === undefined) continue;
			byId[found.id] = {
				...byId[found.id],
				id: found.id,
				title: found.title,
				...(found.place === undefined ? {} : { cwd: placeRoot(found.place.id) }),
			};
			if (found.place !== undefined) items.set(found.place.id, found.place.title);
		}
		return {
			sessions: { byId, settled },
			workspaces: { items: [...items].map(([id, title]) => ({ path: placeRoot(id), title })) },
		};
	}, [rows, places, answered, names, one, other]);
}

/** The recent sessions are one list, however the workbench is shown. */
const SCREEN = "superdao.studio.recent";

type FoundSession = {
	readonly id: string;
	readonly title?: string;
	readonly place?: { readonly id: string; readonly title: string };
};

/** Session `id` where it is: no `title` for one that is gone or not the reader's; `undefined` until that is known. */
function useSession(id: string | undefined): FoundSession | undefined {
	const target = useMemo(
		() => (id === undefined ? undefined : ({ kind: "workspace", workspace: id as WorkspaceId } as const)),
		[id],
	);
	const names = useNames();
	const found = useLocate(target);
	return useMemo(() => {
		if (id === undefined || found.kind === "loading") return undefined;
		if (found.kind !== "ready") return { id };
		const session = found.path.at(-1);
		const place = found.path.at(-2);
		return {
			id,
			...(session === undefined ? {} : { title: session.name }),
			...(place === undefined
				? {}
				: { place: { id: place.workspace as string, title: names.place(place.kind, place.name) } }),
		};
	}, [id, found, names]);
}

/**
 * Connects the workbench's parts to the studio while the caller shows: their calls over the page's link, the media and
 * the files at addresses the studio signs, the live state from its frames. The media's address, once the parts may draw.
 */
export function useConnected(use: StudioHeld["can"]["use"]): string | undefined {
	const [media, setMedia] = useState<string | undefined>();
	const asked = useRef(0);
	const ask = useCallback(
		(again: boolean) => {
			// A page of pictures that all fail asks for one new address.
			if (use === undefined || (again && Date.now() - asked.current < 60_000)) return;
			asked.current = Date.now();
			use.media({ again }, BACKGROUND_CONTEXT).then(
				({ url }) => setMedia(url),
				(error: unknown) => reportError("studio: the media has no address", error),
			);
		},
		[use],
	);
	useEffect(() => ask(false), [ask]);
	useEvents(use?.frames, ({ value }) => takeFrame(value));
	const [ready, setReady] = useState<string | undefined>();
	// Before the parts' own effects of the next render ask anything.
	useLayoutEffect(() => {
		if (use === undefined || media === undefined) return;
		const release = provideTransport({
			media,
			request: (method, path, body) =>
				use.request({ method: method as "GET", path, ...(body === undefined ? {} : { body }) }, BACKGROUND_CONTEXT),
			sign: async (path) => (await use.sign({ path }, BACKGROUND_CONTEXT)).url,
		});
		// A picture that doesn't load may say that the address ended. Its error doesn't bubble; it is heard on its way down.
		const failed = ({ target }: Event) => {
			if ((target instanceof HTMLImageElement || target instanceof HTMLVideoElement) && target.src !== "") {
				if (target.src.includes(media.slice(media.indexOf("/", 8))))
					void ended(target.src).then((yes) => yes && ask(true));
			}
		};
		document.addEventListener("error", failed, true);
		setReady(media);
		setConnected(true);
		return () => {
			document.removeEventListener("error", failed, true);
			release();
			setReady(undefined);
			setConnected(false);
		};
	}, [use, media, ask]);
	return ready;
}

/** Whether the address `url` no longer signs in (a broken picture answers otherwise). */
async function ended(url: string): Promise<boolean> {
	const { status } = await fetch(url, { method: "HEAD" });
	return status === 401 || status === 403;
}
