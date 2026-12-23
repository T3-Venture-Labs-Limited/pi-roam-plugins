// The journal on the server: its thing, the store, the keeper of the notes, the clock, and the owner's object.

import { allow, BACKGROUND_CONTEXT, constant, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { admitOwner, thingServer } from "@earendil-works/pi-roam/v1/server";
import { JournalKind } from "./contract.ts";
import { serveDesk } from "./desk.ts";
import { Guide, serveGuide } from "./guide.ts";
import { serveHomes } from "./homes.ts";
import { Keeper, outcomeOf, serveKeeper } from "./keeper.ts";
import { GuideChat, OwnJournal } from "./own.ts";
import { JournalStore, serveJournalStore } from "./store.ts";

export default defineFacet((host) => {
	thingServer(host, JournalKind, { implement: () => ({ ready: () => constant<boolean>(true) }) });
	serveJournalStore(host);
	serveKeeper(host);
	serveGuide(host);
	serveDesk(host);
	serveHomes(host);
	host.serve(
		OwnJournal,
		(_params, _principal, _admitted, self) => {
			const store = self.get(JournalStore, {});
			const keeper = self.get(Keeper, {});
			const guide = self.get(Guide, {});
			return {
				today: keeper.today,
				before: keeper.before,
				board: keeper.board,
				due: keeper.due,
				settings: store.settings,
				trouble: self.derive([keeper.lists, store.guide], ([lists, { problem }]) => ({ lists, guide: problem })),
				typed: (args, ctx) => keeper.typed(args, ctx),
				leave: ({ day, slot }, ctx) => store.slot({ day, slot, passed: true }, ctx),
				seen: async ({ day, slot }, ctx) => {
					const { answer } = await store.one({ day, slot }, ctx);
					return answer.seen ? null : store.slot({ day, slot, answer: { ...answer, seen: true } }, ctx);
				},
				habit: async (args, ctx) => outcomeOf(await keeper.habit(args, ctx)),
				kept: async (args, ctx) => outcomeOf(await keeper.kept(args, ctx)),
				finish: async (args, ctx) => {
					const outcome = await keeper.finish(args, ctx);
					// The answer comes by itself: his entry is saved, and he may go.
					if (outcome.kind === "done") void guide.round({}, BACKGROUND_CONTEXT).catch(() => undefined);
					return outcome;
				},
				another: (args, ctx) => keeper.another(args, ctx),
				keepAnswer: async (args, ctx) => outcomeOf(await keeper.keepAnswer(args, ctx)),
				choose: async (settings, ctx) => {
					await store.choose(settings, ctx);
					// What is under way stops: its result isn't taken any more, and its chat goes.
					if (!settings.guide) await guide.stop({}, ctx);
					return null;
				},
				again: async (_args, ctx) => {
					await store.guided({ ...store.guide.value, problem: "", tried: [] }, ctx);
					return guide.round({}, ctx);
				},
			};
		},
		{ admit: admitOwner },
	);
	host.serve(
		GuideChat,
		({ session }, _principal, _admitted, self) => {
			const guide = self.get(Guide, {});
			return {
				ended: ({ problem }, ctx) => guide.ended({ session, problem }, ctx),
				plan: (plan, ctx) => guide.plan({ session, plan }, ctx),
				answer: (written, ctx) => guide.answer({ session, written }, ctx),
				look: (written, ctx) => guide.look({ session, written }, ctx),
			};
		},
		{
			// A chat's own worker alone.
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("journal: a chat's own agents only"),
				),
		},
	);
});
