// A project's OpenSpec: its open changes, archived ones and main specs as three lists with a filter, and the one opened
// from them. Used beside a session's chat and in the app; what a button asks for goes where the caller says.

import { Button, IconButton, SegmentedControl } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ArrowBackIcon,
	DescriptionIcon,
	ErrorLine,
	RefreshIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import type { Action } from "./actions.ts";
import { ChangeView, FileText, type Methods } from "./change-view.tsx";
import type { Change, Project, ProjectRead } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./openspec.module.css";
import { ArchivedCard, ChangeCard, type PinToggle } from "./parts.tsx";
import { type ListName, type SpotValue, START } from "./spot.ts";
import { titleOf } from "./title.ts";

/** What a project's view needs around it. */
export type ProjectViewProps = {
	readonly read: ProjectRead;
	readonly folder: string;
	readonly methods: Methods;
	readonly spot: SpotValue | undefined;
	readonly go: (spot: SpotValue | undefined) => void;
	/** Asks the agent for `action` on `change`. */
	readonly onAction: (action: Action, change: Change) => Promise<void>;
	/** Starts the request for a new change. */
	readonly onNew: () => Promise<void>;
	readonly onFile?: (path: string) => void;
	/** The pin of a change in the chat beside it; none outside one. */
	readonly pinOf?: (change: Change) => PinToggle | undefined;
};

/** The project of a folder, or why there is none (see the file's head). */
export function ProjectView(props: ProjectViewProps) {
	const { read, folder, methods } = props;
	const { t } = useMessages(messages);
	const refreshing = useAction();
	const refresh = (
		<IconButton
			aria-label={t("refresh")}
			data-openspec-refresh=""
			onClick={() => void refreshing.run((ctx) => methods.refresh(ctx))}
			disabled={refreshing.pending}
		>
			<RefreshIcon />
		</IconButton>
	);
	if (read.kind === "ready") return <Ready {...props} project={read} refresh={refresh} />;
	return (
		<div className={styles.view} data-openspec-state={read.kind}>
			<div className={styles.head}>
				<h2 className={styles.title}>
					{t(read.kind === "none" ? "none" : read.kind === "noCli" ? "noCli" : "problem")}
				</h2>
				{refresh}
			</div>
			{read.kind === "none" ? <p className={styles.quiet}>{t("noneHint", folder)}</p> : null}
			{read.kind === "noCli" ? <p className={styles.quiet}>{t("noCliHint")}</p> : null}
			{read.kind === "problem" ? <ProblemText fix={read.fix} message={read.message} /> : null}
			<ErrorLine text={refreshing.error} />
		</div>
	);
}

/** Why the changes can't be read, and what OpenSpec says to do. */
export function ProblemText({ message, fix }: { readonly message: string; readonly fix: string }) {
	return (
		<div className={styles.warning}>
			<p>{message}</p>
			{fix === "" || message.includes(fix) ? null : <p>{fix}</p>}
		</div>
	);
}

