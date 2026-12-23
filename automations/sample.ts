// The event Run now and Preview use: a schedule's own time now, a webhook's sample data, or the newest file that
// matches (ohmydsh's packages/triggers `sampleEvent`, MIT, Superdao).

import { realpath, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { computerZone } from "./clock.ts";
import type { Source } from "./contract.ts";
import type { FileInfo, TriggerEvent } from "./engine/prompt.ts";
import { readSchedule, zonedText } from "./engine/schedule.ts";
import { globToRegExp } from "./engine/util.ts";
import { type FileMatch, scanFiles } from "./engine/watcher.ts";

/** `folder` with `~` as `home`. */
export function fullFolder(folder: string, home: string): string {
	return folder === "~" ? home : folder.startsWith("~/") ? join(home, folder.slice(2)) : folder;
}

/** A settled file as an event: its place, size and time, never its content. */
export function fileEvent({ file, real, sibling }: FileMatch, now: number): TriggerEvent {
	const { path, name, dirname: folder, dir, size, mtime } = file;
	return {
		source: "file",
		eventId: `file:${real}`,
		data: {
			file: { path, name, dirname: folder, dir, size, mtime: new Date(mtime).toISOString() },
			...(sibling === undefined ? {} : { sibling }),
		},
		file,
		summary: `${name} in ${folder}`,
		bytes: size,
		receivedAt: now,
	};
}

/** A sample event for an automation started by `source`, `payload` in place of its data. */
export async function sampleEvent(source: Source, payload: unknown, home: string, now: number): Promise<TriggerEvent> {
	const data =
		typeof payload === "object" && payload !== null && !Array.isArray(payload)
			? (payload as Record<string, unknown>)
			: payload === undefined
				? undefined
				: { body: payload };
	switch (source.kind) {
		case "schedule": {
			const { timeZone } = readSchedule(source.times, computerZone());
			const scheduledFor = zonedText(now, timeZone);
			const summary = "Run now";
			return { source: "schedule", eventId: "test", data: {}, summary, bytes: 0, receivedAt: now, scheduledFor };
		}
		case "file": {
			const path = typeof data?.path === "string" ? data.path : undefined;
			const file = await sampleFile(fullFolder(source.folder, home), source.pattern, path, now);
			return { ...fileEvent({ file, real: file.path }, now), eventId: "test" };
		}
		case "webhook":
		case "composio": {
			const sent = data ?? { sample: true, message: "Test event from the Automations page" };
			return {
				source: source.kind,
				eventId: "test",
				data: sent,
				summary: "Test event",
				bytes: JSON.stringify(sent).length,
				receivedAt: now,
				...(typeof sent.type === "string" ? { eventType: sent.type } : {}),
			};
		}
	}
}

/** The newest file of `folder` matching `pattern` (or `path`), a made-up one while there is none. */
async function sampleFile(folder: string, pattern: string, path: string | undefined, now: number): Promise<FileInfo> {
	let chosen = path;
	if (chosen === undefined) {
		const matches = globToRegExp(pattern);
		let newest: { readonly file: string; readonly at: number } | undefined;
		for (const file of await scanFiles(folder, (name) => matches.test(name), 4, 2_000)) {
			const at = (await stat(file).catch(() => undefined))?.mtimeMs;
			if (at !== undefined && (newest === undefined || at > newest.at)) newest = { file, at };
		}
		chosen = newest?.file ?? join(folder, "example", pattern.replace(/[*?[\]{}]/g, "x"));
	}
	const found = await stat(chosen).catch(() => undefined);
	const real = await realpath(chosen).catch(() => chosen!);
	return {
		path: real,
		name: basename(real),
		dirname: basename(dirname(real)),
		dir: dirname(real),
		size: found?.size ?? 0,
		mtime: found?.mtimeMs ?? now,
	};
}
