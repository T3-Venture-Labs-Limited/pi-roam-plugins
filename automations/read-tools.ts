// The tools an automation's run may use while it may only read (`Target.tools`): ohmydsh's read-only list in Pi Roam's
// names. A list of what passes, never of what doesn't: a tool nobody named here (a plugin's, an MCP server's) is
// refused.

import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import { AutomationKind } from "./contract.ts";

const READS: ReadonlySet<string> = new Set([
	// The file tool, and scripts: each call a script makes passes this list on its own.
	"read",
	"codemode",
	"pi__docs__tools__list",
	"pi__docs__tools__read",
	"pi__context__tools__search",
	"pi__context__tools__read",
	"pi__markdown_documents__document__read",
	"pi__html_widgets__widget__read",
	"pi__html_widgets__widget__state",
	"pi__canvas__board__read",
	"pi__canvas__board__view",
	"pi__sessions__session__config",
	agentTool(Workspace.name, "things"),
	agentTool(Workspace.name, "workspaces"),
	agentTool(AutomationKind.name, "read"),
	agentTool(AutomationKind.name, "runs"),
	agentTool(AutomationKind.name, "times"),
	// Agent health's weekly run (`langfuse/weekly/`): it reads runs, and what it writes is a finding beside a run and one
	// note in a fixed folder, checked by that plugin. Only the agents of its own place have these.
	"superdao__langfuse__reader__week",
	"superdao__langfuse__reader__choose",
	"superdao__langfuse__reader__run",
	"superdao__langfuse__reader__finding",
	"superdao__langfuse__reader__report",
]);

/** Whether tool `name` only reads. */
export function readsOnly(name: string): boolean {
	return READS.has(name);
}
