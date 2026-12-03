// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	parseDocument,
	serializeDocument,
} from "$lib/shared/artifact-document/blocks";
import {
	type ArtifactChange,
	acknowledgeCanvasReview,
	applyArtifactOps,
	askAlfyInComment,
	createArtifactComment,
	deleteArtifact,
	downloadAppAsHtml,
	exportArtifactDocument,
	fetchArtifact,
	fetchArtifactHistory,
	fetchArtifactVersionBody,
	fetchArtifactVersions,
	fetchCanvasChatBlocks,
	fetchCanvasReviewState,
	fetchConversationArtifacts,
	nameArtifactVersion,
	readAppValue,
	refreshCanvasBlock,
	regenerateApp,
	regenerateDeletedArtifact,
	resolveArtifactComment,
	restoreArtifactVersion,
	saveArtifactBody,
	saveDocumentTabs,
	searchCanvasWeb,
	subscribeArtifactChanges,
	toggleDocumentTask,
	VersionRestoreRefusedError,
	writeAppValue,
} from "./artifacts";

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

describe("artifacts client API", () => {
	it("fetches one artifact's detail, versions and comments, leaving the wire-level ok behind", async () => {
		const detail = {
			artifact: { id: "artifact-1", kind: "document", title: "Weekend" },
			versions: [],
			comments: [],
		};
		// Ruling 49: the route answers { ok: true, artifact, versions, comments }.
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true, ...detail }));

		const result = await fetchArtifact("artifact-1", undefined, fetchMock);
		expect(result).toEqual(detail);
		expect(result).not.toHaveProperty("ok");
		expect(fetchMock).toHaveBeenCalledWith("/api/artifacts/artifact-1");
	});

	// The default ownership scope hides an incognito conversation's own
	// artifacts (see ArtifactScopeOptions), so opening one from inside its
	// own chat needs the conversation id widened into scope, the same way
	// `fetchConversationArtifacts` already carries it. The server only
	// widens the scope to a conversation the caller owns, so sending it is
	// always safe for a non-incognito chat too.
	it("carries the current conversation id as a query parameter, so an incognito artifact stays in scope", async () => {
		const payload = {
			artifact: { id: "artifact-1", kind: "document", title: "Weekend" },
			versions: [],
			comments: [],
		};
		const fetchMock = vi.fn(async () => jsonResponse(payload));

		await fetchArtifact("artifact-1", "conv 1/2", fetchMock);

		expect(fetchMock).toHaveBeenCalledWith(
			"/api/artifacts/artifact-1?conversationId=conv%201%2F2",
		);
	});

	it("omits the query parameter entirely when no conversation id is given", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({ artifact: {}, versions: [], comments: [] }),
		);

		await fetchArtifact("artifact-1", null, fetchMock);

		expect(fetchMock).toHaveBeenCalledWith("/api/artifacts/artifact-1");
	});

	it("throws on a failed response, surfacing the family's 404 status", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: false, reason: "not_found" }, 404),
		);

		// The panel maps ANY caught error to its own artifacts.error.load
		// copy rather than trusting the message text (readErrorPayload has no
		// special case for the family's `reason` field, and does not need
		// one): this proves the request rejects with the right status, which
		// is what a caller actually branches on.
		await expect(
			fetchArtifact("missing", undefined, fetchMock),
		).rejects.toMatchObject({
			status: 404,
		});
	});

	it("falls back to the caller's message on an empty error body", async () => {
		const fetchMock = vi.fn(async () => new Response(null, { status: 500 }));

		await expect(
			fetchArtifact("artifact-1", undefined, fetchMock),
		).rejects.toThrow("Failed to open this item");
	});

	it("fetches a conversation's artifacts, unwrapping the list", async () => {
		const artifacts = [
			{ id: "artifact-2", kind: "document", title: "Newer" },
			{ id: "artifact-1", kind: "file", title: "Older" },
		];
		// Ruling 49: the route answers { ok: true, artifacts }; _unwrapList reads
		// only the `artifacts` key, so the sibling `ok` is simply ignored.
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true, artifacts }));

		await expect(
			fetchConversationArtifacts("conv-1", fetchMock),
		).resolves.toEqual(artifacts);
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/artifacts?conversationId=conv-1",
		);
	});

	it("returns an empty list rather than throwing when the field is missing", async () => {
		const fetchMock = vi.fn(async () => jsonResponse({}));

		await expect(
			fetchConversationArtifacts("conv-1", fetchMock),
		).resolves.toEqual([]);
	});

	describe("fetchCanvasChatBlocks", () => {
		const listing = {
			files: [],
			apps: [],
			maps: [],
			charts: [],
			diagrams: [],
			photos: [],
			searches: [],
		};

		it("asks for what the board's chat has, and leaves the wire-level ok behind", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: true, ...listing }),
			);

			const result = await fetchCanvasChatBlocks("board-1", null, fetchMock);

			expect(result).toEqual(listing);
			expect(result).not.toHaveProperty("ok");
			expect(fetchMock).toHaveBeenCalledWith(
				"/api/artifacts/board-1/chat-blocks",
			);
		});

		it("names the conversation the panel is showing, so an incognito chat's own board resolves (ruling 51)", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: true, ...listing }),
			);

			await fetchCanvasChatBlocks("board 1", "conv 1/2", fetchMock);

			expect(fetchMock).toHaveBeenCalledWith(
				"/api/artifacts/board%201/chat-blocks?conversationId=conv%201%2F2",
			);
		});

		it("throws when the board is out of reach, so the menu can say it could not look", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: false, reason: "not_found" }, 404),
			);
			await expect(
				fetchCanvasChatBlocks("board-1", null, fetchMock),
			).rejects.toThrow();
		});

		it("fills a group the answer leaves out with nothing, never with undefined", async () => {
			const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
			await expect(
				fetchCanvasChatBlocks("board-1", null, fetchMock),
			).resolves.toEqual(listing);
		});
	});

	describe("refreshCanvasBlock", () => {
		const DATA = {
			kind: "liveweb",
			query: "cork weather",
			sources: [],
			fetchedAt: 1,
		};

		it("asks the server to re-run a block's own stored query: a bare POST that names the board and the block and carries nothing else", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: true, nodeId: "web-1", data: DATA }),
			);

			const result = await refreshCanvasBlock(
				"board-1",
				"web-1",
				null,
				fetchMock,
			);

			expect(result).toEqual({ ok: true, nodeId: "web-1", data: DATA });
			const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
			expect(url).toBe("/api/artifacts/board-1/blocks/web-1/refresh");
			expect(init.method).toBe("POST");
			// Nothing of the client's is sent: the query is the stored one, and a
			// request with no body is one the server sees end if the tab goes away.
			expect(init.body).toBeUndefined();
			expect(init.headers).toBeUndefined();
		});

		it("names the conversation the panel is showing, and encodes both ids", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: true, nodeId: "web/1", data: DATA }),
			);

			await refreshCanvasBlock("board 1", "web/1", "conv 1/2", fetchMock);

			expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe(
				"/api/artifacts/board%201/blocks/web%2F1/refresh?conversationId=conv%201%2F2",
			);
		});

		it("hands the abort signal to the request, so a block that goes away stops the search", async () => {
			const controller = new AbortController();
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: true, nodeId: "web-1", data: DATA }),
			);

			await refreshCanvasBlock(
				"board-1",
				"web-1",
				null,
				fetchMock,
				controller.signal,
			);

			expect(
				((fetchMock.mock.calls[0] as unknown[])[1] as RequestInit).signal,
			).toBe(controller.signal);
		});

		it("answers each refusal as a value, by its reason", async () => {
			const cases: [number, string, string][] = [
				[404, "not_found", "not_found"],
				[422, "not_refreshable", "not_refreshable"],
				[422, "refresh_failed", "refresh_failed"],
				[422, "no_results", "no_results"],
				[429, "rate_limited", "rate_limited"],
			];
			for (const [status, reason, expected] of cases) {
				const fetchMock = vi.fn(async () =>
					jsonResponse({ ok: false, reason }, status),
				);
				await expect(
					refreshCanvasBlock("board-1", "web-1", null, fetchMock),
				).resolves.toEqual({ ok: false, reason: expected });
			}
		});

		it("says the refresh failed for an answer it cannot read or a request that did not arrive, but lets an abort through", async () => {
			const unreadable = vi.fn(
				async () => new Response("<html>bad gateway</html>", { status: 502 }),
			);
			await expect(
				refreshCanvasBlock("board-1", "web-1", null, unreadable),
			).resolves.toEqual({ ok: false, reason: "refresh_failed" });

			const offline = vi.fn(async () => {
				throw new TypeError("Failed to fetch");
			});
			await expect(
				refreshCanvasBlock("board-1", "web-1", null, offline),
			).resolves.toEqual({ ok: false, reason: "refresh_failed" });

			const controller = new AbortController();
			controller.abort();
			const aborted = vi.fn(async () => {
				throw new DOMException("aborted", "AbortError");
			});
			await expect(
				refreshCanvasBlock(
					"board-1",
					"web-1",
					null,
					aborted,
					controller.signal,
				),
			).rejects.toMatchObject({ name: "AbortError" });
		});

		it("never reports a version: a refresh writes nothing, the board's own save does", async () => {
			const seen: unknown[] = [];
			const stop = subscribeArtifactChanges((change) => seen.push(change));
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: true, nodeId: "web-1", data: DATA, version: 9 }),
			);
			await refreshCanvasBlock("board-1", "web-1", null, fetchMock);
			stop();
			expect(seen).toEqual([]);
		});
	});

	describe("searchCanvasWeb", () => {
		const DATA = {
			kind: "liveweb",
			query: "cork weather",
			sources: [],
			fetchedAt: 1,
		};

		it("posts the query to the board's live-web route as JSON and answers the snapshot to place", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: true, data: DATA }),
			);

			const result = await searchCanvasWeb(
				"board-1",
				"cork weather",
				"conv-1",
				fetchMock,
			);

			expect(result).toEqual({ ok: true, data: DATA });
			const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
			expect(url).toBe(
				"/api/artifacts/board-1/blocks/liveweb?conversationId=conv-1",
			);
			expect(init.method).toBe("POST");
			expect(JSON.parse(String(init.body))).toEqual({ query: "cork weather" });
		});

		it("keeps the query out of the address, where a server log would read it", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: true, data: DATA }),
			);
			await searchCanvasWeb("board-1", "secret plan", null, fetchMock);
			expect(String((fetchMock.mock.calls[0] as unknown[])[0])).not.toContain(
				"secret",
			);
		});

		it("answers each refusal as a value, and an unreadable answer as a failed search", async () => {
			for (const [status, reason] of [
				[404, "not_found"],
				[422, "refresh_failed"],
				[422, "no_results"],
				[422, "invalid_query"],
				[429, "rate_limited"],
			] as const) {
				const fetchMock = vi.fn(async () =>
					jsonResponse({ ok: false, reason }, status),
				);
				await expect(
					searchCanvasWeb("board-1", "q", null, fetchMock),
				).resolves.toEqual({ ok: false, reason });
			}
			const unreadable = vi.fn(
				async () => new Response("nope", { status: 500 }),
			);
			await expect(
				searchCanvasWeb("board-1", "q", null, unreadable),
			).resolves.toEqual({ ok: false, reason: "refresh_failed" });
		});
	});

	describe("readAppValue / writeAppValue", () => {
		it("reads the parsed body on a NON-2xx status instead of throwing, so the reason survives", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: false, reason: "not_found" }, 404),
			);

			await expect(
				readAppValue("app-1", "k", undefined, fetchMock),
			).resolves.toEqual({
				ok: false,
				reason: "not_found",
			});
			expect(fetchMock.mock.calls[0][0]).toBe(
				"/api/artifacts/app-1/app/kv?key=k",
			);
		});

		it("posts { key, value } for a write and reads the reason on a refusal", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: false, reason: "too_large" }, 413),
			);

			await expect(
				writeAppValue("app-1", "k", { a: 1 }, undefined, fetchMock),
			).resolves.toEqual({ ok: false, reason: "too_large" });

			const [, init] = fetchMock.mock.calls[0];
			expect(JSON.parse((init as RequestInit).body as string)).toEqual({
				key: "k",
				value: { a: 1 },
			});
		});

		it("appends conversationId to the read URL when given one, to widen scope for an incognito conversation's own App", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: true, value: 1 }),
			);

			await readAppValue("app-1", "k", "conv-1", fetchMock);

			expect(fetchMock.mock.calls[0][0]).toBe(
				"/api/artifacts/app-1/app/kv?key=k&conversationId=conv-1",
			);
		});

		it("appends conversationId to the write URL when given one, and leaves the body as { key, value }", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: true }),
			);

			await writeAppValue("app-1", "k", { a: 1 }, "conv-1", fetchMock);

			expect(fetchMock.mock.calls[0][0]).toBe(
				"/api/artifacts/app-1/app/kv?conversationId=conv-1",
			);
			const [, init] = fetchMock.mock.calls[0];
			expect(JSON.parse((init as RequestInit).body as string)).toEqual({
				key: "k",
				value: { a: 1 },
			});
		});

		// RV-2A. postMessage's structured clone carries a BigInt and a cycle
		// into the parent intact; JSON cannot encode either. The contract
		// promises such a set is refused as not_serialisable (the frame's own
		// localised "cannot be saved" line), not left to time out.
		it("refuses a BigInt or a cyclic value as not_serialisable, without a request", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: true }),
			);
			const cyclic: Record<string, unknown> = { name: "loop" };
			cyclic.self = cyclic;

			await expect(
				writeAppValue("app-1", "k", 10n, null, fetchMock),
			).resolves.toEqual({ ok: false, reason: "not_serialisable" });
			await expect(
				writeAppValue("app-1", "k", cyclic, null, fetchMock),
			).resolves.toEqual({ ok: false, reason: "not_serialisable" });
			expect(fetchMock).not.toHaveBeenCalled();
		});
	});

	describe("regenerateApp", () => {
		it("posts prompt and expectVersion, and returns the parsed body on success", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({
					ok: true,
					version: 2,
					title: "Split",
					verification: { checked: false },
				}),
			);

			const result = await regenerateApp(
				"app-1",
				"add a currency switch",
				1,
				null,
				fetchMock,
			);

			expect(result).toEqual({
				ok: true,
				version: 2,
				title: "Split",
				verification: { checked: false },
			});
			const [url, init] = fetchMock.mock.calls[0];
			expect(url).toBe("/api/artifacts/app-1/app/regenerate");
			expect(JSON.parse((init as RequestInit).body as string)).toEqual({
				prompt: "add a currency switch",
				expectVersion: 1,
				conversationId: null,
			});
		});

		// RV-2A (ruling 51): the regenerate route widens its scope from the
		// body's conversationId, exactly as the download route does.
		it("sends the panel's conversationId in the body, so an incognito conversation's own App resolves", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({
					ok: true,
					version: 2,
					title: "Split",
					verification: { checked: false },
				}),
			);

			await regenerateApp(
				"app-1",
				"add a currency switch",
				1,
				"conv-incognito",
				fetchMock,
			);

			const [, init] = fetchMock.mock.calls[0];
			expect(JSON.parse((init as RequestInit).body as string)).toEqual({
				prompt: "add a currency switch",
				expectVersion: 1,
				conversationId: "conv-incognito",
			});
		});

		it("a 409 keeps returning the version, so the caller can offer to retry with the same prompt", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse(
					{ ok: false, reason: "version_conflict", version: 4 },
					409,
				),
			);

			await expect(
				regenerateApp("app-1", "add a currency switch", 1, null, fetchMock),
			).resolves.toEqual({ ok: false, reason: "version_conflict", version: 4 });
		});
	});

	describe("downloadAppAsHtml", () => {
		it("posts only the conversation id — never an html field the client could have composed", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: true, job: { id: "job-1" }, reused: false }, 202),
			);

			const result = await downloadAppAsHtml("app-1", "conv-1", fetchMock);

			expect(result).toEqual({ ok: true, job: { id: "job-1" }, reused: false });
			const [url, init] = fetchMock.mock.calls[0];
			expect(url).toBe("/api/artifacts/app-1/app/download");
			const body = JSON.parse((init as RequestInit).body as string);
			expect(Object.keys(body)).toEqual(["conversationId"]);
			expect(body.conversationId).toBe("conv-1");
		});

		it("reads the refusal reason for a project-linked App with no conversation", async () => {
			const fetchMock = vi.fn(async (..._args: unknown[]) =>
				jsonResponse({ ok: false, reason: "conversation_required" }, 422),
			);

			await expect(
				downloadAppAsHtml("app-1", null, fetchMock),
			).resolves.toEqual({
				ok: false,
				reason: "conversation_required",
			});
		});
	});

	describe("versions (Slice 1, T6)", () => {
		it("fetches the version list, newest first as the server sends them", async () => {
			const versions = [
				{
					id: "v2",
					versionNumber: 2,
					author: "user",
					summary: "Edit",
					createdAt: 2,
				},
				{
					id: "v1",
					versionNumber: 1,
					author: "alfy",
					summary: "First draft",
					createdAt: 1,
				},
			];
			const fetchMock = vi.fn(async () => jsonResponse({ ok: true, versions }));

			await expect(
				fetchArtifactVersions("artifact-1", "conv-1", fetchMock),
			).resolves.toEqual(versions);
			expect(fetchMock).toHaveBeenCalledWith(
				"/api/artifacts/artifact-1/versions?conversationId=conv-1",
			);
		});

		it("fetches one version's stored body", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: true, body: "# Weekend\n\nOld text." }),
			);

			await expect(
				fetchArtifactVersionBody("artifact-1", "version-1", null, fetchMock),
			).resolves.toBe("# Weekend\n\nOld text.");
			expect(fetchMock).toHaveBeenCalledWith(
				"/api/artifacts/artifact-1/versions/version-1",
			);
		});

		it("restores a version and returns its version number", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: true, version: 4 }),
			);

			await expect(
				restoreArtifactVersion("artifact-1", "version-1", "conv-1", fetchMock),
			).resolves.toBe(4);
			expect(fetchMock).toHaveBeenCalledWith(
				"/api/artifacts/artifact-1/versions/version-1/restore?conversationId=conv-1",
				expect.objectContaining({ method: "POST" }),
			);
		});

		it("throws on a failed restore", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: false, reason: "no_body" }, 400),
			);

			await expect(
				restoreArtifactVersion("artifact-1", "version-1", null, fetchMock),
			).rejects.toThrow();
		});

		// RV-V I-2: an App version the contract audit forbids is refused by the server
		// (ruling 58); the page words it, so the refusal reaches it by its reason.
		it("throws the documented refusal for an App version that can no longer run, by its reason", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: false, reason: "not_runnable" }, 422),
			);

			await expect(
				restoreArtifactVersion("artifact-1", "version-1", null, fetchMock),
			).rejects.toMatchObject({
				name: "VersionRestoreRefusedError",
				reason: "not_runnable",
			});
		});
	});

	describe("saveArtifactBody (Slice 1, T7)", () => {
		it.each([
			["ordinary text", true],
			["á".repeat(34_000), false],
		])(
			"uses keepalive only when the encoded request fits",
			async (body, keepalive) => {
				const fetchMock = vi
					.fn()
					.mockResolvedValue(
						new Response(JSON.stringify({ ok: true, version: 3 })),
					);
				await saveArtifactBody("artifact-1", body, 2, null, fetchMock, {
					keepalive: true,
				});
				const request = fetchMock.mock.calls[0][1] as RequestInit;
				expect(request.keepalive ?? false).toBe(keepalive);
				expect(JSON.parse(String(request.body))).toEqual({
					body,
					expectVersion: 2,
				});
			},
		);

		it("PATCHes the body route and returns the new version on success", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: true, version: 3 }),
			);

			const result = await saveArtifactBody(
				"artifact-1",
				"New text.",
				2,
				"conv-1",
				fetchMock,
			);

			expect(result).toEqual({ ok: true, version: 3 });
			expect(fetchMock).toHaveBeenCalledWith(
				"/api/artifacts/artifact-1/body?conversationId=conv-1",
				expect.objectContaining({
					method: "PATCH",
					body: JSON.stringify({ body: "New text.", expectVersion: 2 }),
				}),
			);
		});

		it("never throws on a documented refusal — the caller decides what it means", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: false, reason: "version_conflict" }, 409),
			);

			await expect(
				saveArtifactBody("artifact-1", "New text.", 2, null, fetchMock),
			).resolves.toEqual({ ok: false, reason: "version_conflict" });
		});

		it("omits expectVersion from the body when not given", async () => {
			const fetchMock = vi.fn(
				async (_input: RequestInfo | URL, _init?: RequestInit) =>
					jsonResponse({ ok: true, version: 1 }),
			);

			await saveArtifactBody("artifact-1", "Text.", undefined, null, fetchMock);

			const call = fetchMock.mock.calls[0]?.[1];
			expect(JSON.parse(String(call?.body))).toEqual({ body: "Text." });
		});

		it("passes on what the server had to leave out of a board save", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({
					ok: true,
					version: 3,
					bodyHash: "h",
					dropped: { nodes: 1, edges: 0, annotations: 2 },
				}),
			);
			const result = await saveArtifactBody(
				"artifact-1",
				"{}",
				2,
				null,
				fetchMock,
			);
			expect(result).toEqual({
				ok: true,
				version: 3,
				bodyHash: "h",
				dropped: { nodes: 1, edges: 0, annotations: 2 },
			});
		});
	});

	describe("saveDocumentTabs (Slice 1, T9)", () => {
		it("PATCHes the SAME body route with a tabs field and the current markdown", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: true, version: 5 }),
			);
			const tabs = [
				{ id: "t1", title: "Plan", startBlockId: "p1" },
				{ id: "t2", title: "Budget", startBlockId: "p2" },
			];

			const result = await saveDocumentTabs(
				"artifact-1",
				tabs,
				"Current text.",
				4,
				"conv-1",
				fetchMock,
			);

			expect(result).toEqual({ ok: true, version: 5 });
			expect(fetchMock).toHaveBeenCalledWith(
				"/api/artifacts/artifact-1/body?conversationId=conv-1",
				expect.objectContaining({
					method: "PATCH",
					body: JSON.stringify({
						body: "Current text.",
						tabs,
						expectVersion: 4,
					}),
				}),
			);
		});

		it("never throws on a documented refusal, matching saveArtifactBody's own contract", async () => {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: false, reason: "too_large" }, 413),
			);

			await expect(
				saveDocumentTabs("artifact-1", [], "Text.", undefined, null, fetchMock),
			).resolves.toEqual({ ok: false, reason: "too_large" });
		});
	});

	describe("toggleDocumentTask (T9.7 — the chat card's tick, through the SAME patch path)", () => {
		function taskDetail(overrides: Record<string, unknown> = {}) {
			const body = serializeDocument(parseDocument("- [ ] Charger").blocks);
			const blockId = parseDocument(body, { mint: false }).blocks[0].id;
			return {
				body,
				blockId,
				artifact: {
					id: "doc-1",
					kind: "document",
					title: "Packing",
					body,
					versionNumber: 3,
					...overrides,
				},
			};
		}

		it("fetches the current body, toggles it through applyPatchSet, and saves through the body route", async () => {
			const { blockId, artifact } = taskDetail();
			const fetchMock = vi
				.fn()
				.mockResolvedValueOnce(
					jsonResponse({ ok: true, artifact, versions: [], comments: [] }),
				)
				.mockResolvedValueOnce(jsonResponse({ ok: true, version: 4 }));

			const result = await toggleDocumentTask(
				"doc-1",
				blockId,
				true,
				"conv-1",
				fetchMock,
			);

			expect(result).toEqual({ ok: true, version: 4 });
			expect(fetchMock).toHaveBeenNthCalledWith(
				1,
				"/api/artifacts/doc-1?conversationId=conv-1",
			);
			const saveCall = fetchMock.mock.calls[1];
			expect(saveCall[0]).toBe(
				"/api/artifacts/doc-1/body?conversationId=conv-1",
			);
			const savedPayload = JSON.parse(String(saveCall[1].body));
			expect(savedPayload.expectVersion).toBe(3);
			// The SAME canonical form the parser/serializer produce for a
			// checked task — never a hand-rolled string replace.
			expect(savedPayload.body).toBe(
				serializeDocument(
					parseDocument(`<!--b:${blockId}-->\n- [x] Charger`, {
						mint: false,
					}).blocks,
				),
			);
		});

		it("is block_not_found (and never calls save) when the block no longer exists", async () => {
			const fetchMock = vi.fn().mockResolvedValueOnce(
				jsonResponse({
					ok: true,
					artifact: {
						id: "doc-1",
						kind: "document",
						title: "Packing",
						body: "Nothing here.",
						versionNumber: 1,
					},
					versions: [],
					comments: [],
				}),
			);

			const result = await toggleDocumentTask(
				"doc-1",
				"missing-block",
				true,
				null,
				fetchMock,
			);

			expect(result).toEqual({ ok: false, reason: "block_not_found" });
			expect(fetchMock).toHaveBeenCalledTimes(1);
		});

		it("is not_found when the artifact itself cannot be read", async () => {
			const fetchMock = vi
				.fn()
				.mockResolvedValueOnce(
					jsonResponse({ ok: false, reason: "not_found" }, 404),
				);

			const result = await toggleDocumentTask(
				"doc-1",
				"b1",
				true,
				null,
				fetchMock,
			);

			expect(result).toEqual({ ok: false, reason: "not_found" });
		});

		it("passes through the body route's own refusal (e.g. a version conflict)", async () => {
			const { blockId, artifact } = taskDetail();
			const fetchMock = vi
				.fn()
				.mockResolvedValueOnce(
					jsonResponse({ ok: true, artifact, versions: [], comments: [] }),
				)
				.mockResolvedValueOnce(
					jsonResponse({ ok: false, reason: "version_conflict" }, 409),
				);

			const result = await toggleDocumentTask(
				"doc-1",
				blockId,
				true,
				null,
				fetchMock,
			);

			expect(result).toEqual({ ok: false, reason: "version_conflict" });
		});
	});
});

