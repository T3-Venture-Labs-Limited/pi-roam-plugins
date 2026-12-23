// The Map: what he clicks moves to the middle, its memories inside it and what it is connected to around it. Beside it are
// the lines that mention it, from every note.

import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type MouseEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { messages } from "../messages.ts";
import type { QuestionView } from "../own.ts";
import { Found, Key, LineRow, strong } from "./lines.tsx";
import { type Layout, layoutOf, type Spot } from "./map-layout.ts";
import styles from "./memory.module.css";
import { type Marks, markOf, toneOf, useShared } from "./shared.tsx";
import type { Place } from "./world.ts";

const MOST = 10;

export function MemoryMap() {
	const { t, locale } = useMessages(messages);
	const { held, world, marks, route } = useShared();
	const middle = world.places.get(route.value.at);
	const open = (place: Place) =>
		route.go({ tab: "map", at: place === middle || (middle === undefined && place === world.self) ? "" : place.id });
	const [small, setSmall] = useState(false);
	const waits = held.data.questions.filter(({ note }) => note === middle?.note?.title);
	const most = useMemo(
		() =>
			[...world.places.values()]
				.filter(({ kind }) => kind === "thing")
				.sort((one, other) => other.memories.length - one.memories.length)
				.slice(0, MOST),
		[world],
	);
	const count = middle?.memories.length ?? 0;
	return (
		<div className={styles.map} data-memory-map={middle?.id ?? ""}>
			<Canvas middle={middle} onOpen={open} onSmall={setSmall} />
			<aside className={styles.panel} data-memory-panel="" key={middle?.id ?? ""}>
				{marks.kind !== "none" ? (
					<Found />
				) : middle === undefined ? (
					<>
						<h2 className={styles.heading}>{t("world")}</h2>
						<p className={`${styles.sub} ${styles.quiet}`}>{t("worldLine")}</p>
						<Names head={t("most")} onOpen={open} places={most} />
						<Names head={t("free")} onOpen={open} places={world.free} />
					</>
				) : (
					<>
						<button
							className={styles.act}
							data-memory-whole=""
							onClick={() => route.go({ tab: "map", at: "" })}
							type="button"
						>
							{t("whole")}
						</button>
						<h2 className={styles.heading}>{middle.name}</h2>
						{middle.sort === "" ? null : (
							<p className={`${styles.sub} ${styles.quiet}`}>{capital(middle.sort)}</p>
						)}
						{middle.kind !== "project" || middle.about === "" ? null : (
							<p className={styles.sub}>{capital(middle.about)}</p>
						)}
						{waits[0] === undefined ? null : (
							<div className={styles.settle}>
								<Button hierarchy="secondary" onClick={() => route.go({ tab: "settle", at: waits[0]!.id })}>
									{t("settleCount", waits.length.toLocaleString(locale))}
								</Button>
							</div>
						)}
						{small ? <Names head={t("connected")} onOpen={open} places={middle.near} /> : null}
						<h3 className={styles.group}>{t("memories", count.toLocaleString(locale), count === 1)}</h3>
						<ul className={styles.list}>
							{middle.memories.map((memory) => (
								<LineRow
									here={middle}
									key={memory.key}
									memory={memory}
									named={memory.note !== middle.note && memory !== middle.memories[0]}
								/>
							))}
						</ul>
					</>
				)}
			</aside>
		</div>
	);
}

