// An idea's posts: as they will look on X and LinkedIn, or in fields to change them. The words are plain text: nothing in
// them is drawn, followed or loaded.

import { Button, Field, Text, TextArea } from "@earendil-works/elanor-react";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { Idea } from "../../content/own.ts";
import { LINKEDIN_FOLD, LINKEDIN_MAX, lengthOnLinkedIn, lengthOnX, THREAD_MAX, X_MAX } from "../../content/posts.ts";
import { messages } from "../../messages.ts";
import { AUTHORS } from "../../profile.ts";
import type { Side } from "../../sides.ts";
import styles from "../inbox.module.css";
import type { Edits } from "../typed.ts";
import type { HeldContent } from "./data.ts";
import social from "./posts.module.css";

/** The picture of an idea as an address for this page alone; `undefined`: none, or not here yet. */
export function usePicture(held: HeldContent, { id, picture }: Idea): string | undefined {
	const { overlap } = useAction(held);
	const [shown, setShown] = useState<{ readonly of: string; readonly url: string }>();
	useEffect(() => {
		if (picture === "") return;
		let url: string | undefined;
		let gone = false;
		void overlap((ctx) => held.plain.picture({ id, picture }, ctx)).then((read) => {
			if (gone || read.kind !== "done" || read.value === null || read.value.length === 0) return;
			url = URL.createObjectURL(new Blob([new Uint8Array(read.value)], { type: "image/png" }));
			setShown({ of: picture, url });
		});
		return () => {
			gone = true;
			if (url !== undefined) URL.revokeObjectURL(url);
		};
	}, [held, id, picture, overlap]);
	return shown?.of === picture ? shown.url : undefined;
}

const Face = ({ side }: { readonly side: Side }) => (
	<span aria-hidden="true" className={social.face} data-side={side}>
		{AUTHORS[side].name.slice(0, 1)}
	</span>
);

/** Both posts beside each other, as they will look. `picture`: its address on this page, and what it shows. */
export function Previews({
	side,
	posts,
	picture,
	alt = "",
}: {
	readonly side: Side;
	readonly posts: Pick<Idea, "x" | "linkedin">;
	readonly picture?: string | undefined;
	readonly alt?: string;
}) {
	const { t, locale } = useMessages(messages);
	const { name, handle, about } = AUTHORS[side];
	const said = (count: number) => count.toLocaleString(locale);
	const image = picture === undefined ? null : <img alt={alt} className={social.picture} src={picture} />;
	const onX = posts.x.some((text) => text !== "");
	return (
		<div className={styles.posts}>
			<section aria-label={t("onX")} data-content-x="">
				<Text className={styles.quiet}>
					{!onX ? t("notOnX") : posts.x.length > 1 ? t("onXThread", said(posts.x.length)) : t("onX")}
				</Text>
				{onX ? (
					<div className={social.x}>
						{posts.x.map((text, at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a post of a thread is its place in it
							<div className={social.post} key={at}>
								<div className={social.gutter}>
									<Face side={side} />
									{at < posts.x.length - 1 ? <span className={social.line} /> : null}
								</div>
								<div>
									<span className={social.name}>{name}</span> <span className={social.muted}>{handle}</span>
									<div className={social.text}>{text}</div>
									{at === 0 ? image : null}
									<div className={`${social.muted} ${social.count}`}>
										{t("lengthX", said(lengthOnX(text)), said(X_MAX))}
									</div>
								</div>
							</div>
						))}
					</div>
				) : null}
			</section>
			<section aria-label={t("onLinkedIn")} data-content-linkedin="">
				<Text className={styles.quiet}>{posts.linkedin === "" ? t("notOnLinkedIn") : t("onLinkedIn")}</Text>
				{posts.linkedin === "" ? null : (
					<>
						<div className={social.linkedin}>
							<div className={social.head}>
								<Face side={side} />
								<span>
									<span className={social.name}>{name}</span>
									<span className={social.muted}>{about}</span>
								</span>
							</div>
							<div className={social.text}>{posts.linkedin}</div>
							{image}
						</div>
						<Text className={styles.quiet}>
							{t("lengthLinkedIn", said(lengthOnLinkedIn(posts.linkedin)), said(LINKEDIN_FOLD))}
						</Text>
					</>
				)}
			</section>
		</div>
	);
}

/** Both posts in fields: a thread's posts each in their own, with how long it is as he types. */
export function Fields({ edits, onChange }: { readonly edits: Edits; readonly onChange: (next: Edits) => void }) {
	const { t, locale } = useMessages(messages);
	const said = (count: number) => count.toLocaleString(locale);
	const { x, linkedin } = edits;
	const count = lengthOnLinkedIn(linkedin);
	return (
		<div className={styles.posts} data-content-fields="">
			<div className={styles.fields}>
				{x.map((text, at) => {
					const length = lengthOnX(text);
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: a post of a thread is its place in it
						<Field.Root invalid={length > X_MAX} key={at}>
							<Field.Label>
								{t("onX")}
								{x.length > 1 ? `, ${t("postOf", said(at + 1), said(x.length))}` : ""}
							</Field.Label>
							<TextArea
								data-content-edit-x={at}
								onValueChange={(next: string) =>
									onChange({ x: x.map((each, index) => (index === at ? next : each)), linkedin })
								}
								rows={Math.min(12, Math.max(4, text.split("\n").length + 1))}
								value={text}
							/>
							<Field.Description data-content-length="">
								{t("lengthX", said(length), said(X_MAX))}
							</Field.Description>
						</Field.Root>
					);
				})}
				{x.length < THREAD_MAX ? (
					<Button
						data-content-add-post=""
						hierarchy="tertiary"
						onClick={() => onChange({ x: [...x, ""], linkedin })}
					>
						{t("addPost")}
					</Button>
				) : null}
			</div>
			<Field.Root invalid={count > LINKEDIN_MAX}>
				<Field.Label>{t("onLinkedIn")}</Field.Label>
				<TextArea
					data-content-edit-linkedin=""
					onValueChange={(next: string) => onChange({ x, linkedin: next })}
					rows={18}
					value={linkedin}
				/>
				<Field.Description>{t("lengthX", said(count), said(LINKEDIN_MAX))}</Field.Description>
			</Field.Root>
		</div>
	);
}
