// The open idea: how its posts will look, where its facts are from, and what he does with it. Below it is always the one
// thing that is next: his decision, how far its picture and draft are, or what went wrong.

import { Button, ButtonLink, Chip, Field, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import { ChevronLeftIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { Decided, Idea, IdeaRow, Placed } from "../../content/own.ts";
import { unfit } from "../../content/posts.ts";
import { messages } from "../../messages.ts";
import type { Side } from "../../sides.ts";
import styles from "../inbox.module.css";
import { useEdits, useTyped } from "../typed.ts";
import { useWhen } from "../words.ts";
import type { HeldContent } from "./data.ts";
import { Fields, Previews, usePicture } from "./posts.tsx";

/** What an idea tells the page. */
export type IdeaDesk = {
	/** Says a line, about the idea with this id; `undo`: the press can be taken back. */
	say(of: string, text: string, undo?: () => void): void;
	/** He decided: the next one opens, unless he is at another one by now. */
	next(of: string): void;
	/** The next one opened by itself a moment ago: a second press was meant for the one before. */
	settling(): boolean;
};

/** Only a page on the web: an address comes from an agent, which had it from a stranger. */
const isWeb = (url: string): boolean => /^https?:\/\//i.test(url);

/** The topic, and on a phone the way back. */
export function Top({
	topic,
	pillar,
	onBack,
}: {
	readonly topic: string;
	readonly pillar: string;
	readonly onBack: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.top}>
			{onBack === undefined ? null : (
				<IconButton
					aria-label={t("back")}
					data-content-back=""
					density="default"
					hierarchy="tertiary"
					onClick={onBack}
				>
					<ChevronLeftIcon />
				</IconButton>
			)}
			<div className={styles.names}>
				<h2 className={styles.headline} tabIndex={-1}>
					{topic}
				</h2>
				{pillar === "" ? null : <Text className={styles.quiet}>{pillar}</Text>}
			</div>
		</div>
	);
}

/** When Typefully posts something, or that it couldn't. */
export function usePlanned(): (row: Pick<IdeaRow, "planned" | "failed">) => string {
	const { t } = useMessages(messages);
	const when = useWhen();
	return ({ planned, failed }) =>
		failed ? t("postFailed") : planned === 0 ? t("stepSaved") : t("postPlanned", when(planned));
}

/** A post that is only in Typefully: its words as they are there now. */
export function PostView({
	side,
	post,
	row,
	onBack,
}: {
	readonly side: Side;
	readonly post: Placed;
	readonly row: Pick<IdeaRow, "planned" | "failed">;
	readonly onBack: (() => void) | undefined;
}) {
	const { t, locale } = useMessages(messages);
	const planned = usePlanned();
	return (
		<div className={styles.read} data-content-post={post.id}>
			<Top onBack={onBack} pillar={post.pillar} topic={post.topic} />
			<div className={styles.scroll}>
				<div className={styles.stage}>
					{post.problem === "" ? (
						<Previews posts={post} side={side} />
					) : (
						<ErrorLine text={t("postTrouble", post.problem)} />
					)}
					{post.pictures === 0 ? null : (
						<Text className={styles.quiet} data-content-pictures="">
							{t("postPictures", post.pictures.toLocaleString(locale), post.pictures === 1)}
						</Text>
					)}
				</div>
			</div>
			<div className={styles.bar}>
				<div className={styles.controls}>
					<Text data-content-planned="">{planned(row)}</Text>
					<span className={styles.grow} />
					<ButtonLink data-content-link="" href={post.link} rel="noreferrer" target="_blank">
						{t("openTypefully")}
					</ButtonLink>
				</div>
			</div>
		</div>
	);
}

/** The idea with all he can do. */
export function IdeaView({
	held,
	side,
	idea,
	row,
	desk,
	onBack,
}: {
	readonly held: HeldContent;
	readonly side: Side;
	readonly idea: Idea;
	/** Its line: when Typefully posts it. */
	readonly row: Pick<IdeaRow, "planned" | "failed">;
	readonly desk: IdeaDesk;
	readonly onBack: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const [edits, setEdits] = useEdits(idea.id);
	const picture = usePicture(held, idea);
	const open = idea.state === "proposed" || idea.state === "expired";
	return (
		<div className={styles.read} data-content-idea={idea.id}>
			<Top onBack={onBack} pillar={idea.pillar} topic={idea.topic} />
			<div className={styles.scroll}>
				<div className={styles.stage}>
					<Text>{idea.why}</Text>
					{idea.check === "" ? null : (
						<div>
							<Chip.Root className={styles.reason} data-content-check="" semantic="warning" variant="soft">
								<Chip.Label>{t("yourCheck", idea.check)}</Chip.Label>
							</Chip.Root>
						</div>
					)}
					{open && edits !== null ? (
						<Fields edits={edits} onChange={setEdits} />
					) : (
						<Previews alt={idea.alt} picture={picture} posts={idea} side={side} />
					)}
					{idea.picture === "" ? <Text className={styles.quiet}>{t("picturePlan", idea.visual)}</Text> : null}
					{idea.comment === "" ? null : <Text className={styles.words}>{t("firstComment", idea.comment)}</Text>}
					<div>
						<Text className={styles.quiet}>{t("sources")}</Text>
						<ul className={styles.sources}>
							{idea.sources.map(({ title, url }) => (
								<li key={url}>
									{isWeb(url) ? (
										<a href={url} rel="noreferrer noopener" target="_blank">
											{title || url}
										</a>
									) : (
										title
									)}
								</li>
							))}
						</ul>
					</div>
				</div>
			</div>
			<div className={styles.bar}>
				{open ? (
					<Decide desk={desk} held={held} idea={idea} />
				) : (
					<After desk={desk} held={held} idea={idea} row={row} />
				)}
			</div>
		</div>
	);
}

type Acts = { readonly held: HeldContent; readonly idea: Idea; readonly desk: IdeaDesk };

/** Makes a call and says what became of it; `true`: it is done. */
function useAct({ held, idea, desk }: Acts) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	return {
		pending: action.pending,
		error: action.error,
		act: async (call: Parameters<typeof action.run<Decided>>[0], text: string, undo?: () => void) => {
			const result = await action.run(call);
			if (result.kind !== "done") return false;
			const { kind, why } = result.value;
			if (kind !== "done") {
				desk.say(idea.id, kind === "changed" ? t("saidIdeaChanged") : t("saidFailed", why));
				return false;
			}
			if (text !== "") desk.say(idea.id, text, undo);
			return true;
		},
	};
}

/** Approve, Edit or Reject. */
function Decide({ held, idea, desk }: Acts) {
	const { t } = useMessages(messages);
	const { act, pending, error } = useAct({ held, idea, desk });
	const [edits, setEdits] = useEdits(idea.id);
	const [typed, setWords, wordsBack] = useTyped(`reject ${idea.id}`);
	const words = typed?.text ?? null;
	const [rejecting, setRejecting] = useState(false);
	/** A post he emptied goes out of the thread; one that was there alone means: not for X. */
	const posts =
		edits === null
			? { x: idea.x, linkedin: idea.linkedin }
			: {
					x: edits.x.filter((text) => text.trim() !== ""),
					linkedin: edits.linkedin.trim() === "" ? "" : edits.linkedin,
				};
	const wrong = unfit(posts) !== undefined;
	const undo = () => {
		if (edits !== null) setEdits(edits);
		if (words !== null) wordsBack();
		void act((ctx) => held.plain.undo({ id: idea.id }, ctx), t("saidTakenBack"));
	};
	const approve = async () => {
		if (desk.settling()) return;
		const given = { id: idea.id, x: [...posts.x], linkedin: posts.linkedin };
		if (!(await act((ctx) => held.plain.approve(given, ctx), t("saidApproved"), undo))) return;
		setEdits(null);
		desk.next(idea.id);
	};
	const reject = async () => {
		const reason = (words ?? "").trim();
		if (!(await act((ctx) => held.plain.reject({ id: idea.id, reason }, ctx), t("saidRejected"), undo))) return;
		setWords(null);
		desk.next(idea.id);
	};
	if (rejecting)
		return (
			<div className={styles.ask} data-content-rejecting="">
				<Field.Root>
					<Field.Label>{t("reasonLabel")}</Field.Label>
					<TextArea
						autoFocus
						data-content-reason=""
						maxLength={2_000}
						onValueChange={(next: string) => setWords(next)}
						placeholder={t("reasonHint")}
						rows={2}
						value={words ?? ""}
					/>
				</Field.Root>
				<div className={styles.controls}>
					{(["reasonBasic", "reasonBoring", "reasonAudience", "reasonSlop"] as const).map((key) => (
						<Chip.Root
							className={styles.chip}
							key={key}
							render={
								<button
									data-content-quick={key}
									onClick={() => setWords([words?.trim(), t(key)].filter((part) => part).join(". "))}
									type="button"
								/>
							}
							variant="outline"
						>
							<Chip.Label>{t(key)}</Chip.Label>
						</Chip.Root>
					))}
					<span className={styles.grow} />
					<Button hierarchy="tertiary" onClick={() => setRejecting(false)}>
						{t("cancel")}
					</Button>
					<Button data-content-reject-now="" onClick={() => void reject()} pending={pending}>
						{t("rejectIdea")}
					</Button>
				</div>
				<ErrorLine text={error} />
			</div>
		);
	return (
		<>
			{idea.state === "expired" ? <Text className={styles.quiet}>{t("isExpired")}</Text> : null}
			<ErrorLine text={error} />
			<div className={styles.controls}>
				<Button data-content-approve="" disabled={wrong} onClick={() => void approve()} pending={pending}>
					{t(edits === null ? "approve" : "approveEdited")}
				</Button>
				{edits === null ? (
					<Button
						data-content-edit=""
						hierarchy="secondary"
						onClick={() => setEdits({ x: idea.x.length === 0 ? [""] : idea.x, linkedin: idea.linkedin })}
					>
						{t("edit")}
					</Button>
				) : (
					<Button data-content-cancel="" hierarchy="secondary" onClick={() => setEdits(null)}>
						{t("cancel")}
					</Button>
				)}
				<Button data-content-reject="" disabled={pending} hierarchy="secondary" onClick={() => setRejecting(true)}>
					{t("rejectIdea")}
				</Button>
			</div>
		</>
	);
}

/** What comes after his decision. */
function After({ held, idea, row, desk }: Acts & { readonly row: Pick<IdeaRow, "planned" | "failed"> }) {
	const { t } = useMessages(messages);
	const planned = usePlanned();
	const { act, pending, error } = useAct({ held, idea, desk });
	const [typed, setWish] = useTyped(`wish ${idea.id}`);
	const wish = typed?.text ?? null;
	const [asking, setAsking] = useState(false);
	const [, setEdits] = useEdits(idea.id);
	const [, setReason] = useTyped(`reject ${idea.id}`);
	const { id, step, state, link, problem, reason } = idea;
	const line = (text: string, ...more: ReactNode[]) => (
		<>
			<ErrorLine text={error} />
			<div className={styles.controls}>
				<Text data-content-step={step}>{text}</Text>
				{more}
			</div>
		</>
	);
	const takeBack = idea.undo ? (
		<Button
			data-content-undo=""
			hierarchy="tertiary"
			key="undo"
			onClick={() => {
				// What he had written is his again: the idea itself goes back to the agent's words.
				if (idea.edited) setEdits({ x: idea.x, linkedin: idea.linkedin });
				if (state === "rejected" && reason !== "") setReason(reason);
				void act((ctx) => held.plain.undo({ id }, ctx), t("saidTakenBack"));
			}}
			pending={pending}
		>
			{t("undo")}
		</Button>
	) : null;
	if (state === "rejected") return line(reason === "" ? t("isRejected") : t("isRejectedFor", reason), takeBack);
	const there =
		link === "" ? null : (
			<ButtonLink
				data-content-link=""
				hierarchy={step === "saved" ? "primary" : "secondary"}
				href={link}
				key="link"
				rel="noreferrer"
				target="_blank"
			>
				{t("openTypefully")}
			</ButtonLink>
		);
	const goOn = (picture: boolean) => void act((ctx) => held.plain.goOn({ id, picture }, ctx), "");
	if (step === "stuck")
		return (
			<>
				<ErrorLine text={problem || error} />
				<div className={styles.controls} data-content-step="stuck">
					<Button data-content-again="" onClick={() => goOn(true)} pending={pending}>
						{t("tryAgain")}
					</Button>
					<Button data-content-without="" disabled={pending} hierarchy="secondary" onClick={() => goOn(false)}>
						{t(link === "" ? "withoutPicture" : "keepPicture")}
					</Button>
					{there}
				</div>
			</>
		);
	if (step === "waits") return line(t("stepWaits"), takeBack, there);
	if (step === "drawing") return line(t("stepDrawing"), there);
	if (step === "saving") return line(t("stepSaving"), there);
	// With a time it is Typefully's: another picture would be refused there.
	if (row.failed || row.planned !== 0) return line(planned(row), <span className={styles.grow} key="space" />, there);
	const draw = async () => {
		if (!(await act((ctx) => held.plain.redraw({ id, wish: (wish ?? "").trim() }, ctx), t("saidWish")))) return;
		setWish(null);
		setAsking(false);
	};
	if (asking)
		return (
			<div className={styles.ask}>
				<Field.Root>
					<Field.Label>{t("wishLabel")}</Field.Label>
					<TextArea
						autoFocus
						data-content-wish=""
						maxLength={2_000}
						onValueChange={(next: string) => setWish(next)}
						rows={2}
						value={wish ?? ""}
					/>
				</Field.Root>
				<div className={styles.controls}>
					<span className={styles.grow} />
					<Button hierarchy="tertiary" onClick={() => setAsking(false)}>
						{t("cancel")}
					</Button>
					<Button
						data-content-draw=""
						disabled={(wish ?? "").trim() === ""}
						onClick={() => void draw()}
						pending={pending}
					>
						{t("drawIt")}
					</Button>
				</div>
				<ErrorLine text={error} />
			</div>
		);
	return line(
		t("stepSaved"),
		<span className={styles.grow} key="space" />,
		<Button data-content-redraw="" hierarchy="secondary" key="redraw" onClick={() => setAsking(true)}>
			{t("anotherPicture")}
		</Button>,
		there,
	);
}
