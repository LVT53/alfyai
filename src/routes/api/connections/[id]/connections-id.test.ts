import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/outbound", () => ({
	createConnectionRevocationFetch:
		(_origin: string, _provider: string, method: "GET" | "DELETE") =>
		(url: string, init?: RequestInit) =>
			fetch(url, { ...init, method }),
}));

vi.mock("$lib/server/services/connections/store", () => ({
	getConnection: vi.fn(),
	getConnectionWithCredential: vi.fn(),
	getConnectionWriteSecret: vi.fn(),
	setAllowWrites: vi.fn(),
	setDefaultOn: vi.fn(),
	setEnabledCapabilities: vi.fn(),
	setPlexCategoryEnabled: vi.fn(),
	setWriteAllowlist: vi.fn(),
	deleteConnection: vi.fn(),
}));

import {
	deleteConnection,
	getConnection,
	getConnectionWithCredential,
	getConnectionWriteSecret,
	setAllowWrites,
	setDefaultOn,
	setEnabledCapabilities,
	setPlexCategoryEnabled,
	setWriteAllowlist,
} from "$lib/server/services/connections/store";
import { DELETE, PATCH } from "./+server";

const mockGetConnection = getConnection as ReturnType<typeof vi.fn>;
const mockSetAllowWrites = setAllowWrites as ReturnType<typeof vi.fn>;
const mockSetDefaultOn = setDefaultOn as ReturnType<typeof vi.fn>;
const mockSetEnabledCapabilities = setEnabledCapabilities as ReturnType<
	typeof vi.fn
>;
const mockSetWriteAllowlist = setWriteAllowlist as ReturnType<typeof vi.fn>;
const mockDeleteConnection = deleteConnection as ReturnType<typeof vi.fn>;

const googleConnection = {
	id: "conn-1",
	userId: "owner-user",
	provider: "google" as const,
	label: "Google",
	accountIdentifier: "person@example.com",
	status: "connected" as const,
	statusDetail: null,
	defaultOn: true,
	allowWrites: false,
	writeAllowlist: [],
	capabilities: ["calendar"],
	config: {},
	oauthScopes: ["calendar"],
	tokenExpiresAt: null,
	hasSecret: true,
	hasWriteSecret: false,
	createdAt: 1,
	updatedAt: 1,
};

const nextcloudConnection = {
	...googleConnection,
	id: "conn-2",
	provider: "nextcloud" as const,
	label: "Nextcloud",
	capabilities: ["files"],
	oauthScopes: [],
};

