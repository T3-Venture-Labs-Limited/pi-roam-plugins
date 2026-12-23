// What the plugin reaches outside Pi, each at its usual place unless the environment names another. Tests and throwaway
// Pis name fakes, so they never reach his Langfuse, his keys or his notes. Read at each use.

import { homedir } from "node:os";
import { join } from "node:path";
import { VAULT } from "./profile.ts";

/** The variables naming a fake. */
export const FAKES = {
	/** Langfuse's address. */
	langfuse: "PI_LANGFUSE_URL",
	/** The program `fnox`, a full path. */
	fnox: "PI_LANGFUSE_FNOX",
	/** Jev's address. */
	jev: "PI_LANGFUSE_JEV_URL",
	/** The folder his reports go to, and the file with his rules. */
	reports: "PI_LANGFUSE_REPORTS",
	rules: "PI_LANGFUSE_RULES",
	/** The program that shows a notification, a full path. */
	notify: "PI_LANGFUSE_NOTIFY",
	/** How long the sender waits between two looks, in ms. */
	look: "PI_LANGFUSE_LOOK_MS",
	/** How long after a start closed chats are looked at, in ms. */
	first: "PI_LANGFUSE_FIRST_MS",
} as const;

const from = (name: string, usual: string): string => process.env[name] || usual;

export const langfuseUrl = (): string => from(FAKES.langfuse, "http://127.0.0.1:3001").replace(/\/+$/, "");
/** A full path: a service started with the desktop has fewer places to look for programs. */
export const fnoxPath = (): string => from(FAKES.fnox, join(homedir(), ".local", "bin", "fnox"));
export const jevUrl = (): string => from(FAKES.jev, "https://openrouter.ai/api/alpha/decisions");
export const reportsDir = (): string =>
	from(FAKES.reports, join(homedir(), ...VAULT, "Evaluation", "Agent Evaluations"));
export const rulesFile = (): string => from(FAKES.rules, join(homedir(), "AGENTS.md"));
export const notifyPath = (): string => from(FAKES.notify, "/usr/bin/notify-send");
export const lookMs = (): number => Number(from(FAKES.look, "15000"));
export const firstMs = (): number => Number(from(FAKES.first, "20000"));