const capital = (text: string): string => `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;

function Names({
	head,
	places,
	onOpen,
}: {
	readonly head: string;
	readonly places: readonly Place[];
	readonly onOpen: (place: Place) => void;
}) {
	if (places.length === 0) return null;
	return (
		<>
			<h3 className={styles.group}>{head}</h3>
			<div className={styles.names}>
				{places.map((place) => (
					<button
						className={styles.act}
						data-memory-open-place={place.id}
						key={place.id}
						onClick={() => onOpen(place)}
						type="button"
					>
						{place.name}
					</button>
				))}
			</div>
		</>
	);
}

/** The size the map has: beside its panel all the room there is, above it a square. */
function useSize(whole: boolean) {
	const box = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState<{ readonly width: number; readonly height: number }>();
	useLayoutEffect(() => {
		const canvas = box.current;
		const map = canvas?.parentElement;
		if (!canvas || !map) return;
		const measure = () => {
			const width = canvas.clientWidth;
			const beside = width < map.clientWidth - 100;
			const height = beside ? map.clientHeight : Math.min(720, Math.max(400, width * (whole ? 0.94 : 1.02)));
			if (width > 0 && height > 0)
				setSize((now) => (now?.width === width && now.height === height ? now : { width, height }));
		};
		measure();
		const seen = new ResizeObserver(measure);
		seen.observe(map);
		return () => seen.disconnect();
	}, [whole]);
	return { box, size };
}

function Canvas({
	middle,
	onOpen,
	onSmall,
}: {
	readonly middle: Place | undefined;
	readonly onOpen: (place: Place) => void;
	readonly onSmall: (small: boolean) => void;
}) {
	const { t, locale } = useMessages(messages);
	const { held, world, marks, tip, focus, focusOn } = useShared();
	const { box, size } = useSize(middle === undefined);
	const layout = useMemo(
		() => (size === undefined ? undefined : layoutOf(world, middle, size.width, size.height)),
		[world, middle, size],
	);
	const small = layout?.small ?? false;
	useEffect(() => onSmall(small), [small, onSmall]);
	const drawing = useRef<SVGSVGElement>(null);
	useMoving(drawing, layout);

	/** What the pointer or the keyboard is on. */
	const [over, setOver] = useState<string>();
	const on = layout?.spots.find(({ place }) => place.id === over && place !== layout.middle?.place);
	const near = on === undefined ? undefined : new Set([on.place.id, ...on.place.near.map(({ id }) => id)]);
	if (near !== undefined && middle !== undefined) near.add(middle.id);
	const names = on?.place.near.filter((place) => place !== on.place) ?? [];
	const count = on?.place.memories.length ?? 0;

	const overOne = ({ target }: { readonly target: EventTarget }) => {
		if (!(target instanceof Element)) return;
		setOver(target.closest("[data-memory-spot]")?.getAttribute("data-memory-spot") ?? undefined);
		const block = target.getAttribute("data-block");
		tip(block === null ? undefined : world.memories[Number(block)], target);
	};
	const pressed = (event: MouseEvent, place: Place) => {
		const block = (event.target as Element).getAttribute("data-block");
		if (block === null) onOpen(place);
		else focusOn(world.memories[Number(block)]!.key);
	};
	return (
		<div className={styles.canvas} ref={box}>
			{layout === undefined ? null : (
				// biome-ignore lint/a11y: what the pointer is on lights up; each spot is a button of its own.
				<svg
					aria-label={t("mapLabel")}
					height={layout.height}
					onBlur={() => setOver(undefined)}
					onFocus={(event) => (event.target.matches(":focus-visible") ? overOne(event) : undefined)}
					onMouseLeave={() => {
						setOver(undefined);
						tip(undefined);
					}}
					onMouseOver={overOne}
					ref={drawing}
					role="group"
					viewBox={`0 0 ${layout.width} ${layout.height}`}
				>
					<g className={near === undefined ? undefined : styles.far} data-lines="">
						{layout.middle === undefined
							? null
							: layout.spots.map((spot) =>
									spot === layout.middle || (middle === undefined && spot.blocks === undefined) ? null : (
										<LineTo from={layout.middle!} key={spot.place.id} to={spot} />
									),
								)}
					</g>
					{on === undefined ? null : (
						<g>
							{layout.spots.map((spot) =>
								spot !== on && near!.has(spot.place.id) ? (
									<LineTo from={on} hot key={spot.place.id} to={spot} />
								) : null,
							)}
						</g>
					)}
					{layout.spots.map((spot) => (
						<SpotOf
							at={focus?.key}
							faded={
								(near !== undefined && !near.has(spot.place.id)) ||
								(marks.kind !== "none" &&
									spot.blocks === undefined &&
									!spot.place.memories.some(({ key }) => marks.hits.has(key)))
							}
							key={spot.place.id}
							marks={marks}
							middle={middle !== undefined && spot === layout.middle}
							onPress={pressed}
							questions={held.data.questions}
							spot={spot}
						/>
					))}
				</svg>
			)}
			<p className={`${styles.caption} ${styles.quiet}`} data-memory-caption="">
				{on === undefined ? null : (
					<>
						<strong>{on.place.name}</strong>
						{t("memories", count.toLocaleString(locale), count === 1)}
						{names.length === 0
							? null
							: `, ${t(
									"withThese",
									names
										.slice(0, 6)
										.map(({ name }) => name)
										.join(", "),
									names.length - 6,
								)}`}
					</>
				)}
			</p>
			<Key old />
		</div>
	);
}

function LineTo({ from, to, hot = false }: { readonly from: Spot; readonly to: Spot; readonly hot?: boolean }) {
	return <line className={hot ? styles.lineHot : styles.lineTo} x1={from.x} x2={to.x} y1={from.y} y2={to.y} />;
}

/** One place on the map, a button. */
function SpotOf({
	spot,
	middle,
	faded,
	marks,
	questions,
	at,
	onPress,
}: {
	readonly spot: Spot;
	readonly middle: boolean;
	readonly faded: boolean;
	readonly marks: Marks;
	readonly questions: readonly QuestionView[];
	/** The line that was brought into view. */
	readonly at: string | undefined;
	readonly onPress: (event: MouseEvent, place: Place) => void;
}) {
	const { t, locale } = useMessages(messages);
	const { place, x, y, r, blocks, label } = spot;
	const count = place.memories.length;
	const waits =
		middle || place.note === undefined ? 0 : questions.filter(({ note }) => note === place.note?.title).length;
	const press = useRef<SVGGElement>(null);
	return (
		// biome-ignore lint/a11y/useSemanticElements: a button can't stand in a drawing.
		<g
			aria-label={`${place.name}, ${t("memories", count.toLocaleString(locale), count === 1)}`}
			className={`${styles.spot}${faded ? ` ${styles.far}` : ""}`}
			data-memory-spot={place.id}
			data-middle={middle ? "" : undefined}
			onClick={(event) => onPress(event, place)}
			onKeyDown={(event) => {
				if (event.key !== "Enter" && event.key !== " ") return;
				event.preventDefault();
				press.current?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
			}}
			ref={press}
			role="button"
			tabIndex={0}
		>
			{blocks === undefined ? (
				<>
					<circle cx={x} cy={y} fill="transparent" r={r + 5} />
					<circle className={styles.dot} cx={x} cy={y} r={r} />
				</>
			) : (
				<>
					<circle className={styles.circle} cx={x} cy={y} r={r} />
					{blocks.map(({ memory, ...block }) => (
						<rect
							className={`${styles.block} ${toneOf(memory, questions)}`}
							data-at={middle && at === memory.key ? "" : undefined}
							data-block={middle ? memory.at : undefined}
							data-mark={markOf(memory, marks)}
							height={block.h}
							key={memory.key}
							rx={block.w / 4.4}
							style={marks.kind === "none" ? strong(memory.line.date) : undefined}
							width={block.w}
							x={block.x}
							y={block.y}
						/>
					))}
				</>
			)}
			{label === undefined ? null : (
				<text
					style={{ fontSize: label.size, fontWeight: blocks === undefined ? 400 : 600 }}
					x={label.x}
					y={label.y}
				>
					{label.text}
				</text>
			)}
			{waits === 0 ? null : (
				<>
					<circle className={styles.badge} cx={x + r * 0.71} cy={y - r * 0.71} r={9} />
					<text className={styles.badgeText} style={{ fontSize: 12 }} x={x + r * 0.71} y={y - r * 0.71 + 4.5}>
						{waits.toLocaleString(locale)}
					</text>
				</>
			)}
		</g>
	);
}

/** Lets each spot glide from where it was to where it is, when something else is in the middle. */
function useMoving(drawing: React.RefObject<SVGSVGElement | null>, layout: Layout | undefined): void {
	const before = useRef<Layout>(undefined);
	useLayoutEffect(() => {
		const was = before.current;
		before.current = layout;
		const svg = drawing.current;
		if (svg === null || layout === undefined || was === undefined || was.middle?.place.id === layout.middle?.place.id)
			return;
		if (typeof svg.animate !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const old = new Map(was.spots.map((spot) => [spot.place.id, spot]));
		const from = old.get(layout.middle?.place.id ?? "") ?? { x: layout.width / 2, y: layout.height / 2 };
		svg.querySelector("[data-lines]")?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }], 560);
		for (const element of svg.querySelectorAll<SVGGElement>("[data-memory-spot]")) {
			const now = layout.spots.find(({ place }) => place.id === element.getAttribute("data-memory-spot"));
			if (now === undefined) continue;
			const last = old.get(now.place.id);
			element.style.transformOrigin = `${now.x}px ${now.y}px`;
			const start =
				last === undefined
					? { opacity: 0, transform: `translate(${(from.x - now.x) * 0.35}px, ${(from.y - now.y) * 0.35}px)` }
					: { transform: `translate(${last.x - now.x}px, ${last.y - now.y}px) scale(${last.r / now.r})` };
			element.animate([start, last === undefined ? { opacity: 1, transform: "none" } : { transform: "none" }], {
				duration: 460,
				easing: "cubic-bezier(.2, .75, .2, 1)",
				fill: "backwards",
				delay: last === undefined ? 90 : 0,
			});
		}
	}, [drawing, layout]);
}
