// What a Memory job's stored code means to an administrator. The groups, their
// words' keys and whether trying again helps are in `$lib/memory-health-types`,
// which the browser reads too; this is only which code belongs to which group.
// `admin-health-codes.test.ts` fails when a code has none.

import type { MemoryProblemGroup } from "$lib/memory-health-types";

const CODES: Readonly<Record<MemoryProblemGroup, readonly string[]>> = {
	/** Hindsight, or the local model that checks an edit, did not answer. */
	unreachable: [
		"memory_curation_unavailable",
		"memory_label_unavailable",
		"native_backlog_limit",
		"native_capability_unavailable",
		"native_unavailable",
	],
	/** Also the waits themselves: no failure, but they can stand on a job that runs out of time. */
	too_slow: [
		"native_bank_busy_waiting",
		"native_bank_repair_waiting",
		"native_consolidation_waiting",
		"native_operation_timeout",
		"native_retain_resubmit_due",
		"native_retain_waiting",
	],
	/** Stopped half-way, or the state moved under it: nothing is wrong with the content. */
	interrupted: [
		"job_failed",
		"memory_cancelled",
		"memory_meaning_check_interrupted",
		"memory_publication_stale",
		"memory_worker_lost",
		"native_acknowledgement_unknown",
		"native_cancelled",
		"native_capture_unstable",
		"no_verdict",
		"stale_memory",
	],
	/** Hindsight took it but could not finish, or what came back could not be published. */
	not_learned: [
		"memory_candidate_correction_date",
		"memory_candidate_curation_drift",
		"memory_candidate_duplicate",
		"memory_candidate_unaccepted",
		"memory_consolidation_incomplete",
		"memory_dependency_check_rejected",
		"memory_dependency_context_changed",
		"memory_dependency_cycle",
		"memory_dependency_default_history",
		"memory_dependency_limit",
		"memory_dependency_restore_pending",
		"memory_no_facts",
		"memory_no_observations",
		"memory_operation_identity_missing",
		"memory_relearned_fact_unasked",
		"memory_unchanged_source_fact_missing",
		"memory_unchanged_source_owner_mismatch",
		"memory_unchanged_source_unverified",
		"native_capture_too_large",
		"native_consolidation_incomplete",
		"native_not_found",
		"native_operation_failed",
		"native_retain_cancelled",
		"native_retain_left_facts",
		"native_retain_resubmit_failed",
	],
	/** Something else of the same Memory has to end first. */
	blocked: [
		"memory_bank_unpublished_facts",
		"memory_curation_publication_held",
		"memory_dependency_paused",
		"memory_dependency_repair_paused",
	],
	/** Refused for what it says, so it is refused again. */
	edit_refused: [
		"memory_edit_invalid",
		"memory_edit_rejected",
		"memory_edit_too_large",
		"memory_source_edit_protected_fact",
	],
	edit_unfinished: [
		"memory_curation_incomplete",
		"memory_edit_date_readback",
		"memory_edit_readback_mismatch",
		"memory_edit_restore_incomplete",
		"memory_edit_restore_pending",
		"memory_edit_restore_readback",
		"memory_edit_restore_source_changed",
		"memory_edit_restore_unavailable",
		"memory_edit_source_missing",
		"memory_meaning_check_missing",
		"memory_predecessor_invalid",
		"memory_predecessor_missing",
		"memory_rejected_cleanup_pending",
	],
	deletion_unfinished: [
		"memory_cleanup_corrupt",
		"memory_cleanup_incomplete",
		"memory_cleanup_publication_pending",
		"memory_cleanup_publication_unverified",
		"memory_dependency_cleanup_incomplete",
	],
	/** The person deleted, changed or moved it, or switched Memory off or cleared it. */
	withdrawn: [
		"memory_account_erasing",
		"memory_account_missing",
		"memory_account_unavailable",
		"memory_bank_missing",
		"memory_bank_unavailable",
		"memory_control_changed",
		"memory_dependency_source_changed",
		"memory_dependency_source_missing",
		"memory_edit_cancelled",
		"memory_edit_source_withdrawn",
		"memory_fence_stale",
		"memory_historical_permission_changed",
		"memory_scope_removed",
		"memory_source_changed",
		"memory_source_control_changed",
		"memory_source_missing",
		"memory_source_revoked",
		"memory_source_scope_changed",
		"memory_source_unavailable",
	],
	/** An administrator has to put a setting, a key or a version right first. */
	setup: [
		"memory_curation_admission_required",
		"memory_curation_model_not_local",
		"memory_curation_model_unavailable",
		"memory_curation_model_unconfigured",
		"memory_unauthorized",
		"native_binding_credentials_changed",
		"native_capability_mismatch",
		"native_config_invalid",
		"native_config_mismatch",
		"native_config_unconfirmed",
		"native_destination_invalid",
		"native_format_unsupported",
		"native_preview_disabled",
		"native_tenant_invalid",
		"native_tenant_unconfigured",
		"native_unauthorized",
	],
	/** Damaged records, the move from the old Memory, and causes nobody named. */
	unknown: [
		"memory_action_corrupt",
		"memory_action_missing",
		"memory_dependency_plan_corrupt",
		"memory_event_conflict",
		"memory_generation_missing",
		"memory_generation_stale",
		"memory_legacy_authority_changed",
		"memory_migration_account_unknown",
		"memory_migration_already_native",
		"memory_migration_authored_observation_changed",
		"memory_migration_cutover_curation_unsupported",
		"memory_migration_excluded",
		"memory_migration_live_curation_prepare_refused",
		"memory_migration_missing",
		"memory_migration_not_cutover",
		"memory_migration_not_ready",
		"memory_migration_recovery_unverified",
		"memory_migration_restart_refused",
		"memory_migration_rewind_unverified",
		"memory_migration_unlocated_curation_refused",
		"memory_migration_withdrawal_boundary",
		"memory_overview_invalid",
		"memory_preparation_failed",
		"memory_quality_account_unknown",
		"memory_quality_consent_changed",
		"memory_quality_not_native",
		"memory_request_conflict",
		"memory_source_corrupt",
		"native_preview_input_invalid",
	],
};

const GROUP_OF: ReadonlyMap<string, MemoryProblemGroup> = new Map(
	Object.entries(CODES).flatMap(([group, codes]) =>
		codes.map((code) => [code, group as MemoryProblemGroup] as const),
	),
);

/**
 * A stored code as it may be shown: its group, and the code itself only when it
 * is a known one. Whatever else the column holds is never passed on.
 */
export function describeMemoryCode(stored: string | null): {
	group: MemoryProblemGroup;
	code: string | null;
} {
	const group = stored === null ? undefined : GROUP_OF.get(stored);
	return group ? { group, code: stored } : { group: "unknown", code: null };
}

/** Whether a code was given a group on purpose. For the test. */
export function hasMemoryCodeGroup(code: string): boolean {
	return GROUP_OF.has(code);
}
