// The index of his documents, in a process of its own: a drive that hangs or a long round then never holds up Pi. It
// reads Markdown files only and writes nothing but its own database, a word index that can be deleted at any time. The
// server forks it and talks over the fork's channel; the channel's end is its parent's, and ends it.
//
// In:  { kind: "roots", roots, skip } | { kind: "search", id, words, within, limit } | { kind: "date", id, passages }
//      | { kind: "round", id }
// Out: { kind: "done", id, value } | { kind: "failed", id, message } | { kind: "state", state }

import { execFile } from "node:child_process";
import { lstat, readdir, readFile, realpath, stat, statfs } from "node:fs/promises";
import { setPriority } from "node:os";
import { basename, dirname, extname, join, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

const run = promisify(execFile);
const [file, first] = process.argv.slice(2);
process.umask(0o077);
process.on("disconnect", () => process.exit(0));
if (!process.connected) process.exit(0);
try {
	setPriority(10);
} catch {
	// It only makes room for other programs.
}

/** Folders never looked into, at any depth, in small letters. */
const NEVER = new Set([
	"journal",
	"inbox",
	"memory",
	"archive",
	"archived",
	"node_modules",
	"vendor",
	"dist",
	"build",
	"target",
	"fixtures",
	"templates",
	"licenses",
	"skills",
	"venv",
	"__pycache__",
]);
const FILE_MAX = 400_000;
const PIECE = 1_400;
/** How often each kind of folder is gone through; a drive over the network answers slowly. */
const EVERY_MS = 10 * 60_000;
const SLOW_EVERY_MS = 60 * 60_000;
/** A FUSE file system's number, as `statfs` gives it: the shared drive is one. */
const FUSE = 0x65735546;

const db = new DatabaseSync(file);
/** The shape of the tables: another one's are dropped, and everything is read again. */
const SHAPE = 2;
if (db.prepare("pragma user_version").get().user_version !== SHAPE)
	db.exec(`drop table if exists piece; drop table if exists doc; pragma user_version = ${SHAPE};`);
db.exec(`
	pragma journal_mode = wal;
	pragma synchronous = normal;
	create table if not exists doc (id integer primary key, root text, path text unique, stamp text, dated text, old integer, low integer, high integer);
	create virtual table if not exists piece using fts5 (doc unindexed, first unindexed, last unindexed, name, head, body, tokenize = "porter unicode61");
`);
const sql = {
	known: db.prepare("select id, path, stamp from doc where root = ?"),
	add: db.prepare("insert into doc (root, path, stamp, dated, old) values (?, ?, ?, ?, ?)"),
	piece: db.prepare("insert into piece (doc, first, last, name, head, body) values (?, ?, ?, ?, ?, ?)"),
	span: db.prepare("update doc set low = ?, high = ? where id = ?"),
	spanOf: db.prepare("select low, high from doc where id = ?"),
	// By their numbers: a search for the document's own number would read every piece there is.
	dropPieces: db.prepare("delete from piece where rowid between ? and ?"),
	dropDoc: db.prepare("delete from doc where id = ?"),
	roots: db.prepare("select distinct root from doc"),
	ofRoot: db.prepare("select id from doc where root = ?"),
	at: db.prepare("select id from doc where path = ?"),
	count: db.prepare("select count(*) as n from doc"),
};

let roots = [];
let skip = [];
const state = { documents: Number(sql.count.get().n), rounds: 0, looked: 0, tookMs: 0, trouble: "" };
const tell = (message) => process.connected && process.send(message);
const inside = (path, folder) => path === folder || path.startsWith(folder + sep);

/** Every Markdown file under `root`, some at a time; `undefined` among them for a folder that couldn't be read. */
async function* walk(root) {
	const folders = [root.path];
	while (folders.length > 0) {
		// Side by side: a drive over the network needs a second for each.
		const listed = await Promise.all(
			folders.splice(0, 16).map(async (folder) => {
				try {
					return (await readdir(folder, { withFileTypes: true })).map((entry) => ({
						entry,
						path: join(folder, entry.name),
					}));
				} catch {
					return undefined;
				}
			}),
		);
		const files = [];
		for (const entries of listed) {
			if (entries === undefined) files.push(undefined);
			for (const { entry, path } of entries ?? []) {
				// Links are left alone: what they lead to is read where it is, if a note names it.
				if (entry.isDirectory()) {
					if (entry.name.startsWith(".") || NEVER.has(entry.name.toLowerCase())) continue;
					if (!skip.some((each) => inside(path, each))) folders.push(path);
				} else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") files.push(path);
			}
		}
		yield files;
	}
}

/** Brings the index up to date with one root. */
async function look(root) {
	const known = new Map(sql.known.all(root.path).map((row) => [row.path, row]));
	let whole = true;
	/** A file that is new or changed, as it is now. */
	const read = async (path) => {
		const before = known.get(path);
		known.delete(path);
		try {
			const { mtimeMs, size } = await stat(path);
			const stamp = `${mtimeMs} ${size}`;
			if (before?.stamp === stamp) return undefined;
			return {
				root: root.path,
				path,
				stamp,
				text: size > FILE_MAX ? "" : await readFile(path, "utf8"),
			};
		} catch {
			whole = false;
			return undefined;
		}
	};
	const take = async (paths) => {
		const changed = (await Promise.all(paths.map(read))).filter((each) => each !== undefined);
		if (changed.length > 0) together(() => changed.forEach(put));
	};
	for await (const files of walk(root)) {
		if (files.includes(undefined)) whole = false;
		const paths = files.filter((path) => path !== undefined);
		// A few at once: enough for a drive over the network, and room is left for other folders.
		for (let at = 0; at < paths.length; at += 32) await take(paths.slice(at, at + 32));
	}
	// A file is only taken for gone when every folder could be read.
	if (whole && known.size > 0)
		together(() => {
			for (const { id } of known.values()) drop(id);
		});
}

function drop(id) {
	const { low, high } = sql.spanOf.get(id) ?? {};
	if (low !== undefined && low !== null) sql.dropPieces.run(low, high);
	sql.dropDoc.run(id);
}

/** Puts one document in the index, in pieces that keep their heading and line numbers. */
function put({ root, path, stamp, text }) {
	// Whatever is known of it goes, also what was read when another folder held it.
	const before = sql.at.get(path);
	if (before !== undefined) drop(before.id);
	const { body, line, dated, old } = head(path, text);
	const id = sql.add.run(root, path, stamp, dated, old ? 1 : 0).lastInsertRowid;
	if (old) return;
	// Where it stands says what it is about, often better than its text.
	const name = [...dirname(path).split(sep).slice(-3), basename(path, ".md")].join(" ");
	let low;
	let high;
	for (const each of pieces(body, line)) {
		high = sql.piece.run(id, each.first, each.last, name, each.head, each.body).lastInsertRowid;
		low ??= high;
	}
	if (low !== undefined) sql.span.run(low, high, id);
}

/** Does `work` as one change to the database: one save for all of it, or none of it. */
function together(work) {
	db.exec("begin");
	try {
		work();
		db.exec("commit");
	} catch (error) {
		db.exec("rollback");
		throw error;
	}
}

/** What a document says of itself when it is no longer valid: at the start of a line, or "this document is …". */
const OLD =
	/^[\s>*_#![\]:-]*(?:status:?\s*)?[*_]*(?:superseded|obsolete|outdated|deprecated|archived)\b|\bthis (?:document|note|page|file|plan|spec|report) (?:is|was|has been) (?:now )?(?:superseded|obsolete|out of date|outdated|deprecated|archived|replaced|no longer)/im;

/** What the top of a document says: its own date, and whether it says it is no longer valid. */
function head(path, text) {
	const top = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
	const fields = top?.[1] ?? "";
	const body = text.slice(top?.[0].length ?? 0);
	const dates = [...fields.matchAll(/^(?:updated|created|date|modified)\s*:\s*["']?(\d{4}-\d\d-\d\d)/gm)].map(
		(each) => each[1],
	);
	const status = /^status\s*:\s*(.+)$/m.exec(fields)?.[1] ?? "";
	return {
		body,
		line: 1 + (top?.[0].split("\n").length ?? 1) - 1,
		dated: dates.sort().at(-1) ?? /20\d\d-\d\d-\d\d/.exec(basename(path))?.[0] ?? "",
		old: /superseded|archived|retired|obsolete|deprecated|outdated/i.test(status) || OLD.test(body.slice(0, 400)),
	};
}

function* pieces(body, firstLine) {
	let title = "";
	let from = firstLine;
	let kept = [];
	let size = 0;
	const lines = body.split("\n");
	const cut = (last) => {
		const text = kept.join("\n").trim();
		const piece = text.length > 40 ? { first: from, last, head: title, body: text } : undefined;
		kept = [];
		size = 0;
		return piece;
	};
	for (const [index, line] of lines.entries()) {
		const at = firstLine + index;
		const heading = /^#{1,4} +(.+)$/.exec(line);
		if (heading !== null || size > PIECE) {
			const piece = cut(at - 1);
			if (piece !== undefined) yield piece;
			from = at;
			if (heading !== null) title = heading[1].trim();
		}
		kept.push(line.slice(0, 2_000));
		size += line.length + 1;
	}
	const piece = cut(firstLine + lines.length - 1);
	if (piece !== undefined) yield piece;
}

/** The pieces that hold the most of `words`, two of a document at most. */
function search({ words, within, limit }) {
	if (words.length === 0 || within.length === 0) return [];
	const match = words.map((word) => `"${word.replaceAll('"', "")}"`).join(" OR ");
	const where = within.map(() => "(d.path >= ? and d.path < ?)").join(" or ");
	const rows = db
		.prepare(
			`select d.id as doc, d.path, d.dated, p.first, p.last, p.head, p.body from piece p join doc d on d.id = p.doc
			 where piece match ? and (${where}) order by bm25(piece, 0, 0, 0, 4, 2, 1) limit 300`,
		)
		.all(match, ...within.flatMap((folder) => [folder + sep, folder + String.fromCharCode(sep.charCodeAt(0) + 1)]));
	const seen = new Map();
	const found = [];
	for (const row of rows) {
		const n = seen.get(row.doc) ?? 0;
		if (n >= 2 || skip.some((folder) => inside(row.path, folder))) continue;
		seen.set(row.doc, n + 1);
		found.push({
			path: row.path,
			first: Number(row.first),
			last: Number(row.last),
			head: row.head === "" ? basename(row.path, ".md") : `${basename(row.path, ".md")}: ${row.head}`,
			body: row.body,
			dated: row.dated,
		});
		if (found.length >= limit) break;
	}
	return found;
}

/**
 * When a passage was written: a date it ends with; when git says its lines last changed; the document's own date; the
 * file's time, which moving or copying changes.
 */
async function dateOf({ path, first, last, body, dated }, words) {
	const own = [...body.matchAll(/\((?:you|file|said)?,? ?(\d{4}-\d\d-\d\d)\)|^#+ .*?(\d{4}-\d\d-\d\d)/gm)].map(
		(each) => each[1] ?? each[2],
	);
	if (own.length > 0) return { date: own.sort().at(-1), known: "text" };
	try {
		const { stdout } = await run(
			"git",
			["-C", dirname(path), "blame", "--line-porcelain", "-L", `${first},${last}`, "--", basename(path)],
			{ timeout: 4_000, maxBuffer: 4_000_000 },
		);
		const lines = [...stdout.matchAll(/^([0-9a-f]{40}) [\s\S]*?^committer-time (\d+)$[\s\S]*?^\t(.*)$/gm)].map(
			([, commit, time, text]) => ({ commit, time: Number(time), holds: holding(text, words) }),
		);
		// The lines with most of what was asked for: another line of the passage may be newer and say nothing of it.
		const most = Math.max(...lines.map(({ holds }) => holds));
		const those = lines.filter(({ holds }) => holds === most);
		// A line changed since the last commit was written after it: the file's time is as close as it gets.
		if (those.some(({ commit }) => /^0+$/.test(commit)))
			return { date: day((await stat(path)).mtimeMs), known: "git" };
		if (those.length > 0) return { date: day(Math.max(...those.map(({ time }) => time)) * 1_000), known: "git" };
	} catch {
		// Not in git, or not written into it yet.
	}
	if (dated !== "") return { date: dated, known: "document" };
	try {
		return { date: day((await lstat(path)).mtimeMs), known: "file" };
	} catch {
		return { date: "", known: "file" };
	}
}

/** How many of `words` a line holds, also as the beginning of a longer word. */
const holding = (text, words) => {
	const has = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	return words.filter((word) => has.some((each) => each.startsWith(word))).length;
};

const day = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The round under way of each: laptop folders and slow drives on their own, so one that hangs doesn't keep the other. */
const under = { fast: undefined, slow: undefined };

/** Goes through the folders of one sort; one under way is waited for first, as it may have begun with other folders. */
async function round(slow, again) {
	const which = slow ? "slow" : "fast";
	if (under[which] !== undefined) {
		if (!again) return;
		await under[which];
		return round(slow, again);
	}
	under[which] = goThrough(slow);
	try {
		await under[which];
	} finally {
		under[which] = undefined;
	}
}

async function goThrough(slow) {
	const start = Date.now();
	try {
		// A drive that wasn't there at the start may be there now, and a folder may be new.
		await findRoots();
		// What no note names any more leaves the index first: another folder may hold the same files now.
		for (const { root } of sql.roots.all())
			if (!wanted.includes(root) || inAnother(root))
				together(() => {
					for (const { id } of sql.ofRoot.all(root)) drop(id);
				});
		for (const root of roots.filter((each) => each.slow === slow)) await look(root);
		state.trouble = "";
	} catch (error) {
		state.trouble = String(error?.message ?? error).slice(0, 200);
	}
	Object.assign(state, {
		documents: Number(sql.count.get().n),
		rounds: state.rounds + 1,
		looked: Date.now(),
		tookMs: Date.now() - start,
	});
	tell({ kind: "state", state });
}

/** Every folder the notes name, there or not. */
let wanted = [];
const inAnother = (path) => wanted.some((other) => other !== path && inside(path, other));

/** Takes the folders to read; one inside another is read with that one. */
async function take(message) {
	skip = message.skip;
	wanted = [...new Set(message.roots)].filter(
		(path) =>
			!skip.some((each) => inside(path, each)) && !path.split(sep).some((part) => NEVER.has(part.toLowerCase())),
	);
	const before = JSON.stringify(roots);
	await findRoots();
	if (JSON.stringify(roots) !== before && begun) void both(true);
}

/** Which of the folders are there now, and which of them answer slowly. */
async function findRoots() {
	const next = await Promise.all(
		wanted
			.filter((path) => !inAnother(path))
			.map(async (path) => {
				let timer;
				const slow = await Promise.race([
					statfs(path).then(
						({ type }) => type === FUSE,
						() => undefined,
					),
					// A drive that doesn't answer is a slow one.
					new Promise((done) => {
						timer = setTimeout(done, 5_000, true);
					}),
				]);
				clearTimeout(timer);
				return { path, slow };
			}),
	);
	roots = next.filter(({ slow }) => slow !== undefined);
}

/** Where a path leads. One question a path at a time: those that hang on a drive don't take every thread. */
const leading = new Map();
function led(path) {
	let answer = leading.get(path);
	if (answer === undefined) {
		answer = realpath(path)
			.catch(() => path)
			.finally(() => leading.delete(path));
		leading.set(path, answer);
	}
	return answer;
}

/** Whether the first round began: before it, folders are only taken. */
let begun = false;
const both = (again) => {
	begun = true;
	return Promise.all([round(false, again), round(true, again)]);
};
setTimeout(() => void taken.then(() => both(false)), Number(first)).unref();
setInterval(() => void round(false), EVERY_MS).unref();
setInterval(() => void round(true), SLOW_EVERY_MS).unref();

/** The folders are taken one message after the other, and a round waits for them. */
let taken = Promise.resolve();
process.on("message", async (message) => {
	try {
		if (message.kind === "roots") {
			taken = taken.then(() => take(message));
			await taken;
		} else if (message.kind === "search") tell({ kind: "done", id: message.id, value: search(message) });
		else if (message.kind === "led")
			tell({ kind: "done", id: message.id, value: await Promise.all(message.paths.map(led)) });
		else if (message.kind === "date")
			tell({
				kind: "done",
				id: message.id,
				value: await Promise.all(message.passages.map((each) => dateOf(each, message.words))),
			});
		else if (message.kind === "round") {
			await taken;
			await both(true);
			tell({ kind: "done", id: message.id, value: state });
		}
	} catch (error) {
		if (message.id !== undefined) tell({ kind: "failed", id: message.id, message: String(error?.message ?? error) });
	}
});
tell({ kind: "state", state });
