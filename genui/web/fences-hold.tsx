// Draws the blocks of the answers on the page, for the page's life: a portal into the place of each fence `Fences`
// found. A drawing that throws gives its fence back to the code block.

import { Skeleton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Component, memo, type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { FenceProps, Renderer } from "../host-api.ts";
import { messages } from "../messages.ts";
import { idsOf, useBeside, useConversation } from "./conversation.ts";
import { Fences, type LoadRenderer, type ShownFence } from "./fences.ts";
import styles from "./genui.module.css";
import { loadRenderer } from "./renderer.ts";

/** The page hold (see the file's head). */
export function FencesHold() {
	return <PageFences load={loadRenderer} />;
}

/** The page's fences, drawn by the renderer `load` answers (the hold's, or a test's). */
export function PageFences({ load }: { readonly load: LoadRenderer }) {
	const [fences] = useState(() => new Fences(load));
	useEffect(() => fences.start(document.body), [fences]);
	const shown = useSyncExternalStore(fences.subscribe, fences.shown);
	return shown.map((fence) =>
		createPortal(
			<Guard key={fence.state} onFailed={(error) => fences.failed(fence.id, error)}>
				<Place failed={fences.failed} fence={fence} renderer={fences.renderer} />
			</Guard>,
			fence.element,
			fence.id,
		),
	);
}

type PlaceProps = {
	readonly fence: ShownFence;
	readonly renderer: Renderer | undefined;
	readonly failed: (id: string, error: unknown) => void;
};

/** What stands in one fence's place. */
const Place = memo(function Place({ fence, renderer, failed }: PlaceProps) {
	const { t } = useMessages(messages);
	const { session, conversation } = idsOf(fence.place);
	if (fence.state === "code")
		return (
			<p className={styles.why} data-genui-why="">
				{t("notDrawn")} {fence.why}
			</p>
		);
	if (fence.state === "waiting" || renderer === undefined)
		return (
			<output aria-label={t("drawing")} className={styles.waiting}>
				<Skeleton className={styles.waitingTitle} />
				<Skeleton className={styles.waitingBody} />
			</output>
		);
	const props = {
		drawable: fence.drawable,
		raw: fence.raw,
		settled: fence.settled,
		fence: fence.fence,
		onFailed: (error: unknown) => failed(fence.id, error),
	};
	// A transcript shown without its session's frame has nobody to send to: its blocks only show.
	if (session === undefined)
		return <renderer.Fence {...props} act={undefined} openFile={undefined} openPanel={undefined} place={undefined} />;
	return <InSession {...props} conversation={conversation} renderer={renderer} session={session} />;
});

type InSessionProps = Pick<FenceProps, "drawable" | "raw" | "settled" | "fence" | "onFailed"> & {
	readonly renderer: Renderer;
	readonly session: SessionId;
	readonly conversation: ReturnType<typeof idsOf>["conversation"];
};

function InSession({ renderer, session, conversation, ...props }: InSessionProps) {
	const { key, act, error } = useConversation(session, conversation);
	const beside = useBeside(session);
	return (
		<>
			<renderer.Fence
				{...props}
				act={act}
				openFile={beside?.openFile}
				// The panel is the main conversation's: a subagent's answers have none of their own.
				openPanel={conversation === undefined ? beside?.openPanel : undefined}
				place={key}
			/>
			<ErrorLine text={error} />
		</>
	);
}

/** Keeps what one fence's drawing throws to that fence. */
class Guard extends Component<
	{ readonly children: ReactNode; readonly onFailed: (error: unknown) => void },
	{ readonly failed: boolean }
> {
	override state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	override componentDidCatch(error: unknown): void {
		this.props.onFailed(error);
	}

	override render(): ReactNode {
		return this.state.failed ? null : this.props.children;
	}
}
