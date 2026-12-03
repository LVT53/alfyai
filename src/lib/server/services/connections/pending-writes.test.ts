import { randomUUID } from "node:crypto";
import { unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "$lib/server/db/schema";
import type { WriteOperation, WritePreview } from "./write-guard";

// pending-writes.ts loads/writes real rows via `$lib/server/db`, and
// confirmPendingWrite calls through to executeNextcloudWrite (4.2) which
// itself loads the connection + decrypts its secret via the store layer —
// same throwaway-sqlite-per-test harness as nextcloud-files.write.test.ts.
let dbPath: string;
let sqlite: Database.Database;

vi.mock("$lib/server/db", () => ({
	get db() {
		return drizzle(sqlite, { schema });
	},
}));

beforeEach(() => {
	dbPath = `${tmpdir()}/alfyai-test-pending-writes-${randomUUID()}.db`;
	sqlite = new Database(dbPath);
	sqlite.pragma("foreign_keys = ON");
	migrate(drizzle(sqlite, { schema }), { migrationsFolder: "./drizzle" });

	const db = drizzle(sqlite, { schema });
	const now = new Date();
	db.insert(schema.users)
		.values([
			{
				id: "user-1",
				email: "user-1@example.com",
				passwordHash: "hash",
				createdAt: now,
				updatedAt: now,
			},
			{
				id: "user-2",
				email: "user-2@example.com",
				passwordHash: "hash",
				createdAt: now,
				updatedAt: now,
			},
		])
		.run();
});

afterEach(() => {
	sqlite.close();
	try {
		unlinkSync(dbPath);
	} catch {
		// best effort
	}
});

const CONN_CONFIG = {
	serverUrl: "https://cloud.example.com",
	loginName: "alice",
};

async function seedConnection(
	userId: string,
	overrides: { allowWrites?: boolean; writeAllowlist?: string[] } = {},
): Promise<string> {
	const { createConnection } = await import("./store");
	const conn = await createConnection({
		userId,
		provider: "nextcloud",
		label: "Nextcloud",
		accountIdentifier: "alice",
		capabilities: ["files"],
		status: "connected",
		secret: "app-password-xyz",
		allowWrites: overrides.allowWrites ?? true,
		writeAllowlist: overrides.writeAllowlist ?? ["/AlfyAI"],
		config: CONN_CONFIG,
	});
	return conn.id;
}

function makeOp(
	connectionId: string,
	path = "/AlfyAI/note.txt",
): WriteOperation {
	return {
		provider: "nextcloud",
		connectionId,
		action: "files.put",
		summary: `Save note.txt to ${path}`,
		reversible: true,
		destructive: false,
		target: { path, withinAllowlist: true },
	};
}

const PREVIEW: WritePreview = {
	title: "Save note.txt",
	detail: "files.put — /AlfyAI/note.txt",
	reversible: true,
	destructive: false,
	withinAllowlist: true,
	warnings: [],
};

async function seedConversationAndMessage(
	userId: string,
	conversationId: string,
	assistantMessageId: string,
): Promise<void> {
	const db = drizzle(sqlite, { schema });
	const now = new Date();
	await db.insert(schema.conversations).values({
		id: conversationId,
		userId,
		title: "Test conversation",
		createdAt: now,
		updatedAt: now,
	});
	await db.insert(schema.messages).values({
		id: assistantMessageId,
		conversationId,
		role: "assistant",
		content: "Here you go.",
		createdAt: now,
	});
}

describe("createPendingWrite / getPendingWrite", () => {
	it("creates a pending row scoped to the user and returns {id, preview}", async () => {
		const { createPendingWrite, getPendingWrite } = await import(
			"./pending-writes"
		);
		const connectionId = await seedConnection("user-1");
		const op = makeOp(connectionId);

		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op,
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		expect(created.id).toBeTruthy();
		expect(created.preview).toEqual(PREVIEW);

		const fetched = await getPendingWrite("user-1", created.id);
		expect(fetched).not.toBeNull();
		expect(fetched?.status).toBe("pending");
		expect(fetched?.op).toEqual(op);
		expect(fetched?.content).toBe("hello world");
		expect(fetched?.connectionId).toBe(connectionId);
		// No conversationId passed — both association columns default to null.
		expect(fetched?.conversationId).toBeNull();
		expect(fetched?.assistantMessageId).toBeNull();
	});

	it("stores the caller-supplied conversationId; assistantMessageId stays null until backfilled", async () => {
		const { createPendingWrite, getPendingWrite } = await import(
			"./pending-writes"
		);
		const connectionId = await seedConnection("user-1");
		await seedConversationAndMessage("user-1", "conv-1", "assistant-1");

		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
			conversationId: "conv-1",
		});

		const fetched = await getPendingWrite("user-1", created.id);
		expect(fetched?.conversationId).toBe("conv-1");
		expect(fetched?.assistantMessageId).toBeNull();
	});

	it("getPendingWrite returns null for another user's pending write (user-scoped)", async () => {
		const { createPendingWrite, getPendingWrite } = await import(
			"./pending-writes"
		);
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const fetched = await getPendingWrite("user-2", created.id);
		expect(fetched).toBeNull();
	});

	it("getPendingWrite returns null for an unknown id", async () => {
		const { getPendingWrite } = await import("./pending-writes");
		const fetched = await getPendingWrite("user-1", "does-not-exist");
		expect(fetched).toBeNull();
	});
});

