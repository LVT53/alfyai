import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	artifactChunks,
	artifacts,
	chatGeneratedFiles,
	conversations,
} from "$lib/server/db/schema";
import { parseJsonRecord } from "$lib/server/utils/json";
import { parseWorkingDocumentMetadata } from "./document-metadata";

function ownedGeneratedFiles(userId: string, scope: SQL) {
	return db
		.select({ artifact: artifacts, file: chatGeneratedFiles })
		.from(artifacts)
		.innerJoin(conversations, eq(conversations.id, artifacts.conversationId))
		.innerJoin(
			chatGeneratedFiles,
			and(
				eq(chatGeneratedFiles.conversationId, conversations.id),
				sql`${chatGeneratedFiles.id} = json_extract(${artifacts.metadataJson}, '$.sourceChatFileId')`,
			),
		)
		.where(
			and(
				scope,
				eq(artifacts.type, "generated_output"),
				// Knowledge deduplicates retrieval independently of the files people can review.
				inArray(artifacts.retrievalClass, ["durable", "archived_duplicate"]),
				eq(artifacts.userId, userId),
				eq(chatGeneratedFiles.userId, userId),
				isNull(artifacts.storagePath),
				eq(conversations.userId, userId),
				eq(conversations.memoryIncognito, false),
				sql`coalesce(json_extract(${artifacts.metadataJson}, '$.artifactExport'), 0) = 0`,
			),
		);
}

type FileRow = ReturnType<
	ReturnType<typeof ownedGeneratedFiles>["all"]
>[number];

function describe(row: FileRow) {
	const metadata = parseJsonRecord(row.artifact.metadataJson);
	const version = parseWorkingDocumentMetadata(metadata);
	return {
		id: row.artifact.id,
		title:
			typeof metadata?.fileDisplayName === "string"
				? metadata.fileDisplayName
				: (version.documentLabel ?? row.file.filename),
		filename: row.file.filename,
		mimeType: row.file.mimeType,
		sizeBytes: row.file.sizeBytes,
		sourceChatFileId: row.file.id,
		conversationId: row.file.conversationId,
		createdAt: row.artifact.createdAt.getTime(),
		version: version.versionNumber ?? 1,
		restoredFrom:
			typeof metadata?.restoredFromVersion === "number"
				? metadata.restoredFromVersion
				: null,
	};
}

export type GeneratedFileVersion = ReturnType<typeof describe>;

function familyFor(userId: string, artifactId: string) {
	const anchor = ownedGeneratedFiles(
		userId,
		eq(artifacts.id, artifactId),
	).get();
	if (!anchor) return [];
	const familyId = parseWorkingDocumentMetadata(
		parseJsonRecord(anchor.artifact.metadataJson),
	).documentFamilyId;
	if (!familyId) return [anchor];

	return ownedGeneratedFiles(
		userId,
		sql`json_extract(${artifacts.metadataJson}, '$.documentFamilyId') = ${familyId}`,
	)
		.orderBy(
			desc(
				sql`coalesce(json_extract(${artifacts.metadataJson}, '$.versionNumber'), 1)`,
			),
			desc(artifacts.createdAt),
			desc(artifacts.updatedAt),
			desc(artifacts.id),
		)
		.all();
}

export function listGeneratedFileHistory(userId: string, artifactId: string) {
	return familyFor(userId, artifactId).map(describe);
}

export function restoreGeneratedFileVersion(params: {
	userId: string;
	artifactId: string;
	versionId: string;
	expectedCurrentId: string;
}) {
	return db.transaction(() => {
		const family = familyFor(params.userId, params.artifactId);
		const current = family[0];
		const target = family.find((row) => row.artifact.id === params.versionId);
		if (!current || !target || current.artifact.id === target.artifact.id) {
			return { status: "unavailable" } as const;
		}

		const currentMetadata = parseJsonRecord(current.artifact.metadataJson);
		if (current.artifact.id !== params.expectedCurrentId) {
			const alreadyRestored =
				currentMetadata?.supersedesArtifactId === params.expectedCurrentId &&
				currentMetadata?.restoredFromArtifactId === target.artifact.id;
			return alreadyRestored
				? ({ status: "restored", versions: family.map(describe) } as const)
				: ({ status: "conflict" } as const);
		}
		const targetMetadata = parseJsonRecord(target.artifact.metadataJson) ?? {};
		// The original card keeps its file-to-artifact mapping. The appended
		// version only needs the source reference used by the normal File viewer.
		const {
			originalChatFileId: _original,
			generatedDocumentRenderedChatFileIds: _rendered,
			fileProductionJobId: _job,
			...metadata
		} = targetMetadata;
		const now = new Date();
		const [artifact] = db
			.insert(artifacts)
			.values({
				...target.artifact,
				id: randomUUID(),
				userId: params.userId,
				retrievalClass: "durable",
				name: current.artifact.name,
				metadataJson: JSON.stringify({
					...metadata,
					fileDisplayName: currentMetadata?.fileDisplayName,
					documentFamilyStatus: "active",
					versionNumber: describe(current).version + 1,
					supersedesArtifactId: current.artifact.id,
					restoredFromArtifactId: target.artifact.id,
					restoredFromVersion: describe(target).version,
				}),
				createdAt: now,
				updatedAt: now,
			})
			.returning()
			.all();

		const chunks = db
			.select()
			.from(artifactChunks)
			.where(eq(artifactChunks.artifactId, target.artifact.id))
			.all();
		for (const chunk of chunks) {
			db.insert(artifactChunks)
				.values({
					...chunk,
					id: randomUUID(),
					artifactId: artifact.id,
					userId: params.userId,
					conversationId: artifact.conversationId,
					createdAt: now,
					updatedAt: now,
				})
				.run();
		}
		return {
			status: "restored",
			versions: [
				describe({ artifact, file: target.file }),
				...family.map(describe),
			],
		} as const;
	});
}
