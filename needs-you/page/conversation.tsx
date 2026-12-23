// The open conversation: what was said, the suggested reply he can change, and who it goes to. The words of other people
// are plain text here: nothing in them is drawn, followed or loaded.

import {
	Button,
	Chip,
	Composer,
	type ComposerValue,
	Field,
	IconButton,
	Message,
	type MessageSenderColor,
	Text,
	TextArea,
} from "@earendil-works/elanor-react";
import {
	CheckIcon,
	ChevronLeftIcon,
	ErrorLine,
	OpenInNewIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { type Outcome, REPLY_MAX, type Row, type Talk, WORDS_MAX } from "../own.ts";
import type { HeldInbox } from "./data.ts";
import styles from "./inbox.module.css";
import { LaterMenu } from "./later-menu.tsx";
import { type Say, useNotDone } from "./notice.ts";
import { useTyped } from "./typed.ts";
import { useClock, usePlaceName } from "./words.ts";

const QUICK = { tone: "rejectTone", long: "rejectLong" } as const;
const COLORS = 6;
/** How many people a mail goes to are named at once, in To and in Cc. */
const FEW = 3;

/** One of Elanor's sender colours for a name, always the same one. */
const colorOf = (who: string): MessageSenderColor =>
	(([...who].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0) % COLORS) + 1) as MessageSenderColor;

const plain = (value: ComposerValue): string =>
	value.map((part) => (typeof part === "string" ? part : part.label)).join("");

/** What a conversation tells the page: a press may end when he is long at another one. */
export type Desk = {
	readonly say: Say;
	/** A press on `talk` begins. */
	begin(talk: string): void;
	/** It ended: the next one opens, unless `talk` stays or he left it meanwhile. */
	done(talk: string, stays: boolean): void;
	/** He took a press back: that conversation opens again. */
	reopen(talk: string): void;
	/** The next one opened by itself a moment ago. */
	settling(): boolean;
};

/** Everything he can do with one conversation, each telling what became of it. */
function useActs(
	held: HeldInbox,
	{ talk, version, place, saving, draft }: Talk,
	{ say, begin, done, reopen, settling }: Desk,
) {
	const { t } = useMessages(messages);
	const notDone = useNotDone();
	const placeName = usePlaceName();
	const action = useAction(held);
	const [typed, setTyped, typedBack] = useTyped(talk, draft);
	const named = { talk, version };
	const undo = () => {
		// What he had typed is his again too.
		typedBack();
		void action.run((ctx) => held.plain.undo(named, ctx)).then(() => reopen(talk));
	};
	/** Makes the call; it worked: says `text`, and the next one opens unless this one `stays`. */
	const act = async (
		call: Parameters<typeof action.run<Outcome>>[0],
		text: string,
		{
			back,
			label,
			stays = false,
			keep = false,
		}: { back?: () => void; label?: string; stays?: boolean; keep?: boolean } = {},
	): Promise<boolean> => {
		// The buttons of the next one come under his finger: a second press was meant for the one before.
		if (settling()) return false;
		begin(talk);
		const result = await action.run(call);
		if (result.kind !== "done") {
			done(talk, true);
			return false;
		}
		if (result.value.kind !== "done") {
			say({ of: talk, text: notDone(result.value), failed: true });
			done(talk, result.value.kind !== "answered");
			return false;
		}
		if (!keep) setTyped(null);
		if (text !== "")
			say({
				of: talk,
				text,
				...(back === undefined ? {} : { undo: back }),
				...(label === undefined ? {} : { label }),
			});
		done(talk, stays);
		return true;
	};
	return {
		pending: action.pending || saving,
		error: action.error,
		save: (text: string) => act((ctx) => held.plain.save({ ...named, text }, ctx), t("saidSaved", placeName(place))),
		noReply: () => act((ctx) => held.plain.noReply(named, ctx), t("saidNoReply"), { back: undo }),
		remove: () => act((ctx) => held.plain.noReply(named, ctx), t("saidRemoved")),
		later: (until: "3-hours" | "tomorrow" | "monday") =>
			act((ctx) => held.plain.later({ ...named, until }, ctx), t("saidLater"), { back: undo, keep: true }),
		again: (why: "tone" | "long" | "words", words: string) =>
			act((ctx) => held.plain.redraft({ ...named, why, words }, ctx), t("saidRedraft"), {
				stays: true,
				...(typed === null ? {} : { back: typedBack, label: t("myText") }),
			}),
		wanted: () => act((ctx) => held.plain.redraft({ ...named, why: "wanted", words: "" }, ctx), t("saidWanted")),
		open: () => act((ctx) => held.plain.open(named, ctx), "", { stays: true, keep: true }),
		task: () => act((ctx) => held.plain.addTask(named, ctx), t("saidTask")),
	};
}

