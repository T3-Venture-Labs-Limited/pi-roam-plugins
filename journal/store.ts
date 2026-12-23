// What the journal keeps beside the notes, on the server (`JournalStore`): what he typed and hasn't finished, what each day
// offers, which text it wrote itself, the answers, his settings, and the guide's chats. Nothing here is the journal: all of
// it can go without a word of his being lost. It checks no caller: `own.ts`'s objects admit them.

import {
	arr,
	bool,
	type ColumnsOf,
	type Ctx,
	type EpochMs,
	eq,
	type FacetHost,
	gte,
	int,
	json,
	lt,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	query,
	type RowOf,
	type SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Answer, Plan, Settings, Slot, Time0, Typed } from "./own.ts";
import { journalPlugin } from "./plugin.ts";

const NEVER = 0 as EpochMs;

/** What he starts with. */
export const FIRST_SETTINGS: Settings = {
	times: { morning: "11:00", evening: "21:00" },
	remind: true,
	guide: true,
	model: null,
};

/** What a day offers. */
export const DayRow = obj({
	day: str(),
	/** The ids (`""`: none to offer). */
	story: str(),
	exercise: str(),
	/** The guide's words for the day; `null`: none, or he took another story. */
	plan: union([Plan, nul()]),
	/** Sunday's look back (`""`: none). */
	look: str(),
	/** Every story shown that day: also those he passed over stay away. */
	shown: arr(str()),
});

/** What a day offers (see `DayRow`). */
export type DayRow = Static<typeof DayRow>;

/** One check-in. */
export const SlotRow = obj({
	day: str(),
	slot: Slot,
	typed: union([Typed, nul()]),
	/** Rises with everything typed and finished. */
	version: int(),
	/** He finished it on the page. */
	finished: bool(),
	/** He doesn't go on with what he typed. */
	passed: bool(),
	/** What the journal wrote into the note for it: the last entry, and while one is being written the one before too. */
	blocks: arr(str()),
	answer: Answer,
	/** He was reminded. */
	reminded: bool(),
});

/** One check-in (see `SlotRow`). */
export type SlotRow = Static<typeof SlotRow>;

export const NO_ANSWER: Answer = { state: "none", text: "", kept: false, seen: false };

/** Check-in `slot` of `day` before anything happened. */
export const newSlot = (day: string, slot: SlotRow["slot"]): SlotRow => ({
	day,
	slot,
	typed: null,
	version: 0,
	finished: false,
	passed: false,
	blocks: [],
	answer: NO_ANSWER,
	reminded: false,
});

/** What a guide chat works on. */
export const Job = obj({
	what: oneOf("day", "answer", "look"),
	day: str(),
	slot: Slot,
	/** For an answer: the entry it answers, so a late one never stands under other words. */
	entry: str(),
});

/** What a guide chat works on (see `Job`). */
export type Job = Static<typeof Job>;

const Guide = obj({
	/** Why the guide gave nothing (`""`: it did, or wasn't asked). */
	problem: str(),
	/** The chat at work (`""`: none), since when (0: not), and on what. */
	session: str<SessionId>(),
	workingAt: Time0,
	job: union([Job, nul()]),
	/** How often each piece of work was tried, the newest last. */
	tried: arr(obj({ what: str(), times: int() })),
	/** How many chats a day had. */
	runs: obj({ day: str(), count: int() }),
});

/** How the guide stands (see `Guide`). */
export type Guide = Static<typeof Guide>;

const FIRST_GUIDE: Guide = {
	problem: "",
	session: "" as SessionId,
	workingAt: NEVER,
	job: null,
	tried: [],
	runs: { day: "", count: 0 },
};

const At = { day: str(), slot: Slot };

/** What the journal keeps (see the file's head). */
export const JournalStore = journalPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		settings: Settings,
		guide: Guide,
		/** What each day offered, the newest first. */
		days: arr(DayRow),
		/** The newest check-ins. */
		slots: arr(SlotRow),
		/** The stories he doesn't want again. */
		never: arr(str()),
		choose: method(Settings),
		offer: method(DayRow),
		refuse: method(obj({ story: str(), now: Time0 })),
		/** Changes one check-in; what is left out stays. */
		slot: method(
			obj({
				...At,
				typed: opt(union([Typed, nul()])),
				version: opt(int()),
				finished: opt(bool()),
				passed: opt(bool()),
				blocks: opt(arr(str())),
				answer: opt(Answer),
				reminded: opt(bool()),
			}),
		),
		/** One check-in as it is now. */
		one: method(obj(At), SlotRow),
		guided: method(Guide),
		/** Chat `session` takes up the work begun at `at`; `false`: that was stopped meanwhile. */
		takesUp: method(obj({ session: str<SessionId>(), at: Time0 }), bool()),
		/** Forgets what was typed and said before `day`: the notes have it. */
		forget: method(obj({ day: str() })),
		/** A guide chat was made. */
		started: method(obj({ session: str<SessionId>(), now: Time0 })),
		chats: method(obj({}), arr(obj({ session: str<SessionId>(), at: Time0, archived: bool() }))),
		chatGone: method(obj({ session: str<SessionId>(), archived: bool() })),
	},
});

const Days = journalPlugin.table("days", {
	version: 1,
	columns: {
		day: str(),
		story: str(),
		exercise: str(),
		plan: json(union([Plan, nul()]), { version: 1 }),
		look: str(),
		shown: json(arr(str()), { version: 1 }),
	},
	key: ["day"],
});