const TEXT_ANCHOR = {
	kind: "text" as const,
	blockId: "p1",
	quote: "flight",
	prefix: "Book the ",
	suffix: ".",
};

describe("createArtifactComment", () => {
	it("posts the anchor and body, and returns the created comment", async () => {
		const comment = {
			id: "comment-1",
			artifactId: "artifact-1",
			parentId: null,
			anchor: TEXT_ANCHOR,
			author: "user",
			body: "Too early?",
			status: "open",
			createdAt: 1,
			replies: [],
		};
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true, comment }));

		const result = await createArtifactComment(
			"artifact-1",
			TEXT_ANCHOR,
			"Too early?",
			undefined,
			null,
			fetchMock,
		);

		expect(result).toEqual(comment);
		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/api/artifacts/artifact-1/comments");
		expect(JSON.parse(String(init.body))).toEqual({
			anchor: TEXT_ANCHOR,
			body: "Too early?",
		});
	});

	it("carries parentId for a reply, and the conversation id in the query", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({
				ok: true,
				comment: {
					id: "comment-2",
					artifactId: "artifact-1",
					parentId: "comment-1",
					anchor: null,
					author: "user",
					body: "Moved it to ten.",
					status: "open",
					createdAt: 2,
					replies: [],
				},
			}),
		);

		await createArtifactComment(
			"artifact-1",
			null,
			"Moved it to ten.",
			"comment-1",
			"conv 1/2",
			fetchMock,
		);

		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe(
			"/api/artifacts/artifact-1/comments?conversationId=conv%201%2F2",
		);
		expect(JSON.parse(String(init.body))).toEqual({
			anchor: null,
			body: "Moved it to ten.",
			parentId: "comment-1",
		});
	});

	it("throws (via requestJson) on a refused comment, never swallowing the failure", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: false, reason: "invalid_request" }, 400),
		);

		await expect(
			createArtifactComment(
				"artifact-1",
				TEXT_ANCHOR,
				"",
				undefined,
				null,
				fetchMock,
			),
		).rejects.toThrow();
	});
});

