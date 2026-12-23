// A home folder for Content's tests: his files in the forms they have, with made-up lines, and a small brand kit.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BRAND_KIT } from "../../profile.ts";

export const PERSONAL = join("Documents", "vault", "Projects", "Social content");
export const COMPANY = join("Documents", "company", "social", "company-daily");

const FILES: Readonly<Record<string, string>> = {
	[join(PERSONAL, "Playbook.md")]: `# Sam social playbook

## 1. Goal

Followers.

## 7. Rules learned from Sam's feedback (newest first)

- 2026-12-08: **A worked example beats a list of links.**

## 8. Last

Nothing.
`,
	[join(PERSONAL, "Feedback log.md")]: `# Feedback log

Newest first. One entry per decision.

---

- 2026-12-16 · Old topic · X + LinkedIn · approved (no edits) · —
`,
	[join(PERSONAL, "Post log.md")]: `# Post log

**Fields:** date · title · pillar · status · link · source.

---

- 2026-12-21 · Known topic · news · proposed · — · https://news.example/known
`,
	[join(COMPANY, "Playbook.md")]: `# Company playbook

## 8. Rules learned from Sam's feedback (newest first)

- 2026-12-15: **One chart per post.**
`,
	[join(COMPANY, "Feedback log.md")]: `# Company feedback log

Format:
\`- YYYY-MM-DD · #n <title> · APPROVED\`


- 2026-12-08 · #1 Old topic · APPROVED · (no comment)
`,
	[join(COMPANY, "Post log.md")]: `| Date | # | Pillar | Topic | Status | Draft |
|---|---|---|---|---|---|
| 2026-12-22 | 1 | Data | Known topic | proposed | |
`,
	// Where the profile says the kit is.
	[join(...BRAND_KIT.styles)]: ":root { --accent: #7A6AD8; --paper: #F4F4F4; }\n.canvas { position: relative; }\n",
	[join(...BRAND_KIT.logos["logo-black"])]:
		'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><rect width="200" height="60" fill="#0a0"/></svg>',
	[join(...BRAND_KIT.logos["logo-white"])]: "",
};

/** Writes the files below `home`. */
export function makeHome(home: string): void {
	for (const [path, text] of Object.entries(FILES)) {
		mkdirSync(dirname(join(home, path)), { recursive: true });
		writeFileSync(join(home, path), text);
	}
}
