import { describe, expect, it } from "vitest";
import { MEMORY_PROBLEM_GROUPS } from "$lib/memory-health-types";
import { describeMemoryCode, hasMemoryCodeGroup } from "./admin-health-codes";
import { MEMORY_DELIVERY_ERROR_CODES } from "./delivery-errors";

/** The job engine's own codes, which a Memory job can carry too. */
const ENGINE_CODES = ["job_failed", "no_verdict"];

describe("what a Memory job's code means to an administrator", () => {
	it("gives every code a group", () => {
		const missing = [...MEMORY_DELIVERY_ERROR_CODES, ...ENGINE_CODES].filter(
			(code) => !hasMemoryCodeGroup(code),
		);
		expect(
			missing,
			"These codes have no group. Add each to one list in CODES (admin-health-codes.ts): the group whose words are true of it on the administrator's page and whose retryHelps is right for it. Use `unknown` only when no group is.",
		).toEqual([]);
	});

	it("says whether trying again can help", () => {
		const helps = (code: string) =>
			MEMORY_PROBLEM_GROUPS[describeMemoryCode(code).group].retryHelps;
		expect(helps("native_unavailable")).toBe(true);
		expect(helps("memory_worker_lost")).toBe(true);
		expect(helps("memory_edit_rejected")).toBe(false);
		expect(helps("memory_bank_unpublished_facts")).toBe(false);
		expect(helps("memory_source_revoked")).toBe(false);
	});

	it("never passes on a code it does not know", () => {
		for (const stored of ["My kayak is green", "toString", "", null])
			expect(describeMemoryCode(stored)).toEqual({
				group: "unknown",
				code: null,
			});
		expect(describeMemoryCode("native_unavailable")).toEqual({
			group: "unreachable",
			code: "native_unavailable",
		});
	});

	it("gives every group words of its own", () => {
		const keys = Object.values(MEMORY_PROBLEM_GROUPS).map(
			(group) => group.labelKey,
		);
		expect(new Set(keys).size).toBe(keys.length);
	});
});
