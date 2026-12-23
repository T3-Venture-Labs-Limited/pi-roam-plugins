// Whose accounts, files and words this plugin works with: everything that is personal, in one place. THESE ARE
// PLACEHOLDERS. Change them to your own before you use it; nothing else needs editing. Data only: the page reads it too.
//
// The plugin has two sides, each with an Inbox and a Content page: "personal" (yours) and "company" (your company's).

/** Your name, as the agents are told it. */
export const OWNER = "the owner";

/** The Gmail mailboxes it reads. To add or take out one, change the three lists below with it. */
export const MAILBOXES = ["contact@example.com", "desk@example.com", "team@example.org", "spare@example.net"] as const;

/** Which Inbox each mailbox is in. */
export const MAILBOX_SIDES = {
	"contact@example.com": "company",
	"desk@example.com": "personal",
	"team@example.org": "personal",
	"spare@example.net": "personal",
} as const;

/**
 * Composio's account for each mailbox, by its name or id there (`composio connections list`); a second one is tried when
 * the first one's sign-in fails (the same mailbox).
 */
export const MAIL_ACCOUNTS: Readonly<Record<(typeof MAILBOXES)[number], readonly [string, string?]>> = {
	"contact@example.com": ["contact@example.com"],
	"desk@example.com": ["gmail_account-one"],
	"team@example.org": ["Team@example.org", "gmail_account-two"],
	"spare@example.net": ["gmail_account-three"],
};

/** Your own addresses beside the mailboxes: never someone who waits, never a recipient. */
export const OTHER_ADDRESSES: readonly string[] = ["alias@example.io"];

/** Mailboxes of little weight: at most five new conversations a check. */
export const SMALL_MAILBOXES: readonly string[] = ["spare@example.net"];

/** The username of the one Instagram account that is read. */
export const INSTAGRAM = "work_account";

/** What fnox gets before `get BEEPER_ACCESS_TOKEN`: for a key in a profile, `["-P", "name"]`. */
export const FNOX_ARGS: readonly string[] = [];

/** Composio's account for Todoist, the id of its inbox and the label every task gets. */
export const TODOIST = { account: "todoist_account", inbox: "todoist-inbox-id", label: "action-needed" } as const;

/** Composio's account for Typefully, one for both sets, and Typefully's social set of each side. */
export const TYPEFULLY = { account: "typefully_account", sets: { personal: 100001, company: 100002 } } as const;

/** The Slack channel with leads for posts, and Composio's account for it. */
export const RADAR = { account: "slack_account", channel: "C0000000000" } as const;

/** The folders, from your home folder: your notes, and the folder your company shares. */
const VAULT = ["Documents", "vault"] as const;
const COMPANY = ["Documents", "company"] as const;

/** The file with your rules for replies. It must be there. */
export const REPLY_RULES: readonly string[] = [...VAULT, "Inbox", "Reply queue.md"];

/** For each side: what a draft's title begins with, the folder with the Playbook, the Feedback log and the Post log,
 * where finished pictures go, and files with more voice rules (read when they are there; the Playbook wins). */
export const ACCOUNT_FILES = {
	personal: {
		title: "DAILY",
		folder: [...VAULT, "Projects", "Social content"],
		pictures: (day: string, _slug: string): string[] => [...VAULT, "Attachments", `social-${day}`],
		voice: [] as string[][],
	},
	company: {
		title: "COMPANY DAILY",
		folder: [...COMPANY, "social", "company-daily"],
		pictures: (day: string, slug: string): string[] => [...COMPANY, "social", "company-daily", "visuals", day, slug],
		voice: [] as string[][],
	},
};

/** The brand kit for pictures: its styles, and the logos by the name a design uses. */
export const BRAND_KIT = {
	styles: [...COMPANY, "social", "company-daily", "kit", "brand.css"],
	logos: {
		"logo-black": [...COMPANY, "assets", "brand", "logos", "logo-black.svg"],
		"logo-white": [...COMPANY, "assets", "brand", "logos", "logo-white.png"],
	},
};

/** How posts look on the page. */
export const AUTHORS = {
	personal: { name: "You", handle: "@your_handle", about: "What you do" },
	company: { name: "Company", handle: "@ExampleCo", about: "What your company does" },
};

/** Whose posts the agent writes. */
export const WHOSE_POSTS = {
	personal: "the owner's own accounts: X @your_handle and LinkedIn. The posts are the owner's, in their voice",
	company:
		"the company's accounts: X @ExampleCo and its LinkedIn page. The posts are the company's, for its customers",
};

/** What the agent of the day looks for. */
export const SEARCHES = {
	personal: "news and new tools in your field, changes at X and LinkedIn",
	company: "news about your company's market and customers, reports with real numbers",
};

/** What the agent of the day is told about your own site. */
export const SITE_NOTES = {
	personal: "example.com/blog has guides you may turn into posts of their own.",
	company: "example.com/blog has the company's guides.",
};

/** The pages that agent may always open: your own site's. */
export const OWN_PAGES = /^https:\/\/example\.com(\/[a-z0-9/-]{0,120})?$/;

/** What the agent that draws pictures is told about the brand kit. */
export const KIT_NOTE =
	"The company's kit (brand.css) is loaded: use its variables and classes. Give the outer element its width and height.";

/** And about the logo, by side. */
export const LOGO_NOTES = {
	personal: "These are the owner's own accounts: leave the company logo out, unless the post is about the company.",
	company:
		'Every picture has the logo: <img class="logo" src="{{logo-black}}"> on a light ground, {{logo-white}} on a dark one.',
};

/** What the drafting agent is told beside your rules. */
export const DRAFTING_NOTE =
	"A customer or a partner who writes to contact@example.com or @work_account is a person like any other, also where his rules say that such a reply is handled elsewhere.";

/** Whose replies a lesson is learned from, by Inbox. */
export const INBOX_OF = {
	personal: "their own Inbox: friends, contacts and business partners who write to them",
	company: "the Inbox of their company",
};
