// A check-in: one thing on the screen at a time. What he types is kept on the server as he goes, the habits and the word
// on a promise go into the note at once, and the rest is written when he finishes.

import { Button, Input, TextArea } from "@earendil-works/elanor-react";
import { OpenInNewIcon, useAction, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { promiseOf, REASONS, reasonOf, type Slot } from "../note.ts";
import { hasTyped, type Promised, type Today, type Typed } from "../own.ts";
import { type HeldToday, useDayName, usePress, useVisible } from "./data.ts";
import styles from "./journal.module.css";
import { Choice, Habits, Tick, Timer } from "./parts.tsx";
import { Sky } from "./sky.tsx";
import { type Step, stepAt, stepsOf } from "./steps.ts";
import { useTyped } from "./typed.ts";

/** What goes into the note is English whatever the page speaks: the Board reads it back. */
const ENGLISH = messages.in(undefined);

const BLOCKS = ["block1", "block2", "block3", "block4", "block5"] as const;
const ADVICE = {
	block1: "advice1",
	block2: "advice2",
	block3: "advice3",
	block4: "advice4",
	block5: "advice5",
} as const;
const BODY = ["body1", "body2", "body3", "body4", "body5"] as const;
const MIND = ["mind1", "mind2", "mind3", "mind4", "mind5"] as const;

/** Check-in `slot` of the day `today`; mounted anew for another day or part of it. */
export function CheckIn({
	held,
	today,
	slot,
}: {
	readonly held: HeldToday;
	readonly today: Today;
	readonly slot: Slot;
}) {
	const { t } = useMessages(messages);
	const press = usePress(held);
	const state = today[slot];
	const { day } = today;
	const { typed, change, finish: write, stuck } = useTyped(held, today, slot);
	/** What was in the note before, by someone else: he may add to it. */
	const [adding, setAdding] = useState(false);
	const [saving, setSaving] = useState(false);
	const [problem, setProblem] = useState("");
	const steps = stepsOf(slot, today, typed.short);
	const over = state.done && state.typed === null && !hasTyped(typed) && !adding;
	const at = over ? steps.length - 1 : stepAt(steps, typed.step);
	const step = steps[at]!;

	/** Another step takes the focus, so a keyboard and a screen reader follow. */
	const screen = useRef<HTMLDivElement>(null);
	const moved = useRef(false);
	const narrow = useNarrowViewport();
	useEffect(() => {
		if (!moved.current) return;
		moved.current = false;
		const field = narrow ? null : screen.current?.querySelector<HTMLElement>("textarea, input");
		const to = field ?? screen.current?.querySelector<HTMLElement>("h2, h1");
		to?.focus({ preventScroll: true });
		screen.current?.scrollIntoView?.({ block: "nearest" });
	});
	const go = (to: Step, more: Partial<Typed> = {}) => {
		moved.current = true;
		change({ ...more, step: to });
	};
	const finish = async () => {
		if (saving) return;
		setSaving(true);
		setProblem("");
		const why = await write();
		setSaving(false);
		if (why !== "") return setProblem(why);
		moved.current = true;
	};
	const last = at === steps.length - 2;
	const next = () => (last ? void finish() : go(steps[at + 1]!));
	const back = () => go(steps[at - 1]!);

	const kept = (of: string, value: "yes" | "partly" | "no", block: string) =>
		press((ctx) => held.plain.kept({ day: of, kept: value, block }, ctx));
	const onTick = (name: string, done: boolean) => press((ctx) => held.plain.habit({ day, name, done }, ctx));
	const nav = (label: string, more?: ReactNode, off = false) => (
		<div className={styles.nav}>
			{at === 0 ? (
				<span />
			) : (
				<Button data-journal-back="" hierarchy="tertiary" onClick={back}>
					{t("back")}
				</Button>
			)}
			<div className={styles.navEnd}>
				{more}
				<Button data-journal-next="" disabled={off} hierarchy="primary" onClick={next} pending={saving}>
					{problem === "" ? label : t("tryAgain")}
				</Button>
			</div>
		</div>
	);
	const going = last ? t("finish") : t("next");
	const evening = slot === "evening" && at === 0;

	const screens: Record<Step, () => ReactNode> = {
		hello: () => (
			<Hello
				held={held}
				kept={kept}
				onStart={(short) => go(short ? "promise" : stepsOf(slot, today, false)[1]!, { short })}
				today={today}
			/>
		),
		arrive: () => (
			<>
				<Title>{t("arrive")}</Title>
				<p className={styles.quiet}>{t("arriveHint")}</p>
				{(
					[
						["body", BODY],
						["mind", MIND],
					] as const
				).map(([name, keys]) => (
					<Choice
						key={name}
						label={t(name)}
						name={name}
						onChoose={(value) => change({ [name]: typed[name] === value ? "" : value })}
						options={keys.map((key) => ({ value: ENGLISH(key), label: t(key) }))}
						value={typed[name]}
					/>
				))}
				{nav(typed.body === "" && typed.mind === "" ? t("skip") : going)}
			</>
		),
		story: () => <Story going={nav} held={held} today={today} />,
		question: () => (
			<Writing
				label={today.question}
				name="answer"
				onChange={(answer) => change({ answer })}
				placeholder={t("answerHint")}
				value={typed.answer}
			>
				{nav(typed.answer.trim() === "" ? t("skip") : going)}
			</Writing>
		),
		promise: () => (
			<>
				<Title>{t("promise")}</Title>
				<p className={styles.quiet}>{t("promiseHint")}</p>
				<Fill
					label={t("when")}
					name="when"
					onChange={(when) => change({ when })}
					onEnter={() => screen.current?.querySelector<HTMLElement>("[data-journal-field=what]")?.focus()}
					placeholder={t("whenHint")}
					value={typed.when}
				/>
				<Fill
					label={t("iWill")}
					name="what"
					onChange={(what) => change({ what })}
					onEnter={() => typed.what.trim() !== "" && next()}
					placeholder={t("whatHint")}
					value={typed.what}
				/>
				<p className={styles.quiet}>{t("tonight")}</p>
				{nav(t("iPromise"), undefined, typed.what.trim() === "")}
			</>
		),
		kept: () => (
			<>
				<p>{t("youPromised")}</p>
				<HowItWent kept={kept} promise={today.promise} />
				{nav(going)}
			</>
		),
		line: () => (
			<Writing
				label={t("line")}
				name="line"
				onChange={(line) => change({ line })}
				placeholder={t("lineHint")}
				value={typed.line}
			>
				{nav(typed.line.trim() === "" && !last ? t("skip") : going)}
			</Writing>
		),
		habits: () => (
			<>
				<Title>{t(slot === "morning" ? "habitsMorning" : "habitsEvening")}</Title>
				{slot === "morning" ? <p className={styles.quiet}>{t("habitsMorningHint")}</p> : null}
				<Habits habits={today.habits} onTick={onTick} />
				{nav(going)}
			</>
		),
		exercise: () => (
			<Exercise done={typed.exercise} onDone={(exercise) => change({ exercise })} today={today}>
				{nav(going)}
			</Exercise>
		),
		done: () => (
			<Done
				held={held}
				mine={!over}
				onAgain={() => {
					setAdding(true);
					go(typed.short ? "promise" : (steps.find((each) => each !== "hello" && each !== "kept") ?? steps[0]!));
				}}
				slot={slot}
				today={today}
				day={day}
				typed={typed}
			/>
		),
	};
	return (
		<div className={styles.checkIn} data-journal-check-in={slot} data-journal-step={step} inert={saving} ref={screen}>
			<Sky at={at} of={steps.length} slot={slot} />
			{evening && step !== "done" ? (
				<>
					<h1 className={styles.hello} tabIndex={-1}>
						{t("goodEvening")}
					</h1>
					{today.look === "" ? null : (
						<div className={styles.aside} data-journal-look="">
							<strong>{t("look")}</strong>
							<p className={styles.answer}>{today.look}</p>
						</div>
					)}
				</>
			) : null}
			{screens[step]()}
			{stuck && problem === "" ? (
				<output className={styles.quiet} data-journal-stuck="">
					{t("stuck")}
				</output>
			) : null}
			{problem === "" || step === "done" ? null : (
				<p className={styles.bad} data-journal-problem="" role="alert">
					{t("notSaved", problem)}
				</p>
			)}
		</div>
	);
}

/** A step's heading: it takes the focus when the step comes. */
const Title = ({ children }: { readonly children: ReactNode }) => (
	<h2 className={styles.title} tabIndex={-1}>
		{children}
	</h2>
);

type KeptPress = (day: string, value: "yes" | "partly" | "no", block: string) => Promise<string>;

function Hello({
	held,
	today,
	kept,
	onStart,
}: {
	readonly held: HeldToday;
	readonly today: Today;
	readonly kept: KeptPress;
	readonly onStart: (short: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const dayName = useDayName();
	/** Asked once: it stays on the screen after its answer took it out of what is open. */
	const [open] = useState(today.open);
	const [said, setSaid] = useState<"" | "yes" | "partly" | "no">("");
	const [problem, setProblem] = useState("");
	const [answered] = useState(today.said);
	const press = usePress(held);
	const told = useRef(false);
	const visible = useVisible();
	useEffect(() => {
		if (answered === null || told.current || !visible) return;
		told.current = true;
		void press(async (ctx) => {
			await held.plain.seen({ day: answered.day, slot: answered.slot }, ctx);
			return { kind: "done", why: "" };
		});
	}, [answered, press, held, visible]);
	return (
		<>
			<h1 className={styles.hello} tabIndex={-1}>
				{t("goodMorning")}
			</h1>
			<p>{today.opening || t(today.weekend ? "weekend" : "hello")}</p>
			{answered === null ? null : (
				<div className={styles.aside} data-journal-said={answered.day}>
					<strong>{t("saidOf", dayName(answered.day))}</strong>
					<p className={styles.answer}>{answered.text}</p>
				</div>
			)}
			{open === null ? null : (
				<div className={styles.aside} data-journal-open={open.day}>
					<p>{t("openPromise", dayName(open.day))}</p>
					<p className={styles.quoteSmall}>{open.text}</p>
					<Choice
						hidden
						label={t("howDidItGo")}
						name="open"
						onChoose={(value) => {
							setSaid(value);
							void kept(open.day, value, "").then(setProblem);
						}}
						options={[
							{ value: "yes", label: t("yes") },
							{ value: "partly", label: t("partly") },
							{ value: "no", label: t("noThen") },
						]}
						value={said}
					/>
					{said === "" ? null : (
						<output className={problem === "" ? styles.quiet : styles.bad}>
							{problem === "" ? t("noted") : t("notSaved", problem)}
						</output>
					)}
				</div>
			)}
			{today.weekend ? null : <p className={styles.quiet}>{t("howLong")}</p>}
			<div className={styles.nav}>
				<Button
					data-journal-start={today.weekend ? "whole" : "short"}
					hierarchy="secondary"
					onClick={() => onStart(!today.weekend)}
				>
					{t(today.weekend ? "whole" : "short")}
				</Button>
				<Button
					data-journal-start={today.weekend ? "short" : "whole"}
					hierarchy="primary"
					onClick={() => onStart(today.weekend)}
				>
					{t(today.weekend ? "short" : "start")}
				</Button>
			</div>
		</>
	);
}

/** The promise, how it went, and what got in the way. */
function HowItWent({ promise, kept }: { readonly promise: Promised; readonly kept: KeptPress }) {
	const { t } = useMessages(messages);
	const [said, setSaid] = useState(promise.kept);
	const [block, setBlock] = useState(reasonOf(promise.block));
	const [problem, setProblem] = useState("");
	const reason = BLOCKS.find((_key, at) => REASONS[at] === block);
	const say = (value: "yes" | "partly" | "no", why: string) => {
		setSaid(value);
		setBlock(why);
		void kept(promise.day, value, why).then(setProblem);
	};
	return (
		<>
			<h2 className={styles.quote} tabIndex={-1}>
				{promise.text}
			</h2>
			<Choice
				label={t("howDidItGo")}
				name="kept"
				onChoose={(value) => say(value, value === "yes" ? "" : block)}
				options={[
					{ value: "yes", label: t("yes") },
					{ value: "partly", label: t("partly") },
					{ value: "no", label: t("no") },
				]}
				value={said}
			/>
			{said === "yes" ? <p>{t("keptIt")}</p> : null}
			{said === "partly" || said === "no" ? (
				<Choice
					label={t("inTheWay")}
					name="block"
					onChoose={(value) => say(said, value === block ? "" : value)}
					options={BLOCKS.map((key, at) => ({ value: REASONS[at]!, label: t(key) }))}
					value={block}
				/>
			) : null}
			{reason === undefined || said === "yes" ? null : <p data-journal-advice="">{t(ADVICE[reason])}</p>}
			{problem === "" ? null : (
				<p className={styles.bad} role="alert">
					{t("notSaved", problem)}
				</p>
			)}
		</>
	);
}

function Story({
	today,
	held,
	going,
}: {
	readonly today: Today;
	readonly held: HeldToday;
	readonly going: (label: string, more?: ReactNode) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const press = usePress(held);
	const { story, why } = today;
	if (story === null) return null;
	const another = (never: boolean) =>
		void press(async (ctx) => {
			await held.plain.another({ never }, ctx);
			return { kind: "done", why: "" };
		});
	return (
		<article data-journal-story={story.id}>
			<Title>{story.title}</Title>
			<div className={styles.tale}>
				{story.text.split(/\n\s*\n/).map((part) => (
					<p key={part}>{part}</p>
				))}
			</div>
			<Source link={story.link} source={story.source} />
			{why === "" ? null : (
				<p className={styles.aside} data-journal-why="">
					<strong>{t("whyThis")}</strong> {why}
				</p>
			)}
			<Button data-journal-never="" density="compact" hierarchy="tertiary" onClick={() => another(true)}>
				{t("never")}
			</Button>
			{going(
				t("next"),
				<Button data-journal-another="" hierarchy="secondary" onClick={() => another(false)}>
					{t("another")}
				</Button>,
			)}
		</article>
	);
}

/** Where a story or an exercise comes from. */
function Source({ source, link }: { readonly source: string; readonly link: string }) {
	const { t } = useMessages(messages);
	return (
		<p className={styles.quiet} data-journal-source="">
			{source}{" "}
			{link === "" ? null : (
				<a className={styles.link} href={link} rel="noreferrer" target="_blank" title={t("readMore")}>
					<OpenInNewIcon aria-label={t("readMore")} size={16} />
				</a>
			)}
		</p>
	);
}

function Writing({
	label,
	name,
	value,
	placeholder,
	onChange,
	children,
}: {
	readonly label: string;
	readonly name: string;
	readonly value: string;
	readonly placeholder: string;
	readonly onChange: (value: string) => void;
	readonly children: ReactNode;
}) {
	const id = useId();
	return (
		<>
			<Title>
				<label htmlFor={id}>{label}</label>
			</Title>
			<TextArea
				className={styles.area}
				data-journal-field={name}
				id={id}
				onValueChange={onChange}
				placeholder={placeholder}
				rows={5}
				value={value}
			/>
			{children}
		</>
	);
}

/** A part of the promise's sentence. */
function Fill({
	label,
	name,
	value,
	placeholder,
	onChange,
	onEnter,
}: {
	readonly label: string;
	readonly name: string;
	readonly value: string;
	readonly placeholder: string;
	readonly onChange: (value: string) => void;
	readonly onEnter: () => void;
}) {
	const id = useId();
	return (
		<div className={styles.fill}>
			<label htmlFor={id}>{label}</label>
			<Input
				autoComplete="off"
				data-journal-field={name}
				id={id}
				maxLength={300}
				onKeyDown={(event) => {
					if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
					event.preventDefault();
					onEnter();
				}}
				onValueChange={(next: string) => onChange(next)}
				placeholder={placeholder}
				value={value}
			/>
		</div>
	);
}

function Exercise({
	today,
	done,
	onDone,
	children,
}: {
	readonly today: Today;
	readonly done: boolean;
	readonly onDone: (done: boolean) => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const did = useRef(onDone);
	useEffect(() => {
		did.current = onDone;
	});
	const onEnd = useCallback(() => did.current(true), []);
	const { exercise } = today;
	if (exercise === null) return null;
	return (
		<article data-journal-exercise={exercise.id}>
			<p className={styles.quiet}>{t("exercise")}</p>
			<Title>{exercise.title}</Title>
			<div className={styles.how}>
				{exercise.text.split(/\n\s*\n/).map((part) => (
					<p key={part}>{part}</p>
				))}
			</div>
			<Source link={exercise.link} source={exercise.source} />
			<Timer minutes={exercise.minutes} onEnd={onEnd} />
			<Tick label={t("didIt")} name="exercise" on={done} onChange={onDone} />
			{children}
		</article>
	);
}

/** What is there when a check-in is done: the promise, the answer, and where it was saved. */
function Done({
	held,
	slot,
	today,
	day,
	typed,
	mine,
	onAgain,
}: {
	readonly held: HeldToday;
	readonly slot: Slot;
	readonly today: Today;
	readonly day: string;
	readonly typed: Typed;
	/** Whether he wrote it here, or it was in the note before. */
	readonly mine: boolean;
	readonly onAgain: () => void;
}) {
	const { t } = useMessages(messages);
	const press = usePress(held);
	const [problem, setProblem] = useState("");
	const { answer } = today[slot];
	const visible = useVisible();
	const unseen = answer.state === "ready" && !answer.seen && visible;
	useEffect(() => {
		if (!unseen) return;
		void press(async (ctx) => {
			await held.plain.seen({ day, slot }, ctx);
			return { kind: "done", why: "" };
		});
	}, [unseen, press, held, day, slot]);
	const keep = useAction(held);
	const promise = today.promise.text || (typed.what.trim() === "" ? "" : promiseOf(typed.when, typed.what));
	return (
		<div data-journal-done={slot}>
			<h2 className={styles.hello} tabIndex={-1}>
				{t(slot === "morning" ? "goDo" : "closed")}
			</h2>
			{slot === "morning" && promise !== "" ? (
				<>
					<p className={styles.quote}>{promise}</p>
					{today.promise.kept === "" ? <p>{t("askAt", today.times.evening)}</p> : null}
				</>
			) : null}
			{slot === "evening" ? <p>{t("sleepWell")}</p> : null}
			{answer.state === "writing" ? (
				<output className={styles.quiet} data-journal-answer="writing">
					{t("writing")}
				</output>
			) : null}
			{answer.state === "ready" ? (
				<div className={styles.aside} data-journal-answer="ready">
					<p className={styles.answer}>{answer.text}</p>
					{answer.kept ? (
						<p className={styles.quiet}>{t("keptAnswer")}</p>
					) : (
						<Button
							data-journal-keep=""
							density="compact"
							hierarchy="tertiary"
							onClick={() =>
								void keep
									.run((ctx) => held.plain.keepAnswer({ day, slot }, ctx))
									.then((result) => {
										if (result.kind === "failed") setProblem(result.error);
										if (result.kind === "done") setProblem(result.value.why);
									})
							}
							pending={keep.pending}
						>
							{t("keepAnswer")}
						</Button>
					)}
					{problem === "" ? null : (
						<p className={styles.bad} role="alert">
							{t("notSaved", problem)}
						</p>
					)}
				</div>
			) : null}
			<p className={styles.quiet}>{mine ? t("savedIn", `Journal/${day}.md`) : t("already")}</p>
			<Button data-journal-again="" hierarchy="secondary" onClick={onAgain}>
				{t(mine ? "change" : "addMore")}
			</Button>
		</div>
	);
}
