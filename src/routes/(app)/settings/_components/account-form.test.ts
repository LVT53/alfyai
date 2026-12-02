import { describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH } from "$lib/shared/password-policy";
import {
	formatCompactCount,
	isEmailChanged,
	validatePasswordChange,
} from "./account-form";

it("treats email case and surrounding whitespace as unchanged", () => {
	expect(isEmailChanged("  PERSON@EXAMPLE.COM  ", "person@example.com")).toBe(
		false,
	);
	expect(isEmailChanged("other@example.com", "person@example.com")).toBe(true);
});

describe("validatePasswordChange", () => {
	const validPassword = "a".repeat(MIN_PASSWORD_LENGTH);
	it("requires the current and new passwords in order", () => {
		expect(validatePasswordChange("", "", "")).toBe(
			"profileTab.passwordNeedsCurrent",
		);
		expect(validatePasswordChange("old", "", "")).toBe(
			"profileTab.passwordNeedsNew",
		);
	});
	it("requires matching passwords of the policy length", () => {
		expect(validatePasswordChange("old", validPassword, "different")).toBe(
			"settings_passwordMismatch",
		);
		expect(validatePasswordChange("old", "short", "short")).toBe(
			"settings_passwordTooShort",
		);
		expect(
			validatePasswordChange("old", validPassword, validPassword),
		).toBeNull();
	});
});

describe("formatCompactCount", () => {
	it.each([
		[0, "0"],
		[-5, "0"],
		[42, "42"],
		[9999, "9999"],
		[12_800, "12.8K"],
		[1_000_000, "1M"],
		[18_400_000, "18.4M"],
		[2_500_000_000, "2.5B"],
	])("formats %s as %s", (input, expected) => {
		expect(formatCompactCount(input)).toBe(expected);
	});
});
