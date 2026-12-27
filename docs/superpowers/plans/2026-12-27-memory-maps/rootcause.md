# Why messages failed (evidence, 2026-12-27; production read-only, ids/counts only)

Code refs are to 665ff2985, src/lib/server/services/memory-profile/.

## Account 2 (36 failed) - PROVEN
- One of the person's two edited, migrated statements carries the "wording pin" (context.migrationExactWording / legacyReviewResolutionId / legacy item reviewResolution=edited).
- Hindsight consolidated a new chat's fact into the observation resting on that statement: it now has 2 supports, 1 foreign, updated 2026-12-18 01:34 (same minute as the failed 4th attempt).
- publishNativeSnapshot (publication.ts ~2040-2085) -> reconnectVerifiedObservations -> sameSupport demands EXACTLY the old supports -> throws memory_migration_authored_observation_changed, retryable=false.
- The chat's 1 fact is consolidated in Hindsight and cited by 2 observations, unpublished -> landedChats -> every later chat ends memory_bank_unpublished_facts at once (delivery-policy.ts:160, never requeued).
- Retrying as is fails the same way: the merge is permanent in Hindsight. Attempt 4 proved it.
- Still exposed: account 1 (1 pinned), account 2 (2, one already merged), account 8 (1). Any new related chat can trigger it.
- Rule for native edits differs: curatedObservationChanges + verifyNewAssertionCuration ask the model whether the merged text still keeps the edit, then publish.

## The bank-wide block - PROVEN by code
- UNPUBLISHED_CHAT_FACTS: requeue false, retryable true. Nothing in the app retries it; only a person's Retry or scripts/memory-drain.ts. So a chat failing for ANY reason after its retain landed blocks all later learning until an operator acts.

## Error detail is thrown away - PROVEN by code
- delivery-runner.ts:1380-1384 turns every plain Error (32+ distinct memory_* messages) into memory_preparation_failed, retryable=false, message "Memory preparation could not complete.", diagnostics empty. Accounts 3, 5 and 8's root errors cannot be recovered from the rows.

## Account 3 (1 failed)
- Retain ended "completed" with 0 facts in Hindsight; attempt 2 failed after 1 s with the generic code. Blocks nobody (no facts). Exact error unknown; a local reproduction (acknowledged retain, zero facts, resumed attempt) is the lead.

## Account 8 (23 + 2 + cleanups)
- 9 Dec: memory_preparation_failed (generic) on a source, then memory_edit_readback_mismatch on an edited resend (twice, 30 Nov and 9 Dec), later memory_predecessor_invalid on retry. Its later chats were blocked until the document was cleaned up on 18 Dec. Learning works since. 23 stay failed only because nobody retried.

## Workers
- 7 holds after each release switch; `configuring` hold = release mismatch.

## Withdrawn chats: 258 sent ones checked, all gone from Hindsight. The failed source_cleanup jobs (4 acct 1, 3 more there native_not_found, 1 acct 8) left nothing behind.

## Order matters for the retry (checked)
- verifyNewAssertionCuration (curation-runner.ts ~2106-2116) refuses (memory_candidate_curation_drift) when the chat's assertedAt <= the published row's updatedAt. updatedAt is the newest asserted date among the row's own facts (publication.ts ~2263), not the publication time. So a late retry is safe when the backlog runs OLDEST FIRST and before newer chats of the same bank; out of order it can fail four times and block the bank again.
- After a merge an accepted edit's row no longer matches its receipt (acceptedEditPresentations compares support), so a native edit is protected by the model check once per merge, not pinned for ever.