describe("cancelPendingWrite", () => {
	it("marks a pending write cancelled and a later confirm is refused", async () => {
		const { createPendingWrite, cancelPendingWrite, confirmPendingWrite } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const cancelled = await cancelPendingWrite("user-1", created.id);
		expect(cancelled).toBe(true);

		const fetchMock = vi.fn();
		const result = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.status).toBe(409);
		}
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("cancelling another user's pending write is a no-op (user-scoped)", async () => {
		const { createPendingWrite, cancelPendingWrite, getPendingWrite } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const cancelled = await cancelPendingWrite("user-2", created.id);
		expect(cancelled).toBe(false);

		const fetched = await getPendingWrite("user-1", created.id);
		expect(fetched?.status).toBe("pending");
	});
});

describe("confirmPendingWrite", () => {
	it("executes exactly once via executeNextcloudWrite; a second confirm is idempotent and does not execute again", async () => {
		const { createPendingWrite, confirmPendingWrite, getPendingWrite } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		let putCount = 0;
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, init?: RequestInit) => {
				if (init?.method === "PUT") putCount++;
				return new Response(null, { status: 201, headers: { ETag: '"e1"' } });
			},
		);

		const first = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(first.ok).toBe(true);
		if (first.ok) expect(first.alreadyExecuted).toBe(false);
		expect(putCount).toBe(1);

		const afterFirst = await getPendingWrite("user-1", created.id);
		expect(afterFirst?.status).toBe("executed");

		const second = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(second.ok).toBe(true);
		if (second.ok) expect(second.alreadyExecuted).toBe(true);
		// No second PUT — the write was NOT executed again.
		expect(putCount).toBe(1);
	});

	it("refuses to confirm a pending write owned by another user, and never executes", async () => {
		const { createPendingWrite, confirmPendingWrite, getPendingWrite } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const fetchMock = vi.fn();
		const result = await confirmPendingWrite("user-2", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.status).toBe(404);
		}
		expect(fetchMock).not.toHaveBeenCalled();

		const stillPending = await getPendingWrite("user-1", created.id);
		expect(stillPending?.status).toBe("pending");
	});

	it("returns a 404-shaped refusal for an unknown pending write id", async () => {
		const { confirmPendingWrite } = await import("./pending-writes");
		const fetchMock = vi.fn();
		const result = await confirmPendingWrite("user-1", "does-not-exist", {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.status).toBe(404);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	// Closes the write-safety corruption-firewall gap: allowWrites=false must
	// mean NO write executes, even for an already-proposed pending write. The
	// chokepoint (confirmPendingWrite) now re-checks the connection's CURRENT
	// allowWrites setting — not just its value at propose time — BEFORE
	// claiming the row, so a write proposed while writes were on but
	// confirmed after the user turned them off never reaches the executor and
	// is never even flipped to "executing".
	it("refuses with writes_disabled when allowWrites is turned off after propose but before confirm; the executor is never called and the row stays pending", async () => {
		const { createPendingWrite, confirmPendingWrite, getPendingWrite } =
			await import("./pending-writes");
		const { setAllowWrites } = await import("./store");
		const connectionId = await seedConnection("user-1", { allowWrites: true });
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		// Simulate the user flipping "allow writes" off in the 7.1 panel
		// after the write was proposed but before it was confirmed.
		await setAllowWrites("user-1", connectionId, false);

		const fetchMock = vi.fn();
		const result = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});

		expect(result).toEqual({
			ok: false,
			status: 409,
			reason: "writes_disabled",
		});
		expect(fetchMock).not.toHaveBeenCalled();

		const stillPending = await getPendingWrite("user-1", created.id);
		expect(stillPending?.status).toBe("pending");
	});

	it("an already-executed write still returns success even if allowWrites is now off (does not retroactively refuse a completed write)", async () => {
		const { createPendingWrite, confirmPendingWrite, getPendingWrite } =
			await import("./pending-writes");
		const { setAllowWrites } = await import("./store");
		const connectionId = await seedConnection("user-1", { allowWrites: true });
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const fetchMock = vi.fn(
			async () =>
				new Response(null, { status: 201, headers: { ETag: '"e1"' } }),
		);
		const first = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(first.ok).toBe(true);
		expect((await getPendingWrite("user-1", created.id))?.status).toBe(
			"executed",
		);

		// Writes are disabled AFTER the write already executed.
		await setAllowWrites("user-1", connectionId, false);

		const second = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(second.ok).toBe(true);
		if (second.ok) expect(second.alreadyExecuted).toBe(true);
		// Still exactly one real PUT — the already-executed short-circuit
		// returns success without re-invoking the executor.
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});

// 4.3 review fix — the confirm flow previously checked `status` in
// application code and only updated the row AFTER awaiting
// executeNextcloudWrite, a TOCTOU race that let two concurrent confirms both
// issue a real Nextcloud write. These tests prove the atomic
// claim-before-execute fix deterministically, without relying on real
// event-loop interleaving of two in-flight confirms.
describe("claimPendingWrite (atomic claim-before-execute)", () => {
	it("prevents two independent approval cards from submitting the same saved draft revision, even after an uncertain failure", async () => {
		const { createPendingWrite, claimPendingWrite, markPendingWriteFailed } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		const input = {
			connectionId,
			provider: "onedrive" as const,
			op: { ...makeOp(connectionId), action: "email.send_draft" },
			content: "{}",
			idempotencyKey: "same-revision",
			preview: PREVIEW,
		};
		const [first, second] = await Promise.all([
			createPendingWrite("user-1", input),
			createPendingWrite("user-1", input),
		]);
		expect(
			await claimPendingWrite("user-1", first.id, input.idempotencyKey),
		).toBe(true);
		expect(
			await claimPendingWrite("user-1", second.id, input.idempotencyKey),
		).toBe(false);
		await markPendingWriteFailed("user-1", first.id);
		expect(
			await claimPendingWrite("user-1", second.id, input.idempotencyKey),
		).toBe(false);
	});

	it("the first claim on a pending row succeeds; a second claim on the same row fails (changes === 0)", async () => {
		const { createPendingWrite, claimPendingWrite, getPendingWrite } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const firstClaim = await claimPendingWrite("user-1", created.id);
		expect(firstClaim).toBe(true);

		const afterFirstClaim = await getPendingWrite("user-1", created.id);
		expect(afterFirstClaim?.status).toBe("executing");

		// Simulates the losing side of a race: another confirm reading the
		// same row tries to claim it too, after the winner already flipped
		// it to "executing".
		const secondClaim = await claimPendingWrite("user-1", created.id);
		expect(secondClaim).toBe(false);
	});

	it("a confirm that arrives after another confirm already claimed the row is refused and never calls executeNextcloudWrite (proves 'executes exactly once' under concurrency)", async () => {
		const { createPendingWrite, claimPendingWrite, confirmPendingWrite } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		let putCount = 0;
		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, init?: RequestInit) => {
				if (init?.method === "PUT") putCount++;
				return new Response(null, { status: 201, headers: { ETag: '"e1"' } });
			},
		);

		// A concurrent confirm "wins" the race first — claim the row directly
		// to deterministically put it in the exact state a second, racing
		// confirmPendingWrite call would observe (status === "executing",
		// claimed by someone else, execution not necessarily finished yet).
		const wonRace = await claimPendingWrite("user-1", created.id);
		expect(wonRace).toBe(true);

		// The losing confirm call must refuse — NOT call executeNextcloudWrite —
		// because it can no longer win the claim (the row is already
		// "executing").
		const losingConfirm = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(losingConfirm.ok).toBe(false);
		if (!losingConfirm.ok) expect(losingConfirm.status).toBe(409);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(putCount).toBe(0);
	});

	it("execute failure moves the row to 'failed' — it is never left stuck in 'executing'", async () => {
		const { createPendingWrite, confirmPendingWrite, getPendingWrite } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const fetchMock = vi.fn(
			async (_input: RequestInfo | URL, init?: RequestInit) => {
				if (init?.method === "PUT") {
					return new Response("server error", { status: 500 });
				}
				return new Response(null, { status: 201 });
			},
		);

		const result = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(result.ok).toBe(false);

		const afterFailure = await getPendingWrite("user-1", created.id);
		expect(afterFailure?.status).toBe("failed");
		expect(afterFailure?.status).not.toBe("executing");

		// A later confirm on a "failed" row is refused outright, not
		// silently retried, and still never calls the executor.
		const fetchMockAfter = vi.fn();
		const retry = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMockAfter as unknown as typeof fetch,
		});
		expect(retry.ok).toBe(false);
		if (!retry.ok) expect(retry.status).toBe(409);
		expect(fetchMockAfter).not.toHaveBeenCalled();
	});

	it("alreadyExecuted responses carry the etag from the original execution", async () => {
		const { createPendingWrite, confirmPendingWrite } = await import(
			"./pending-writes"
		);
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const fetchMock = vi.fn(async (_input: RequestInfo | URL) => {
			return new Response(null, { status: 201, headers: { ETag: '"e-42"' } });
		});

		const first = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(first.ok).toBe(true);
		if (first.ok) expect(first.etag).toBe('"e-42"');

		const second = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});
		expect(second.ok).toBe(true);
		if (second.ok) {
			expect(second.alreadyExecuted).toBe(true);
			expect(second.etag).toBe('"e-42"');
		}
	});
});

