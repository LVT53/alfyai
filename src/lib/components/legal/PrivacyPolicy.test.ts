// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import legalDict, { PRIVACY_POLICY_SECTIONS } from "$lib/i18n/legal";
import PrivacyPolicy from "./PrivacyPolicy.svelte";

describe("PrivacyPolicy", () => {
	it("renders the policy title and last-updated line", () => {
		render(PrivacyPolicy);

		expect(
			screen.getByRole("heading", { level: 1, name: "Privacy Policy" }),
		).toBeInTheDocument();
		expect(screen.getAllByText(/Last updated/).length).toBeGreaterThan(0);
	});

	it("renders every section title from the single content source", () => {
		render(PrivacyPolicy);

		const index = screen.getByRole("navigation", {
			name: "Privacy policy sections",
		});
		expect(within(index).getAllByRole("link")).toHaveLength(
			PRIVACY_POLICY_SECTIONS.length,
		);
		for (const section of PRIVACY_POLICY_SECTIONS) {
			const title = legalDict.en[`legal.privacy.section.${section}.title`];
			const heading = screen.getByRole("heading", { level: 2, name: title });
			expect(heading.closest("section")).toHaveAttribute("id", section);
			expect(within(index).getByRole("link", { name: title })).toHaveAttribute(
				"href",
				`#${section}`,
			);
		}
	});

	it("renders contiguous bullet lines as a single semantic list, with following prose outside it", () => {
		render(PrivacyPolicy);
		const section = screen
			.getByRole("heading", { name: "How we use your information" })
			.closest("section");
		expect.assert(section instanceof HTMLElement);
		const list = within(section).getByRole("list");
		expect(within(list).getAllByRole("listitem")).toHaveLength(4);
		expect(list).toHaveTextContent("To provide the service");
		expect(list).not.toHaveTextContent("•");
		expect(list.nextElementSibling).toHaveTextContent(
			"We do not sell your data",
		);
	});

	it("includes the required substantive sections so none can silently disappear", () => {
		render(PrivacyPolicy);
		const body = document.body.textContent ?? "";

		// Connectors + encryption.
		expect(body).toMatch(/calendar/i);
		expect(body).toMatch(/Limited Use/);
		expect(body).toMatch(/AES-GCM/);
		// Data locality (local processing + first-time cloud warning).
		expect(body).toMatch(/local model/i);
		expect(body).toMatch(/one-time warning/i);
		// Third-party model providers.
		expect(body).toMatch(/third-party cloud model/i);
		// Memory + incognito.
		expect(body).toMatch(/incognito/i);
		expect(body).toMatch(/saved-but-untracked/i);
		// Writes are confirmed, never autonomous.
		expect(body).toMatch(/explicitly review and confirm/i);
		// Export + erasure.
		expect(body).toMatch(/Account Data Archive/i);
		expect(body).toMatch(/erasure/i);
		// Use limits: no sale, no ads, no training on conversations.
		expect(body).toMatch(/do not sell your data/i);
		// Sharing, retention, children.
		expect(body).toMatch(/Sentry/);
		expect(body).toMatch(/while your account is active/i);
		expect(body).toMatch(/not directed to children/i);
		// Entity + contact.
		expect(body).toMatch(/AlfyAI/);
		expect(body).toMatch(/levente@alfydesign\.com/);
		// No leftover placeholders anywhere in the rendered policy.
		expect(body).not.toMatch(/placeholder/i);
	});
});
