import type { LookupAddress } from "node:dns";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from "undici";
import { expect, it, vi } from "vitest";
import { fetchLocalModel, isLocalModelUrl } from "./private-model";

const { lookup } = vi.hoisted(() => ({
	lookup: vi.fn<() => Promise<LookupAddress[]>>(),
}));
vi.mock("node:dns/promises", () => ({ default: { lookup }, lookup }));

it("permits supported local model addresses without accepting reserved non-model destinations", () => {
	expect(isLocalModelUrl("http://host.docker.internal:8888/v1")).toBe(true);
	expect(isLocalModelUrl("http://[fd00::21]:8888/v1")).toBe(true);
	expect(isLocalModelUrl("http://0.0.0.0:8000/v1")).toBe(false);
	expect(isLocalModelUrl("http://169.254.169.254:8000/v1")).toBe(false);
	expect(isLocalModelUrl("http://[fe80::21]:8888/v1")).toBe(false);
});

it("uses a dedicated direct dispatcher and rejects redirects", async () => {
	const capture = vi.fn<typeof fetch>(async () => new Response("{}"));
	await fetchLocalModel("https://models.local/v1/summary", undefined, capture);
	expect(capture).toHaveBeenCalledWith(
		"https://models.local/v1/summary",
		expect.objectContaining({
			dispatcher: expect.anything(),
			redirect: "error",
		}),
	);
});

it("connects directly to the checked Docker address and withholds the payload on mixed DNS answers", async () => {
	const received: Array<{
		host?: string;
		text: string;
		authorization?: string;
	}> = [];
	const server = createServer(async (request, response) => {
		const chunks: Uint8Array[] = [];
		for await (const chunk of request) chunks.push(chunk);
		received.push({
			host: request.headers.host,
			text: Buffer.concat(chunks).toString(),
			authorization: request.headers.authorization,
		});
		const redirect = request.url === "/redirect";
		if (redirect) response.writeHead(307, { location: "/v1/summary" });
		response.end(redirect ? "" : "{}");
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	const previous = getGlobalDispatcher();
	const denied = new MockAgent();
	denied.disableNetConnect();
	setGlobalDispatcher(denied);
	try {
		lookup.mockReset();
		lookup.mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }]);
		const init = {
			method: "POST",
			body: "synthetic input",
			headers: { authorization: "Bearer fixture" },
		};
		await expect(
			fetchLocalModel(
				`http://host.docker.internal:${port}/v1/summary`,
				init,
			).then((response) => response.text()),
		).resolves.toBe("{}");
		expect(lookup).toHaveBeenCalledOnce();
		expect(received).toEqual([
			{
				host: `host.docker.internal:${port}`,
				text: "synthetic input",
				authorization: "Bearer fixture",
			},
		]);

		lookup.mockResolvedValueOnce([
			{ address: "127.0.0.1", family: 4 },
			{ address: "203.0.113.47", family: 4 },
		]);
		await expect(
			fetchLocalModel(`http://mixed.local:${port}/v1/summary`, init),
		).rejects.toMatchObject({
			cause: {
				message: "Background processing requires a private model endpoint",
			},
		});
		expect(received).toHaveLength(1);
		await expect(
			fetchLocalModel(`http://127.0.0.1:${port}/redirect`, init),
		).rejects.toThrow();
		expect(received).toHaveLength(2);
	} finally {
		setGlobalDispatcher(previous);
		await denied.close();
		await new Promise<void>((resolve, reject) =>
			server.close((error) => (error ? reject(error) : resolve())),
		);
	}
});