const Slots = journalPlugin.table("slots", {
	version: 1,
	columns: {
		day: str(),
		slot: str<"morning" | "evening">(),
		typed: json(union([Typed, nul()]), { version: 1 }),
		version: int(),
		finished: bool(),
		passed: bool(),
		blocks: json(arr(str()), { version: 1 }),
		answer: json(Answer, { version: 1 }),
		reminded: bool(),
	},
	key: ["day", "slot"],
});

const Never = journalPlugin.table("never", {
	version: 1,
	columns: { story: str(), at: int<EpochMs>() },
	key: ["story"],
});

/** One row: what he chose and how the guide stands. */
const Desk = journalPlugin.table("desk", {
	version: 1,
	columns: {
		slot: str(),
		settings: json(Settings, { version: 1 }),
		guide: json(Guide, { version: 1 }),
	},
	key: ["slot"],
});

const Chats = journalPlugin.table("chats", {
	version: 1,
	columns: { session: str<SessionId>(), at: int<EpochMs>(), archived: bool() },
	key: ["session"],
	indexes: { at: ["at"] },
});

const DESK = "desk";
const FIRST_DESK: RowOf<ColumnsOf<typeof Desk>> = { slot: DESK, settings: FIRST_SETTINGS, guide: FIRST_GUIDE };

/** How many days back the lists reach: more than a story stays away. */
const DAYS_MAX = 100;
const SLOTS_MAX = 40;
const NEVER_MAX = 1_000;

/** Serves `JournalStore` on `host`. */
export function serveJournalStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(JournalStore, (_params, self) => {
		const days = self.table(Days);
		const slots = self.table(Slots);
		const never = self.table(Never);
		const desk = self.table(Desk);
		const chats = self.table(Chats);
		const deskRow = self.query(
			desk,
			query(Desk).where((r) => eq(r.slot, DESK)),
			1,
		);
		const onDesk = (change: Partial<typeof FIRST_DESK>, ctx: Ctx<PiRoamPrincipal>) =>
			self.tx(async (tx) => {
				tx.put(desk, { ...((await tx.get(desk, { slot: DESK })) ?? FIRST_DESK), ...change });
				return null;
			}, ctx);
		return {
			settings: self.derive([deskRow], ([rows]) => (rows[0] ?? FIRST_DESK).settings),
			guide: self.derive([deskRow], ([rows]) => (rows[0] ?? FIRST_DESK).guide),
			days: self.query(
				days,
				query(Days)
					.where((r) => gte(r.day, ""))
					.orderBy((r) => r.day, "desc"),
				DAYS_MAX,
			),
			slots: self.query(
				slots,
				query(Slots)
					.where((r) => gte(r.day, ""))
					.orderBy((r) => r.day, "desc"),
				SLOTS_MAX,
			),
			never: self.derive([self.query(never, query(Never), NEVER_MAX)], ([rows]) => rows.map(({ story }) => story)),
			choose: (settings, ctx) => onDesk({ settings }, ctx),
			offer: (row, ctx) =>
				self.tx((tx) => {
					tx.put(days, row);
					return null;
				}, ctx),
			refuse: ({ story, now }, ctx) =>
				self.tx((tx) => {
					tx.put(never, { story, at: now });
					return null;
				}, ctx),
			slot: ({ day, slot, ...change }, ctx) =>
				self.tx(async (tx) => {
					tx.put(slots, { ...((await tx.get(slots, { day, slot })) ?? newSlot(day, slot)), ...change });
					return null;
				}, ctx),
			one: ({ day, slot }, ctx) =>
				self.tx(async (tx) => (await tx.get(slots, { day, slot })) ?? newSlot(day, slot), ctx),
			guided: (guide, ctx) => onDesk({ guide }, ctx),
			takesUp: ({ session, at }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(desk, { slot: DESK });
					if (row === undefined || !row.settings.guide || row.guide.workingAt !== at) return false;
					tx.put(desk, { ...row, guide: { ...row.guide, session } });
					return true;
				}, ctx),
			forget: ({ day }, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.page(
						slots,
						query(Slots).where((r) => lt(r.day, day)),
						200,
					);
					for (const row of old.items) tx.delete(slots, { day: row.day, slot: row.slot });
					// Which stories were shown stays: they keep away.
					const said = await tx.page(
						days,
						query(Days).where((r) => lt(r.day, day)),
						200,
					);
					for (const row of said.items)
						if (row.plan !== null || row.look !== "") tx.update(days, { day: row.day }, { plan: null, look: "" });
					return null;
				}, ctx),
			started: ({ session, now }, ctx) =>
				self.tx((tx) => {
					tx.put(chats, { session, at: now, archived: false });
					return null;
				}, ctx),
			chats: (_args, ctx) =>
				self.tx(async (tx) => {
					// Index `at`: at most 14 days of them.
					const { items } = await tx.page(
						chats,
						query(Chats).orderBy((r) => r.at, "asc"),
						1_000,
					);
					return items.map(({ session, at, archived }) => ({ session, at, archived }));
				}, ctx),
			chatGone: ({ session, archived }, ctx) =>
				self.tx((tx) => {
					if (archived) tx.update(chats, { session }, { archived });
					else tx.delete(chats, { session });
					return null;
				}, ctx),
		};
	});
}
