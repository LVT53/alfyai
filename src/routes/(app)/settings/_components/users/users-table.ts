import type { AdminManagedUserSummary } from "$lib/server/services/user-admin";

/** All that naming a person takes, so any list with a name and an email can. */
type NamedUser = Pick<AdminManagedUserSummary, "name" | "email">;

export type UserRoleFilter = "all" | "admin";

export function userLabel(user: NamedUser): string {
	return user.name?.trim() || user.email;
}

export function userInitials(user: NamedUser): string {
	const label = userLabel(user).trim();
	// An email fallback initials off its local part only, so "anna@alfy.hu"
	// reads as AN rather than borrowing a letter from the domain.
	const source = label.includes("@") ? label.split("@")[0] : label;
	if (!source) return "?";
	const words = source.split(/[\s._-]+/).filter(Boolean);
	if (words.length === 0) return source.slice(0, 2).toUpperCase();
	if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
	return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function matchesUserSearch(
	user: AdminManagedUserSummary,
	query: string,
): boolean {
	const trimmed = query.trim().toLowerCase();
	if (!trimmed) return true;
	return `${user.name ?? ""} ${user.email}`.toLowerCase().includes(trimmed);
}

export function filterUsers(
	users: AdminManagedUserSummary[],
	options: { search?: string; role?: UserRoleFilter } = {},
): AdminManagedUserSummary[] {
	const role = options.role ?? "all";
	const search = options.search ?? "";
	return users
		.filter((user) => (role === "all" ? true : user.role === role))
		.filter((user) => matchesUserSearch(user, search));
}

function recencyOf(user: AdminManagedUserSummary): number {
	return user.lastActiveAt ?? user.createdAt ?? 0;
}

function compareText(left: string, right: string): number {
	return left.localeCompare(right, undefined, { sensitivity: "base" });
}

export function sortUsers(
	users: AdminManagedUserSummary[],
): AdminManagedUserSummary[] {
	return [...users].sort(
		(left, right) =>
			recencyOf(right) - recencyOf(left) ||
			compareText(userLabel(left), userLabel(right)),
	);
}

export type PageResult<T> = {
	rows: T[];
	page: number;
	pageCount: number;
	total: number;
	/** 1-based index of the first row on this page (0 when empty). */
	from: number;
	/** 1-based index of the last row on this page (0 when empty). */
	to: number;
};

export function paginate<T>(
	rows: T[],
	page: number,
	perPage: number,
): PageResult<T> {
	const size = Math.max(1, Math.floor(perPage) || 1);
	const total = rows.length;
	const pageCount = Math.max(1, Math.ceil(total / size));
	const safePage = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
	const start = (safePage - 1) * size;
	const pageRows = rows.slice(start, start + size);
	return {
		rows: pageRows,
		page: safePage,
		pageCount,
		total,
		from: total === 0 ? 0 : start + 1,
		to: total === 0 ? 0 : start + pageRows.length,
	};
}

export type UserAccountSummary = {
	total: number;
	admins: number;
	neverSignedIn: number;
};

export function summarizeAccounts(
	users: AdminManagedUserSummary[],
): UserAccountSummary {
	return {
		total: users.length,
		admins: users.filter((user) => user.role === "admin").length,
		neverSignedIn: users.filter((user) => !user.lastActiveAt).length,
	};
}

export type LastActiveDescriptor =
	| { kind: "never" }
	| { kind: "now" }
	| { kind: "minutes"; value: number }
	| { kind: "hours"; value: number }
	| { kind: "yesterday" }
	| { kind: "days"; value: number }
	| { kind: "date"; value: number };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Turns a timestamp into a *descriptor* rather than a string: the component
 * maps it to a translated phrase, so "2 min ago" / "3 d ago" exist in both
 * dictionaries instead of being hard-coded English here.
 */
export function describeLastActive(
	timestamp: number | null | undefined,
	now: number = Date.now(),
): LastActiveDescriptor {
	if (timestamp == null || !Number.isFinite(timestamp) || timestamp <= 0) {
		return { kind: "never" };
	}
	const elapsed = Math.max(0, now - timestamp);
	if (elapsed < MINUTE) return { kind: "now" };
	if (elapsed < HOUR)
		return { kind: "minutes", value: Math.floor(elapsed / MINUTE) };
	if (elapsed < DAY)
		return { kind: "hours", value: Math.floor(elapsed / HOUR) };
	if (elapsed < 2 * DAY) return { kind: "yesterday" };
	if (elapsed < 30 * DAY)
		return { kind: "days", value: Math.floor(elapsed / DAY) };
	return { kind: "date", value: timestamp };
}

export function formatCount(value: number, locale?: string): string {
	if (!Number.isFinite(value)) return "—";
	return new Intl.NumberFormat(locale, {
		notation: "compact",
		maximumFractionDigits: 1,
	}).format(value);
}
