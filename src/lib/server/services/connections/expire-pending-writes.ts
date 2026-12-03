import { and, eq, lte, ne, or, type SQL, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import { connectionPendingWrites as writes } from "$lib/server/db/schema";
import type { WritePreview } from "./write-guard";

const EMPTY_EXPIRED_PREVIEW = JSON.stringify({
	title: "",
	detail: "",
	reversible: false,
	destructive: false,
	withinAllowlist: null,
	warnings: [],
} satisfies WritePreview);

/**
 * Keep only the operation kind and a terminal receipt for the chat card.
 * The proposal body, destination, preview and deduplication key are gone.
 */
export function sweepExpiredPendingWrites(now: Date, scope?: SQL): number {
	return db
		.update(writes)
		.set({
			status: "expired",
			opJson: sql`json_object(
			'op', json_object(
				'action', json_extract(${writes.opJson}, '$.op.action'),
				'provider', ${writes.provider},
				'connectionId', ${writes.connectionId},
				'summary', '',
				'reversible', json('false'),
				'destructive', json('false')
			),
			'content', ''
		)`,
			previewJson: EMPTY_EXPIRED_PREVIEW,
			idempotencyKey: "",
			etag: null,
		})
		.where(
			and(
				scope,
				or(
					and(eq(writes.status, "pending"), lte(writes.expiresAt, now)),
					and(
						eq(writes.status, "expired"),
						ne(writes.previewJson, EMPTY_EXPIRED_PREVIEW),
					),
				),
			),
		)
		.run().changes;
}
