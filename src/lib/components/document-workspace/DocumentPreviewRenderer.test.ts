// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { standardReportPreviewCsp } from "$lib/server/services/file-serving-response-policy";
import DocumentPreviewRenderer from "./DocumentPreviewRenderer.svelte";

const pdfMocks = vi.hoisted(() => ({
	renderCancel: vi.fn(),
	render: vi.fn(),
	getPage: vi.fn(),
	getDocument: vi.fn(),
}));

const officeMocks = vi.hoisted(() => ({
	renderOfficePreview: vi.fn(),
}));

const markdownMocks = vi.hoisted(() => ({
	renderHighlightedText: vi.fn(
		async (content: string, language: string | undefined) =>
			`<pre><code data-language="${language ?? ""}">${content}</code></pre>`,
	),
	renderMarkdown: vi.fn(
		async (content: string) =>
			`<article><h1>${content.replace(/^#\s*/, "")}</h1></article>`,
	),
}));

// The report's own policy, as the server builds it: its scripts by their hashes.
const STANDARD_REPORT_CSP = standardReportPreviewCsp();

vi.mock("pdfjs-dist", () => ({
	GlobalWorkerOptions: {
		workerSrc: "",
	},
	VerbosityLevel: {
		ERRORS: 0,
	},
	setVerbosityLevel: vi.fn(),
	getDocument: pdfMocks.getDocument,
}));

vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({
	default: "/mock-pdf-worker.mjs",
}));

vi.mock("$lib/utils/markdown-loader", () => markdownMocks);

vi.mock("./preview-runtime/office", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("./preview-runtime/office")>();
	return {
		...actual,
		renderOfficePreview: officeMocks.renderOfficePreview,
	};
});

function openPreview(
	overrides: Partial<{
		open: boolean;
		artifactId: string | null;
		previewUrl: string | null;
		filename: string;
		mimeType: string | null;
	}> = {},
) {
	return render(DocumentPreviewRenderer, {
		props: {
			open: true,
			artifactId: "test-123",
			filename: "document.pdf",
			mimeType: "application/pdf",
			...overrides,
		},
	});
}

function mockFetchBlob(blob: Blob, init: ResponseInit = {}) {
	(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
		ok: true,
		status: 200,
		headers: new Headers(init.headers),
		blob: () => Promise.resolve(blob),
	});
}

function mockPendingFetch() {
	(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
		() => new Promise(() => undefined),
	);
}

function deferredPreviewResponse(content: string, type = "text/plain") {
	let resolveResponse!: (response: {
		ok: boolean;
		status: number;
		blob: () => Promise<Blob>;
	}) => void;
	const blob = vi.fn(() => Promise.resolve(new Blob([content], { type })));
	const responsePromise = new Promise<{
		ok: boolean;
		status: number;
		blob: () => Promise<Blob>;
	}>((resolve) => {
		resolveResponse = resolve;
	});

	return {
		blob,
		responsePromise,
		resolve: () =>
			resolveResponse({
				ok: true,
				status: 200,
				blob,
			}),
	};
}

