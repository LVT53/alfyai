import { NativeMemoryError } from "./contracts";

/** What a delivery's failure is stored as when nothing names its cause. */
const UNNAMED_FAILURE = "memory_preparation_failed";

/**
 * Every plain `Error("memory_…")` this folder throws, and whether a delivery
 * that ends with it gets another counted attempt. A plain error carries no
 * retry flag, so it is decided here, from where the code is thrown. `true`
 * only when a new attempt reads the state afresh and can end differently.
 */
const PLAIN_ERRORS = {
	// The bank moved on (its revision) between the snapshot and the
	// publication: a new attempt takes a new snapshot.
	memory_publication_stale: true,
	// A fact not consolidated yet: `native_consolidation_incomplete`, which is
	// retryable, found by publication's own check.
	memory_consolidation_incomplete: true,

	// Every reason the bank fence refuses stays refused: Memory is off (turning
	// it on again moves the control revision this job was queued under), the
	// account is being erased or is gone, the epoch is an old one, the bank is
	// retired, blocked for repair or gone, or the account is on the old memory.
	memory_fence_stale: false,
	memory_account_erasing: false,
	memory_account_unavailable: false,
	memory_unauthorized: false,
	memory_bank_missing: false,
	memory_bank_unavailable: false,
	memory_scope_removed: false,

	// Withdrawn, changed or moved: the person no longer lets this be learned.
	memory_source_revoked: false,
	memory_source_changed: false,
	memory_source_scope_changed: false,
	memory_historical_permission_changed: false,
	memory_dependency_source_changed: false,

	// Refused for their content. `refusedForGood` in `delivery-runner.ts` reads
	// them as final, so none may become retryable.
	memory_candidate_unaccepted: false,
	memory_edit_invalid: false,
	memory_edit_rejected: false,
	memory_edit_too_large: false,

	memory_candidate_correction_date: false,
	memory_candidate_duplicate: false,
	memory_generation_missing: false,
	memory_generation_stale: false,
	memory_unchanged_source_owner_mismatch: false,
	memory_unchanged_source_unverified: false,

	// This attempt no longer owns the job.
	memory_cancelled: false,

	// Records that are missing, damaged or in conflict.
	memory_action_corrupt: false,
	memory_action_missing: false,
	memory_event_conflict: false,
	memory_predecessor_invalid: false,
	memory_request_conflict: false,
	memory_source_corrupt: false,
	memory_source_missing: false,
	memory_source_unavailable: false,

	// The move from the old memory.
	memory_legacy_authority_changed: false,
	memory_migration_account_unknown: false,
	memory_migration_already_native: false,
	memory_migration_authored_observation_changed: false,
	memory_migration_cutover_curation_unsupported: false,
	memory_migration_excluded: false,
	memory_migration_live_curation_prepare_refused: false,
	memory_migration_missing: false,
	memory_migration_not_cutover: false,
	memory_migration_not_ready: false,
	memory_migration_recovery_unverified: false,
	memory_migration_restart_refused: false,
	memory_migration_rewind_unverified: false,
	memory_migration_unlocated_curation_refused: false,
	memory_migration_withdrawal_boundary: false,

	// The quality report's own: never a delivery's.
	memory_quality_account_unknown: false,
	memory_quality_consent_changed: false,
	memory_quality_not_native: false,
} as const satisfies Record<string, boolean>;