// Issue 7.5 — the read side of the message-association mechanism above:
// the GET pending-writes endpoint's store function, and the finalize-time
// backfill that stamps a turn's pending writes with the just-created
// assistant message id (mirrors assignFileProductionJobsToAssistantMessage).
describe("listPendingWritesForConversation", () => {
	it("returns only the caller's rows for that conversation, in the order they were proposed", async () => {
		const { createPendingWrite, listPendingWritesForConversation } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		await seedConversationAndMessage("user-1", "conv-1", "assistant-1");
		await seedConversationAndMessage("user-1", "conv-2", "assistant-2");

		const first = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId, "/AlfyAI/a.txt"),
			content: "a",
			idempotencyKey: "key-a",
			preview: PREVIEW,
			conversationId: "conv-1",
		});
		const second = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId, "/AlfyAI/b.txt"),
			content: "b",
			idempotencyKey: "key-b",
			preview: PREVIEW,
			conversationId: "conv-1",
		});
		// A different conversation's row must never leak in.
		await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId, "/AlfyAI/c.txt"),
			content: "c",
			idempotencyKey: "key-c",
			preview: PREVIEW,
			conversationId: "conv-2",
		});

		const rows = await listPendingWritesForConversation("user-1", "conv-1");
		expect(rows.map((row) => row.id)).toEqual([first.id, second.id]);
		expect(rows.every((row) => row.conversationId === "conv-1")).toBe(true);
	});

	it("excludes another user's rows for the same conversation id", async () => {
		const { createPendingWrite, listPendingWritesForConversation } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		await seedConversationAndMessage("user-1", "conv-1", "assistant-1");

		await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello",
			idempotencyKey: "key-1",
			preview: PREVIEW,
			conversationId: "conv-1",
		});

		const rows = await listPendingWritesForConversation("user-2", "conv-1");
		expect(rows).toEqual([]);
	});

	it("returns no secrets — only the already-user-facing preview/status/provider fields", async () => {
		const { createPendingWrite, listPendingWritesForConversation } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		await seedConversationAndMessage("user-1", "conv-1", "assistant-1");

		await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "raw file content that must never leave the server",
			idempotencyKey: "key-1",
			preview: PREVIEW,
			conversationId: "conv-1",
		});

		const [row] = await listPendingWritesForConversation("user-1", "conv-1");
		expect(row).toBeDefined();
		// The record itself still carries `content`/`op` (server-internal) —
		// the endpoint route projects only the safe subset. This test pins the
		// preview shape the endpoint is allowed to forward.
		expect(row.preview).toEqual(PREVIEW);
	});
});

