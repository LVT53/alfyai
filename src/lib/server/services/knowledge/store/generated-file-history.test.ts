import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as schema from "$lib/server/db/schema";

let sqlite: Database.Database;
let db: ReturnType<typeof drizzle<typeof schema>>;
vi.mock("$lib/server/db", () => ({
	get db() {
		return db;
	},
}));

import {
	listGeneratedFileHistory,
	restoreGeneratedFileVersion,
} from "./generated-file-history";

const { artifactChunks, artifacts, chatGeneratedFiles, conversations, users } =
	schema;
const owner = "owner";
const chatId = "chat";

function addVersion(
	id: string,
	version: number,
	familyId = "family",
	conversationId = chatId,
) {
	const fileId = `file-${id}`;
	db.insert(chatGeneratedFiles)
		.values({
			id: fileId,
			userId: owner,
			conversationId,
			filename: "notes.txt",
			storagePath: `chat/${fileId}.txt`,
		})
		.run();
	db.insert(artifacts)
		.values({
			id,
			userId: owner,
			conversationId,
			type: "generated_output",
			name: "Notes",
			contentText: `Result ${version}`,
			metadataJson: JSON.stringify({
				documentFamilyId: familyId,
				versionNumber: version,
				sourceChatFileId: fileId,
				originalChatFileId: fileId,
			}),
		})
		.run();
}

beforeEach(() => {
	sqlite = new Database(":memory:");
	db = drizzle(sqlite, { schema });
	migrate(db, { migrationsFolder: "drizzle" });
	db.insert(users)
		.values([
			{ id: owner, email: "owner@example.com", passwordHash: "fixture" },
			{
				id: "stranger",
				email: "stranger@example.com",
				passwordHash: "fixture",
			},
		])
		.run();
	db.insert(conversations)
		.values([
			{ id: chatId, title: "Generated files", userId: owner },
			{ id: "another-chat", title: "Earlier files", userId: owner },
			{ id: "private", title: "Private", userId: owner, memoryIncognito: true },
		])
		.run();
	addVersion("v1", 1, "family", "another-chat");
	addVersion("v2", 2);
});

afterEach(() => sqlite.close());

it("restores as an appended reference, keeps the source and current rows, and makes a retry idempotent", () => {
	db.insert(artifactChunks)
		.values({
			id: "chunk-v1",
			artifactId: "v1",
			userId: owner,
			conversationId: "another-chat",
			chunkIndex: 0,
			contentText: "Earlier result",
		})
		.run();
	const before = db.select().from(artifacts).all();
	const request = {
		userId: owner,
		artifactId: "v2",
		versionId: "v1",
		expectedCurrentId: "v2",
	};
	const result = restoreGeneratedFileVersion(request);
	expect(result.status).toBe("restored");
	if (result.status !== "restored")
		throw new Error("Restore did not append the version");
	const restored = result.versions[0];
	expect(restored).toMatchObject({
		version: 3,
		restoredFrom: 1,
		sourceChatFileId: "file-v1",
	});
	expect(
		listGeneratedFileHistory(owner, "v1").map(({ version }) => version),
	).toEqual([3, 2, 1]);
	expect(
		db
			.select()
			.from(artifacts)
			.all()
			.filter((row) => row.id !== restored.id),
	).toEqual(before);
	expect(db.select().from(chatGeneratedFiles).all()).toHaveLength(2);
	expect(
		db
			.select()
			.from(artifactChunks)
			.where(eq(artifactChunks.artifactId, restored.id))
			.get(),
	).toMatchObject({
		contentText: "Earlier result",
		userId: owner,
		conversationId: "another-chat",
	});
	expect(restoreGeneratedFileVersion(request)).toEqual(result);
	expect(
		restoreGeneratedFileVersion({ ...request, expectedCurrentId: "stale" }),
	).toEqual({ status: "conflict" });
});

