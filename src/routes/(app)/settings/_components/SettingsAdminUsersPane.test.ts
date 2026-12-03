// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { AdminManagedUserSummary } from "$lib/server/services/user-admin";
import SettingsAdminUsersPane from "./SettingsAdminUsersPane.svelte";

const NOW = Date.now();

function user(
	overrides: Partial<AdminManagedUserSummary> & { id: string },
): AdminManagedUserSummary {
	return {
		email: `${overrides.id}@alfy.hu`,
		name: null,
		role: "user",
		createdAt: NOW - 90 * 86_400_000,
		lastActiveAt: NOW - 3_600_000,
		conversationCount: 0,
		messageCount: 0,
		completionTokens: 0,
		reasoningTokens: 0,
		totalTokenCount: 0,
		activeSessionCount: 0,
		favoriteModel: null,
		twoStepEnabled: false,
		twoStepSince: null,
		backupCodesLeft: 0,
		explicitPictureFilterExempt: false,
		owntracksUser: null,
		...overrides,
	} as AdminManagedUserSummary;
}

const users = [
	user({
		id: "levente",
		name: "Levente Alf",
		email: "levente.alf@icloud.com",
		role: "admin",
		messageCount: 4812,
		totalTokenCount: 18_400_000,
		completionTokens: 12_000_000,
		reasoningTokens: 6_400_000,
		conversationCount: 240,
		activeSessionCount: 1,
		lastActiveAt: NOW - 120_000,
	}),
	user({
		id: "kata",
		name: "Kata Bíró",
		email: "kata.biro@alfy.hu",
		messageCount: 1204,
		totalTokenCount: 3_940_000,
		completionTokens: 2_710_000,
		reasoningTokens: 1_230_000,
		conversationCount: 96,
		activeSessionCount: 2,
		lastActiveAt: NOW - 3_600_000,
	}),
	user({
		id: "julia",
		name: "Júlia Fekete",
		email: "julia.fekete@alfy.hu",
		lastActiveAt: null,
	}),
];

function renderPane(props: Record<string, unknown> = {}) {
	return render(SettingsAdminUsersPane, {
		props: {
			users,
			currentUserId: "levente",
			modelNames: { "flash-next": "Flash-Next 8B" },
			selectedUserId: "kata",
			onReload: vi.fn(),
			onOpenCreateUser: vi.fn(),
			onPromoteUser: vi.fn(),
			onDemoteUser: vi.fn(),
			onDeleteUser: vi.fn(),
			onRevokeSessions: vi.fn(),
			onSetExplicitPictureFilterExempt: vi.fn(),
			onSetOwnTracksUser: vi.fn(),
			adminHasTwoStep: false,
			onResetTwoStep: vi.fn().mockResolvedValue(undefined),
			...props,
		},
	});
}

function rowNames(): string[] {
	return screen
		.getAllByTestId("admin-user-row")
		.map((row) => row.getAttribute("data-user-id") ?? "");
}

