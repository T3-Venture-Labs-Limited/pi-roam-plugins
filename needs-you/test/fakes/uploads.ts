// Where Typefully takes pictures: keeps how large each was, by its address.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type Uploads = { readonly url: string; readonly got: Map<string, Buffer>; close(): Promise<void> };

export async function startUploads(port = 0): Promise<Uploads> {
	const got = new Map<string, Buffer>();
	const server: Server = createServer((request, response) => {
		const parts: Buffer[] = [];
		request.on("data", (part: Buffer) => parts.push(part));
		request.on("end", () => {
			if (request.method === "PUT") got.set(request.url!.slice(1), Buffer.concat(parts));
			response.writeHead(request.method === "PUT" ? 200 : 405).end();
		});
	});
	await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
	const { port: at } = server.address() as AddressInfo;
	return {
		url: `http://127.0.0.1:${at}`,
		got,
		close: () => new Promise((done) => server.close(() => done())),
	};
}