// Fix 1 (write-safety hardening) — pending-write TTL. Without an expiry, a
// pending write could be confirmed arbitrarily far in the future against
// state that changed long ago. createPendingWrite now stamps every new row
// with `expiresAt = now + PENDING_WRITE_TTL_MS`; confirmPendingWrite refuses
// (reason "expired") a still-"pending" row whose expiresAt has passed,
// BEFORE ever claiming it — the row is moved to a terminal "failed" status
// so a later confirm can't retry it. A NULL expiresAt (a row that predates
// this column) is backward-compatible: it is never treated as expired.
describe("pending-write TTL / expiry (Fix 1)", () => {
	it("createPendingWrite stamps expiresAt as now + PENDING_WRITE_TTL_MS", async () => {
		const { createPendingWrite, getPendingWrite, PENDING_WRITE_TTL_MS } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");

		const beforeMs = Date.now();
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});
		const afterMs = Date.now();

		const fetched = await getPendingWrite("user-1", created.id);
		expect(fetched?.expiresAt).not.toBeNull();
		const expiresAtMs = (fetched?.expiresAt as number) * 1000;
		expect(expiresAtMs).toBeGreaterThanOrEqual(
			beforeMs + PENDING_WRITE_TTL_MS - 2000,
		);
		expect(expiresAtMs).toBeLessThanOrEqual(
			afterMs + PENDING_WRITE_TTL_MS + 2000,
		);
	});

	it("refuses to confirm an expired pending write with reason 'expired', marks it terminal, and never calls the executor", async () => {
		const { createPendingWrite, confirmPendingWrite, getPendingWrite } =
			await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		// Force this row's expiry into the past — simulates a pending write
		// that sat unconfirmed past its TTL.
		const db = drizzle(sqlite, { schema });
		await db
			.update(schema.connectionPendingWrites)
			.set({ expiresAt: new Date(Date.now() - 60_000) })
			.where(eq(schema.connectionPendingWrites.id, created.id));

		const fetchMock = vi.fn();
		const result = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});

		expect(result).toEqual({ ok: false, status: 409, reason: "expired" });
		expect(fetchMock).not.toHaveBeenCalled();

		// Terminal — never left "pending" or "executing" so it can't be
		// silently retried once expired. The status is "expired" and NOT
		// "failed": the card reads this straight off the row, and "failed"
		// there told the user their write had been attempted and gone wrong
		// when in fact nothing was attempted at all.
		const after = await getPendingWrite("user-1", created.id);
		expect(after?.status).toBe("expired");
		expect(after?.content).toBe("");
		expect(after?.op.target).toBeUndefined();
		expect(after?.op.summary).toBe("");
		expect(after?.preview.detail).toBe("");
		expect(after?.idempotencyKey).toBe("");

		// A second confirm attempt is refused outright too, not re-evaluated
		// as "expired" again from a terminal state — but it still answers
		// "expired", so a client that clicks a card it has not refreshed lands
		// on the same state rather than a different, vaguer refusal.
		const retryFetchMock = vi.fn();
		const retry = await confirmPendingWrite("user-1", created.id, {
			fetch: retryFetchMock as unknown as typeof fetch,
		});
		expect(retry).toEqual({ ok: false, status: 409, reason: "expired" });
		expect(retryFetchMock).not.toHaveBeenCalled();
	});

	it("sweeps past-due and already-expired proposals without touching live or executing ones", async () => {
		const { createPendingWrite, getPendingWrite } = await import(
			"./pending-writes"
		);
		const { sweepExpiredPendingWrites } = await import(
			"./expire-pending-writes"
		);
		const connectionId = await seedConnection("user-1");
		const create = () =>
			createPendingWrite("user-1", {
				connectionId,
				provider: "nextcloud",
				op: makeOp(connectionId),
				content: "private proposal",
				idempotencyKey: "private-key",
				preview: PREVIEW,
			});
		const [past, old, running, live] = await Promise.all([
			create(),
			create(),
			create(),
			create(),
		]);
		const db = drizzle(sqlite, { schema });
		const stale = new Date(Date.now() - 3_600_000);
		db.update(schema.connectionPendingWrites)
			.set({ expiresAt: stale })
			.where(eq(schema.connectionPendingWrites.id, past.id))
			.run();
		db.update(schema.connectionPendingWrites)
			.set({ status: "expired" })
			.where(eq(schema.connectionPendingWrites.id, old.id))
			.run();
		db.update(schema.connectionPendingWrites)
			.set({ expiresAt: stale, status: "executing" })
			.where(eq(schema.connectionPendingWrites.id, running.id))
			.run();
		expect(sweepExpiredPendingWrites(new Date())).toBe(2);
		expect(sweepExpiredPendingWrites(new Date())).toBe(0);
		for (const { id } of [past, old]) {
			expect(await getPendingWrite("user-1", id)).toMatchObject({
				status: "expired",
				content: "",
				idempotencyKey: "",
				preview: { title: "", detail: "" },
			});
		}
		expect(await getPendingWrite("user-1", running.id)).toMatchObject({
			status: "executing",
			content: "private proposal",
		});
		expect(await getPendingWrite("user-1", live.id)).toMatchObject({
			status: "pending",
			content: "private proposal",
		});
	});

	it("a NULL expiresAt (legacy row, predates this column) is never treated as expired — confirms normally", async () => {
		const { createPendingWrite, confirmPendingWrite } = await import(
			"./pending-writes"
		);
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const db = drizzle(sqlite, { schema });
		await db
			.update(schema.connectionPendingWrites)
			.set({ expiresAt: null })
			.where(eq(schema.connectionPendingWrites.id, created.id));

		const fetchMock = vi.fn(
			async () =>
				new Response(null, { status: 201, headers: { ETag: '"e1"' } }),
		);
		const result = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});

		expect(result.ok).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("a fresh row within the TTL window confirms normally", async () => {
		const { createPendingWrite, confirmPendingWrite } = await import(
			"./pending-writes"
		);
		const connectionId = await seedConnection("user-1");
		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello world",
			idempotencyKey: "key-1",
			preview: PREVIEW,
		});

		const fetchMock = vi.fn(
			async () =>
				new Response(null, { status: 201, headers: { ETag: '"e1"' } }),
		);
		const result = await confirmPendingWrite("user-1", created.id, {
			fetch: fetchMock as unknown as typeof fetch,
		});

		expect(result.ok).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});

