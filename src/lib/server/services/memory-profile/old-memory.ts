// The old Memory's own tables, and whether two databases hold the same of them
// for one person. No app imports: the operator's command line reads it on a
// backup before the app is loaded.

import { createHash } from "node:crypto";
import type Database from "better-sqlite3";

/** Nobody reads them once the account is on Hindsight. */
export const OLD_MEMORY_TABLES = [
	"memory_profile_items",
	"memory_profile_item_provenance",
	"memory_review_items",
	"memory_review_resolutions",
	"memory_projection_state",
	"conversation_memory_watermarks",
	"memory_consolidation_reports",
	"memory_dirty_ledger",
	"memory_rework_telemetry",
] as const;

/** The old Memory's vectors, which live in a table shared with files. */
export const OLD_MEMORY_VECTORS = "subject_type = 'memory_profile_item'";

/**
 * One hash over every value of every row the old Memory holds of a person: the
 * rows a fresh start deletes and no chat brings back. A count and a last row
 * would miss a row written anew in its place. It is made of what people wrote,
 * so it is for comparing only and never printed, logged or put in a report.
 */
export function oldMemoryFingerprint(
	database: Database.Database,
	userId: string,
): string {
	const hash = createHash("sha256");
	for (const [table, only] of [
		...OLD_MEMORY_TABLES.map((name) => [name, "1"]),
		["semantic_embeddings", OLD_MEMORY_VECTORS],
	]) {
		hash.update(`${table}\n`);
		for (const row of database
			.prepare(
				`SELECT * FROM "${table}" WHERE user_id = ? AND ${only} ORDER BY rowid`,
			)
			.iterate(userId))
			hash.update(`${JSON.stringify(row)}\n`);
	}
	return hash.digest("hex");
}
