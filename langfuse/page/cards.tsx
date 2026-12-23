// Answers for him to judge, one at a time and as they were in the chat: was it right first time? His marks say how far Jev
// can be trusted. Y, N and S press the buttons.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import type { Card } from "../own.ts";
import { useNumbers } from "./data.ts";
import type { HeldHealth } from "./health.tsx";
import styles from "./page.module.css";

export function Cards({ held }: { readonly held: HeldHealth }) {
	const { t } = useMessages(messages);
	const { count } = useNumbers();
	const { overlap } = useAction(held);
	const [cards, setCards] = useState<readonly Card[]>();
	const [at, setAt] = useState(0);
	const [error, setError] = useState<string>();
	const top = useRef<HTMLDivElement>(null);
	useEffect(() => {
		let gone = false;
		void overlap((ctx) => held.plain.cards({}, ctx)).then((read) => {
			if (gone) return;
			if (read.kind === "done") setCards(read.value);
			if (read.kind === "failed") setError(read.error);
		});
		return () => {
			gone = true;
		};
	}, [held, overlap]);
	const card = cards?.[at];
	const next = () => {
		setAt(at + 1);
		// The next one is read from its top, also with the keyboard.
		top.current?.scrollTo?.({ top: 0 });
		top.current?.focus();
	};
	const mark = (wrong: boolean) => {
		if (card === undefined) return;
		next();
		void overlap((ctx) => held.plain.mark({ trace: card.trace, wrong }, ctx)).then((done) => {
			if (done.kind === "failed") setError(done.error);
		});
	};
	const press = useRef<(key: string) => boolean>(() => false);
	press.current = (key) => {
		if (card === undefined) return false;
		if (key === "y") mark(false);
		else if (key === "n") mark(true);
		else if (key === "s") next();
		else return false;
		return true;
	};
	useEffect(() => {
		const listen = (event: KeyboardEvent) => {
			if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.defaultPrevented) return;
			// Only while nothing else on the page wants the letter.
			const { target } = event;
			if (
				target instanceof Element &&
				target.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu]")
			)
				return;
			if (press.current(event.key.toLowerCase())) event.preventDefault();
		};
		window.addEventListener("keydown", listen);
		return () => window.removeEventListener("keydown", listen);
	}, []);
	if (error !== undefined) return <ErrorLine text={error} />;
	if (cards === undefined) return null;
	if (card === undefined)
		return (
			<div className={styles.nothing} data-health-marked="">
				<h2 className={styles.noNumber}>{t("cardsDone")}</h2>
				<p className={styles.quiet}>{t("cardsDoneLine")}</p>
			</div>
		);
	return (
		<section aria-label={t("cards")} className={styles.marking} data-health-card={card.trace}>
			<div className={styles.talk} ref={top} tabIndex={-1}>
				<div className={styles.said} data-health-text="cardRequest">
					<h3 className={styles.quiet}>{t("cardRequest")}</h3>
					<p>{card.request}</p>
				</div>
				<div className={styles.answer} data-health-text="cardAnswer">
					<h3 className={styles.quiet}>{t("cardAnswer")}</h3>
					<Markdown breaks components={imageLinks} text={card.answer} />
				</div>
				<div className={styles.said} data-health-text="cardNext" data-next="">
					<h3 className={styles.quiet}>{t("cardNext")}</h3>
					<p>{card.next}</p>
				</div>
			</div>
			<div className={styles.verdict}>
				<div>
					<h2 className={styles.ask}>
						{t("cards")} <span className={styles.count}>{t("cardAt", count(at + 1), count(cards.length))}</span>
					</h2>
					<p className={styles.quiet}>{t("cardsLine")}</p>
				</div>
				<div className={styles.verdictButtons}>
					<Button data-health-yes="" onClick={() => mark(false)}>
						{t("yes")} <kbd>Y</kbd>
					</Button>
					<Button data-health-no="" hierarchy="secondary" onClick={() => mark(true)}>
						{t("no")} <kbd>N</kbd>
					</Button>
					<Button data-health-skip="" hierarchy="tertiary" onClick={next}>
						{t("skipCard")} <kbd>S</kbd>
					</Button>
				</div>
			</div>
		</section>
	);
}