/** What the right side shows before the conversation itself is here: who it is, at once. */
export function Opening({
	row,
	error,
	onBack,
}: {
	readonly row: Row;
	/** Why it couldn't be read. */
	readonly error: string | undefined;
	readonly onBack: (() => void) | undefined;
}) {
	const placeName = usePlaceName();
	return (
		<div aria-busy={error === undefined} className={styles.read} data-inbox-opening={row.talk}>
			<div className={styles.top}>
				<Back onBack={onBack} />
				<div className={styles.names}>
					<h2 className={styles.subject} tabIndex={-1}>
						{row.who}
					</h2>
					<Text className={styles.quiet}>{placeName(row.place)}</Text>
				</div>
			</div>
			<ErrorLine text={error} />
		</div>
	);
}

function Back({ onBack }: { readonly onBack: (() => void) | undefined }) {
	const { t } = useMessages(messages);
	if (onBack === undefined) return null;
	return (
		<IconButton aria-label={t("back")} data-inbox-back="" density="default" hierarchy="tertiary" onClick={onBack}>
			<ChevronLeftIcon />
		</IconButton>
	);
}

/** One conversation with all he can do. */
export function Conversation({
	held,
	talk,
	desk,
	onBack,
}: {
	readonly held: HeldInbox;
	readonly talk: Talk;
	readonly desk: Desk;
	/** On a phone: to the list. */
	readonly onBack: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const placeName = usePlaceName();
	const acts = useActs(held, talk, desk);
	const { group } = talk;
	const saved = group === "draft" || group === "wrong";
	const title = talk.subject === "" ? talk.who : talk.subject;
	const place = placeName(talk.place);
	return (
		<div className={styles.read} data-inbox-talk={talk.talk}>
			<div className={styles.top}>
				<Back onBack={onBack} />
				<div className={styles.names}>
					<h2 className={styles.subject} tabIndex={-1}>
						{title}
					</h2>
					<Text className={styles.quiet}>{talk.subject === "" ? place : `${talk.who}, ${place}`}</Text>
				</div>
				<div className={styles.end}>
					{saved || group === "skipped" ? null : (
						<>
							<Button
								data-inbox-no-reply=""
								disabled={acts.pending}
								hierarchy="tertiary"
								iconStart={<CheckIcon />}
								onClick={() => void acts.noReply()}
							>
								{t(group === "task" ? "notTask" : "noReply")}
							</Button>
							<LaterMenu disabled={acts.pending} onPick={(until) => void acts.later(until)} />
						</>
					)}
					<OpenThere onOpen={() => void acts.open()} talk={talk} />
				</div>
			</div>
			<Said talk={talk} />
			<div className={styles.foot}>
				<div className={styles.box}>
					<ErrorLine text={talk.problem || acts.error} />
					{saved ? (
						<div className={styles.decide}>
							<Text>{t(group === "wrong" ? "draftWrong" : "draftSaved")}</Text>
							<div className={styles.words} dir="auto">
								{talk.draft}
							</div>
							<Button
								data-inbox-remove=""
								disabled={acts.pending}
								hierarchy="secondary"
								onClick={() => void acts.remove()}
							>
								{t("removeDraft")}
							</Button>
						</div>
					) : group === "task" || group === "skipped" ? (
						<div className={styles.decide}>
							{group === "task" ? <Text data-inbox-task="">{talk.task.title}</Text> : null}
							<div className={styles.controls}>
								{group === "task" ? (
									<Button data-inbox-add-task="" onClick={() => void acts.task()} pending={acts.pending}>
										{t("addTask")}
									</Button>
								) : null}
								<Button
									data-inbox-wanted=""
									disabled={acts.pending}
									hierarchy="secondary"
									onClick={() => void acts.wanted()}
								>
									{t("bringBack")}
								</Button>
							</div>
						</div>
					) : (
						<Reply acts={acts} talk={talk} />
					)}
				</div>
			</div>
		</div>
	);
}

/** The messages, the newest in sight. */
function Said({ talk }: { readonly talk: Talk }) {
	const clock = useClock();
	const scroller = useRef<HTMLDivElement>(null);
	const { version } = talk;
	// biome-ignore lint/correctness/useExhaustiveDependencies: another message scrolls, nothing else does
	useLayoutEffect(() => {
		// The newest message from its first line: the browser stops at the end by itself when it is a short one.
		const last = scroller.current?.querySelector<HTMLElement>("article:last-of-type");
		if (scroller.current && last) scroller.current.scrollTop = last.offsetTop - scroller.current.offsetTop - 12;
	}, [version]);
	return (
		<div className={styles.scroll} ref={scroller}>
			<div className={styles.column}>
				{talk.reason === "" ? null : (
					<div>
						<Chip.Root
							className={styles.reason}
							data-inbox-reason=""
							semantic={talk.group === "important" ? "warning" : "neutral"}
							variant="soft"
						>
							<Chip.Label>{talk.reason}</Chip.Label>
						</Chip.Root>
					</div>
				)}
				{talk.messages.map((message, at) => (
					<Message.Root
						align={message.mine ? "end" : "start"}
						key={`${message.at}.${at}`}
						time={clock(message.at)}
					>
						<Message.Bubble>
							{message.mine ? null : <Message.Sender color={colorOf(message.who)}>{message.who}</Message.Sender>}
							<Message.Text className={styles.words} dir="auto">
								{message.text}
							</Message.Text>
							<Message.Info>
								<Message.Time />
							</Message.Info>
						</Message.Bubble>
					</Message.Root>
				))}
			</div>
		</div>
	);
}

/** The reply box with the suggestion in it. */
function Reply({ talk, acts }: { readonly talk: Talk; readonly acts: ReturnType<typeof useActs> }) {
	const { t } = useMessages(messages);
	const [typed, setTyped] = useTyped(talk.talk, talk.draft);
	/** The message he opened Reject for: a newer one closes it, and his words stay for the next time. */
	const [whyFor, setWhyFor] = useState<string>();
	const why = whyFor === talk.version && talk.draft !== "" && !talk.writing;
	/** He emptied the box now, to write his own; one he left empty has the suggestion again when he comes back. */
	const [emptied, setEmptied] = useState(false);
	// While another suggestion is written the rejected one is gone.
	const suggested = talk.writing ? "" : talk.draft;
	const text = typed === null || (typed.text === "" && !emptied) ? suggested : typed.text;
	const newer = typed !== null && typed.text !== "" && suggested !== "" && typed.from !== talk.draft;
	const tooLong = text.length - REPLY_MAX;
	const fits = text.trim() !== "" && tooLong <= 0;
	const save = () => {
		if (fits && !acts.pending) void acts.save(text);
	};
	return (
		<>
			{why ? <Different acts={acts} onDone={() => setWhyFor(undefined)} talk={talk.talk} /> : null}
			{newer ? (
				<div className={styles.newer} data-inbox-newer="">
					<Text className={styles.quiet}>{t("newer")}</Text>
					<Button density="compact" hierarchy="tertiary" onClick={() => setTyped(null)}>
						{t("useNewer")}
					</Button>
				</div>
			) : null}
			<ErrorLine text={tooLong > 0 ? t("tooLong", tooLong.toLocaleString()) : undefined} />
			<Composer.Root
				disabled={talk.saving}
				historyKey={`${talk.talk} ${talk.version} ${talk.draft}`}
				onSubmit={save}
				onValueChange={(value) => {
					const next = plain(value);
					setEmptied(next === "");
					setTyped(next);
				}}
				submitShortcut="mod-enter"
				toText={plain}
				value={text === "" ? [] : [text]}
			>
				<Composer.Panel>
					<Composer.InputGroup>
						<Composer.Prompt
							aria-label={t("reply")}
							data-inbox-reply=""
							dir="auto"
							maxRows={12}
							placeholder={talk.writing ? `${t("writing")}…` : t("replyEmpty")}
						/>
						<Composer.Controls>
							<div className={styles.controls}>
								{talk.draft === "" || talk.writing ? null : (
									<Button
										aria-expanded={why}
										data-inbox-reject=""
										disabled={acts.pending}
										hierarchy="tertiary"
										onClick={() => setWhyFor(why ? undefined : talk.version)}
									>
										{t("reject")}
									</Button>
								)}
								<span className={styles.grow}>
									<Button data-inbox-save="" disabled={!fits} onClick={save} pending={acts.pending}>
										{t("save")}
									</Button>
								</span>
							</div>
						</Composer.Controls>
					</Composer.InputGroup>
					<Composer.Footer>
						<Recipients talk={talk} />
					</Composer.Footer>
				</Composer.Panel>
			</Composer.Root>
		</>
	);
}

/** What should be different, in his own words or at a press. */
function Different({
	talk,
	acts,
	onDone,
}: {
	readonly talk: string;
	readonly acts: ReturnType<typeof useActs>;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const [typed, setTyped] = useTyped(`reject ${talk}`);
	const words = typed?.text.trim() ?? "";
	const again = (quick?: "tone" | "long") => {
		if (acts.pending || (quick === undefined && words === "")) return;
		onDone();
		// Kept until it is done: what fails has his words again when he opens this once more.
		const said = quick === undefined ? words : `${words}${/[.!?]$/.test(words) ? "" : "."} ${t(QUICK[quick])}`;
		void acts
			.again(quick === undefined || words !== "" ? "words" : quick, words === "" ? "" : said.slice(0, WORDS_MAX))
			.then((done) => done && setTyped(null));
	};
	return (
		<div className={styles.different} data-inbox-why="">
			<Field.Root>
				<Field.Label>{t("rejectWhy")}</Field.Label>
				<TextArea
					autoFocus
					data-inbox-words=""
					dir="auto"
					maxLength={WORDS_MAX}
					onKeyDown={(event: { key: string; ctrlKey: boolean; metaKey: boolean; preventDefault(): void }) => {
						if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
						event.preventDefault();
						again();
					}}
					onValueChange={(next: string) => setTyped(next)}
					placeholder={t("rejectHint")}
					rows={2}
					value={typed?.text ?? ""}
				/>
			</Field.Root>
			<div className={styles.controls}>
				<Button data-inbox-because="long" hierarchy="secondary" onClick={() => again("long")}>
					{t("rejectLong")}
				</Button>
				<Button data-inbox-because="tone" hierarchy="secondary" onClick={() => again("tone")}>
					{t("rejectTone")}
				</Button>
				<span className={styles.grow} />
				<Button data-inbox-because="words" disabled={words === ""} onClick={() => again()}>
					{t("rejectNow")}
				</Button>
			</div>
		</div>
	);
}

/** Who it goes to: the first few, and all of them at a press. */
function Recipients({ talk }: { readonly talk: Talk }) {
	const { t } = useMessages(messages);
	const placeName = usePlaceName();
	const [all, setAll] = useState(false);
	const { to, cc } = talk;
	if (to.length === 0)
		return (
			<Text className={styles.to} data-inbox-to="">
				{t("goesTo", placeName(talk.place))}
			</Text>
		);
	const more = Math.max(0, to.length - FEW) + Math.max(0, cc.length - FEW);
	const names = (list: readonly string[]) => (all ? list : list.slice(0, FEW)).join(", ");
	return (
		<Text className={styles.to} data-inbox-to="">
			{t("to", names(to))}
			{cc.length === 0 ? null : `\n${t("cc", names(cc))}`}
			{more === 0 ? null : (
				<>
					{" "}
					<Button data-inbox-all-to="" density="compact" hierarchy="tertiary" onClick={() => setAll(!all)}>
						{all ? t("fewer") : t("andMore", more.toLocaleString())}
					</Button>
				</>
			)}
		</Text>
	);
}

/** Where the conversation is: a mail's page, or Beeper on the laptop. */
function OpenThere({ talk, onOpen }: { readonly talk: Talk; readonly onOpen: () => void }) {
	const { t } = useMessages(messages);
	if (talk.link === "")
		return (
			<IconButton
				aria-label={t("openBeeper")}
				data-inbox-beeper=""
				density="default"
				hierarchy="tertiary"
				onClick={onOpen}
				title={t("openBeeper")}
			>
				<OpenInNewIcon />
			</IconButton>
		);
	return (
		<IconButton
			aria-label={t("openMail")}
			data-inbox-mail=""
			density="default"
			hierarchy="tertiary"
			nativeButton={false}
			// biome-ignore lint/a11y/useAnchorContent: the button puts its icon in it
			render={<a aria-label={t("openMail")} href={talk.link} rel="noreferrer" target="_blank" />}
			title={t("openMail")}
		>
			<OpenInNewIcon />
		</IconButton>
	);
}