describe("resolveArtifactComment", () => {
	it("posts { resolved } to the comment's own resolve route", async () => {
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));

		await resolveArtifactComment(
			"artifact-1",
			"comment-1",
			true,
			null,
			fetchMock,
		);

		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/api/artifacts/artifact-1/comments/comment-1/resolve");
		expect(JSON.parse(String(init.body))).toEqual({ resolved: true });
	});
});

describe("askAlfyInComment", () => {
	it("posts to the alfy route and returns the outcome shape untouched by ok", async () => {
		const reply = {
			id: "comment-2",
			artifactId: "artifact-1",
			parentId: "comment-1",
			anchor: null,
			author: "alfy",
			body: "Changed it.",
			status: "open",
			createdAt: 2,
			replies: [],
		};
		const fetchMock = vi.fn(async () =>
			jsonResponse({
				ok: true,
				outcome: "applied",
				applied: 1,
				refused: 0,
				version: 3,
				reply,
			}),
		);

		const result = await askAlfyInComment(
			"artifact-1",
			"comment-1",
			"conv-1",
			fetchMock,
		);

		expect(result).toEqual({
			outcome: "applied",
			applied: 1,
			refused: 0,
			version: 3,
			reply,
		});
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/artifacts/artifact-1/comments/comment-1/alfy?conversationId=conv-1",
			expect.objectContaining({ method: "POST" }),
		);
	});

	it("throws on a 404/504 rather than returning a fake outcome", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: false, reason: "not_found" }, 404),
		);

		await expect(
			askAlfyInComment("artifact-1", "comment-1", null, fetchMock),
		).rejects.toThrow();
	});
});

