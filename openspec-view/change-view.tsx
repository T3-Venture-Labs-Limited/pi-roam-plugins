// One change (open or archived): its progress, its files to read, and for an open one the next step as one button, the
// other steps in a menu beside it. Its tasks show by group, a finished group folded; its other files (notes, reviews, pictures) are listed, each opened in
// the File pane beside a session, or shown here as text where there is none.

import { Markdown, type MarkdownTasks } from "@earendil-works/elanor-markdown/react";
import { Button, CopyButton, IconButton, Menu, Switch, Tabs } from "@earendil-works/elanor-react";
import {
	ArrowBackIcon,
	DescriptionIcon,
	ErrorLine,
	ImageIcon,
	KeepIcon,
	KeepOffIcon,
	MoreHorizIcon,
	type PlainAccess,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { createContext, type MouseEvent, memo, useContext, useMemo, useState } from "react";
import { type Action, attentionOf } from "./actions.ts";
import type { Archived, Artifact, Change, Checked, Planning } from "./contract.ts";
import { type Loaded, useLoad } from "./load.ts";
import { messages } from "./messages.ts";
import styles from "./openspec.module.css";
import {
	AttentionLine,
	artifactName,
	Count,
	IdTag,
	type PinToggle,
	ProgressBar,
	StateMark,
	WorktreeLine,
} from "./parts.tsx";
import { matches } from "./paths.ts";
import { blocksOf, groupsOf, type TaskGroup, withoutComments } from "./tasks.ts";
import { titleOf } from "./title.ts";

/** The project's methods, as the reader calls them. */
export type Methods = PlainAccess<typeof Planning>;

/** The part of a change that lists its other files. */
const OTHER = "files";

const ACTIONS: readonly Action[] = ["implement", "update", "explore", "archive"];

/** What a change's view needs around it. */
export type ChangeViewProps = {
	readonly change: Change | Archived;
	readonly methods: Methods;
	readonly part: string | undefined;
	readonly onPart: (part: string) => void;
	readonly onBack: () => void;
	/** Asks the agent for the next step; none for an archived change. */
	readonly onAction?: ((action: Action) => Promise<void>) | undefined;
	/** Opens a file beside the chat; none outside a session. */
	readonly onFile?: ((path: string) => void) | undefined;
	/** Pins it to the chat; none outside one, and for who may not. */
	readonly pin?: PinToggle | undefined;
};

/** The change (see the file's head). */
export function ChangeView(props: ChangeViewProps) {
	const { change, methods, part, onPart, onBack, onAction, onFile, pin } = props;
	const { t } = useMessages(messages);
	const { path, stamp } = change;
	const files = useLoad(methods, path, stamp, (ctx) => methods.files({ path }, ctx));
	// The files last listed, with the folder they are in: shown until those of another copy of the change are there.
	const [listing, setListing] = useState<Listing>();
	const newest = files.kind === "ready" ? files.value : undefined;
	if (newest !== undefined && (listing?.files !== newest || listing.folder !== path || listing.stamp !== stamp))
		setListing({ folder: path, files: newest, stamp });
	const listed = listing?.files ?? NONE;
	const others = useMemo(
		() => listed.filter((file) => !change.artifacts.some(({ output }) => matches(output, file))),
		[listed, change.artifacts],
	);
	const shown = change.artifacts.find(({ id }) => id === part);
	// Where nothing was picked: the proposal, or whatever is written first.
	const artifact =
		part === OTHER
			? undefined
			: (shown ?? change.artifacts.find(({ state }) => state === "done") ?? change.artifacts[0]);
	const { done, total } = change;
	const [folds] = useState(() => new Map<string, boolean>());
	return (
		<Folds.Provider value={folds}>
			<article className={styles.change} data-openspec-open={change.name}>
				<div>
					<Button
						data-openspec-back=""
						density="compact"
						hierarchy="tertiary"
						iconStart={<ArrowBackIcon />}
						onClick={onBack}
					>
						{t("back")}
					</Button>
				</div>
				<header className={styles.changeHead}>
					<span className={styles.cardTop}>
						<IdTag name={change.name} />
						{"worktree" in change ? (
							<WorktreeLine change={change} />
						) : (
							<span className={styles.quiet}>{t("archivedOn", change.date)}</span>
						)}
					</span>
					<h2 className={styles.changeTitle}>{titleOf(change.name).text}</h2>
					<span className={styles.slug}>
						<span>{change.name}</span>
						<CopyButton aria-label={t("copyName")} value={change.name} />
					</span>
					<div className={styles.changeProgress}>
						<ProgressBar done={done} total={total} />
						<span className={styles.changeNumbers}>
							<span>{total === 0 ? t("noTasks") : t("tasksDone", done, total)}</span>
							{total === 0 ? null : <span>{`${Math.floor((done / total) * 100)}%`}</span>}
						</span>
					</div>
					{"worktree" in change ? <AttentionLine change={change} /> : null}
				</header>
				{onAction === undefined ? null : (
					<Actions change={change} methods={methods} onAction={onAction} pin={pin} />
				)}
				<Tabs.Root onValueChange={(next) => onPart(String(next))} value={artifact?.id ?? OTHER}>
					<Tabs.List className={styles.tabs}>
						{change.artifacts.map(({ id, state }) => (
							<Tabs.Tab className={styles.tab} data-openspec-part={id} data-state={state} key={id} value={id}>
								{state === "done" ? null : <StateMark state={state} />}
								{artifactName(id)}
							</Tabs.Tab>
						))}
						{others.length === 0 && part !== OTHER ? null : (
							<Tabs.Tab className={styles.tab} data-openspec-part={OTHER} value={OTHER}>
								{t("otherFiles")}
								<span className={styles.tabCount}>{others.length}</span>
							</Tabs.Tab>
						)}
						<Tabs.Indicator />
					</Tabs.List>
				</Tabs.Root>
				{files.kind === "failed" ? <ErrorLine text={files.error} /> : null}
				{listing === undefined ? null : (
					<Part
						artifact={artifact}
						files={artifact === undefined ? others : listed.filter((file) => matches(artifact.output, file))}
						folder={listing.folder}
						methods={methods}
						onFile={onFile}
						stamp={listing.stamp}
					/>
				)}
			</article>
		</Folds.Provider>
	);
}

const NONE: readonly string[] = [];

/** A change's files, the folder they are in and the change's stamp then. */
type Listing = { readonly folder: string; readonly files: readonly string[]; readonly stamp: string };

/** Which groups of tasks a person opened or closed, by title: kept while the change is open, whatever tab shows. */
const Folds = createContext<Map<string, boolean>>(new Map());

/** The step that comes next for `change`: its missing files, else its archive once all is ticked, else its tasks. */
function nextStep(change: Change | Archived): Action {
	const attention = attentionOf(change);
	return attention === undefined ? "implement" : attention.kind === "finished" ? "archive" : "update";
}

/** The next step as the one main button, the pin, the other steps in a menu; and what OpenSpec's own check says. */
function Actions({
	change,
	methods,
	onAction,
	pin,
}: {
	readonly change: Change | Archived;
	readonly methods: Methods;
	readonly onAction: (action: Action) => Promise<void>;
	readonly pin: PinToggle | undefined;
}) {
	const { t } = useMessages(messages);
	const asking = useAction();
	const checking = useAction();
	const [checked, setChecked] = useState<Checked>();
	const [left, setLeft] = useState(false);
	const next = nextStep(change);
	const ask = (action: Action) =>
		void asking.run(async () => {
			await onAction(action);
			setLeft(true);
		});
	const check = () =>
		void checking.run(async (ctx) => {
			setChecked(undefined);
			setChecked(await methods.check({ path: change.path }, ctx));
		});
	return (
		<div className={styles.actionsBox}>
			<div className={styles.actions}>
				<Button data-openspec-action={next} hierarchy="primary" onClick={() => ask(next)} pending={asking.pending}>
					{t(next === "update" ? "finishPlan" : next)}
				</Button>
				{pin === undefined ? null : (
					<Button
						aria-pressed={pin.pinned}
						data-openspec-pin={change.name}
						hierarchy="secondary"
						iconStart={pin.pinned ? <KeepOffIcon /> : <KeepIcon />}
						onClick={pin.toggle}
					>
						{t(pin.pinned ? "unpin" : "pin")}
					</Button>
				)}
				<Menu.Root>
					<Menu.Trigger
						render={
							<IconButton
								aria-label={t("more")}
								data-openspec-more=""
								density="default"
								disabled={checking.pending}
								hierarchy="tertiary"
							/>
						}
					>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								{ACTIONS.filter((action) => action !== next).map((action) => (
									<Menu.Item data-openspec-action={action} key={action} onClick={() => ask(action)}>
										{t(action)}
									</Menu.Item>
								))}
								<Menu.Separator />
								<Menu.Item data-openspec-action="check" onClick={check}>
									{t("check")}
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</div>
			<div aria-live="polite" className={styles.said}>
				{checking.pending ? <p className={styles.quiet}>{t("checking")}</p> : null}
				{left ? <p className={styles.quiet}>{t("inBox")}</p> : null}
				{checked === undefined ? null : checked.valid && checked.issues.length === 0 ? (
					<p className={styles.good} data-openspec-checked="ok">
						<StateMark state="done" />
						{t("checkOk")}
					</p>
				) : (
					<div className={styles.warning} data-openspec-checked="problems">
						<p>{t("checkBad", checked.issues.length)}</p>
						<ul>
							{checked.issues.map(({ level, message }) => (
								<li key={`${level}\n${message}`}>{message}</li>
							))}
						</ul>
					</div>
				)}
			</div>
			<ErrorLine text={asking.error ?? checking.error} />
		</div>
	);
}

/** What a tab shows: one of the change's artifacts, by its files, or (no artifact) its other files. */
type PartProps = {
	readonly artifact: Artifact | undefined;
	readonly files: readonly string[];
	readonly folder: string;
	readonly methods: Methods;
	readonly stamp: string;
	readonly onFile: ((path: string) => void) | undefined;
};

/**
 * The tab picked. Until its text is there the tab before it stays: emptied for a moment, the view would lose its height
 * and with it the reader's place.
 */
function Part(props: PartProps) {
	const { artifact, files, folder, methods, stamp } = props;
	const [first] = files;
	const path =
		artifact === undefined || artifact.state === "empty" || files.length !== 1 ? undefined : `${folder}/${first}`;
	const file = useLoad(methods, path, stamp, (ctx) => methods.text({ path: path! }, ctx));
	const now = { props, file: path === undefined ? undefined : file };
	const [before, setBefore] = useState(now);
	const waiting = now.file?.kind === "loading";
	if (!waiting && (before.props !== props || before.file !== now.file)) setBefore(now);
	const shown = waiting ? before : now;
	return <PartContent key={shown.props.artifact?.id ?? OTHER} {...shown.props} file={shown.file} />;
}

/** What `artifact` says: its one file's text (`file`), or each of its files by name; or why there is nothing to read. */
function PartContent({
	artifact,
	files,
	folder,
	methods,
	stamp,
	onFile,
	file,
}: PartProps & { readonly file: Loaded<FileAnswer> | undefined }) {
	const { t } = useMessages(messages);
	if (artifact === undefined)
		return <OtherFiles files={files} folder={folder} methods={methods} onFile={onFile} stamp={stamp} />;
	if (artifact.state === "empty") return <p className={styles.quiet}>{t("isEmpty")}</p>;
	const [first] = files;
	if (first === undefined)
		return (
			<p className={styles.quiet} data-openspec-missing={artifact.id}>
				{t(artifact.state === "blocked" ? "isBlocked" : artifact.state === "skipped" ? "isSkipped" : "notWritten")}
			</p>
		);
	if (file !== undefined)
		return <LoadedText file={file} name={first} tasks={artifact.id === "tasks" || artifact.output === "tasks.md"} />;
	return (
		<div className={styles.files}>
			{files.map((each) => (
				<Folded key={each} title={specName(each)}>
					<FileText methods={methods} path={`${folder}/${each}`} stamp={stamp} />
				</Folded>
			))}
		</div>
	);
}

/** A spec's file by its capability: `specs/user-auth/spec.md` is `user-auth`. */
function specName(file: string): string {
	return /^specs\/(.+)\/spec\.md$/.exec(file)?.[1] ?? file;
}

/** A title that shows what it holds once pressed; what it holds is asked for only then. */
export function Folded({ title, children }: { readonly title: string; readonly children: React.ReactNode }) {
	const [open, toggle] = useFold(false);
	return (
		<details className={styles.folded} open={open}>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: a summary is a button. */}
			<summary data-openspec-folded={title} onClick={toggle}>
				{title}
			</summary>
			{open ? children : null}
		</details>
	);
}

