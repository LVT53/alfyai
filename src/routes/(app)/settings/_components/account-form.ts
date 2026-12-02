import type { I18nKey } from "$lib/i18n";
import { isSameEmailAddress } from "$lib/shared/email-address";
import { MIN_PASSWORD_LENGTH } from "$lib/shared/password-policy";

export function isEmailChanged(email: string, savedEmail: string): boolean {
	return !isSameEmailAddress(email, savedEmail);
}

export function validatePasswordChange(
	currentPassword: string,
	newPassword: string,
	confirmPassword: string,
): I18nKey | null {
	if (!currentPassword) return "profileTab.passwordNeedsCurrent";
	if (!newPassword) return "profileTab.passwordNeedsNew";
	if (newPassword !== confirmPassword) return "settings_passwordMismatch";
	if (newPassword.length < MIN_PASSWORD_LENGTH)
		return "settings_passwordTooShort";
	return null;
}

/**
 * Compact token counts for the Your Activity summary: 18_400_000 → "18.4M".
 * Kept here rather than in the analytics component because the summary
 * card is Profile's, and the full analytics view is another surface.
 */
export function formatCompactCount(value: number): string {
	if (!Number.isFinite(value) || value <= 0) return "0";
	if (value >= 1_000_000_000) return `${trimZero(value / 1_000_000_000)}B`;
	if (value >= 1_000_000) return `${trimZero(value / 1_000_000)}M`;
	if (value >= 10_000) return `${trimZero(value / 1_000)}K`;
	return String(Math.round(value));
}

function trimZero(value: number): string {
	const fixed = value.toFixed(1);
	return fixed.endsWith(".0") ? fixed.slice(0, -2) : fixed;
}