describe("exportArtifactDocument", () => {
	it("posts the format and returns the created job, never throwing on success", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: true, job: { id: "job-1" } }),
		);

		const result = await exportArtifactDocument(
			"artifact-1",
			"pdf",
			"conv-1",
			fetchMock,
		);

		expect(result).toEqual({ ok: true, job: { id: "job-1" } });
		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/api/artifacts/artifact-1/export?conversationId=conv-1");
		expect(JSON.parse(String(init.body))).toEqual({ format: "pdf" });
	});

	// Mirrors saveArtifactBody (T7.3/T7.10): a documented refusal is a normal
	// return value, never a thrown ApiError, so the sheet can react to it.
	it("never throws on a documented refusal — returns { ok: false, reason }", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: false, reason: "source_too_large" }, 422),
		);

		await expect(
			exportArtifactDocument("artifact-1", "pdf", null, fetchMock),
		).resolves.toEqual({ ok: false, reason: "source_too_large" });
	});

	it("answers not_found rather than throwing when the response has no JSON body at all", async () => {
		const fetchMock = vi.fn(async () => new Response(null, { status: 500 }));

		await expect(
			exportArtifactDocument("artifact-1", "markdown", null, fetchMock),
		).resolves.toEqual({ ok: false, reason: "not_found" });
	});
});

