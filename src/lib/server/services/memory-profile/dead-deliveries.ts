import { type SQL, sql } from "drizzle-orm";
import { db } from "$lib/server/db";

/** Why each of `deadDeliveries`' jobs is dead. */
type DeadWhy = "gone" | "withdrawn" | "learned";

/**
 * The queued chat deliveries that can never do anything: nothing of the chat
 * ever reached Hindsight, and the person took it back or its row is gone. With
 * `learned`, also those of a chat that was accepted without being sent, whose
 * delivery has nothing left to do (the operator's settle-dead only).
 *
 * A list of job ids, for `id IN (…)`. Never a job that is running or was put
 * back mid-repair (its replacements may be in Hindsight), never a deletion or
 * an edit.
 */
export function deadDeliveries({ learned = false } = {}): SQL {
	return sql`(
		SELECT dead.id FROM memory_delivery_jobs dead
		LEFT JOIN memory_source_revisions chat ON chat.id = dead.source_id
		WHERE dead.kind = 'source' AND dead.status = 'queued'
			AND instr(coalesce(dead.checkpoint_json, ''), '"dependencyRepair"') = 0
			AND (chat.id IS NULL
				OR (chat.state = 'revoked' AND chat.native_submitted = 0
					AND chat.native_acknowledged = 0
					AND chat.accepted_generation IS NULL
					AND chat.acknowledged_facts_json = '[]')
				${learned ? sql`OR (chat.state = 'accepted' AND chat.native_submitted = 0)` : sql``})
	)`;
}

/** Everything the operator's settle-dead would cancel, of one account or of all. */
export function readDeadDeliveries(
	userId: string | null,
): Array<{ id: string; userId: string; why: DeadWhy }> {
	return db.all(sql`
		SELECT job.id AS id, job.user_id AS userId,
			CASE chat.state WHEN 'revoked' THEN 'withdrawn' WHEN 'accepted' THEN 'learned' ELSE 'gone' END AS why
		FROM memory_delivery_jobs job
		LEFT JOIN memory_source_revisions chat ON chat.id = job.source_id
		WHERE job.id IN ${deadDeliveries({ learned: true })}
			${userId === null ? sql`` : sql`AND job.user_id = ${userId}`}
		ORDER BY job.user_id, job.created_at, job.rowid`);
}
