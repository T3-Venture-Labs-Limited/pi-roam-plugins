// Saves without end until it is killed (`fnox-store.test.ts`): the config is its first argument, the copies' folder its
// second.

import { FnoxStore } from "../fnox-store.ts";

const [config, folder] = process.argv.slice(2) as [string, string];
const secrets = new FnoxStore({ config, folder });
process.stdout.write("going\n");
for (let at = 0; ; at++) await secrets.save({ name: "KILLED", value: `value ${at}`, description: "", replace: true });