function Ready({
	project,
	refresh,
	methods,
	spot = START,
	go,
	onAction,
	onNew,
	onFile,
	pinOf,
}: ProjectViewProps & { readonly project: Project; readonly refresh: ReactNode }) {
	const { t } = useMessages(messages);
	const [filter, setFilter] = useState("");
	const asking = useAction();
	const { list, item, part } = spot;
	const back = () => go({ list });
	const open = list === "active" ? project.changes.find(({ name }) => name === item) : undefined;
	// A change archived while it was open here is still shown, from the archive.
	const old =
		list === "specs"
			? undefined
			: project.archived.find(({ id, name }) => (list === "archived" ? id : name) === item);
	const change = useLingering(open ?? old, `${list} ${item}`);
	// One gone for a moment keeps its buttons too: without them all below would move up.
	const active = change !== undefined && "worktree" in change ? change : undefined;
	if (item !== undefined && list === "specs") {
		const spec = project.specs.find(({ name }) => name === item);
		if (spec !== undefined)
			return (
				<article className={styles.view}>
					<div>
						<Button density="compact" hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={back}>
							{t("backSpecs")}
						</Button>
					</div>
					<h2 className={styles.title}>{spec.name}</h2>
					<FileText methods={methods} path={spec.path} stamp={spec.stamp} />
				</article>
			);
	} else if (change !== undefined) {
		return (
			<div className={styles.view}>
				<ChangeView
					change={change}
					key={`${list} ${item}`}
					methods={methods}
					onAction={active === undefined ? undefined : (action) => onAction(action, active)}
					onBack={back}
					onFile={onFile}
					onPart={(next) => go({ list, item, part: next })}
					part={part}
					pin={active === undefined ? undefined : pinOf?.(active)}
				/>
			</div>
		);
	}
	const wanted = filter.trim().toLowerCase();
	const found = <T extends { readonly name: string }>(rows: readonly T[]) =>
		wanted === "" ? rows : rows.filter(({ name }) => `${name} ${titleOf(name).text}`.toLowerCase().includes(wanted));
	const all: readonly unknown[] =
		list === "active" ? project.changes : list === "archived" ? project.archived : project.specs;
	const changes = found(project.changes);
	const archived = found(project.archived);
	const specs = found(project.specs);
	const count = list === "active" ? changes.length : list === "archived" ? archived.length : specs.length;
	return (
		<div className={styles.view} data-openspec-project={project.name} data-openspec-state="ready">
			<div className={styles.head}>
				<h2 className={styles.title}>{project.name}</h2>
				<span className={styles.headEnd}>
					<Button
						data-openspec-new=""
						density="compact"
						hierarchy="secondary"
						iconStart={<AddIcon />}
						onClick={() => void asking.run(() => onNew())}
						pending={asking.pending}
					>
						{t("newChange")}
					</Button>
					{refresh}
				</span>
			</div>
			<ErrorLine text={asking.error} />
			{project.live ? null : (
				<p className={styles.quiet} data-openspec-not-live="">
					{t("notLive")}
				</p>
			)}
			<div className={styles.toolbar}>
				<SegmentedControl.Root
					density="compact"
					onValueChange={([next]) => next !== undefined && go({ list: next as ListName })}
					value={[list]}
				>
					<SegmentedControl.Item data-openspec-list="active" value="active">
						{t("active", project.changes.length)}
					</SegmentedControl.Item>
					<SegmentedControl.Item data-openspec-list="archived" value="archived">
						{t("archived", project.archived.length)}
					</SegmentedControl.Item>
					<SegmentedControl.Item data-openspec-list="specs" value="specs">
						{t("specs", project.specs.length)}
					</SegmentedControl.Item>
				</SegmentedControl.Root>
				{all.length > 5 || filter !== "" ? (
					<input
						aria-label={t("filter")}
						className={styles.filter}
						data-openspec-filter=""
						onChange={(event) => setFilter(event.currentTarget.value)}
						placeholder={t("filter")}
						type="search"
						value={filter}
					/>
				) : null}
			</div>
			{count === 0 ? (
				<p className={styles.quiet}>
					{t(
						all.length > 0
							? "noMatch"
							: list === "active"
								? "noActive"
								: list === "archived"
									? "noArchived"
									: "noSpecs",
					)}
				</p>
			) : null}
			<ul className={list === "specs" ? styles.specs : styles.cards}>
				{list === "active"
					? changes.map((change) => (
							<ChangeCard
								change={change}
								key={change.name}
								onOpen={() => go({ list, item: change.name })}
								pin={pinOf?.(change)}
							/>
						))
					: list === "archived"
						? archived.map((change) => (
								<ArchivedCard change={change} key={change.id} onOpen={() => go({ list, item: change.id })} />
							))
						: specs.map(({ name }) => (
								<li key={name}>
									<button
										className={styles.spec}
										data-openspec-spec={name}
										onClick={() => go({ list, item: name })}
										type="button"
									>
										<DescriptionIcon />
										<span>{name}</span>
									</button>
								</li>
							))}
			</ul>
		</div>
	);
}

/** How long a change that is gone still shows. */
const LINGER_MS = 2_000;

/**
 * `change`, and for a moment the one last there under `key` once it is gone: an agent that moves its folder, or git
 * switching branches, takes it away and puts it back, and the view must not leave for that.
 */
function useLingering<T>(change: T | undefined, key: string): T | undefined {
	const [last, setLast] = useState<{ readonly key: string; readonly change: T }>();
	if (change !== undefined && (last?.change !== change || last.key !== key)) setLast({ key, change });
	const gone = change === undefined && last?.key === key;
	useEffect(() => {
		if (!gone) return;
		const timer = setTimeout(() => setLast(undefined), LINGER_MS);
		return () => clearTimeout(timer);
	}, [gone]);
	return change ?? (gone ? last.change : undefined);
}