// Wave 2.5 polish G1-B: one version number everywhere. Every response that
// carries an artifact's current version is announced to whoever subscribed
// (the chat page), so no surface has to keep its own stale copy. Polish G2-A
// adds the time of the change to the same announcement, and a deletion to the
// same channel.
describe("version announcements", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	function listen() {
		const heard: Array<[string, number]> = [];
		const changes: ArtifactChange[] = [];
		const unsubscribe = subscribeArtifactChanges((change) => {
			changes.push(change);
			if (change.type === "version") {
				heard.push([change.artifactId, change.version]);
			}
		});
		return { heard, changes, unsubscribe };
	}

	it("carries the artifact's own updatedAt when a fetch reports it", async () => {
		const { changes, unsubscribe } = listen();
		const fetchMock = vi.fn(async () =>
			jsonResponse({
				ok: true,
				artifact: { id: "artifact-1", versionNumber: 7, updatedAt: 1234 },
				versions: [],
				comments: [],
			}),
		);
		await fetchArtifact("artifact-1", null, fetchMock);
		unsubscribe();
		expect(changes).toEqual([
			{
				type: "version",
				artifactId: "artifact-1",
				version: 7,
				updatedAt: 1234,
			},
		]);
	});

	it("stamps a successful write with the moment it was acknowledged", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-09-29T10:00:00.000Z"));
		const { changes, unsubscribe } = listen();
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true, version: 4 }));
		await saveArtifactBody("artifact-1", "Text.", 3, null, fetchMock);
		await restoreArtifactVersion("artifact-1", "version-1", null, fetchMock);
		unsubscribe();
		const stamp = new Date("2026-09-29T10:00:00.000Z").getTime();
		expect(changes).toEqual([
			{
				type: "version",
				artifactId: "artifact-1",
				version: 4,
				updatedAt: stamp,
				author: "user",
				kind: "user_edit",
			},
			{
				type: "version",
				artifactId: "artifact-1",
				version: 4,
				updatedAt: stamp,
				author: "user",
				kind: "restore",
			},
		]);
	});

	// RV-V M-8: an App rebuild's toast Undo is a restore the server writes as the Undo
	// of Alfy's change, and the header must say that at once, not "Edited by you".
	it("announces a restore as the kind the server says it wrote", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-09-29T10:00:00.000Z"));
		const { changes, unsubscribe } = listen();
		const fetchMock = vi.fn(async () =>
			jsonResponse({
				ok: true,
				version: 3,
				versionId: "row-3",
				kind: "undo_alfy_change",
			}),
		);
		await restoreArtifactVersion("artifact-1", "version-1", null, fetchMock, {
			expectVersion: 2,
			undoOf: 2,
		});
		unsubscribe();
		expect(changes).toEqual([
			{
				type: "version",
				artifactId: "artifact-1",
				version: 3,
				updatedAt: new Date("2026-09-29T10:00:00.000Z").getTime(),
				author: "user",
				kind: "undo_alfy_change",
			},
		]);
	});

	it("says nothing about time for a version list, whose newest row is not the artifact's own updatedAt", async () => {
		const { changes, unsubscribe } = listen();
		const fetchMock = vi.fn(async () =>
			jsonResponse({
				ok: true,
				versions: [
					{
						id: "b",
						versionNumber: 5,
						author: "user",
						summary: "",
						createdAt: 2,
					},
				],
			}),
		);
		await fetchArtifactVersions("artifact-1", null, fetchMock);
		unsubscribe();
		expect(changes).toEqual([
			{
				type: "version",
				artifactId: "artifact-1",
				version: 5,
				updatedAt: null,
				author: "user",
			},
		]);
	});

	it("announces a deletion once the server has removed the item", async () => {
		const { changes, unsubscribe } = listen();
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
		await expect(
			deleteArtifact("artifact-1", "conv-1", fetchMock),
		).resolves.toEqual({ ok: true, alreadyGone: false });
		unsubscribe();
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/artifacts/artifact-1?conversationId=conv-1",
			{
				method: "DELETE",
			},
		);
		expect(changes).toEqual([{ type: "deleted", artifactId: "artifact-1" }]);
	});

	it("treats a 404 as already gone: announced as deleted, so an open card flips at once", async () => {
		const { changes, unsubscribe } = listen();
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: false, reason: "not_found" }, 404),
		);
		await expect(
			deleteArtifact("artifact-1", null, fetchMock),
		).resolves.toEqual({ ok: true, alreadyGone: true });
		unsubscribe();
		expect(changes).toEqual([{ type: "deleted", artifactId: "artifact-1" }]);
	});

	it("throws and announces nothing when the delete itself fails", async () => {
		const { changes, unsubscribe } = listen();
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: false, reason: "boom" }, 500),
		);
		await expect(
			deleteArtifact("artifact-1", null, fetchMock),
		).rejects.toMatchObject({ status: 500 });
		unsubscribe();
		expect(changes).toEqual([]);
	});

	it("announces the version a successful save reports", async () => {
		const { heard, unsubscribe } = listen();
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true, version: 4 }));
		await saveArtifactBody("artifact-1", "Text.", 3, null, fetchMock);
		unsubscribe();
		expect(heard).toEqual([["artifact-1", 4]]);
	});

	it("announces nothing for a refused save", async () => {
		const { heard, unsubscribe } = listen();
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: false, reason: "version_conflict" }, 409),
		);
		await saveArtifactBody("artifact-1", "Text.", 3, null, fetchMock);
		unsubscribe();
		expect(heard).toEqual([]);
	});

	it("announces the version a tab save reports", async () => {
		const { heard, unsubscribe } = listen();
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true, version: 6 }));
		await saveDocumentTabs("artifact-1", [], "Text.", 5, null, fetchMock);
		unsubscribe();
		expect(heard).toEqual([["artifact-1", 6]]);
	});

	it("announces a fetched artifact's current version", async () => {
		const { heard, unsubscribe } = listen();
		const fetchMock = vi.fn(async () =>
			jsonResponse({
				ok: true,
				artifact: { id: "artifact-1", versionNumber: 7 },
				versions: [],
				comments: [],
			}),
		);
		await fetchArtifact("artifact-1", null, fetchMock);
		unsubscribe();
		expect(heard).toEqual([["artifact-1", 7]]);
	});

	it("announces the newest row of a fetched version list — the number the Versions popover shows", async () => {
		const { heard, unsubscribe } = listen();
		const fetchMock = vi.fn(async () =>
			jsonResponse({
				ok: true,
				versions: [
					{
						id: "b",
						versionNumber: 5,
						author: "user",
						summary: "",
						createdAt: 2,
					},
					{
						id: "a",
						versionNumber: 4,
						author: "alfy",
						summary: "",
						createdAt: 1,
					},
				],
			}),
		);
		await fetchArtifactVersions("artifact-1", null, fetchMock);
		unsubscribe();
		expect(heard).toEqual([["artifact-1", 5]]);
	});

	it("announces nothing for an empty version list", async () => {
		const { heard, unsubscribe } = listen();
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: true, versions: [] }),
		);
		await fetchArtifactVersions("artifact-1", null, fetchMock);
		unsubscribe();
		expect(heard).toEqual([]);
	});

	it("announces a restore's new version", async () => {
		const { heard, unsubscribe } = listen();
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true, version: 9 }));
		await restoreArtifactVersion("artifact-1", "version-1", null, fetchMock);
		unsubscribe();
		expect(heard).toEqual([["artifact-1", 9]]);
	});

	it("announces the version an App regeneration conflict reveals, and a success's", async () => {
		const { heard, unsubscribe } = listen();
		await regenerateApp(
			"artifact-1",
			"Make it blue",
			2,
			null,
			vi.fn(async () =>
				jsonResponse(
					{ ok: false, reason: "version_conflict", version: 3 },
					409,
				),
			),
		);
		await regenerateApp(
			"artifact-1",
			"Make it blue",
			3,
			null,
			vi.fn(async () =>
				jsonResponse({ ok: true, version: 4, title: "App", verification: {} }),
			),
		);
		unsubscribe();
		expect(heard).toEqual([
			["artifact-1", 3],
			["artifact-1", 4],
		]);
	});

	it("stops announcing to a listener that unsubscribed, and keeps announcing to the others", async () => {
		const first = listen();
		const second = listen();
		first.unsubscribe();
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true, version: 2 }));
		await saveArtifactBody("artifact-1", "Text.", 1, null, fetchMock);
		second.unsubscribe();
		expect(first.heard).toEqual([]);
		expect(second.heard).toEqual([["artifact-1", 2]]);
	});

	it("sends the save's summary kind when one is given", async () => {
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse({ ok: true, version: 4 }),
		);
		await saveArtifactBody("artifact-1", "Text.", 3, null, fetchMock, {
			summaryKind: "undid_alfy_change",
		});
		const call = fetchMock.mock.calls[0]?.[1];
		expect(JSON.parse(String(call?.body))).toEqual({
			body: "Text.",
			expectVersion: 3,
			summaryKind: "undid_alfy_change",
		});
	});
});