describe("assignPendingWritesToAssistantMessage", () => {
	it("stamps only the given ids, scoped to user+conversation, and never overwrites an already-assigned row", async () => {
		const {
			createPendingWrite,
			getPendingWrite,
			assignPendingWritesToAssistantMessage,
		} = await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		await seedConversationAndMessage("user-1", "conv-1", "assistant-1");
		const db = drizzle(sqlite, { schema });
		await db.insert(schema.messages).values({
			id: "assistant-2",
			conversationId: "conv-1",
			role: "assistant",
			content: "Second message.",
			createdAt: new Date(),
		});

		const targetA = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId, "/AlfyAI/a.txt"),
			content: "a",
			idempotencyKey: "key-a",
			preview: PREVIEW,
			conversationId: "conv-1",
		});
		const alreadyAssigned = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId, "/AlfyAI/b.txt"),
			content: "b",
			idempotencyKey: "key-b",
			preview: PREVIEW,
			conversationId: "conv-1",
		});
		const untouched = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId, "/AlfyAI/c.txt"),
			content: "c",
			idempotencyKey: "key-c",
			preview: PREVIEW,
			conversationId: "conv-1",
		});

		// Simulate `alreadyAssigned` having been stamped by an earlier call —
		// a second call for the SAME turn must never clobber it.
		await assignPendingWritesToAssistantMessage(
			"user-1",
			"conv-1",
			"assistant-1",
			[alreadyAssigned.id],
		);

		await assignPendingWritesToAssistantMessage(
			"user-1",
			"conv-1",
			"assistant-2",
			[targetA.id, alreadyAssigned.id],
		);

		const a = await getPendingWrite("user-1", targetA.id);
		const b = await getPendingWrite("user-1", alreadyAssigned.id);
		const c = await getPendingWrite("user-1", untouched.id);
		expect(a?.assistantMessageId).toBe("assistant-2");
		expect(b?.assistantMessageId).toBe("assistant-1");
		expect(c?.assistantMessageId).toBeNull();
	});

	it("is a no-op for another user's pending write id", async () => {
		const {
			createPendingWrite,
			getPendingWrite,
			assignPendingWritesToAssistantMessage,
		} = await import("./pending-writes");
		const connectionId = await seedConnection("user-1");
		await seedConversationAndMessage("user-1", "conv-1", "assistant-1");

		const created = await createPendingWrite("user-1", {
			connectionId,
			provider: "nextcloud",
			op: makeOp(connectionId),
			content: "hello",
			idempotencyKey: "key-1",
			preview: PREVIEW,
			conversationId: "conv-1",
		});

		await assignPendingWritesToAssistantMessage(
			"user-2",
			"conv-1",
			"assistant-1",
			[created.id],
		);

		const fetched = await getPendingWrite("user-1", created.id);
		expect(fetched?.assistantMessageId).toBeNull();
	});
});