describe("SettingsAdminUsersPane", () => {
	it("renders one list item per person with an account summary", () => {
		renderPane({ selectedUserId: null });

		expect(rowNames()).toEqual(["levente", "kata", "julia"]);
		expect(
			screen.getByText("3 accounts · 1 admins · 1 never signed in"),
		).toBeInTheDocument();
		expect(screen.getByText("Never")).toBeInTheDocument();
		expect(screen.queryByRole("table")).not.toBeInTheDocument();
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("filters to admins and searches by name or email", async () => {
		renderPane({ selectedUserId: null });
		await fireEvent.click(screen.getByRole("button", { name: "Admins" }));
		expect(rowNames()).toEqual(["levente"]);

		await fireEvent.click(screen.getByRole("button", { name: "Everyone" }));
		await fireEvent.input(screen.getByLabelText("Search by name or email"), {
			target: { value: "biro@alfy" },
		});
		expect(rowNames()).toEqual(["kata"]);
		await fireEvent.click(
			within(screen.getByTestId("admin-user-row")).getByRole("button"),
		);
		const dialog = screen.getByRole("dialog", { name: "Kata Bíró" });
		expect(within(dialog).getByText("1.2K")).toBeInTheDocument();
		expect(within(dialog).getByText("96")).toBeInTheDocument();
	});

	it("asks for confirmation before granting admin access", async () => {
		const onPromoteUser = vi.fn();
		renderPane({ onPromoteUser });

		await fireEvent.click(
			screen.getByRole("button", { name: /Promote to Admin/ }),
		);
		expect(onPromoteUser).not.toHaveBeenCalled();

		expect(screen.getByText("Make Kata Bíró an admin?")).toBeInTheDocument();
		await fireEvent.click(screen.getByTestId("confirm-delete"));
		expect(onPromoteUser).toHaveBeenCalledWith("kata");
	});

	it("asks for confirmation before deleting a user", async () => {
		const onDeleteUser = vi.fn();
		renderPane({ onDeleteUser });

		await fireEvent.click(
			screen.getByRole("button", { name: /Remove person/ }),
		);
		expect(onDeleteUser).not.toHaveBeenCalled();

		await fireEvent.click(screen.getByTestId("confirm-delete"));
		expect(onDeleteUser).toHaveBeenCalledWith("kata");
	});

	it("revokes sessions straight from the metadata row", async () => {
		const onRevokeSessions = vi.fn();
		renderPane({ onRevokeSessions });

		await fireEvent.click(
			screen.getByRole("button", { name: /Revoke Sessions/ }),
		);
		expect(onRevokeSessions).toHaveBeenCalledWith("kata");
	});

	it("shows the explicit-picture filter as on and exempts the person from the detail row", async () => {
		const onSetExplicitPictureFilterExempt = vi.fn();
		renderPane({ onSetExplicitPictureFilterExempt });

		expect(
			screen.getByTestId("admin-user-picture-filter").textContent,
		).toContain("On");
		await fireEvent.click(screen.getByRole("button", { name: "Exempt" }));
		expect(onSetExplicitPictureFilterExempt).toHaveBeenCalledWith("kata", true);
	});

	it("turns the filter back on for an exempt person, the admin's own account included", async () => {
		const onSetExplicitPictureFilterExempt = vi.fn();
		renderPane({
			onSetExplicitPictureFilterExempt,
			selectedUserId: "levente",
			users: users.map((person) =>
				person.id === "levente"
					? { ...person, explicitPictureFilterExempt: true }
					: person,
			),
		});

		expect(
			screen.getByTestId("admin-user-picture-filter").textContent,
		).toContain("Exempt");
		await fireEvent.click(screen.getByRole("button", { name: "Filter again" }));
		expect(onSetExplicitPictureFilterExempt).toHaveBeenCalledWith(
			"levente",
			false,
		);
	});

	it("explains why removing your own account is unavailable", () => {
		renderPane({ selectedUserId: "levente" });

		expect(
			screen.getByRole("button", { name: /Demote to User/ }),
		).toBeDisabled();
		const remove = screen.getByRole("button", { name: "Remove person" });
		expect(remove).toBeDisabled();
		expect(remove).toHaveAccessibleDescription("You can’t remove yourself.");
		expect(
			screen.getByRole("button", { name: /Revoke Sessions/ }),
		).toBeDisabled();
	});

	it("explains why removing the last administrator is unavailable", () => {
		renderPane({ selectedUserId: "levente", currentUserId: "another-admin" });
		const remove = screen.getByRole("button", { name: "Remove person" });
		expect(remove).toBeDisabled();
		expect(remove).toHaveAccessibleDescription(
			"There must be at least one admin.",
		);
	});

	it("paginates long lists and moves between pages", async () => {
		const many = Array.from({ length: 28 }, (_, index) =>
			user({
				id: `user-${index}`,
				name: `User ${String(index).padStart(2, "0")}`,
				lastActiveAt: NOW - index * 60_000,
			}),
		);
		renderPane({
			users: many,
			selectedUserId: null,
			currentUserId: "user-0",
		});

		expect(rowNames()).toHaveLength(25);
		await fireEvent.click(screen.getByRole("button", { name: /Next/ }));
		expect(rowNames()).toHaveLength(3);
		expect(rowNames()[0]).toBe("user-25");
	});
});

describe("SettingsAdminUsersPane — two-step sign-in", () => {
	const withTwoStep = (id: string, since: number, left: number) =>
		user({
			id,
			name: id === "kata" ? "Kata Bíró" : "Levente Alf",
			twoStepEnabled: true,
			twoStepSince: since,
			backupCodesLeft: left,
		});

	it("shows a two-step badge for every person", () => {
		const since = Date.UTC(2026, 9, 2);
		renderPane({
			users: [withTwoStep("kata", since, 6), user({ id: "julia" })],
			selectedUserId: "kata",
		});

		const rowFor = (id: string) =>
			screen
				.getAllByTestId("admin-user-row")
				.find((row) => row.getAttribute("data-user-id") === id);
		const kata = rowFor("kata");
		const julia = rowFor("julia");
		if (!kata || !julia) throw new Error("expected both rows");
		expect(within(kata).getByTestId("admin-user-two-step")).toHaveTextContent(
			"Two-step on",
		);
		expect(within(julia).getByTestId("admin-user-two-step")).toHaveTextContent(
			"Two-step off",
		);
	});

	it("names the detail row's since date and codes left", () => {
		const since = Date.UTC(2026, 9, 2);
		renderPane({
			users: [withTwoStep("kata", since, 6)],
			selectedUserId: "kata",
		});

		const detail = screen.getByTestId("admin-user-detail");
		expect(
			within(detail).getByText(/On since .*2026.*6 backup codes left/),
		).toBeInTheDocument();
	});

	it("offers the reset only when it is on, and never on the admin's own account", async () => {
		const since = Date.UTC(2026, 9, 2);
		renderPane({
			users: [withTwoStep("kata", since, 6)],
			selectedUserId: "kata",
		});
		expect(
			screen.getByRole("button", { name: /Reset two-step sign-in/ }),
		).toBeInTheDocument();

		cleanup();
		renderPane({
			currentUserId: "levente",
			users: [withTwoStep("levente", since, 6), withTwoStep("kata", since, 6)],
			selectedUserId: "levente",
		});
		expect(
			screen.queryByRole("button", { name: /Reset two-step sign-in/ }),
		).not.toBeInTheDocument();
	});

	it("opens the reset dialog with the person's name", async () => {
		const since = Date.UTC(2026, 9, 2);
		renderPane({
			users: [withTwoStep("kata", since, 6)],
			selectedUserId: "kata",
		});

		await fireEvent.click(
			screen.getByRole("button", { name: /Reset two-step sign-in/ }),
		);

		expect(
			screen.getByText("Reset Kata Bíró's two-step sign-in?"),
		).toBeInTheDocument();
	});
});