// Polish G2-A: "Regenerate" on a chat card whose Document or App was deleted.
describe("regenerateDeletedArtifact", () => {
	it("asks the conversation to make the item again, sending no language, and returns what came back", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({
				ok: true,
				created: true,
				artifactId: "doc-1",
				kind: "document",
				title: "Weekend",
			}),
		);

		await expect(
			regenerateDeletedArtifact("conv-1", "doc-1", fetchMock),
		).resolves.toEqual({
			ok: true,
			created: true,
			artifactId: "doc-1",
			kind: "document",
			title: "Weekend",
		});
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/conversations/conv-1/artifacts/doc-1/regenerate",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
			},
		);
	});

	it("carries a refusal's reason instead of throwing", async () => {
		for (const [status, reason] of [
			[404, "not_found"],
			[409, "no_stored_input"],
			[409, "in_progress"],
			[409, "unreachable"],
		] as const) {
			const fetchMock = vi.fn(async () =>
				jsonResponse({ ok: false, reason }, status),
			);
			await expect(
				regenerateDeletedArtifact("conv-1", "doc-1", fetchMock),
			).resolves.toEqual({ ok: false, reason });
		}
		const failed = vi.fn(async () =>
			jsonResponse({ ok: false, reason: "failed", detail: "Nope." }, 422),
		);
		await expect(
			regenerateDeletedArtifact("conv-1", "doc-1", failed),
		).resolves.toEqual({ ok: false, reason: "failed", detail: "Nope." });
	});

	it("reads an unreadable answer, or a dead connection, as a plain failure", async () => {
		const html = vi.fn(async () => new Response("<html>", { status: 502 }));
		await expect(
			regenerateDeletedArtifact("conv-1", "doc-1", html),
		).resolves.toEqual({ ok: false, reason: "failed" });
		const offline = vi.fn(async () => {
			throw new TypeError("network");
		});
		await expect(
			regenerateDeletedArtifact("conv-1", "doc-1", offline),
		).resolves.toEqual({ ok: false, reason: "failed" });
	});
});

// Slice 3 (Canvas), T6: an id-addressed change to an artifact. One call per
// diff, one version announced per landed diff (the same announcement a body
// save makes), and a documented refusal comes back as a value, never a throw.
describe("applyArtifactOps", () => {
	const diff = {
		id: "diff-1",
		summary: "Tidied",
		ops: [{ op: "move", id: "note-1", to: { x: 1, y: 2 } }],
	};
	const landed = {
		ok: true,
		versionId: "version-3",
		version: 3,
		applied: 1,
		refused: [],
		changed: true,
	};

	function listen() {
		const heard: [string, number, number | null][] = [];
		const unsubscribe = subscribeArtifactChanges((change) => {
			if (change.type === "version") {
				heard.push([change.artifactId, change.version, change.updatedAt]);
			}
		});
		return { heard, unsubscribe };
	}

	it("posts { baseVersionId, diff } to the artifact's ops route and returns what it answers", async () => {
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse(landed),
		);

		const result = await applyArtifactOps(
			"artifact-1",
			"version-2",
			diff,
			null,
			fetchMock,
		);

		expect(result).toEqual(landed);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe("/api/artifacts/artifact-1/ops");
		expect(init?.method).toBe("POST");
		expect(new Headers(init?.headers).get("Content-Type")).toBe(
			"application/json",
		);
		expect(JSON.parse(String(init?.body))).toEqual({
			baseVersionId: "version-2",
			diff,
		});
	});

	it("names the conversation for a board made in an incognito chat, and encodes the id", async () => {
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse(landed),
		);

		await applyArtifactOps("a/b c", "v", diff, "conv-1", fetchMock);

		expect(fetchMock.mock.calls[0][0]).toBe(
			"/api/artifacts/a%2Fb%20c/ops?conversationId=conv-1",
		);
	});

	it("announces the version a landed diff reports, as changed just now", async () => {
		const { heard, unsubscribe } = listen();
		await applyArtifactOps(
			"artifact-1",
			"version-2",
			diff,
			null,
			vi.fn(async () => jsonResponse(landed)),
		);
		unsubscribe();
		expect(heard).toHaveLength(1);
		expect(heard[0][0]).toBe("artifact-1");
		expect(heard[0][1]).toBe(3);
		expect(heard[0][2]).toBeGreaterThan(0);
	});

	it("announces the version a diff that changed nothing is still at, without claiming it changed", async () => {
		const { heard, unsubscribe } = listen();
		await applyArtifactOps(
			"artifact-1",
			"version-2",
			diff,
			null,
			vi.fn(async () =>
				jsonResponse({
					...landed,
					version: 2,
					versionId: "version-2",
					applied: 0,
					changed: false,
				}),
			),
		);
		unsubscribe();
		expect(heard).toEqual([["artifact-1", 2, null]]);
	});

	it("returns a stale-base conflict as a value and announces the version it reveals", async () => {
		const { heard, unsubscribe } = listen();
		const result = await applyArtifactOps(
			"artifact-1",
			"version-1",
			diff,
			null,
			vi.fn(async () =>
				jsonResponse(
					{ ok: false, reason: "version_conflict", version: 4 },
					409,
				),
			),
		);
		unsubscribe();
		expect(result).toEqual({
			ok: false,
			reason: "version_conflict",
			version: 4,
		});
		expect(heard).toEqual([["artifact-1", 4, null]]);
	});

	it("returns every other documented refusal as a value, carries its detail, and announces nothing", async () => {
		const { heard, unsubscribe } = listen();
		for (const [status, body] of [
			[
				400,
				{
					ok: false,
					reason: "invalid_diff",
					detail: "ops[0].op: not a known op. Valid ops: move.",
				},
			],
			[
				400,
				{
					ok: false,
					reason: "unsupported_kind",
					detail: "A document cannot be changed with ops.",
				},
			],
			[404, { ok: false, reason: "not_found" }],
			[413, { ok: false, reason: "too_large" }],
		] as const) {
			const result = await applyArtifactOps(
				"artifact-1",
				"v",
				diff,
				null,
				vi.fn(async () => jsonResponse(body, status)),
			);
			expect(result).toEqual(body);
		}
		unsubscribe();
		expect(heard).toEqual([]);
	});

	it("does not announce a version for a diff every op of which was refused", async () => {
		const { heard, unsubscribe } = listen();
		const result = await applyArtifactOps(
			"artifact-1",
			"version-2",
			diff,
			null,
			vi.fn(async () =>
				jsonResponse({
					ok: true,
					versionId: "version-2",
					version: 2,
					applied: 0,
					changed: false,
					refused: [
						{
							index: 0,
							op: "move",
							id: "note-1",
							reason: "unknown_id",
							detail: "no such node",
						},
					],
				}),
			),
		);
		unsubscribe();
		if (!result.ok) throw new Error("expected a value");
		expect(result.refused).toHaveLength(1);
		expect(heard).toEqual([["artifact-1", 2, null]]);
	});
});

