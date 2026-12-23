// The Memory page: four tabs over the same notes, a box that finds a line or tries a message, and what a press came to. For
// the Pi's owner alone.

import { Button, Search, Tabs, Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useHeld, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { LINE_MAX, OwnMemory } from "../own.ts";
import { useFrom } from "./lines.tsx";
import { MemoryMap } from "./map.tsx";
import styles from "./memory.module.css";
import { TABS, type Tab } from "./route.ts";
import { Settle } from "./settle.tsx";
import {
	type Focus,
	type HeldMemory,
	type Marks,
	MEMORY_READ,
	NO_MARKS,
	type Route,
	type Said,
	type Shared,
	SharedContext,
	usePress,
} from "./shared.tsx";
import { Timeline } from "./timeline.tsx";
import { Wall } from "./wall.tsx";
import { inOrder, keyOf, type Memory, worldOf } from "./world.ts";

/** Whether the page is the owner's. */
export function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

export function MemoryPageView({ route }: { readonly route: Route }) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const hold = useHeld(OwnMemory, owner ? {} : undefined, MEMORY_READ);
	if (!owner || hold.kind === "unavailable") return <Text data-memory-refused="">{t("notYours")}</Text>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading") return <Text>{t("loading")}</Text>;
	return <Page held={hold.held} route={route} />;
}

const NAMES = { wall: "tabWall", map: "tabMap", timeline: "tabTimeline", settle: "tabSettle" } as const;
const PARTS = { wall: Wall, map: MemoryMap, timeline: Timeline, settle: Settle } as const;

/** Fewer letters than this are no message to try, and fewer than two find everything. */
const TRY_MIN = 3;
const FIND_MIN = 2;
/** How long the page says what a press came to. */
const SAID_MS = 10_000;

type Tried = {
	readonly words: string;
	readonly project: string;
	readonly keys: readonly string[];
	readonly why: string;
};

