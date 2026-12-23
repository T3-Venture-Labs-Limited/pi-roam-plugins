// The OpenSpec app: every project's open changes, those needing a person first, and one project on its own page. A
// button there opens a new session in the project's folder with the request in its message box, not sent, and the change
// pinned to it. The page takes the whole window, so it has a way back to the chats.

import { Button, ButtonLink, Container, IconButton, SegmentedControl, Text } from "@earendil-works/elanor-react";
import { type Context, idOf, PI_WORKSPACE, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	type AppProps,
	ArrowBackIcon,
	ErrorLine,
	FolderIcon,
	homePath,
	NotAvailable,
	RefreshIcon,
	SettingsIcon,
	SheetFrame,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useSheet,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { attentionOf, requestFor, requestForNew } from "./actions.ts";
import { AllProjects, type Change, FoldersKind, type ListedProject, Planning } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./openspec.module.css";
import { ChangeCard } from "./parts.tsx";
import { type Left, leave } from "./pending.ts";
import { ProblemText, ProjectView } from "./project-view.tsx";
import type { AppSpot } from "./spot.ts";
import { shortPath, titleOf } from "./title.ts";

const INFO = ["info"] as const;
const FOUND = ["found"] as const;
const READ = ["read"] as const;
const FOLDERS = ["folders"] as const;

/** Where the projects are: the Pi and This device. */
type At = { readonly workspace: WorkspaceId; readonly machine: MachineId };

/** The app (see the file's head). */
export function OpenSpecAppView({ route }: AppProps<AppSpot | undefined>) {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const devices = useThings(PI_WORKSPACE, { kind: ThisDevice });
	if (pi.kind === "failed") return <ErrorLine text={pi.error} />;
	if (devices.kind === "failed") return <ErrorLine text={devices.error} />;
	if (pi.kind === "loading" || devices.kind === "loading") return null;
	const [row] = devices.kind === "ready" ? devices.rows : [];
	const machine = row === undefined ? undefined : idOf(ThisDevice, row);
	if (pi.kind !== "ready" || machine === undefined) return <NotAvailable />;
	const at: At = { workspace: pi.held.data.info.workspace, machine };
	return (
		<Container data-openspec-app="">
			<div className={styles.app}>
				{route.value === undefined ? (
					<Overview at={at} go={route.go} />
				) : (
					<OneProject at={at} go={route.go} key={route.value.folder} value={route.value} />
				)}
			</div>
		</Container>
	);
}

/** Every project, those with something needing a person first. */
function Overview({ at, go }: { readonly at: At; readonly go: (spot: AppSpot) => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(AllProjects, at, FOUND);
	const refreshing = useAction();
	const sheet = useSheet();
	const [only, setOnly] = useState<"all" | "attention">("all");
	const [filter, setFilter] = useState("");
	if (hold.kind === "loading") return <Text className={styles.quiet}>{t("looking")}</Text>;
	if (hold.kind === "unavailable") return hold.why === undefined ? <NotAvailable /> : <ErrorLine text={hold.why} />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const { projects, looking, noCli } = hold.held.data.found;
	const methods = hold.held.plain;
	const waiting = projects.reduce((sum, project) => sum + needing(project).length, 0);
	const open = projects.reduce((sum, project) => sum + changesOf(project).length, 0);
	const wanted = filter.trim().toLowerCase();
	const wants = (project: ListedProject, change?: Change) =>
		wanted === "" ||
		`${project.name} ${change === undefined ? "" : `${change.name} ${titleOf(change.name).text}`}`
			.toLowerCase()
			.includes(wanted);
	const rows = [...projects]
		.sort((a, b) => rank(a) - rank(b))
		.map((project) => ({
			project,
			changes: (only === "all" ? changesOf(project) : needing(project)).filter((change) => wants(project, change)),
		}));
	const shown = rows.filter(
		({ project, changes }) =>
			changes.length > 0 || (project.read.kind === "problem" && only === "all" && wants(project)),
	);
	// Nothing open there: still a way to their archives and specs.
	const quiet = only === "all" ? projects.filter((project) => isQuiet(project) && wants(project)) : [];
	return (
		<div className={styles.view} data-openspec-projects={projects.length} data-openspec-looking={looking}>
			<header className={styles.appHead}>
				<ButtonLink
					data-openspec-chats=""
					density="compact"
					hierarchy="tertiary"
					href={homePath([], CodingApp)}
					iconStart={<ArrowBackIcon />}
				>
					{t("chats")}
				</ButtonLink>
				<div className={styles.head}>
					<div>
						<h1 className={styles.appTitle}>{t("app")}</h1>
						<p className={styles.quietLine} data-openspec-summary="">
							{t("summary", open, projects.filter((project) => changesOf(project).length > 0).length)}
							{looking ? ` · ${t("looking")}` : ""}
						</p>
					</div>
					<span className={styles.headEnd}>
						<IconButton
							aria-label={t("whereLooked")}
							data-openspec-folders=""
							density="default"
							onClick={() => sheet.open("folders")}
							title={t("whereLooked")}
						>
							<SettingsIcon />
						</IconButton>
						<IconButton
							aria-label={t("refresh")}
							data-openspec-refresh=""
							density="default"
							disabled={refreshing.pending}
							onClick={() => void refreshing.run((ctx) => methods.refresh(ctx))}
							title={t("refresh")}
						>
							<RefreshIcon />
						</IconButton>
					</span>
				</div>
			</header>
			<ErrorLine text={refreshing.error} />
			{noCli ? <ProblemText fix={t("noCliHint")} message={t("noCli")} /> : null}
			<div className={styles.toolbar}>
				<SegmentedControl.Root
					density="compact"
					onValueChange={([next]) => next !== undefined && setOnly(next as typeof only)}
					value={[only]}
				>
					<SegmentedControl.Item value="all">{t("all")}</SegmentedControl.Item>
					<SegmentedControl.Item data-openspec-only-attention="" value="attention">
						{t("attention", waiting)}
					</SegmentedControl.Item>
				</SegmentedControl.Root>
				<input
					aria-label={t("filter")}
					className={styles.filter}
					data-openspec-filter=""
					onChange={(event) => setFilter(event.currentTarget.value)}
					placeholder={t("filter")}
					type="search"
					value={filter}
				/>
			</div>
			{shown.map(({ project, changes }) => (
				<ProjectSection changes={changes} go={go} key={project.folder} project={project} />
			))}
			{!looking && shown.length === 0 && quiet.length === 0 && !noCli ? (
				<p className={styles.quiet}>
					{t(projects.length === 0 ? "noProjects" : wanted === "" ? "noAttention" : "noMatch")}
				</p>
			) : null}
			{quiet.length === 0 ? null : (
				<details className={styles.folded}>
					<summary data-openspec-quiet={quiet.length}>{t("quiet", quiet.length)}</summary>
					<ul className={styles.specs}>
						{quiet.map(({ folder, name, read }) => (
							<li key={folder}>
								<button className={styles.spec} onClick={() => go({ folder })} type="button">
									<FolderIcon />
									<span>{name}</span>
									{read.kind === "ready" ? (
										<span className={styles.quiet}>{t("archivedCount", read.archived)}</span>
									) : null}
								</button>
							</li>
						))}
					</ul>
				</details>
			)}
			{sheet.isOpen("folders") ? <FoldersSheet onClose={sheet.close} /> : null}
		</div>
	);
}

/** The open changes of `project`. */
function changesOf({ read }: ListedProject): readonly Change[] {
	return read.kind === "ready" ? read.changes : [];
}

/** Whether nothing is open in `project`. */
function isQuiet({ read }: ListedProject): boolean {
	return read.kind === "ready" && read.changes.length === 0;
}

/** The open changes of `project` needing a person. */
function needing(project: ListedProject): readonly Change[] {
	return changesOf(project).filter((change) => attentionOf(change) !== undefined);
}

/** What comes first: something needing a person, then open changes, then the rest. */
function rank(project: ListedProject): number {
	if (project.read.kind === "problem" || needing(project).length > 0) return 0;
	return project.read.changes.length > 0 ? 1 : 2;
}

/** One project: its name (its own page), where it is, and `changes`, those of its open changes to show. */
function ProjectSection({
	project,
	changes,
	go,
}: {
	readonly project: ListedProject;
	readonly changes: readonly Change[];
	readonly go: (spot: AppSpot) => void;
}) {
	const { t } = useMessages(messages);
	const { folder, name, read } = project;
	return (
		<section className={styles.project} data-openspec-listed={name}>
			<div className={styles.projectHead}>
				<h2 className={styles.projectName}>
					<button className={styles.link} onClick={() => go({ folder })} type="button">
						{name}
					</button>
				</h2>
				<span className={styles.path}>{shortPath(folder)}</span>
				{read.kind === "ready" && read.archived > 0 ? (
					<button
						className={styles.linkQuiet}
						onClick={() => go({ folder, spot: { list: "archived" } })}
						type="button"
					>
						{t("archivedCount", read.archived)}
					</button>
				) : null}
			</div>
			{read.kind === "problem" ? <ProblemText fix={read.fix} message={read.message} /> : null}
			{changes.length === 0 ? null : (
				<ul className={styles.cards}>
					{changes.map((change) => (
						<ChangeCard
							change={change}
							key={change.name}
							onOpen={() => go({ folder, spot: { list: "active", item: change.name } })}
						/>
					))}
				</ul>
			)}
		</section>
	);
}

const IN_CODING = { kind: "app", app: CodingApp } as const;

/** One project on its own page. */
function OneProject({
	at,
	value,
	go,
}: {
	readonly at: At;
	readonly value: AppSpot;
	readonly go: (spot: AppSpot | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const { folder, spot } = value;
	const hold = useHeld(Planning, { ...at, folder }, READ);
	const start = useStart(at);
	const back = (
		<div>
			<Button density="compact" hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={() => go(undefined)}>
				{t("allProjects")}
			</Button>
		</div>
	);
	if (hold.kind === "unavailable") return hold.why === undefined ? <NotAvailable /> : <ErrorLine text={hold.why} />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading") return back;
	const { read } = hold.held.data;
	const methods = hold.held.plain;
	return (
		<>
			{spot?.item === undefined ? back : null}
			<ProjectView
				folder={folder}
				go={(next) => go(next === undefined ? { folder } : { folder, spot: next })}
				methods={methods}
				onAction={(action, change) =>
					start(sessionName(change.name), async (ctx) => {
						if (read.kind !== "ready") throw new Error(t("problem"));
						// A store's changes are worked on from the code they are for; any other from the checkout holding it.
						const from = read.store === "" ? change.root : folder;
						const commands = await methods.commands({ folder: from }, ctx);
						const root = read.store === "" ? change.root : read.root;
						return {
							folder: from,
							text: requestFor(action, change, { root, store: read.store, commands }),
							// The chat is for this change: it says so above its message box.
							pin: { machine: at.machine, main: read.main, folder: from, name: change.name },
						};
					})
				}
				onNew={() =>
					start(t("newChange"), async (ctx) => ({
						folder,
						text: requestForNew(await methods.commands({ folder }, ctx)),
					}))
				}
				read={read}
				spot={spot}
			/>
		</>
	);
}

/** The name of a session started for change `name`. */
function sessionName(name: string): string {
	const { id, text } = titleOf(name);
	return id === "" ? text : `${id} ${text}`;
}

/** Opens a new session in a folder with a request in its message box. */
function useStart({ machine }: At) {
	const { t } = useMessages(messages);
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const links = useLinks();
	const action = useAction();
	const make = pi.kind === "ready" ? pi.held.can.make : undefined;
	return async (name: string, what: (ctx: Context) => Promise<Left & { readonly folder: string }>) => {
		if (make === undefined) throw new Error(t("needsUse"));
		const done = await action.run(async (ctx) => {
			const { folder, ...left } = await what(ctx);
			const { workspace } = await make.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					name,
					input: { location: { kind: "folder", location: { machine, folder } } },
				},
				ctx,
			);
			leave(sessionOf(workspace), left);
			links.open({ kind: "workspace", workspace }, IN_CODING);
		});
		if (done?.kind === "failed") throw new Error(done.error);
	};
}

/** Where projects are looked for: the folders, one taken out or added. */
function FoldersSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const things = useThings(PI_WORKSPACE, { kind: FoldersKind });
	const [row] = things.kind === "ready" ? things.rows : [];
	const hold = useThing(FoldersKind, PI_WORKSPACE, row === undefined ? undefined : idOf(FoldersKind, row), FOLDERS);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const [typed, setTyped] = useState("");
	const folders = held?.data.folders ?? [];
	const edit = held?.can.edit;
	const set = (next: readonly string[]) => action.run((ctx) => edit!.setFolders({ folders: [...next] }, ctx));
	return (
		<SheetFrame onClose={onClose} title={t("whereLooked")}>
			<p className={styles.quiet}>{t("whereHint")}</p>
			<ul className={styles.folders}>
				{folders.map((folder) => (
					<li className={styles.folder} data-openspec-folder={folder} key={folder}>
						<span>{folder}</span>
						{edit === undefined ? null : (
							<Button
								aria-label={t("remove", folder)}
								density="compact"
								hierarchy="tertiary"
								onClick={() => void set(folders.filter((each) => each !== folder))}
								pending={action.pending}
							>
								×
							</Button>
						)}
					</li>
				))}
			</ul>
			{edit === undefined ? null : (
				<form
					className={styles.folder}
					onSubmit={(event) => {
						event.preventDefault();
						if (typed.trim() === "") return;
						void set([...folders, typed.trim()]).then((done) => done?.kind === "done" && setTyped(""));
					}}
				>
					<input
						aria-label={t("addFolder")}
						className={styles.filter}
						data-openspec-add-folder=""
						onChange={(event) => setTyped(event.currentTarget.value)}
						placeholder="~/work"
						value={typed}
					/>
					<Button
						density="compact"
						hierarchy="secondary"
						iconStart={<AddIcon />}
						pending={action.pending}
						type="submit"
					>
						{t("addFolder")}
					</Button>
				</form>
			)}
			<ErrorLine text={action.error} />
		</SheetFrame>
	);
}