describe("a board's review, over the network (ruling 63)", () => {
	const review = {
		changes: [],
		touchedIds: ["note-1"],
		removedCount: 0,
		count: 1,
		latestAlfyVersion: 4,
		undo: { available: true, toVersion: 3, toVersionId: "v3" },
	};

	it("reads what is waiting, from the review route, leaving the wire-level parts behind", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: true, kind: "canvas", review }),
		);
		const result = await fetchCanvasReviewState("board-1", "conv-1", fetchMock);
		expect(result).toEqual(review);
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/artifacts/board-1/review?conversationId=conv-1",
		);
	});

	it("keeps the change through the version it was shown, and answers the state that is left", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({
				ok: true,
				kind: "canvas",
				review: { ...review, count: 0, touchedIds: [] },
			}),
		);
		const result = await acknowledgeCanvasReview(
			"board-1",
			4,
			undefined,
			fetchMock,
		);
		expect(result.count).toBe(0);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/api/artifacts/board-1/review");
		expect(init.method).toBe("POST");
		expect(JSON.parse(String(init.body))).toEqual({ throughVersion: 4 });
	});

	it("throws when the server does not answer with a board's review (a Document's answer, a 404)", async () => {
		await expect(
			fetchCanvasReviewState(
				"doc-1",
				null,
				vi.fn(async () => jsonResponse({ ok: true, pending: [] })),
			),
		).rejects.toThrow();
		await expect(
			fetchCanvasReviewState(
				"nope",
				null,
				vi.fn(async () =>
					jsonResponse({ ok: false, reason: "not_found" }, 404),
				),
			),
		).rejects.toThrow();
	});
});

// Ruling 76 (the versioning build), amendment A1: every announcement carries
// the latest moment — when, who, what — so the header's history button, the
// list row and the card all say the same thing from the one source.
describe("latest-moment announcements", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	function listenMoments() {
		const changes: ArtifactChange[] = [];
		const unsubscribe = subscribeArtifactChanges((change) => {
			if (change.type === "version") changes.push(change);
		});
		return { changes, unsubscribe };
	}

	function authorAndKind(change: ArtifactChange | undefined) {
		if (change?.type !== "version") return null;
		return [change.author ?? null, change.kind ?? null];
	}

	it("a save is the reader's edit; an Undo and a Redo of Alfy's change are named by the kind the save carries", async () => {
		const { changes, unsubscribe } = listenMoments();
		const fetchMock = vi.fn(async () => jsonResponse({ ok: true, version: 4 }));
		await saveArtifactBody("artifact-1", "Text.", 3, null, fetchMock);
		await saveArtifactBody("artifact-1", "Text.", 4, null, fetchMock, {
			summaryKind: "undid_alfy_change",
		});
		await saveArtifactBody("artifact-1", "Text.", 5, null, fetchMock, {
			summaryKind: "redid_alfy_change",
		});
		unsubscribe();
		expect(changes.map(authorAndKind)).toEqual([
			["user", "user_edit"],
			["user", "undo_alfy_change"],
			["user", "redo_alfy_change"],
		]);
	});

	it("sends the Redo's summary kind to the body route, with the Alfy version it brings back (without it the server writes only an Edit)", async () => {
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse({ ok: true, version: 6 }),
		);
		await saveArtifactBody("artifact-1", "Text.", 5, null, fetchMock, {
			summaryKind: "redid_alfy_change",
			summaryVersion: 4,
		});
		expect(
			JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)),
		).toMatchObject({ summaryKind: "redid_alfy_change", summaryVersion: 4 });
		await saveArtifactBody("artifact-1", "Text.", 6, null, fetchMock);
		expect(
			JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)),
		).not.toHaveProperty("summaryVersion");
	});

	it("a restore is the reader's restore, and a restore that reverses one is the undo of it", async () => {
		const { changes, unsubscribe } = listenMoments();
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: true, version: 9, versionId: "v9" }),
		);
		await restoreArtifactVersion("artifact-1", "version-1", null, fetchMock);
		await restoreArtifactVersion("artifact-1", "version-8", null, fetchMock, {
			expectVersion: 9,
			undoOf: 9,
		});
		unsubscribe();
		expect(changes.map(authorAndKind)).toEqual([
			["user", "restore"],
			["user", "undo_restore"],
		]);
	});

	it("an App rebuilt from the panel is Alfy's rebuild; a conflict claims nothing about who", async () => {
		const { changes, unsubscribe } = listenMoments();
		await regenerateApp(
			"artifact-1",
			"Make it blue",
			3,
			null,
			vi.fn(async () =>
				jsonResponse({ ok: true, version: 4, title: "App", verification: {} }),
			),
		);
		await regenerateApp(
			"artifact-1",
			"Make it red",
			3,
			null,
			vi.fn(async () =>
				jsonResponse(
					{ ok: false, reason: "version_conflict", version: 5 },
					409,
				),
			),
		);
		unsubscribe();
		expect(changes.map(authorAndKind)).toEqual([
			["alfy", "app_rebuilt"],
			[null, null],
		]);
	});

	it("tab saves and diffs that changed something are the reader's edits; a diff that changed nothing claims nothing", async () => {
		const { changes, unsubscribe } = listenMoments();
		await saveDocumentTabs(
			"artifact-1",
			[],
			"Text.",
			5,
			null,
			vi.fn(async () => jsonResponse({ ok: true, version: 6 })),
		);
		const landed = {
			ok: true,
			versionId: "v7",
			version: 7,
			applied: 1,
			refused: [],
			changed: true,
		};
		await applyArtifactOps(
			"artifact-1",
			"v6",
			{ ops: [] } as never,
			null,
			vi.fn(async () => jsonResponse(landed)),
		);
		await applyArtifactOps(
			"artifact-1",
			"v7",
			{ ops: [] } as never,
			null,
			vi.fn(async () =>
				jsonResponse({ ...landed, changed: false, applied: 0 }),
			),
		);
		unsubscribe();
		expect(changes.map(authorAndKind)).toEqual([
			["user", "user_edit"],
			["user", "user_edit"],
			[null, null],
		]);
	});

	it("a tick is announced as a tick: the same version, told more exactly", async () => {
		const { changes, unsubscribe } = listenMoments();
		const body = "<!--b:t1-->\n- [ ] Renew passport";
		const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
			String(input).endsWith("/body")
				? jsonResponse({ ok: true, version: 4 })
				: jsonResponse({
						ok: true,
						artifact: {
							id: "artifact-1",
							versionNumber: 3,
							bodyHash: "h",
							body,
						},
						versions: [],
						comments: [],
					}),
		);
		const result = await toggleDocumentTask(
			"artifact-1",
			"t1",
			true,
			null,
			fetchMock,
		);
		unsubscribe();
		expect(result.ok).toBe(true);
		const last = changes.at(-1);
		expect(last && last.type === "version" ? last.version : null).toBe(4);
		expect(authorAndKind(last)).toEqual(["user", "tick"]);
	});

	it("a fetched artifact names its newest row's author, and its kind when the server says it", async () => {
		const { changes, unsubscribe } = listenMoments();
		await fetchArtifact(
			"artifact-1",
			null,
			vi.fn(async () =>
				jsonResponse({
					ok: true,
					artifact: {
						id: "artifact-1",
						versionNumber: 7,
						updatedAt: 1234,
						lastAuthor: "alfy",
						lastKind: "alfy_edit",
					},
					versions: [
						{
							id: "v7",
							versionNumber: 7,
							author: "alfy",
							summary: "x",
							createdAt: 1,
						},
					],
					comments: [],
				}),
			),
		);
		// Older server: the version list still names the author.
		await fetchArtifact(
			"artifact-2",
			null,
			vi.fn(async () =>
				jsonResponse({
					ok: true,
					artifact: { id: "artifact-2", versionNumber: 3, updatedAt: 99 },
					versions: [
						{
							id: "v3",
							versionNumber: 3,
							author: "user",
							summary: "Edited",
							createdAt: 1,
						},
						{
							id: "v2",
							versionNumber: 2,
							author: "alfy",
							summary: "y",
							createdAt: 1,
						},
					],
					comments: [],
				}),
			),
		);
		// A version list that does not start at the artifact's own number says nothing about who.
		await fetchArtifact(
			"artifact-3",
			null,
			vi.fn(async () =>
				jsonResponse({
					ok: true,
					artifact: { id: "artifact-3", versionNumber: 9, updatedAt: 99 },
					versions: [
						{
							id: "v8",
							versionNumber: 8,
							author: "alfy",
							summary: "y",
							createdAt: 1,
						},
					],
					comments: [],
				}),
			),
		);
		unsubscribe();
		expect(changes.map(authorAndKind)).toEqual([
			["alfy", "alfy_edit"],
			["user", null],
			[null, null],
		]);
	});
});