it("keeps uploads single-version and refuses cross-family, unowned and incognito history", () => {
	addVersion("unrelated", 1, "other");
	addVersion("incognito", 1, "family", "private");
	db.insert(artifacts)
		.values({
			id: "upload",
			userId: owner,
			type: "source_document",
			name: "Upload",
		})
		.run();

	expect(listGeneratedFileHistory(owner, "v1").map(({ id }) => id)).toEqual([
		"v2",
		"v1",
	]);
	expect(listGeneratedFileHistory(owner, "upload")).toEqual([]);
	expect(listGeneratedFileHistory(owner, "incognito")).toEqual([]);
	expect(listGeneratedFileHistory("stranger", "v2")).toEqual([]);
	expect(
		restoreGeneratedFileVersion({
			userId: owner,
			artifactId: "v2",
			versionId: "unrelated",
			expectedCurrentId: "v2",
		}),
	).toEqual({ status: "unavailable" });
});

it("lists and restores an archived duplicate while preserving the original artifact and bytes", () => {
	db.update(artifacts)
		.set({ retrievalClass: "archived_duplicate" })
		.where(eq(artifacts.id, "v1"))
		.run();

	// Knowledge may change retrieval eligibility without changing the user-visible file family.
	const previous = db
		.select()
		.from(artifacts)
		.where(eq(artifacts.id, "v1"))
		.get();
	const files = db.select().from(chatGeneratedFiles).all();
	const versions = listGeneratedFileHistory(owner, "v1");
	expect(
		versions.map(({ id, sourceChatFileId }) => [id, sourceChatFileId]),
	).toEqual([
		["v2", "file-v2"],
		["v1", "file-v1"],
	]);

	const restored = restoreGeneratedFileVersion({
		userId: owner,
		artifactId: "v1",
		versionId: "v1",
		expectedCurrentId: "v2",
	});
	expect(restored.status).toBe("restored");
	if (restored.status !== "restored")
		throw new Error("Missing restored version");
	expect(restored.versions[0]).toMatchObject({
		version: 3,
		restoredFrom: 1,
		sourceChatFileId: "file-v1",
	});
	expect(
		db
			.select()
			.from(artifacts)
			.where(eq(artifacts.id, restored.versions[0].id))
			.get(),
	).toMatchObject({ retrievalClass: "durable" });
	expect(listGeneratedFileHistory(owner, "v1")).toEqual(restored.versions);
	expect(
		db.select().from(artifacts).where(eq(artifacts.id, "v1")).get(),
	).toEqual(previous);
	expect(db.select().from(chatGeneratedFiles).all()).toEqual(files);
});

it("does not grant history to archived rows with the wrong owner, storage, or export source", () => {
	for (const id of ["foreign-artifact", "foreign-file", "stored", "export"]) {
		addVersion(id, 3);
		db.update(artifacts)
			.set({ retrievalClass: "archived_duplicate" })
			.where(eq(artifacts.id, id))
			.run();
	}
	db.update(artifacts)
		.set({ userId: "stranger" })
		.where(eq(artifacts.id, "foreign-artifact"))
		.run();
	db.update(chatGeneratedFiles)
		.set({ userId: "stranger" })
		.where(eq(chatGeneratedFiles.id, "file-foreign-file"))
		.run();
	db.update(artifacts)
		.set({ storagePath: "uploads/private.txt" })
		.where(eq(artifacts.id, "stored"))
		.run();
	db.update(artifacts)
		.set({
			metadataJson: JSON.stringify({
				documentFamilyId: "family",
				sourceChatFileId: "file-export",
				artifactExport: true,
			}),
		})
		.where(eq(artifacts.id, "export"))
		.run();

	expect(listGeneratedFileHistory(owner, "v2").map(({ id }) => id)).toEqual([
		"v2",
		"v1",
	]);
	for (const id of ["foreign-artifact", "foreign-file", "stored", "export"]) {
		expect(listGeneratedFileHistory(owner, id)).toEqual([]);
	}
});