function makeEvent(body: unknown, id = "conn-1", userId = "owner-user") {
	const method = body === undefined ? "DELETE" : "PATCH";
	return {
		request: new Request(`http://localhost/api/connections/${id}`, {
			method,
			headers: { "Content-Type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		}),
		locals: { user: { id: userId, role: "user" } },
		params: { id },
		url: new URL(`http://localhost/api/connections/${id}`),
		route: { id: "/api/connections/[id]" },
	} as Parameters<typeof PATCH>[0] & Parameters<typeof DELETE>[0];
}

describe("/api/connections/[id]", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockGetConnection.mockResolvedValue(googleConnection);
		mockSetAllowWrites.mockResolvedValue(googleConnection);
		mockSetDefaultOn.mockResolvedValue(googleConnection);
		mockSetEnabledCapabilities.mockResolvedValue(googleConnection);
		mockSetWriteAllowlist.mockResolvedValue(googleConnection);
		mockDeleteConnection.mockResolvedValue(true);
	});

	describe("PATCH", () => {
		it("validates a Plex toggle and limits it to the caller's Plex connection", async () => {
			const change = { plexCategory: { category: "music", enabled: false } };
			expect((await PATCH(makeEvent(change))).status).toBe(400);
			const plex = {
				...googleConnection,
				provider: "plex",
				capabilities: ["media"],
				plexCategories: ["movies", "tv"],
			};
			mockGetConnection.mockResolvedValue(plex);
			expect(
				(
					await PATCH(
						makeEvent({ plexCategory: { category: "photo", enabled: true } }),
					)
				).status,
			).toBe(400);
			expect(
				(await PATCH(makeEvent({ ...change, capabilities: ["media"] }))).status,
			).toBe(400);
			expect(setPlexCategoryEnabled).not.toHaveBeenCalled();
			vi.mocked(setPlexCategoryEnabled).mockReturnValue({
				...googleConnection,
				provider: "plex",
				plexCategories: ["movies", "tv"],
			});
			const res = await PATCH(makeEvent(change));
			expect(res.status).toBe(200);
			expect((await res.json()).plexCategories).toEqual(["movies", "tv"]);
			expect(setPlexCategoryEnabled).toHaveBeenCalledWith(
				"owner-user",
				"conn-1",
				"music",
				false,
			);
		});

		it("keeps a cycling bridge read-only even if writes are requested directly", async () => {
			mockGetConnection.mockResolvedValue({
				...googleConnection,
				provider: "bosch",
				capabilities: ["cycling"],
			});
			expect((await PATCH(makeEvent({ allowWrites: true }))).status).toBe(403);
			expect(mockSetAllowWrites).not.toHaveBeenCalled();
		});
		it("returns 404 for another user's connection id (no cross-user mutation)", async () => {
			mockGetConnection.mockResolvedValue(null);

			const response = await PATCH(makeEvent({ allowWrites: true }));
			const data = await response.json();

			expect(response.status).toBe(404);
			expect(data.error).toBeTruthy();
			expect(mockSetAllowWrites).not.toHaveBeenCalled();
		});

		it("rejects a non-boolean allowWrites with 400", async () => {
			const response = await PATCH(
				makeEvent({ allowWrites: "yes" as unknown as boolean }),
			);
			expect(response.status).toBe(400);
			expect(mockSetAllowWrites).not.toHaveBeenCalled();
		});

		it("rejects a non-boolean defaultOn with 400", async () => {
			const response = await PATCH(
				makeEvent({ defaultOn: "yes" as unknown as boolean }),
			);
			expect(response.status).toBe(400);
			expect(mockSetDefaultOn).not.toHaveBeenCalled();
		});

		it("rejects an unknown capability with 400", async () => {
			const response = await PATCH(
				makeEvent({ capabilities: ["calendar", "photos"] }),
			);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data.error).toBeTruthy();
			expect(mockSetEnabledCapabilities).not.toHaveBeenCalled();
		});

		it("requires an existing Google grant to enable calendar editing by PATCH, including legacy grants", async () => {
			expect((await PATCH(makeEvent({ allowWrites: true }))).status).toBe(403);
			expect(mockSetAllowWrites).not.toHaveBeenCalled();
			mockGetConnection.mockResolvedValue({
				...googleConnection,
				oauthScopes: ["https://www.googleapis.com/auth/calendar.events"],
			});
			expect((await PATCH(makeEvent({ allowWrites: true }))).status).toBe(200);
		});

		it("updates only the supplied fields", async () => {
			mockGetConnection.mockResolvedValue(nextcloudConnection);
			const response = await PATCH(makeEvent({ allowWrites: true }));

			expect(response.status).toBe(200);
			expect(mockSetAllowWrites).toHaveBeenCalledWith(
				"owner-user",
				"conn-1",
				true,
			);
			expect(mockSetDefaultOn).not.toHaveBeenCalled();
			expect(mockSetEnabledCapabilities).not.toHaveBeenCalled();
		});

		it("requires Microsoft consent before enabling Outlook on a files-only connection", async () => {
			mockGetConnection.mockResolvedValue({
				...googleConnection,
				provider: "onedrive",
				capabilities: ["files"],
				oauthScopes: ["Files.Read"],
			});
			const response = await PATCH(
				makeEvent({ capabilities: ["files", "calendar"] }),
			);
			expect(response.status).toBe(400);
			expect(mockSetEnabledCapabilities).not.toHaveBeenCalled();
		});
		it("applies allowed capabilities and returns the updated connection", async () => {
			const updated = { ...googleConnection, capabilities: ["calendar"] };
			mockSetEnabledCapabilities.mockResolvedValue(updated);
			mockGetConnection
				.mockResolvedValueOnce(googleConnection)
				.mockResolvedValueOnce(updated);

			const response = await PATCH(makeEvent({ capabilities: ["calendar"] }));
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(mockSetEnabledCapabilities).toHaveBeenCalledWith(
				"owner-user",
				"conn-1",
				["calendar"],
			);
			expect(data).toEqual(updated);
		});

		it("never includes a secret field in the response body", async () => {
			mockGetConnection.mockResolvedValue(nextcloudConnection);
			const response = await PATCH(makeEvent({ allowWrites: true }));
			const text = await response.text();

			expect(text).not.toContain("secretCiphertext");
			expect(text).not.toContain("writeSecretCiphertext");
		});

		describe("writeAllowlist (Issue 7.1)", () => {
			beforeEach(() => {
				mockGetConnection.mockResolvedValue(nextcloudConnection);
			});

			it("normalizes and persists a valid list", async () => {
				const response = await PATCH(
					makeEvent(
						{ writeAllowlist: ["/AlfyAI", "Documents//Notes/"] },
						"conn-2",
					),
				);

				expect(response.status).toBe(200);
				expect(mockSetWriteAllowlist).toHaveBeenCalledWith(
					"owner-user",
					"conn-2",
					["/AlfyAI", "/Documents/Notes"],
				);
			});

			it("rejects a non-array writeAllowlist with 400", async () => {
				const response = await PATCH(
					makeEvent(
						{ writeAllowlist: "/AlfyAI" as unknown as string[] },
						"conn-2",
					),
				);

				expect(response.status).toBe(400);
				expect(mockSetWriteAllowlist).not.toHaveBeenCalled();
			});

			it("rejects an entry that escapes the allowed root (path traversal) with 400", async () => {
				const response = await PATCH(
					makeEvent({ writeAllowlist: ["/AlfyAI/../../etc"] }, "conn-2"),
				);
				const data = await response.json();

				expect(response.status).toBe(400);
				expect(data.error).toBeTruthy();
				expect(mockSetWriteAllowlist).not.toHaveBeenCalled();
			});

			it("rejects an empty-string entry with 400", async () => {
				const response = await PATCH(
					makeEvent({ writeAllowlist: ["/AlfyAI", "   "] }, "conn-2"),
				);

				expect(response.status).toBe(400);
				expect(mockSetWriteAllowlist).not.toHaveBeenCalled();
			});

			it("rejects more than 20 entries with 400", async () => {
				const tooMany = Array.from({ length: 21 }, (_, i) => `/folder-${i}`);
				const response = await PATCH(
					makeEvent({ writeAllowlist: tooMany }, "conn-2"),
				);

				expect(response.status).toBe(400);
				expect(mockSetWriteAllowlist).not.toHaveBeenCalled();
			});

			it("returns 404 for another user's connection id (no cross-user mutation)", async () => {
				mockGetConnection.mockResolvedValue(null);

				const response = await PATCH(
					makeEvent({ writeAllowlist: ["/AlfyAI"] }, "conn-2"),
				);

				expect(response.status).toBe(404);
				expect(mockSetWriteAllowlist).not.toHaveBeenCalled();
			});
		});
	});

	describe("DELETE", () => {
		const fetchProvider = vi.fn<typeof fetch>();
		const mockSnapshot = vi.mocked(getConnectionWithCredential);

		function setConnection(
			connection: NonNullable<
				Awaited<ReturnType<typeof getConnection>>
			> = googleConnection,
			value = '{"accessToken":"access","refreshToken":"refresh"}',
		) {
			mockGetConnection.mockResolvedValue(connection);
			mockSnapshot.mockResolvedValue({
				connection,
				credential: { value, version: "1" },
			});
		}

		beforeEach(() => {
			fetchProvider.mockReset();
			vi.stubGlobal("fetch", fetchProvider);
			vi.mocked(getConnectionWriteSecret).mockResolvedValue(null);
			setConnection();
		});

		afterEach(() => vi.unstubAllGlobals());

		it("revokes the Google refresh grant once before removing the caller’s connection", async () => {
			fetchProvider.mockResolvedValueOnce(new Response(null, { status: 200 }));
			const response = await DELETE(makeEvent(undefined));

			expect(response.status).toBe(200);
			expect(await response.json()).toEqual({
				ok: true,
				revocation: "revoked",
			});
			expect(fetchProvider).toHaveBeenCalledExactlyOnceWith(
				"https://oauth2.googleapis.com/revoke",
				expect.objectContaining({
					method: "POST",
					body: new URLSearchParams({ token: "refresh" }),
					redirect: "error",
				}),
			);
			expect(mockDeleteConnection).toHaveBeenCalledWith("owner-user", "conn-1");
			expect(fetchProvider).toHaveBeenCalledBefore(mockDeleteConnection);
		});

		it("removes the local Google grant when the provider request fails", async () => {
			fetchProvider.mockRejectedValueOnce(new Error("network unavailable"));
			const response = await DELETE(makeEvent(undefined));
			expect(await response.json()).toEqual({ ok: true, revocation: "failed" });
			expect(fetchProvider).toHaveBeenCalledTimes(1);
			expect(mockDeleteConnection).toHaveBeenCalledWith("owner-user", "conn-1");
		});

		it("deletes only the Nextcloud app password used for authentication", async () => {
			setConnection(
				{
					...googleConnection,
					...nextcloudConnection,
					config: {
						serverUrl: "https://cloud.example/nextcloud",
						loginName: "person",
					},
				},
				"app-password",
			);
			fetchProvider.mockResolvedValueOnce(
				Response.json({ ocs: { meta: { status: "ok" } } }),
			);
			const response = await DELETE(makeEvent(undefined, "conn-2"));
			expect(await response.json()).toEqual({
				ok: true,
				revocation: "revoked",
			});
			expect(fetchProvider).toHaveBeenCalledExactlyOnceWith(
				"https://cloud.example/nextcloud/ocs/v2.php/core/apppassword?format=json",
				expect.objectContaining({
					method: "DELETE",
					headers: expect.objectContaining({
						Authorization: "Basic cGVyc29uOmFwcC1wYXNzd29yZA==",
					}),
				}),
			);
		});

		it("sends a public GitHub token in the request body and reports acceptance", async () => {
			setConnection({ ...googleConnection, provider: "github" }, "ghp_example");
			fetchProvider.mockResolvedValueOnce(new Response(null, { status: 202 }));
			const response = await DELETE(makeEvent(undefined));
			expect(await response.json()).toEqual({
				ok: true,
				revocation: "requested",
			});
			expect(fetchProvider).toHaveBeenCalledExactlyOnceWith(
				"https://api.github.com/credentials/revoke",
				expect.objectContaining({
					method: "POST",
					body: '{"credentials":["ghp_example"]}',
					headers: expect.not.objectContaining({
						Authorization: expect.anything(),
					}),
				}),
			);
		});

		it.each([
			{
				provider: "github",
				config: { baseUrl: "https://github.example/api/v3" },
			},
			{ provider: "onedrive", config: {} },
			{ provider: "apple", config: {} },
		] as const)(
			"returns manual removal for $provider without calling the provider",
			async (row) => {
				setConnection({ ...googleConnection, ...row });
				const response = await DELETE(makeEvent(undefined));
				expect(await response.json()).toEqual({
					ok: true,
					revocation: "manual",
				});
				expect(fetchProvider).not.toHaveBeenCalled();
				expect(mockDeleteConnection).toHaveBeenCalledOnce();
			},
		);

		it("uses Immich’s self-key lookup and only revokes the exact authorized key", async () => {
			setConnection(
				{
					...googleConnection,
					provider: "immich",
					config: { origin: "https://photos.example" },
				},
				"photo-key",
			);
			fetchProvider.mockResolvedValueOnce(
				Response.json({
					id: "6113c827-4b79-4fea-9eb3-2c83286b62d3",
					name: "AlfyAI (read-only)",
					permissions: ["apiKey.delete"],
				}),
			);
			fetchProvider.mockResolvedValueOnce(new Response(null, { status: 204 }));
			const response = await DELETE(makeEvent(undefined));
			expect(await response.json()).toEqual({
				ok: true,
				revocation: "revoked",
			});
			expect(fetchProvider).toHaveBeenNthCalledWith(
				1,
				"https://photos.example/api/api-keys/me",
				expect.objectContaining({ headers: { "x-api-key": "photo-key" } }),
			);
			expect(fetchProvider).toHaveBeenNthCalledWith(
				2,
				"https://photos.example/api/api-keys/6113c827-4b79-4fea-9eb3-2c83286b62d3",
				expect.objectContaining({
					method: "DELETE",
					headers: { "x-api-key": "photo-key" },
				}),
			);
		});

		it("removes the local Immich key when the existing key lacks permission", async () => {
			setConnection(
				{
					...googleConnection,
					provider: "immich",
					config: { origin: "https://photos.example" },
				},
				"photo-key",
			);
			fetchProvider.mockResolvedValueOnce(
				Response.json({
					id: "6113c827-4b79-4fea-9eb3-2c83286b62d3",
					name: "AlfyAI (read-only)",
					permissions: ["asset.read"],
				}),
			);
			const response = await DELETE(makeEvent(undefined));
			expect(await response.json()).toEqual({ ok: true, revocation: "failed" });
			expect(fetchProvider).toHaveBeenCalledTimes(1);
			expect(mockDeleteConnection).toHaveBeenCalledOnce();
		});

		it("returns 404 for another user's connection id without attempting revocation", async () => {
			mockGetConnection.mockResolvedValue(null);

			const response = await DELETE(makeEvent(undefined));
			expect(response.status).toBe(404);
			expect((await response.json()).error).toBeTruthy();
			expect(fetchProvider).not.toHaveBeenCalled();
			expect(mockDeleteConnection).not.toHaveBeenCalled();
		});
	});
});
