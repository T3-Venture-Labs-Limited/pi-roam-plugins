// The Timeline: what was learned when and what was changed, the newest first; and a round for lines nobody confirmed for a
// month, the oldest first.

import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { withoutOrigin } from "../origin.ts";
import { type ChangeView, OwnMemory } from "../own.ts";
import { Acts, Change, idOfNote, Key, slugOf, useFound, Words } from "./lines.tsx";
import styles from "./memory.module.css";
import { ageOf, OLD_DAYS, todayHere, toneOf, useDay, usePress, useShared } from "./shared.tsx";
import { type Memory, plainOf } from "./world.ts";

type Event = { readonly date: string } & (
	| { readonly memory: Memory; readonly change?: undefined }
	| { readonly change: ChangeView; readonly memory?: undefined }
);

const CHANGES_READ = ["changes"] as const;
const NONE: readonly ChangeView[] = [];

/** How many days show at first, how many more each time, and how many events of a day before "more". */
const DAYS = 7;
const DAYS_MORE = 8;
const EVENTS = 8;
const EVENTS_CUT = 6;

const plainText = (text: string): string => plainOf(withoutOrigin(text));

export function Timeline() {
	const { t, locale } = useMessages(messages);
	const { notes, world, marks, edit } = useShared();
	const hold = useHeld(OwnMemory, {}, CHANGES_READ);
	const changes = hold.kind === "ready" ? hold.held.data.changes : NONE;
	const [only, setOnly] = useState("");
	const [old, setOld] = useState(false);
	const [shown, setShown] = useState(DAYS);
	const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
	const [jump, setJump] = useState<{ readonly date: string }>();
	const day = useDay();
	const found = useFound();
	const page = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (jump !== undefined)
			page.current?.querySelector(`[data-memory-day="${jump.date}"]`)?.scrollIntoView({ block: "start" });
	}, [jump]);

	const of = world.memories.filter((memory) => only === "" || memory.note.title === only);
	const aged = of.filter(({ line }) => ageOf(line.date) > OLD_DAYS);
	const days = useMemo(() => {
		const looking = marks.kind !== "none";
		const said = old || looking ? [] : changes.filter((change) => only === "" || change.note === only);
		// What a change says now is its line: it doesn't show twice.
		const told = new Set(said.map((change) => plainText(change.after)));
		const lines = (old ? aged : of).filter((memory) =>
			looking ? marks.hits.has(memory.key) : !told.has(memory.plain),
		);
		const events: Event[] = [
			...said.map((change) => ({ date: new Date(change.at).toLocaleDateString("sv"), change })),
			...lines.map((memory) => ({ date: memory.line.date, memory })),
		];
		const by = new Map<string, Event[]>();
		for (const event of events) by.set(event.date, [...(by.get(event.date) ?? []), event]);
		// Without a date a line is older than any.
		return [...by].sort(([one], [other]) => (one < other ? 1 : -1) * (old ? -1 : 1));
	}, [aged, of, changes, marks, old, only]);

	const turn = (next: () => void) => {
		edit(undefined);
		setShown(DAYS);
		next();
	};
	return (
		<div className={styles.scroll} data-memory-timeline="" ref={page}>
			<div className={styles.time}>
				<Key />
				<Days
					memories={marks.kind === "none" ? of : of.filter(({ key }) => marks.hits.has(key))}
					onDay={(date) => {
						setOld(false);
						setShown(Number.POSITIVE_INFINITY);
						setWhole((now) => new Set([...now, date]));
						setJump({ date });
					}}
				/>
				<div className={styles.chips}>
					{["", ...notes.map(({ title }) => title)].map((title) => (
						<button
							aria-pressed={only === title}
							className={styles.chip}
							data-memory-only={title === "" ? "all" : slugOf(title)}
							key={title}
							onClick={() => turn(() => setOnly(title))}
							type="button"
						>
							{title === "" ? t("everything") : title}
						</button>
					))}
					<button
						aria-pressed={old}
						className={styles.chip}
						data-memory-old=""
						data-old=""
						onClick={() => turn(() => setOld(!old))}
						type="button"
					>
						{t("stillCount", aged.length.toLocaleString(locale))}
					</button>
				</div>
				{old ? <p className={styles.quiet}>{t("stillLine")}</p> : null}
				{marks.kind === "none" ? null : <p className={styles.quiet}>{found}</p>}
				{days.length > 0 ? null : (
					<div className={styles.why}>
						{old ? (
							<>
								<strong>{t("allChecked")}</strong> {t("allCheckedLine")}
							</>
						) : (
							t("nothingHere")
						)}
					</div>
				)}
				{days.slice(0, shown).map(([date, events]) => {
					const cut = events.length > EVENTS && !whole.has(date);
					return (
						<section className={styles.day} data-memory-day={date} key={date}>
							<h3>{date === "" ? t("noDate") : date === todayHere() ? t("today") : day(date)}</h3>
							<div>
								{(cut ? events.slice(0, EVENTS_CUT) : events).map((event) =>
									event.memory === undefined ? (
										<Changed change={event.change} key={event.change.id} />
									) : (
										<Said key={event.memory.key} memory={event.memory} still={old} />
									),
								)}
								{cut ? (
									<button
										className={`${styles.act} ${styles.more}`}
										data-memory-more-of-day=""
										onClick={() => setWhole((now) => new Set([...now, date]))}
										type="button"
									>
										{t("more", (events.length - EVENTS_CUT).toLocaleString(locale))}
									</button>
								) : null}
							</div>
						</section>
					);
				})}
				{days.length <= shown ? null : (
					<div className={styles.day}>
						<span />
						<div>
							<button
								className={`${styles.act} ${styles.more}`}
								data-memory-further=""
								onClick={() => setShown(shown + DAYS_MORE)}
								type="button"
							>
								{t(old ? "moreDays" : "further")}
							</button>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}

function Said({ memory, still }: { readonly memory: Memory; readonly still: boolean }) {
	const { held, editing } = useShared();
	return (
		<div className={`${styles.event} ${toneOf(memory, held.data.questions)}`} data-memory-event="">
			{editing === memory.key ? (
				<Change memory={memory} />
			) : (
				<>
					<div className={styles.words}>
						<Words text={memory.line.text} /> <From memory={memory} />
					</div>
					<Acts memory={memory} still={still} />
				</>
			)}
		</div>
	);
}

function From({ memory }: { readonly memory: Memory }) {
	const { route, world } = useShared();
	return (
		<button
			className={styles.from}
			onClick={() => route.go({ tab: "wall", at: idOfNote(world.places, memory) })}
			type="button"
		>
			{memory.note.title}
		</button>
	);
}

/** A change, with its way back. */
function Changed({ change }: { readonly change: ChangeView }) {
	const { t, locale } = useMessages(messages);
	const { press, pending } = usePress();
	const { before, after, lines, by, note, id } = change;
	const same = before !== "" && plainText(before) === plainText(after);
	return (
		<div className={styles.event} data-change="" data-memory-changed="">
			<div className={styles.words}>
				{before === "" || same ? null : (
					<s>
						<Words text={before} />
					</s>
				)}
				{lines > 1 ? (
					t("manyLines", lines.toLocaleString(locale))
				) : after === "" ? (
					<span className={styles.quiet}>{t("forgotten")}</span>
				) : (
					<Words text={after} />
				)}{" "}
				<span className={styles.quiet}>
					{note}
					{same ? `, ${t("confirmed")}` : ""}
					{by === "chat" ? `, ${t("inChat")}` : ""}
					{by === "outside" ? `, ${t("outside")}` : ""}
				</span>
			</div>
			<span className={styles.acts} data-stay="">
				<button
					className={styles.act}
					data-memory-undo={id}
					disabled={pending}
					onClick={() => press((plain, ctx) => plain.undo({ change: id }, ctx), t("saidBack"))}
					type="button"
				>
					{t("undo")}
				</button>
			</span>
		</div>
	);
}

const DAY_MS = 24 * 60 * 60_000;
const BAR = 68;
/** The most days the strip has: about four months. */
const STRIP = 120;

/** How much was said on each day, by whom; a press goes there. */
function Days({ memories, onDay }: { readonly memories: readonly Memory[]; readonly onDay: (date: string) => void }) {
	const { t, locale } = useMessages(messages);
	const { world } = useShared();
	const day = useDay();
	const today = Date.parse(todayHere());
	const dates = world.memories
		.map(({ line }) => Date.parse(line.date))
		.filter((at) => !Number.isNaN(at) && at <= today);
	if (dates.length === 0) return null;
	const first = Math.max(Math.min(...dates), today - (STRIP - 1) * DAY_MS);
	const count = Math.round((today - first) / DAY_MS) + 1;
	const on = new Map<string, { you: number; other: number }>();
	for (const { line } of memories) {
		const tally = on.get(line.date) ?? { you: 0, other: 0 };
		tally[line.by === "you" ? "you" : "other"]++;
		on.set(line.date, tally);
	}
	const most = Math.sqrt(Math.max(1, ...[...on.values()].map(({ you, other }) => you + other)));
	const month = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
	const all = Array.from({ length: count }, (_, at) => new Date(first + at * DAY_MS).toISOString().slice(0, 10));
	return (
		<>
			<div className={styles.days}>
				{all.map((date) => {
					const { you, other } = on.get(date) ?? { you: 0, other: 0 };
					const sum = you + other;
					const high = (BAR * Math.sqrt(sum)) / most;
					const says = t("dayCount", day(date), sum.toLocaleString(locale));
					return (
						<button
							aria-label={says}
							className={styles.bar}
							data-memory-bar={date}
							disabled={sum === 0}
							key={date}
							onClick={() => onDay(date)}
							title={sum === 0 ? undefined : says}
							type="button"
						>
							{other === 0 ? null : <i className={styles.file} style={{ blockSize: (high * other) / sum }} />}
							{you === 0 ? null : <i className={styles.you} style={{ blockSize: (high * you) / sum }} />}
						</button>
					);
				})}
			</div>
			<div aria-hidden="true" className={`${styles.months} ${styles.quiet}`}>
				{all.map((date, at) =>
					date.endsWith("-01") || (at === 0 && Number(date.slice(8)) < 24) ? (
						<span key={date} style={{ insetInlineStart: `${(100 * at) / count}%` }}>
							{month.format(Date.parse(date))}
						</span>
					) : null,
				)}
			</div>
		</>
	);
}
