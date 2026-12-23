// OpenSpec on the server: a folder's changes for the page beside a session (`planning.ts`), every project for the app
// (`projects.ts`), and the changes pinned to a chat (`pins.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveFeed } from "./feed.ts";
import { servePins } from "./pins.ts";
import { servePlanning } from "./planning.ts";
import { serveProjects } from "./projects.ts";

export default defineFacet((host) => {
	serveFeed(host);
	servePins(host);
	servePlanning(host);
	serveProjects(host);
});