function Page({ held, route }: { readonly held: HeldMemory; readonly route: Route }) {
	const { t, locale } = useMessages(messages);
	const { questions, problem } = held.data;
	const notes = useMemo(() => inOrder(held.data.notes), [held.data.notes]);
	const world = useMemo(() => worldOf(notes, t("self")), [notes, t]);
	const [words, setWords] = useState("");
	const [tried, setTried] = useState<Tried>();
	const [focus, setFocus] = useState<Focus>();
	const [editing, setEditing] = useState<string>();
	const [said, setSaid] = useState<Said>();
	const [tip, setTip] = useState<{ readonly memory: Memory; readonly beside: Element }>();
	const trying = useAction(held);
	const { tab, at } = route.value;

	const looked = words.trim();
	const marks = useMemo((): Marks => {
		if (tried !== undefined)
			return { kind: "try", words: tried.words, hits: new Set(tried.keys), project: tried.project, why: tried.why };
		if (looked.length < FIND_MIN) return NO_MARKS;
		const low = looked.toLowerCase();
		const hits = world.memories.filter(({ plain }) => plain.toLowerCase().includes(low)).map(({ key }) => key);
		return { kind: "find", words: looked, hits: new Set(hits), project: "", why: "" };
	}, [looked, tried, world]);

	/** The project whose note or circle is open: a message is tried as if written there. */
	const open = world.places.get(at);
	const project = (tab === "wall" || tab === "map") && open?.kind === "project" ? open.name : "";
	/** What he typed or cleared last: an answer to something before it is dropped. */
	const latest = useRef(0);
	const tryOut = async () => {
		if (looked.length < TRY_MIN) return;
		const mine = ++latest.current;
		const answer = await trying.run((ctx) => held.plain.tryOut({ text: looked, note: project }, ctx));
		if (answer.kind === "busy" || latest.current !== mine) return;
		if (answer.kind === "failed") return setTried({ words: looked, project, keys: [], why: answer.error });
		const { lines, why } = answer.value;
		setTried({ words: looked, project, keys: lines.map(keyOf), why });
	};
	const clear = () => {
		latest.current++;
		setWords("");
		setTried(undefined);
	};

	const turn = useRef(0);
	const focusOn = useCallback((key: string) => {
		turn.current++;
		setWords("");
		setTried(undefined);
		setFocus({ key, turn: turn.current });
	}, []);
	const showTip = useCallback(
		(memory: Memory | undefined, beside?: Element) =>
			setTip(memory === undefined || beside === undefined ? undefined : { memory, beside }),
		[],
	);
	/** What he is typing in a line's place: when the line changes under it, his words are shown, not lost. */
	const draft = useRef("");
	useEffect(() => {
		if (editing === undefined || world.memories.some(({ key }) => key === editing)) return;
		setEditing(undefined);
		if (draft.current !== "") setSaid({ text: t("lostLine", draft.current), change: "", stays: true });
	}, [editing, world, t]);
	useEffect(() => {
		if (said === undefined || said.stays === true) return;
		const timer = setTimeout(() => setSaid(undefined), SAID_MS);
		return () => clearTimeout(timer);
	}, [said]);
	// What was open somewhere else stays there, except what a block was pressed for.
	// biome-ignore lint/correctness/useExhaustiveDependencies: another place is what ends a change.
	useEffect(() => {
		setEditing(undefined);
		setTip(undefined);
	}, [tab, at]);

	const shared: Shared = {
		held,
		notes,
		world,
		route: {
			value: route.value,
			go: (value) => {
				if (tab !== "settle" || value.tab !== "settle") clear();
				setFocus(undefined);
				route.go(value);
			},
			replace: route.replace,
		},
		marks,
		focus,
		focusOn,
		editing,
		edit: (key) => {
			draft.current = "";
			setEditing(key);
		},
		draft,
		say: setSaid,
		tip: showTip,
	};
	const Part = PARTS[tab];
	return (
		<SharedContext value={shared}>
			<div className={styles.page} data-memory={tab}>
				<header className={styles.head}>
					<h1 className={styles.title}>{t("memory")}</h1>
					<Tabs.Root
						className={styles.tabs}
						onValueChange={(next) => {
							setFocus(undefined);
							route.go({ tab: next as Tab, at: "" });
						}}
						value={tab}
					>
						<Tabs.List>
							{TABS.map((name) => (
								<Tabs.Tab data-memory-tab={name} key={name} value={name}>
									{t(NAMES[name])}
									{name === "settle" && questions.length > 0 ? (
										<span className={styles.count}> {questions.length.toLocaleString(locale)}</span>
									) : null}
								</Tabs.Tab>
							))}
							<Tabs.Indicator />
						</Tabs.List>
					</Tabs.Root>
					{tab === "settle" ? null : (
						<div className={styles.find}>
							{looked.length >= TRY_MIN && tried === undefined ? (
								<Button data-memory-try="" hierarchy="tertiary" onClick={tryOut} pending={trying.pending}>
									{t(trying.pending ? "trying" : "tryIt")}
								</Button>
							) : null}
							{words === "" ? null : (
								<Button data-memory-clear="" hierarchy="tertiary" onClick={clear}>
									{t("clear")}
								</Button>
							)}
							<Search
								aria-label={t("find")}
								data-memory-find=""
								maxLength={LINE_MAX}
								onChange={(event) => {
									latest.current++;
									setWords(event.target.value);
									setTried(undefined);
								}}
								onKeyDown={(event) => {
									if (event.key === "Enter") void tryOut();
									else if (event.key === "Escape") clear();
								}}
								placeholder={t("find")}
								rootClassName={styles.box ?? ""}
								value={words}
							/>
						</div>
					)}
				</header>
				{problem === "" ? (
					<Part />
				) : (
					<div className={styles.note} data-memory-problem="">
						<h2 className={styles.heading}>{t("noNotes")}</h2>
						<p className={styles.why}>{problem}</p>
					</div>
				)}
				<output className={styles.said}>
					{said === undefined ? null : <SaidLine onDone={() => setSaid(undefined)} said={said} />}
				</output>
				{tip === undefined ? null : <Tip {...tip} />}
			</div>
		</SharedContext>
	);
}

function SaidLine({ said, onDone }: { readonly said: Said; readonly onDone: () => void }) {
	const { t } = useMessages(messages);
	const { press, pending } = usePress();
	const { change, text } = said;
	return (
		<div data-memory-said="">
			<span>{text}</span>
			{change === "" ? null : (
				<button
					data-memory-said-undo=""
					disabled={pending}
					onClick={async () => {
						onDone();
						await press((plain, ctx) => plain.undo({ change }, ctx), t("saidBack"));
					}}
					type="button"
				>
					{t("undo")}
				</button>
			)}
		</div>
	);
}

const EDGE = 8;

/** A line beside the block it is. */
function Tip({ memory, beside }: { readonly memory: Memory; readonly beside: Element }) {
	const from = useFrom();
	const box = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const tip = box.current;
		if (tip === null) return;
		const block = beside.getBoundingClientRect();
		const left = Math.max(EDGE, Math.min(innerWidth - tip.offsetWidth - EDGE, block.left - 14));
		const below = block.bottom + EDGE;
		tip.style.left = `${left}px`;
		tip.style.top = `${below + tip.offsetHeight > innerHeight ? block.top - tip.offsetHeight - EDGE : below}px`;
	}, [beside]);
	return (
		<div aria-hidden="true" className={styles.tip} data-memory-tip="" ref={box}>
			{memory.plain}
			<small>
				{memory.note.title}, {from(memory)}
			</small>
		</div>
	);
}