/**
 * Whether a `details` is open, and its summary's press (`told` of each): the page opens it together with what it holds.
 * Left to the browser it opens empty first and is filled a frame later, which everything below it shows as two moves.
 */
function useFold(first: boolean, told?: (open: boolean) => void): readonly [boolean, (event: MouseEvent) => void] {
	const [open, setOpen] = useState(first);
	const toggle = (event: MouseEvent) => {
		event.preventDefault();
		setOpen(!open);
		told?.(!open);
	};
	return [open, toggle];
}

/** File `path` as formatted text. */
export function FileText({
	path,
	methods,
	stamp,
}: {
	readonly path: string;
	readonly methods: Methods;
	readonly stamp: string;
}) {
	return <LoadedText file={useLoad(methods, path, stamp, (ctx) => methods.text({ path }, ctx))} name={path} />;
}

/** What was answered of file `name`, as formatted text; `tasks`: by its groups. */
function LoadedText({
	file,
	name,
	tasks = false,
}: {
	readonly file: Loaded<FileAnswer>;
	readonly name: string;
	readonly tasks?: boolean;
}) {
	const { t } = useMessages(messages);
	const text = textOf(file);
	if (file.kind === "failed") return <ErrorLine text={file.error} />;
	if (file.kind === "loading") return <p className={styles.quiet}>{t("loading")}</p>;
	if (text === undefined) return <p className={styles.quiet}>{t("notText")}</p>;
	if (tasks) return <Tasks text={text} />;
	return <Formatted code={!/\.(md|markdown)$/i.test(name)} text={text} />;
}