describe("DocumentPreviewRenderer", () => {
	const createObjectURL = vi.fn(() => "blob:preview-url");
	const revokeObjectURL = vi.fn();

	beforeEach(() => {
		vi.clearAllMocks();
		global.fetch = vi.fn();
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
			() => undefined,
		);
		Object.defineProperty(URL, "createObjectURL", {
			configurable: true,
			value: createObjectURL,
		});
		Object.defineProperty(URL, "revokeObjectURL", {
			configurable: true,
			value: revokeObjectURL,
		});
		pdfMocks.render.mockImplementation(() => ({
			promise: Promise.resolve(),
			cancel: pdfMocks.renderCancel,
		}));
		pdfMocks.getPage.mockImplementation(async () => ({
			getViewport: vi.fn(({ scale }: { scale: number }) => ({
				width: 640 * scale,
				height: 480 * scale,
			})),
			render: pdfMocks.render,
		}));
		pdfMocks.getDocument.mockImplementation(() => ({
			promise: Promise.resolve({
				numPages: 1,
				getPage: pdfMocks.getPage,
			}),
			destroy: vi.fn(() => Promise.resolve()),
		}));
		officeMocks.renderOfficePreview.mockImplementation(
			async (adapter: { kind: string }) => {
				switch (adapter.kind) {
					case "docx":
						return {
							status: "ready",
							kind: "docx",
							html: "<p>Mock DOCX content</p>",
						};
					case "xlsx":
						return {
							status: "ready",
							kind: "xlsx",
							html: '<div class="xlsx-container"><table class="xlsx-table"><tr><td>Total</td><td>225</td></tr></table></div>',
						};
					case "pptx":
						return {
							status: "ready",
							kind: "pptx",
							totalPages: 2,
							currentPage: 1,
							html: `
								<div class="pptx-container">
									<div class="pptx-slide"><img src="data:image/png;base64,one" alt="Slide 1" class="pptx-slide-image" /><div class="pptx-slide-badge">Slide 1 / 2</div></div>
									<div class="pptx-slide-separator" aria-hidden="true"></div>
									<div class="pptx-slide"><img src="data:image/png;base64,two" alt="Slide 2" class="pptx-slide-image" /><div class="pptx-slide-badge">Slide 2 / 2</div></div>
								</div>`,
						};
					case "odt":
						return {
							status: "ready",
							kind: "odt",
							html: '<div class="odt-preview"><h1>ODT Title</h1><p>Hello from ODT preview</p></div>',
						};
					default:
						return {
							status: "error",
							kind: adapter.kind,
							error: "Failed to render office file",
						};
				}
			},
		);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("renders nothing when closed", () => {
		const { container } = openPreview({
			open: false,
		});

		expect(container.innerHTML.trim()).toBe("<!---->");
	});

	it("shows loading state while the runtime fetch is pending", () => {
		mockPendingFetch();

		openPreview();

		expect(screen.getByText("Loading preview...")).toBeInTheDocument();
		expect(
			document.querySelector(".preview-page-skeleton"),
		).toBeInTheDocument();
	});

	it("shows runtime errors and retries through the same preview source", async () => {
		(global.fetch as ReturnType<typeof vi.fn>)
			.mockRejectedValueOnce(new Error("Network error"))
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				blob: () =>
					Promise.resolve(
						new Blob(["const answer = 42;"], { type: "text/plain" }),
					),
			});

		openPreview({
			filename: "notes.ts",
			mimeType: "text/plain",
		});

		expect(
			await screen.findByText("Couldn't open this file."),
		).toBeInTheDocument();
		await fireEvent.click(screen.getByRole("button", { name: "Try again" }));

		await waitFor(() => {
			expect(screen.getByText("const answer = 42;")).toBeInTheDocument();
		});
		expect(global.fetch).toHaveBeenCalledTimes(2);
	});

	it("keeps the selected document preview when an older load finishes late", async () => {
		const first = deferredPreviewResponse("first document");
		const second = deferredPreviewResponse("second document");
		(global.fetch as ReturnType<typeof vi.fn>).mockImplementation(
			(url: string) => {
				if (url.includes("first-artifact")) return first.responsePromise;
				if (url.includes("second-artifact")) return second.responsePromise;
				throw new Error(`Unexpected preview URL: ${url}`);
			},
		);

		const { rerender } = openPreview({
			artifactId: "first-artifact",
			filename: "first.txt",
			mimeType: "text/plain",
		});

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledWith(
				"/api/knowledge/first-artifact/preview",
			);
		});

		await rerender({
			artifactId: "second-artifact",
			filename: "second.txt",
			mimeType: "text/plain",
		});
		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledWith(
				"/api/knowledge/second-artifact/preview",
			);
		});

		second.resolve();
		expect(await screen.findByText("second document")).toBeInTheDocument();

		first.resolve();
		await waitFor(() => expect(first.blob).toHaveBeenCalled());
		expect(screen.getByText("second document")).toBeInTheDocument();
		expect(screen.queryByText("first document")).not.toBeInTheDocument();
	});

	it("maps missing files to the shared failure state", async () => {
		(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
			ok: false,
			status: 404,
		});

		openPreview();

		expect(
			await screen.findByText("Couldn't open this file."),
		).toBeInTheDocument();
	});

	it("shows unavailable preview state without fetching when no preview source exists", () => {
		openPreview({
			artifactId: null,
			previewUrl: null,
			filename: "source-less.pdf",
			mimeType: "application/pdf",
		});

		expect(screen.getByText("Couldn't open this file.")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
		expect(global.fetch).not.toHaveBeenCalled();
	});

	it("treats whitespace-only explicit preview URLs as a missing preview source", () => {
		openPreview({
			artifactId: null,
			previewUrl: "   ",
			filename: "source-less.pdf",
			mimeType: "application/pdf",
		});

		expect(screen.getByText("Couldn't open this file.")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
		expect(global.fetch).not.toHaveBeenCalled();
	});

	it("renders as an embedded preview region without standalone modal chrome", () => {
		mockPendingFetch();

		openPreview({
			filename: "embedded.pdf",
		});

		expect(screen.queryByRole("presentation")).not.toBeInTheDocument();
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		expect(
			screen.getByRole("region", { name: "embedded.pdf" }),
		).toBeInTheDocument();
		expect(
			screen.queryByLabelText("Close file preview"),
		).not.toBeInTheDocument();
		expect(screen.queryByText("File Preview")).not.toBeInTheDocument();
	});

	it("does not close on Escape because the workspace shell owns closing", async () => {
		mockPendingFetch();

		openPreview();
		await fireEvent.keyDown(window, { key: "Escape" });

		expect(screen.getByText("Loading preview...")).toBeInTheDocument();
	});

	it("shows unsupported-file messaging with the local download fallback", async () => {
		mockFetchBlob(new Blob(["content"], { type: "application/octet-stream" }));

		openPreview({
			filename: "archive.unknown",
			mimeType: "application/octet-stream",
		});

		expect(
			await screen.findByText("Couldn't open this file."),
		).toBeInTheDocument();
		await fireEvent.click(
			screen.getByRole("button", { name: /download instead/i }),
		);
		expect(createObjectURL).toHaveBeenCalled();
		expect(revokeObjectURL).toHaveBeenCalledWith("blob:preview-url");
	});

	it("saves the local download fallback under its type's extension", async () => {
		const names: string[] = [];
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
			this: HTMLAnchorElement,
		) {
			names.push(this.download);
		});
		mockFetchBlob(new Blob(["content"], { type: "application/zip" }));

		openPreview({ filename: "Q3 bundle v1.2", mimeType: "application/zip" });

		await fireEvent.click(
			await screen.findByRole("button", { name: /download instead/i }),
		);
		expect(names).toEqual(["Q3 bundle v1.2.zip"]);
	});

	it("prefers the specific mimeType over a generic blob type for the download name", async () => {
		const names: string[] = [];
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
			this: HTMLAnchorElement,
		) {
			names.push(this.download);
		});
		mockFetchBlob(new Blob(["content"], { type: "application/octet-stream" }));

		openPreview({ filename: "Q3 bundle v1.2", mimeType: "application/zip" });

		await fireEvent.click(
			await screen.findByRole("button", { name: /download instead/i }),
		);
		expect(names).toEqual(["Q3 bundle v1.2.zip"]);
	});

	it("leaves supported-file downloads to the workspace shell", async () => {
		mockFetchBlob(new Blob(["PDF content"], { type: "application/pdf" }));

		openPreview();

		expect(await screen.findByTestId("pdf-preview")).toBeInTheDocument();
		expect(
			screen.queryByLabelText("Download document.pdf"),
		).not.toBeInTheDocument();
	});

	it("renders PDFs through the preview runtime PDF adapter", async () => {
		mockFetchBlob(new Blob(["%PDF-1.7 content"], { type: "application/pdf" }));

		openPreview({
			filename: "document.pdf",
			mimeType: "application/pdf",
		});

		expect(await screen.findByTestId("pdf-preview")).toBeInTheDocument();
		expect(await screen.findByTestId("preview-page-input")).toHaveDisplayValue(
			"1",
		);
		expect(screen.getByText("of 1")).toBeInTheDocument();
	});

	it("renders images through the preview runtime image adapter", async () => {
		mockFetchBlob(new Blob(["image data"], { type: "image/png" }));

		openPreview({
			filename: "image.png",
			mimeType: "image/png",
		});

		expect(
			await screen.findByTestId("image-preview-stage"),
		).toBeInTheDocument();
		expect(screen.getByAltText("image.png")).toHaveAttribute(
			"src",
			"blob:preview-url",
		);
	});

	it("renders highlighted source text from the text adapter", async () => {
		mockFetchBlob(new Blob(["const answer = 42;"], { type: "text/plain" }));

		openPreview({
			filename: "notes.ts",
			mimeType: "text/plain",
		});

		expect(await screen.findByText("const answer = 42;")).toBeInTheDocument();
		expect(document.querySelector(".file-text-preview code")).toHaveAttribute(
			"data-language",
			"typescript",
		);
	});

	it("renders CSV through the text adapter table surface", async () => {
		mockFetchBlob(new Blob(["Name,Total\nAlfy,225"], { type: "text/csv" }));

		openPreview({
			filename: "metrics.csv",
			mimeType: "text/csv",
		});

		expect(await screen.findByText("Name")).toBeInTheDocument();
		expect(screen.getByText("225")).toBeInTheDocument();
		expect(document.querySelector(".csv-table")).toBeInTheDocument();

		const csv = screen.getByText("225");
		const scroll = new WheelEvent("wheel", {
			bubbles: true,
			cancelable: true,
			deltaY: 100,
		});
		const zoom = new WheelEvent("wheel", {
			bubbles: true,
			cancelable: true,
			metaKey: true,
			deltaY: -100,
		});
		csv.dispatchEvent(scroll);
		expect(scroll.defaultPrevented).toBe(false);
		csv.dispatchEvent(zoom);
		expect(zoom.defaultPrevented).toBe(true);
		await waitFor(() => {
			expect(
				screen.getByRole("button", { name: "Reset zoom" }),
			).toHaveTextContent("112%");
		});
	});

	it("renders Markdown through the text adapter document surface", async () => {
		mockFetchBlob(new Blob(["# Project Notes"], { type: "text/markdown" }));

		openPreview({
			filename: "notes.md",
			mimeType: "text/markdown",
		});

		expect(
			await screen.findByRole("heading", { name: "Project Notes" }),
		).toBeInTheDocument();
		expect(
			document.querySelector(".markdown-document-preview"),
		).toBeInTheDocument();
		expect(
			document.querySelector(".file-text-preview"),
		).not.toBeInTheDocument();
	});

	it("renders HTML through a sandboxed static iframe", async () => {
		mockFetchBlob(
			new Blob(
				[
					"<main><h1>Website Export</h1></main><script>document.body.dataset.executed = 'yes'</script>",
				],
				{ type: "text/html" },
			),
		);

		openPreview({
			filename: "site.html",
			mimeType: "text/html",
		});

		const frame = await screen.findByTitle("site.html preview");
		expect(frame).toHaveAttribute("sandbox", "");
		expect(frame).toHaveAttribute(
			"srcdoc",
			expect.stringContaining("Website Export"),
		);
		expect(frame.getAttribute("srcdoc")).not.toContain("<script>");
		expect(document.body.dataset.executed).toBeUndefined();
		const shell = document.querySelector(".html-preview-shell");
		expect(shell).toBeInTheDocument();
		expect(window.getComputedStyle(shell as Element).height).toBe("100%");
		expect(window.getComputedStyle(shell as Element).padding).toBe("0px");
		expect(window.getComputedStyle(shell as Element).backgroundColor).toBe(
			"rgba(0, 0, 0, 0)",
		);
		expect(window.getComputedStyle(frame).height).toBe("100%");
		expect(window.getComputedStyle(frame).flexGrow).toBe("1");
		expect(window.getComputedStyle(frame).borderTopWidth).toBe("0px");
		expect(window.getComputedStyle(frame).borderRadius).toBe("0px");
		expect(window.getComputedStyle(frame).backgroundColor).toBe(
			"rgba(0, 0, 0, 0)",
		);
		expect(
			window.getComputedStyle(
				document.querySelector(".preview-body-embedded") as Element,
			).overflowY,
		).toBe("hidden");

		await fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
		expect(
			(shell as HTMLElement).style.getPropertyValue("--html-preview-zoom"),
		).toBe("1.25");
		expect(screen.getByTitle("site.html preview")).toBe(frame);
		expect(frame).toHaveAttribute("sandbox", "");
	});

	describe("a generated standard report", () => {
		const REPORT =
			'<!doctype html><html><head><title>Atlas Report</title></head><body><div id="report-viewer"><article id="report-content"><h1>Report</h1><p>The train leaves at nine.</p></article></div><script>document.body.dataset.reportRuntime = \'ready\'</script></body></html>';
		const ADDRESS = "/api/chat/files/file-9/preview";
		const openReport = (
			readAloudReport: { onSource: (reading: unknown) => void } | null = null,
			where: { artifactId: string | null; previewUrl: string | null } = {
				artifactId: null,
				previewUrl: ADDRESS,
			},
		) => {
			mockFetchBlob(new Blob([REPORT], { type: "text/html" }), {
				headers: { "Content-Security-Policy": STANDARD_REPORT_CSP },
			});
			return render(DocumentPreviewRenderer, {
				props: {
					open: true,
					...where,
					filename: "atlas-report.html",
					mimeType: "text/html",
					readAloudReport,
				},
			});
		};

		it("is framed by its own preview address, in the report's sandbox, so it runs under its own response's policy", async () => {
			openReport();
			const frame = await screen.findByTitle("atlas-report.html preview");
			expect(frame).toHaveAttribute(
				"sandbox",
				"allow-scripts allow-popups allow-popups-to-escape-sandbox",
			);
			// Its own address: a copy the browser cached before the bridge is not used.
			expect(frame).toHaveAttribute("src", `${ADDRESS}?rb=2`);
			expect(frame.hasAttribute("srcdoc")).toBe(false);
			expect(document.body.dataset.reportRuntime).toBeUndefined();
		});

		it("only accepts gesture messages from its own opaque report frame", async () => {
			openReport();
			const frame = (await screen.findByTitle(
				"atlas-report.html preview",
			)) as HTMLIFrameElement;
			const reset = screen.getByRole("button", { name: "Reset zoom" });
			const data = {
				v: 1,
				kind: "alfy.reportZoom",
				type: "wheel",
				direction: 1,
			};
			window.dispatchEvent(
				new MessageEvent("message", { origin: "null", source: window, data }),
			);
			window.dispatchEvent(
				new MessageEvent("message", {
					origin: window.location.origin,
					source: frame.contentWindow,
					data,
				}),
			);
			await tick();
			expect(reset).toHaveTextContent("100%");
			window.dispatchEvent(
				new MessageEvent("message", {
					origin: "null",
					source: frame.contentWindow,
					data,
				}),
			);
			await tick();
			expect(reset).toHaveTextContent("112%");
			expect(screen.getByTitle("atlas-report.html preview")).toBe(frame);
		});

		it("is torn down when it navigates itself, and Reload frames it again", async () => {
			openReport();
			const frame = await screen.findByTitle("atlas-report.html preview");
			frame.dispatchEvent(new Event("load")); // the page's own load
			frame.dispatchEvent(new Event("load")); // the report navigating itself
			await tick();
			expect(screen.queryByTitle("atlas-report.html preview")).toBeNull();
			expect(screen.getByRole("alert")).toHaveTextContent(
				"This report tried to open another page in the panel, so Alfy stopped it.",
			);
			await fireEvent.click(
				screen.getByRole("button", { name: "Reload the report" }),
			);
			const again = await screen.findByTitle("atlas-report.html preview");
			expect(again === frame).toBe(false);
			expect(again).toHaveAttribute("src", `${ADDRESS}?rb=2`);
			again.dispatchEvent(new Event("load"));
			await tick();
			expect(screen.queryByRole("alert")).toBeNull();
		});

		it("hands the panel read aloud's source over the report, named by the address that showed it, only when the panel asks", async () => {
			const onSource = vi.fn();
			openReport({ onSource });
			await screen.findByTitle("atlas-report.html preview");
			await vi.waitFor(() =>
				expect(onSource).toHaveBeenCalledWith({
					report: { fileId: "file-9" },
					source: expect.any(Object),
				}),
			);
			const last = onSource.mock.calls.at(-1)?.[0] as
				| { source: { root(): Element | null } }
				| undefined;
			if (!last)
				throw new Error("expected the source callback to have been called");
			const { source } = last;
			// The page's own inert copy of what the address answered with.
			expect(source.root()?.id).toBe("report-content");
			expect(source.root()?.ownerDocument).not.toBe(document);
		});

		it("names a report opened from the Knowledge library by its library item", async () => {
			const onSource = vi.fn();
			openReport({ onSource }, { artifactId: "lib-1", previewUrl: null });
			const frame = await screen.findByTitle("atlas-report.html preview");
			expect(frame).toHaveAttribute("src", "/api/knowledge/lib-1/preview?rb=2");
			await vi.waitFor(() =>
				expect(onSource).toHaveBeenCalledWith({
					report: { artifactId: "lib-1" },
					source: expect.any(Object),
				}),
			);
		});

		// Security review M2: the address a report is framed by and the trust to run its
		// scripts come from one load. Moving to another file never frames the new
		// address under the report's sandbox, not even for one flush.
		it("never frames an address its trust did not come from, while the panel moves to another file", async () => {
			const view = openReport();
			const frame = await screen.findByTitle("atlas-report.html preview");
			expect(frame).toHaveAttribute("src", `${ADDRESS}?rb=2`);
			const framed: string[] = [];
			const setAttribute = vi.spyOn(Element.prototype, "setAttribute");
			const srcSetter = vi.spyOn(HTMLIFrameElement.prototype, "src", "set");
			(global.fetch as ReturnType<typeof vi.fn>).mockReturnValue(
				new Promise(() => {}),
			);
			await view.rerender({ previewUrl: "/api/chat/files/other-file/preview" });
			await tick();
			setAttribute.mock.calls.forEach(([name, value], call) => {
				if (
					name === "src" &&
					setAttribute.mock.contexts[call] instanceof HTMLIFrameElement
				)
					framed.push(String(value));
			});
			for (const [value] of srcSetter.mock.calls) framed.push(String(value));
			expect(framed.filter((src) => src.includes("other-file"))).toEqual([]);
		});

		it("offers nothing to read aloud when the panel does not ask", async () => {
			openReport(null);
			await screen.findByTitle("atlas-report.html preview");
			expect(
				document.querySelector('[data-testid="report-read-from-here"]'),
			).toBeNull();
		});
	});

	it("renders DOCX through the office adapter surface", async () => {
		mockFetchBlob(
			new Blob(["docx content"], {
				type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
			}),
		);

		openPreview({
			filename: "document.docx",
			mimeType:
				"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		});

		expect(await screen.findByText("Mock DOCX content")).toBeInTheDocument();
		expect(officeMocks.renderOfficePreview).toHaveBeenCalledWith(
			expect.objectContaining({ kind: "docx" }),
		);

		const content = screen.getByText("Mock DOCX content");
		const touchStart = new Event("touchstart", { bubbles: true });
		Object.defineProperty(touchStart, "touches", {
			value: [
				{ clientX: 0, clientY: 0 },
				{ clientX: 100, clientY: 0 },
			],
		});
		const touchMove = new Event("touchmove", {
			bubbles: true,
			cancelable: true,
		});
		Object.defineProperty(touchMove, "touches", {
			value: [
				{ clientX: 0, clientY: 0 },
				{ clientX: 150, clientY: 0 },
			],
		});
		content.dispatchEvent(touchStart);
		content.dispatchEvent(touchMove);
		expect(touchMove.defaultPrevented).toBe(true);
		await waitFor(() => {
			expect(
				screen.getByRole("button", { name: "Reset zoom" }),
			).toHaveTextContent("150%");
		});
	});

	it("renders XLSX through the office adapter surface", async () => {
		mockFetchBlob(
			new Blob(["xlsx content"], {
				type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
			}),
		);

		openPreview({
			filename: "spreadsheet.xlsx",
			mimeType:
				"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		});

		expect(await screen.findByText("Total")).toBeInTheDocument();
		expect(screen.getByText("225")).toBeInTheDocument();
		expect(document.querySelector(".xlsx-table")).toBeInTheDocument();
	});

	it("renders PPTX slide navigation and keeps coordinator-owned slide jumps", async () => {
		mockFetchBlob(
			new Blob(["pptx content"], {
				type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
			}),
		);

		openPreview({
			filename: "slides.pptx",
			mimeType:
				"application/vnd.openxmlformats-officedocument.presentationml.presentation",
		});

		const slideTwoImage = await screen.findByAltText("Slide 2");
		const slideTwo = slideTwoImage.closest(".pptx-slide") as HTMLElement;
		const scrollIntoView = vi.fn();
		slideTwo.scrollIntoView = scrollIntoView;

		expect(screen.getByLabelText("Next slide")).toBeInTheDocument();
		expect(screen.getAllByText("Slide 1 / 2").length).toBeGreaterThan(0);

		await fireEvent.click(screen.getByLabelText("Next slide"));

		expect(scrollIntoView).toHaveBeenCalledWith({
			behavior: "smooth",
			block: "start",
		});
	});

	it("renders ODT through the office adapter surface", async () => {
		mockFetchBlob(
			new Blob(["odt content"], {
				type: "application/vnd.oasis.opendocument.text",
			}),
		);

		openPreview({
			filename: "document.odt",
			mimeType: "application/vnd.oasis.opendocument.text",
		});

		expect(await screen.findByText("ODT Title")).toBeInTheDocument();
		expect(screen.getByText("Hello from ODT preview")).toBeInTheDocument();
	});
});