describe("fetchArtifactHistory", () => {
	const alfyWrote = {
		versionId: "v1",
		versionNumber: 1,
		parentVersionId: null,
		parentVersionNumber: null,
		kind: "first_draft",
		author: "alfy",
		fold: null,
		quiet: false,
		at: 1000,
		startedAt: null,
		label: null,
		text: null,
		tick: null,
		target: null,
		restoredFrom: null,
		commentId: null,
		detail: { type: "none" },
		status: null,
		undoneBy: null,
		isNewest: false,
		containsNewest: false,
		sameAsNow: false,
		sameAs: null,
		restoredHere: [],
		bodyHash: "h1",
		steps: [],
	};

	it("reads one page, newest first, and says where the next one starts", async () => {
		const page = {
			ok: true,
			artifactKind: "document",
			moments: [{ ...alfyWrote, isNewest: true, containsNewest: true }],
			older: true,
			nextBefore: 1,
			newestVersion: 1,
		};
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse(page),
		);
		const result = await fetchArtifactHistory("artifact-1", {
			before: 5,
			limit: 50,
			conversationId: "conv 1",
			fetchImpl: fetchMock,
		});
		expect(result).toEqual(page);
		expect(fetchMock.mock.calls[0]?.[0]).toBe(
			"/api/artifacts/artifact-1/history?before=5&limit=50&conversationId=conv%201",
		);
		const plain = vi.fn(async () => jsonResponse(page));
		await fetchArtifactHistory("artifact-1", { fetchImpl: plain });
		expect(plain).toHaveBeenCalledWith("/api/artifacts/artifact-1/history");
	});

	it("announces the newest row of the first page: its time, its author and what it was", async () => {
		const changes: ArtifactChange[] = [];
		const unsubscribe = subscribeArtifactChanges((change) => {
			if (change.type === "version") changes.push(change);
		});
		const folded = {
			...alfyWrote,
			versionId: "v3",
			versionNumber: 3,
			kind: "alfy_edit",
			fold: "undone",
			status: "undone",
			at: 3000,
			containsNewest: true,
			steps: [
				{
					versionId: "v4",
					versionNumber: 4,
					kind: "undo_alfy_change",
					author: "user",
					at: 4000,
					text: null,
					label: null,
					isNewest: true,
					sameAsNow: false,
					sameAs: null,
					parentVersionId: "v3",
					parentVersionNumber: 3,
				},
			],
		};
		await fetchArtifactHistory("artifact-1", {
			fetchImpl: vi.fn(async () =>
				jsonResponse({
					ok: true,
					artifactKind: "document",
					moments: [folded],
					older: false,
					nextBefore: null,
					newestVersion: 4,
				}),
			),
		});
		unsubscribe();
		// The newest ROW is the Undo (version 4, the reader's, at 4000), not the Alfy change it was folded onto.
		expect(changes).toEqual([
			{
				type: "version",
				artifactId: "artifact-1",
				version: 4,
				updatedAt: 4000,
				author: "user",
				kind: "undo_alfy_change",
			},
		]);
	});

	it("announces nothing for an older page, which does not contain the newest row", async () => {
		const changes: ArtifactChange[] = [];
		const unsubscribe = subscribeArtifactChanges((change) => {
			if (change.type === "version") changes.push(change);
		});
		await fetchArtifactHistory("artifact-1", {
			before: 3,
			fetchImpl: vi.fn(async () =>
				jsonResponse({
					ok: true,
					artifactKind: "document",
					moments: [alfyWrote],
					older: false,
					nextBefore: null,
					newestVersion: 5,
				}),
			),
		});
		unsubscribe();
		expect(changes).toEqual([]);
	});

	it("answers a missing or foreign item as a value, and throws on any other failure", async () => {
		await expect(
			fetchArtifactHistory("artifact-1", {
				fetchImpl: vi.fn(async () =>
					jsonResponse({ ok: false, reason: "not_found" }, 404),
				),
			}),
		).resolves.toEqual({ ok: false, reason: "not_found" });
		await expect(
			fetchArtifactHistory("artifact-1", {
				fetchImpl: vi.fn(async () => new Response("boom", { status: 500 })),
			}),
		).rejects.toThrow();
	});
});

describe("nameArtifactVersion", () => {
	it("patches the version's label and returns the server's answer", async () => {
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse({ ok: true, label: "Before the client call" }),
		);
		await expect(
			nameArtifactVersion(
				"artifact-1",
				"version-2",
				"Before the client call",
				"conv-1",
				fetchMock,
			),
		).resolves.toEqual({ ok: true, label: "Before the client call" });
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe(
			"/api/artifacts/artifact-1/versions/version-2?conversationId=conv-1",
		);
		expect(init?.method).toBe("PATCH");
		expect(JSON.parse(String(init?.body))).toEqual({
			label: "Before the client call",
		});
	});

	it("removes a name with null, and hands a refusal back as a value", async () => {
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse({ ok: false, reason: "invalid_label" }, 400),
		);
		await expect(
			nameArtifactVersion("artifact-1", "version-2", null, null, fetchMock),
		).resolves.toEqual({ ok: false, reason: "invalid_label" });
		expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
			label: null,
		});
	});
});

describe("restoreArtifactVersion's guard", () => {
	it("sends what the History page showed, so a restore over a newer version is refused", async () => {
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse({ ok: true, version: 8, versionId: "v8" }),
		);
		await expect(
			restoreArtifactVersion("artifact-1", "version-2", "conv-1", fetchMock, {
				expectVersion: 7,
				undoOf: 7,
			}),
		).resolves.toBe(8);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe(
			"/api/artifacts/artifact-1/versions/version-2/restore?conversationId=conv-1",
		);
		expect(JSON.parse(String(init?.body))).toEqual({
			expectVersion: 7,
			undoOf: 7,
		});
	});

	it("sends the newest row's body hash too (RC-V M-1: a save that coalesced into the newest version keeps its number)", async () => {
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse({ ok: true, version: 8, versionId: "v8" }),
		);
		await restoreArtifactVersion("artifact-1", "version-2", null, fetchMock, {
			expectVersion: 7,
			expectHash: "deadbeef",
		});
		expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
			expectVersion: 7,
			expectHash: "deadbeef",
		});
		// A hash alone is a guard too.
		fetchMock.mockClear();
		await restoreArtifactVersion("artifact-1", "version-2", null, fetchMock, {
			expectHash: "deadbeef",
		});
		expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
			expectHash: "deadbeef",
		});
	});

	it("sends no body at all when there is no guard, exactly as before", async () => {
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, _init?: RequestInit) =>
				jsonResponse({ ok: true, version: 8 }),
		);
		await restoreArtifactVersion("artifact-1", "version-2", null, fetchMock);
		expect(fetchMock.mock.calls[0]?.[1]?.body).toBeUndefined();
	});

	it("throws a refusal that carries its reason (version_conflict is the one the History page answers inline)", async () => {
		const fetchMock = vi.fn(async () =>
			jsonResponse({ ok: false, reason: "version_conflict" }, 409),
		);
		const attempt = restoreArtifactVersion(
			"artifact-1",
			"version-2",
			null,
			fetchMock,
			{ expectVersion: 5 },
		);
		await expect(attempt).rejects.toBeInstanceOf(VersionRestoreRefusedError);
		await expect(attempt).rejects.toMatchObject({ reason: "version_conflict" });
	});

	it("still throws a plain error for a failure that is not a documented refusal", async () => {
		const fetchMock = vi.fn(async () => new Response("boom", { status: 500 }));
		await expect(
			restoreArtifactVersion("artifact-1", "version-2", null, fetchMock),
		).rejects.toThrow();
	});
});
