import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { HINDSIGHT_ENGINE_COMMIT } from "../../../src/lib/server/services/memory-profile/contracts";

/**
 * Hindsight as the app's client needs it (`hindsight-client.ts`): it accepts any
 * tenant's key, does everything at once, and "extracts" one fact, and one
 * observation of it, from each document through `learn`. No model, no
 * judgement: what Hindsight makes of a chat is Hindsight's own business.
 */
export interface FakeHindsight {
	readonly url: string;
	/** What the app sent to be remembered, in order. */
	retained(): string[];
	stop(): Promise<void>;
}

interface Fact {
	id: string;
	text: string;
	documentId: string;
	saidAt: string;
}

interface Bank {
	config: Record<string, unknown>;
	facts: Fact[];
}

interface RetainedItem {
	content: string;
	document_id: string;
	timestamp: string;
}

async function bodyOf(request: IncomingMessage) {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(chunk as Buffer);
	return chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
}

/** The key is `<version>.<tenant id>.<signature>`; the engine answers with that tenant's schema. */
function capabilitiesFor(request: IncomingMessage) {
	const tenantId = request.headers.authorization?.split(".")[1] ?? "";
	return {
		engine_commit: HINDSIGHT_ENGINE_COMMIT,
		extension: "alfyai-identity-v1",
		tenant_extension: "AlfyTenant",
		tenant_binding: createHash("sha256")
			.update(`alfyai_t_${tenantId.replaceAll("-", "_")}`)
			.digest("hex"),
	};
}

const observationOf = (fact: Fact) => `about-${fact.id}`;

export async function startFakeHindsight(
	learn: (content: string) => string | null,
): Promise<FakeHindsight> {
	const banks = new Map<string, Bank>();
	const retained: string[] = [];

	async function answer(request: IncomingMessage): Promise<unknown> {
		const url = new URL(request.url ?? "/", "http://fake");
		if (url.pathname === "/ext/alfyai/capabilities")
			return capabilitiesFor(request);
		const [, bankId, path = ""] =
			/^\/v1\/default\/banks\/([^/]+)(\/.*)?$/.exec(url.pathname) ?? [];
		if (!bankId) return undefined;
		const call = `${request.method} ${path}`;
		const body = await bodyOf(request);
		if (call === "PATCH /config") {
			const bank = banks.get(bankId) ?? { config: {}, facts: [] };
			Object.assign(bank.config, body.updates);
			banks.set(bankId, bank);
			return {};
		}
		if (call === "GET /operations") return { operations: [] };
		if (call.startsWith("GET /operations/")) return { status: "completed" };
		const bank = banks.get(bankId);
		if (!bank) return undefined;
		switch (call) {
			case "GET /config":
				return { config: bank.config };
			case "POST /consolidate":
				return { operation_id: randomUUID() };
			case "POST /memories": {
				for (const item of body.items as RetainedItem[]) {
					retained.push(item.content);
					const text = learn(item.content);
					bank.facts = bank.facts.filter(
						(fact) => fact.documentId !== item.document_id,
					);
					if (text)
						bank.facts.push({
							id: randomUUID(),
							text,
							documentId: item.document_id,
							saidAt: item.timestamp,
						});
				}
				return { operation_id: body.operation_id };
			}
			case "GET /memories/list": {
				const items = bank.facts.flatMap((fact) => [
					{
						id: fact.id,
						text: fact.text,
						fact_type: "world",
						document_id: fact.documentId,
						mentioned_at: fact.saidAt,
						consolidated_at: fact.saidAt,
					},
					{
						id: observationOf(fact),
						text: fact.text,
						fact_type: "observation",
						source_memory_ids: [fact.id],
					},
				]);
				const offset = Number(url.searchParams.get("offset"));
				return {
					items: items.slice(offset, offset + 100),
					total: items.length,
					offset,
				};
			}
			case "POST /memories/recall":
				return {
					results: bank.facts.map((fact) => ({
						id: observationOf(fact),
						text: fact.text,
						type: "observation",
						source_fact_ids: [fact.id],
					})),
				};
			case "DELETE ":
				banks.delete(bankId);
				return {};
			default: {
				const [, documentId] = /^DELETE \/documents\/(.+)$/.exec(call) ?? [];
				if (!documentId) return undefined;
				bank.facts = bank.facts.filter(
					(fact) => fact.documentId !== decodeURIComponent(documentId),
				);
				return {};
			}
		}
	}

	const reply = (response: ServerResponse, status: number, body: unknown) => {
		response.writeHead(status, { "content-type": "application/json" });
		response.end(JSON.stringify(body));
	};
	const server = createServer((request, response) => {
		answer(request).then(
			(body) =>
				body === undefined
					? reply(response, 404, { detail: "not found" })
					: reply(response, 200, body),
			() => reply(response, 500, { detail: "the fake failed" }),
		);
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address() as AddressInfo;
	return {
		url: `http://127.0.0.1:${port}`,
		retained: () => [...retained],
		stop: () =>
			new Promise((resolve) => {
				server.closeAllConnections();
				server.close(() => resolve());
			}),
	};
}