/** A file's text, or none to show here. */
type FileAnswer = { kind: "text"; text: string } | { kind: "other" };

/** The text a load answered, if it is one. */
function textOf(file: Loaded<FileAnswer>): string | undefined {
	return file.kind === "ready" && file.value.kind === "text" ? file.value.text : undefined;
}

/** The boxes of tasks show what the file says: a press on one here would tick nothing. */
const AS_WRITTEN: MarkdownTasks = { ticked: new Map(), onChange: () => {} };

/** `text` as Markdown (without its comments, notes to the writer, and a first heading that only repeats the tab's name), or as it is. */
const Formatted = memo(function Formatted({ text, code = false }: { readonly text: string; readonly code?: boolean }) {
	const shown = useMemo(() => withoutComments(text).replace(/^\s*# (?:Proposal|Design|Tasks)[ \t]*\n/, ""), [text]);
	if (code) return <pre className={styles.code}>{text}</pre>;
	return (
		<div className={styles.markdown}>
			<Markdown tasks={AS_WRITTEN} text={shown} />
		</div>
	);
});

/** Tasks by group: a finished one folded, its count beside each. */
const Tasks = memo(function Tasks({ text }: { readonly text: string }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const groups = useMemo(() => groupsOf(text, open), [text, open]);
	const shown = open ? groups.filter((group) => group.total > group.done) : groups;
	return (
		<div className={styles.files}>
			{/* biome-ignore lint/a11y/noLabelWithoutControl: the switch is the label's control. */}
			<label className={styles.switch}>
				<Switch.Root checked={open} data-openspec-hide-done="" onCheckedChange={setOpen}>
					<Switch.Thumb />
				</Switch.Root>
				{t("hideDone")}
			</label>
			{shown.length === 0 ? <p className={styles.quiet}>{t("allDone")}</p> : null}
			{shown.map((group) =>
				group.title === "" ? (
					<TaskList key="" loose text={group.text.replace(/^# .*$/m, "")} />
				) : (
					<Group group={group} key={group.title} />
				),
			)}
		</div>
	);
});

/** One group of tasks, open while something in it is; drawn again only when its own text or count changed. */
const Group = memo(
	function Group({ group }: { readonly group: TaskGroup }) {
		const { title, done, total, text } = group;
		const finished = total > 0 && done === total;
		const folds = useContext(Folds);
		const [open, toggle] = useFold(folds.get(title) ?? !finished, (now) => folds.set(title, now));
		return (
			<details className={styles.group} data-openspec-group={title} open={open}>
				{/* biome-ignore lint/a11y/noStaticElementInteractions: a summary is a button. */}
				<summary className={styles.groupHead} onClick={toggle}>
					<StateMark state={finished ? "done" : "ready"} />
					<h3 className={styles.groupTitle}>{inlineCode(title)}</h3>
					{total === 0 ? null : <Count done={done} total={total} />}
				</summary>
				{open ? <TaskList text={text} /> : null}
			</details>
		);
	},
	({ group: a }, { group: b }) => a.title === b.title && a.done === b.done && a.total === b.total && a.text === b.text,
);

/** The tasks of a group, each drawn on its own (`blocksOf`); `loose`: under no heading, in no box. */
function TaskList({ text, loose = false }: { readonly text: string; readonly loose?: boolean }) {
	const blocks = useMemo(() => blocksOf(text), [text]);
	return (
		<div className={styles.tasks} data-loose={loose || undefined}>
			{blocks.map((block) => (
				<Formatted key={block.key} text={block.text} />
			))}
		</div>
	);
}

/** `title` with what stands between backticks as code. */
function inlineCode(title: string) {
	// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text, in their order.
	return title.split("`").map((part, at) => (at % 2 === 0 ? part : <code key={at}>{part}</code>));
}

/** A change's other files, by the folder they are in. */
function OtherFiles({
	files,
	folder,
	methods,
	stamp,
	onFile,
}: {
	readonly files: readonly string[];
	readonly folder: string;
	readonly methods: Methods;
	readonly stamp: string;
	readonly onFile: ((path: string) => void) | undefined;
}) {
	const folders = new Map<string, string[]>();
	for (const file of files) {
		const at = file.lastIndexOf("/");
		const inside = at < 0 ? "" : file.slice(0, at);
		folders.set(inside, [...(folders.get(inside) ?? []), file]);
	}
	return (
		<div className={styles.files} data-openspec-others={files.length}>
			{[...folders].map(([inside, held]) => (
				<section className={styles.fileGroup} key={inside}>
					{inside === "" ? null : <h3 className={styles.fileFolder}>{inside}</h3>}
					{held.map((file) => {
						const path = `${folder}/${file}`;
						const name = file.slice(inside === "" ? 0 : inside.length + 1);
						return onFile === undefined ? (
							<Folded key={file} title={name}>
								<FileText methods={methods} path={path} stamp={stamp} />
							</Folded>
						) : (
							<button className={styles.file} key={file} onClick={() => onFile(path)} title={file} type="button">
								{/\.(png|jpe?g|gif|webp|svg)$/i.test(file) ? <ImageIcon /> : <DescriptionIcon />}
								<span>{name}</span>
							</button>
						);
					})}
				</section>
			))}
		</div>
	);
}
