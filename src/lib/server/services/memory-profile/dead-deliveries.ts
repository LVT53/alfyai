import { type SQL, sql } from "drizzle-orm";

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
