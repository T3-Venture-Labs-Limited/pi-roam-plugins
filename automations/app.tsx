// The app the Automations page was before 0.4: its addresses lead on to the page beside the coding app's sidebar, an
// automation's to its own page there. For someone who can't see the top of this Pi it is still the page itself.

import { Container } from "@earendil-works/elanor-react";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { AppCannotShow, type AppProps, useLinks } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { AutomationsApp } from "./contract.ts";
import { AutomationsPage } from "./page.tsx";
import type { Place } from "./route.ts";
import { inPage, useHome } from "./where.ts";

/** An old address (see the file's head). */
export function OldAddress({ focus, route }: AppProps<Place>) {
	const links = useLinks();
	const home = useHome();
	const { value } = route;
	const known = home !== undefined;
	const thing = focus?.kind === "thing" ? focus : undefined;
	useEffect(() => {
		if (thing !== undefined) links.replace(thing, { kind: "app", app: CodingApp });
		else if (focus === null && home) {
			const { target, to } = inPage(home, value);
			links.replace(target, to);
		}
	}, [thing, focus, home, links, value]);
	if (thing !== undefined || !known || (focus === null && home !== null)) return null;
	if (focus !== null) return <AppCannotShow app={AutomationsApp} target={focus} />;
	return (
		<Container data-automations-app="">
			<AutomationsPage route={route} />
		</Container>
	);
}
