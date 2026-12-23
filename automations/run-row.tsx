// A run as the page shows it: its mark, its row, and where a press on it leads: the session it ran in, at its message.
// Where that isn't known yet the press asks for it first. A run that never had a session, and a time still to come, say
// in a popover what there is to say.

import { Button } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	BoltIcon,
	CalendarMonthIcon,
	CheckIcon,
	ChevronRightIcon,
	ErrorIcon,
	ErrorLine,
	FolderOpenIcon,
	HistoryIcon,
	InfoIcon,
	MoreHorizIcon,
	Popover,
	StopCircleIcon,
	SubdirectoryArrowRightIcon,
	useAction,
	useComponent,
	useLinks,
	useMessages,
	useMessageText,
	usePopup,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	createContext,
	type MouseEvent,
	type ReactNode,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { AutomationId, ListedAutomation, LogRow, Outcome, Planned } from "./contract.ts";
import { AutomationKind } from "./contract.ts";
import type { Mine } from "./data.ts";
import { ByHandIcon, PlannedIcon, RefusedIcon, RunningIcon, SkippedIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import styles from "./page.module.css";
import { clockText, dateAt, dayText, outcomeText, startedText, tookText, whyText } from "./words.ts";

const MARKS = {
	starting: RunningIcon,
	running: RunningIcon,
	waiting: HistoryIcon,
	done: CheckIcon,
	failed: ErrorIcon,
	stopped: StopCircleIcon,
	lost: InfoIcon,
	started: SubdirectoryArrowRightIcon,
	skipped: SkippedIcon,
	refused: RefusedIcon,
	ignored: SkippedIcon,
	planned: PlannedIcon,
} as const satisfies Record<Outcome | "planned", unknown>;

/** A run's mark, named for a screen reader. */
export function Mark({ outcome }: { readonly outcome: Outcome | "planned" }) {
	const { t } = useMessages(messages);
	const say = useMessageText();
	const Icon = MARKS[outcome];
	const name = outcome === "planned" ? t("outPlanned") : say(outcomeText(outcome));
	return (
		<span aria-label={name} className={styles.mark} data-outcome={outcome} role="img" title={name}>
			<Icon />
		</span>
	);
}

const SOURCES = { schedule: CalendarMonthIcon, webhook: BoltIcon, file: FolderOpenIcon, composio: BoltIcon } as const;

/** What started a run, as an icon. */
export function StartedBy({ run }: { readonly run: Pick<LogRow, "byHand" | "source"> }) {
	const say = useMessageText();
	const Icon = run.byHand ? ByHandIcon : SOURCES[run.source];
	const name = say(startedText(run));
	return (
		<span aria-label={name} className={styles.by} role="img" title={name}>
			<Icon />
		</span>
	);
}

/** What the runs on a page share: whose they are, and the popover. */
type Shared = {
	readonly mine: Mine;
	readonly named: ReadonlyMap<AutomationId, ListedAutomation>;
	readonly peek: (at: LogRow | Planned, anchor: Element) => void;
};
const SharedContext = createContext<Shared | null>(null);

/** What the runs on this page share. */
export function useShared(): Shared {
	const shared = useContext(SharedContext);
	if (shared === null) throw new Error("automations: a run is drawn inside RunsPage");
	return shared;
}

/** The runs of a page: `children` draw them. */
export function RunsPage({ mine, children }: { readonly mine: Mine; readonly children: ReactNode }) {
	const popup = usePopup();
	const [shown, setShown] = useState<{ readonly at: LogRow | Planned; readonly anchor: Element }>();
	const { list } = mine.data;
	const { onOpenChange } = popup;
	const shared = useMemo<Shared>(
		() => ({
			mine,
			named: new Map(list.map((row) => [row.automation, row])),
			peek: (at, anchor) => {
				setShown({ at, anchor });
				onOpenChange(true);
			},
		}),
		[mine, list, onOpenChange],
	);
	const row = shown === undefined ? undefined : shared.named.get(shown.at.automation);
	return (
		<SharedContext.Provider value={shared}>
			{children}
			<Popover.Root popup={popup}>
				<Popover.Portal>
					<Popover.Positioner
						align="start"
						anchor={shown?.anchor ?? null}
						collisionPadding={12}
						side="right"
						sideOffset={8}
					>
						<Popover.Popup aria-label={row?.name} data-automations-peek="">
							{shown === undefined || row === undefined ? null : (
								<Peek at={shown.at} close={() => popup.onOpenChange(false)} row={row} />
							)}
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</SharedContext.Provider>
	);
}

const SETTINGS = ["settings"] as const;

/** What a time still to come will do, or why a run has no session. */
function Peek({
	at,
	row,
	close,
}: {
	readonly at: LogRow | Planned;
	readonly row: ListedAutomation;
	readonly close: () => void;
}) {
	const { t, locale } = useMessages(messages);
	const say = useMessageText();
	const links = useLinks();
	const language = locale ?? "en";
	const run = "run" in at ? at : undefined;
	const hold = useThing(AutomationKind, row.workspace, row.automation, SETTINGS);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const settings = held?.data.settings;
	const edit = held?.can.edit;
	const action = useAction(held);
	const why = run === undefined ? undefined : textOf(whyText(run), say);
	const after =
		run !== undefined
			? run.outcome === "starting"
				? null
				: t("noSession")
			: settings === undefined
				? null
				: t(settings.target.session === "one" ? "goesOn" : "startsNew");
	const time = `${textOf(dayText(dateAt(at.at), dateAt(Date.now()), language), say)}, ${clockText(at.at, language)}`;
	return (
		<div className={styles.pop}>
			<h3 className={styles.popTitle}>
				<Mark outcome={run?.outcome ?? "planned"} />
				{row.name}
			</h3>
			<p className={styles.quiet}>{run === undefined ? time : `${say(outcomeText(run.outcome))} · ${time}`}</p>
			{run === undefined ? (
				<p className={styles.popPrompt}>{settings?.prompt}</p>
			) : (
				<p>
					{[run.summary !== "" && run.source !== "schedule" ? run.summary : undefined, why]
						.filter(Boolean)
						.join(" · ")}
				</p>
			)}
			<p className={styles.quiet}>{after}</p>
			<ErrorLine text={action.error} />
			<span className={styles.acts}>
				<Button
					data-automations-peek-open=""
					hierarchy="secondary"
					onClick={() => {
						close();
						links.open({ kind: "thing", workspace: row.workspace, thing: row.automation });
					}}
				>
					{t("openAutomation")}
				</Button>
				{edit === undefined ? null : (
					<Button
						data-automations-peek-run=""
						hierarchy="tertiary"
						onClick={() =>
							void action
								.run((ctx) => edit.runNow({}, ctx))
								.then((result) => {
									if (result.kind === "done") close();
								})
						}
						pending={action.pending}
					>
						{t("runNow")}
					</Button>
				)}
			</span>
		</div>
	);
}

/** A message, or a text as it came. */
export const textOf = (
	text: MessageData | string | undefined,
	say: (message: MessageData) => string,
): string | undefined => (text === undefined || typeof text === "string" ? text : say(text));

type Look = {
	readonly className: string | undefined;
	readonly children: ReactNode;
	readonly title?: string | undefined;
};

/** What a press on `run` does (see the file's head), drawn as `look`. */
export function RunPress({ run, ...look }: Look & { readonly run: LogRow }) {
	const { peek } = useShared();
	const known = useComponent(TranscriptEntryLink) !== undefined;
	const data = { "data-automation-run": run.outcome, "data-run": run.run };
	if (run.session === "")
		return (
			<button {...look} {...data} onClick={(event) => peek(run, event.currentTarget)} type="button">
				{look.children}
			</button>
		);
	if (run.entry === 0 || !known) return <AskedPress data={data} known={known} look={look} run={run} />;
	return (
		<TranscriptEntryLink
			conversation={run.conversation as ConversationKey}
			entry={run.entry as never}
			session={run.session}
		>
			{(href) => (
				<a {...look} {...data} href={href}>
					{look.children}
				</a>
			)}
		</TranscriptEntryLink>
	);
}

/** A session opens where sessions are worked in, not in this app. */
const IN_CODING = { kind: "app", app: CodingApp } as const;

/** A link to a run's session that asks for the run's place first; without an answer the session opens as usual. */
function AskedPress({
	run,
	look,
	data,
	known,
}: {
	readonly run: LogRow;
	readonly look: Look;
	readonly data: Readonly<Record<string, string>>;
	readonly known: boolean;
}) {
	const { mine } = useShared();
	const links = useLinks();
	const action = useAction(mine);
	const [place, setPlace] = useState<{ readonly conversation: string; readonly entry: number } | null>();
	const session = links.href({ kind: "workspace", workspace: run.session }, IN_CODING);
	const onClick = (event: MouseEvent) => {
		// A new tab is the browser's: it opens the session.
		if (!known || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		void action
			.run((ctx) => mine.plain.place({ automation: run.automation, run: run.run }, ctx))
			.then((answer) => setPlace(answer.kind === "done" ? answer.value : null));
	};
	return (
		<>
			<a {...look} {...data} aria-busy={action.pending} href={session} onClick={onClick}>
				{look.children}
			</a>
			{place === undefined ? null : place === null ? (
				<Followed href={session} />
			) : (
				<TranscriptEntryLink
					conversation={place.conversation as ConversationKey}
					entry={place.entry as never}
					session={run.session}
				>
					{(href) => <Followed href={href} />}
				</TranscriptEntryLink>
			)}
		</>
	);
}

/** A link followed as it is drawn: the page follows its own links (`followLinks`), also one pressed by code. */
function Followed({ href }: { readonly href: string }) {
	const link = useRef<HTMLAnchorElement>(null);
	useEffect(() => link.current?.click(), []);
	return (
		<a hidden href={href} ref={link} tabIndex={-1}>
			{href}
		</a>
	);
}

/** How late a run counts as late. */
const LATE_MS = 5 * 60_000;

/** The time a late run was planned for (`undefined`: it was on time, or nothing planned it). */
export const lateOf = ({ at, dueAt, outcome }: LogRow): number | undefined =>
	dueAt > 0 && outcome !== "skipped" && at - dueAt > LATE_MS ? dueAt : undefined;

/** A run in a list; `named`: with whose it is, else a list of one automation's; `inner`: under a line for many. */
export function RunRow({
	run,
	named,
	inner = false,
}: {
	readonly run: LogRow;
	readonly named: boolean;
	readonly inner?: boolean;
}) {
	const { t, locale } = useMessages(messages);
	const say = useMessageText();
	const shared = useShared();
	const language = locale ?? "en";
	const word = say(outcomeText(run.outcome));
	const late = lateOf(run);
	const said = run.outcome === "done" ? run.line : textOf(whyText(run), say);
	const by = [
		run.byHand ? say(startedText(run)) : run.source === "schedule" ? undefined : run.summary,
		late === undefined ? undefined : t("plannedFor", clockText(late, language)),
	].filter((each) => each !== undefined && each !== "");
	const plain = run.outcome === "done";
	return (
		<li data-inner={inner ? "" : undefined} data-scroll-anchor={`${run.automation}/${run.run}`}>
			<RunPress className={styles.run} run={run}>
				<time dateTime={new Date(run.at).toISOString()}>{clockText(run.at, language)}</time>
				<Mark outcome={run.outcome} />
				<span className={styles.text}>
					<span className={styles.name}>
						{named ? shared.named.get(run.automation)?.name : plain && said ? said : word}
					</span>
					<span className={styles.line}>
						{named && !plain ? (
							<span className={styles.word} data-outcome={run.outcome}>
								{word}
							</span>
						) : null}
						{[...by, named || !plain ? said : undefined].filter(Boolean).map((each, i) => (
							<span key={each}>{(named && !plain) || i > 0 ? ` · ${each}` : each}</span>
						))}
					</span>
				</span>
				<span className={styles.end}>
					{run.endedAt > run.at ? say(tookText(run.endedAt - run.at)) : null}
					<StartedBy run={run} />
				</span>
				<span className={styles.go}>{run.session === "" ? <MoreHorizIcon /> : <ChevronRightIcon />}</span>
			</RunPress>
		</li>
	);
}
