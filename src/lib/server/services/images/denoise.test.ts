// @self-contained: uses synthetic pixels and the installed FFmpeg binary.
import { execFileSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { denoiseH3Picture } from "./denoise";
import { guardEdit } from "./guards/guard-edit";
import { decodeRaw, encodePng } from "./guards/raw-image";
import { copyOf, sceneAt } from "./guards/test-scene";

const { base, rects, width, height } = sceneAt(208);

function hasBilateralFilter() {
	try {
		return execFileSync("ffmpeg", ["-hide_banner", "-filters"]).includes(
			" bilateral ",
		);
	} catch {
		return false;
	}
}

const hasBilateral = hasBilateralFilter();

describe("H3 Image bilateral denoising", () => {
	it.skipIf(!hasBilateral)(
		"softens grain at the native dimensions",
		async () => {
			const input = copyOf(base);
			for (let i = 0; i < input.data.length; i += 4) {
				input.data[i] = 100 + ((i / 4) % 2) * 12;
				input.data[i + 1] = 100;
				input.data[i + 2] = 100;
			}

			const output = await denoiseH3Picture(
				input,
				new AbortController().signal,
			);
			expect(output).toMatchObject({ width, height });
			expect(Math.abs(output.data[400] - output.data[404])).toBeLessThan(12);
			expect(input.data[400]).toBe(100);
			expect(input.data[404]).toBe(112);
		},
	);

	it("preserves transparent and partially transparent pixels through PNG encoding", async () => {
		const input = copyOf(base);
		input.data[3] = 0;
		input.data[7] = 116;
		const output = await denoiseH3Picture(input, new AbortController().signal);
		expect(output).toBe(input);
		expect((await decodeRaw(await encodePng(output))).data).toEqual(input.data);
	});

	it("returns the original when FFmpeg is unavailable", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.stubEnv("PATH", "");
		try {
			const output = await denoiseH3Picture(base, new AbortController().signal);
			expect(output).toBe(base);
			expect(warn).toHaveBeenCalledOnce();
		} finally {
			vi.unstubAllEnvs();
			warn.mockRestore();
		}
	});

	it.skipIf(!hasBilateral).each([false, true])(
		"changes only pixels covered by the edit guard (marked=%s)",
		async (marked) => {
			const box = rects[0].box;
			const result = copyOf(base);
			for (let y = box.y; y < box.y + box.h; y++) {
				for (let x = box.x; x < box.x + box.w; x++) {
					const i = (y * width + x) * 4;
					result.data.set([226 + (x % 2) * 12, 31, 148, 255], i);
				}
			}
			const guarded = await guardEdit({
				base,
				anchor: null,
				chainSinceAnchor: 0,
				result,
				marks: marked
					? [
							{
								x: box.x / width,
								y: box.y / height,
								w: box.w / width,
								h: box.h / height,
							},
						]
					: null,
			});
			expect(guarded.measures.miss).toBeNull();

			const output = await denoiseH3Picture(
				guarded.picture,
				new AbortController().signal,
				guarded.mask,
			);
			let changedInside = 0;
			let changedOutside = 0;
			for (let p = 0; p < guarded.mask.length; p++) {
				const i = p * 4;
				const changed = output.data
					.subarray(i, i + 4)
					.some((value, c) => value !== guarded.picture.data[i + c]);
				if (changed && guarded.mask[p]) changedInside++;
				if (changed && !guarded.mask[p]) changedOutside++;
			}
			expect(changedOutside).toBe(0);
			expect(changedInside).toBeGreaterThan(0);
		},
	);
});