/** The codes a `NativeMemoryError` carries; each throw says itself whether it is retryable. */
const NATIVE_ERRORS = [
	"memory_account_missing",
	"memory_action_missing",
	"memory_bank_missing",
	"memory_bank_unpublished_facts",
	"memory_cancelled",
	"memory_candidate_curation_drift",
	"memory_candidate_unaccepted",
	"memory_cleanup_corrupt",
	"memory_cleanup_incomplete",
	"memory_cleanup_publication_pending",
	"memory_cleanup_publication_unverified",
	"memory_control_changed",
	"memory_curation_admission_required",
	"memory_curation_incomplete",
	"memory_curation_model_not_local",
	"memory_curation_model_unavailable",
	"memory_curation_model_unconfigured",
	"memory_curation_publication_held",
	"memory_curation_unavailable",
	"memory_dependency_check_rejected",
	"memory_dependency_cleanup_incomplete",
	"memory_dependency_context_changed",
	"memory_dependency_cycle",
	"memory_dependency_default_history",
	"memory_dependency_limit",
	"memory_dependency_paused",
	"memory_dependency_plan_corrupt",
	"memory_dependency_repair_paused",
	"memory_dependency_restore_pending",
	"memory_dependency_source_changed",
	"memory_dependency_source_missing",
	"memory_edit_date_readback",
	"memory_edit_invalid",
	"memory_edit_readback_mismatch",
	"memory_edit_rejected",
	"memory_edit_restore_incomplete",
	"memory_edit_restore_pending",
	"memory_edit_restore_readback",
	"memory_edit_restore_source_changed",
	"memory_edit_restore_unavailable",
	"memory_edit_source_missing",
	"memory_edit_source_withdrawn",
	"memory_edit_too_large",
	"memory_historical_permission_changed",
	"memory_label_unavailable",
	"memory_meaning_check_interrupted",
	"memory_meaning_check_missing",
	"memory_migration_recovery_unverified",
	"memory_no_facts",
	"memory_no_observations",
	"memory_operation_identity_missing",
	"memory_overview_invalid",
	"memory_predecessor_invalid",
	"memory_predecessor_missing",
	"memory_rejected_cleanup_pending",
	"memory_relearned_fact_unasked",
	"memory_source_control_changed",
	"memory_source_edit_protected_fact",
	"memory_source_missing",
	"memory_unchanged_source_fact_missing",
	"memory_unchanged_source_unverified",
	"native_acknowledgement_unknown",
	"native_backlog_limit",
	"native_bank_busy_waiting",
	"native_bank_repair_waiting",
	"native_binding_credentials_changed",
	"native_cancelled",
	"native_capability_mismatch",
	"native_capability_unavailable",
	"native_capture_too_large",
	"native_capture_unstable",
	"native_config_invalid",
	"native_config_mismatch",
	"native_config_unconfirmed",
	"native_consolidation_incomplete",
	"native_consolidation_waiting",
	"native_destination_invalid",
	"native_format_unsupported",
	"native_not_found",
	"native_operation_failed",
	"native_preview_disabled",
	"native_preview_input_invalid",
	"native_retain_cancelled",
	"native_retain_left_facts",
	"native_retain_resubmit_due",
	"native_retain_resubmit_failed",
	"native_retain_waiting",
	"native_tenant_invalid",
	"native_tenant_unconfigured",
	"native_unauthorized",
	"native_unavailable",
	"stale_memory",
] as const;

/** Codes a Memory job can be stored with that no error carries. */
const RECORDED_CODES = [
	UNNAMED_FAILURE,
	// An Edit withdrawn while its undo was pending (`curation-runner.ts`).
	"memory_edit_cancelled",
	// The attempt's process died (`delivery-job.ts`).
	"memory_worker_lost",
	// A wait on Hindsight that used up its whole time (`delivery-policy.ts`).
	"native_operation_timeout",
] as const;

/**
 * Every code this folder can store on a Memory job, for whoever groups them.
 * The job engine's own (`job_failed`, `no_verdict`) are not here.
 */
export const MEMORY_DELIVERY_ERROR_CODES: readonly string[] = [
	...new Set([
		...Object.keys(PLAIN_ERRORS),
		...NATIVE_ERRORS,
		...RECORDED_CODES,
	]),
].sort();

const KNOWN_CODES: ReadonlySet<string> = new Set(MEMORY_DELIVERY_ERROR_CODES);
const PLAIN_RETRY: ReadonlyMap<string, boolean> = new Map(
	Object.entries(PLAIN_ERRORS),
);

/**
 * A delivery's failure as it may be stored: a code from the closed list and
 * whether another attempt can help. An error the list does not know keeps
 * nothing of its own (its message can quote a chat or a model) and is
 * `memory_preparation_failed`.
 */
export function memoryDeliveryFailure(error: unknown): NativeMemoryError {
	if (error instanceof NativeMemoryError)
		return KNOWN_CODES.has(error.code)
			? error
			: new NativeMemoryError(UNNAMED_FAILURE, error.retryable, error.details);
	const retryable =
		error instanceof Error ? PLAIN_RETRY.get(error.message) : undefined;
	return retryable === undefined
		? new NativeMemoryError(UNNAMED_FAILURE, false)
		: new NativeMemoryError((error as Error).message, retryable);
}

/** The code alone of `memoryDeliveryFailure`. */
export function memoryDeliveryErrorCode(error: unknown): string {
	return memoryDeliveryFailure(error).code;
}

/** An error's class for the log: never its message. */
export function errorClass(error: unknown): string {
	return error instanceof Error
		? error.constructor.name || "Error"
		: typeof error;
}
