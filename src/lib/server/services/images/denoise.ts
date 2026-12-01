import { execFile } from "node:child_process";
import type { RawImage } from "./guards/raw-image";

const DENOISE_TIMEOUT_MS = 5_000;

/** The light bilateral settings measured on H3 Image's native-size renders. */
function bilateralRgb(image: RawImage, signal: AbortSignal): Promise<Buffer> {
	const args = [
		"-v",
		"error",
		"-threads",
		"2",
		"-filter_threads",
		"2",
		"-f",
		"rawvideo",
		"-pix_fmt",
		"rgba",
		"-s",
		`${image.width}x${image.height}`,
		"-i",
		"pipe:0",
		"-vf",
		"format=gbrp,bilateral=sigmaS=1.5:sigmaR=0.035:planes=7",
		"-frames:v",
		"1",
		"-threads",
		"2",
		"-c:v",
		"rawvideo",
		"-pix_fmt",
		"rgb24",
		"-f",
		"rawvideo",
		"pipe:1",
	];
	const bytes = image.width * image.height * 3;
	return new Promise((resolve, reject) => {
		const child = execFile(
			"ffmpeg",
			args,
			{
				encoding: "buffer",
				maxBuffer: bytes + 4096,
				timeout: DENOISE_TIMEOUT_MS,
				signal,
			},
			(error, stdout) => {
				if (error || stdout.length !== bytes) {
					reject(error ?? new Error("Incomplete denoised image"));
				} else {
					resolve(stdout);
				}
			},
		);
		// If FFmpeg fails before reading the frame, execFile reports the failure.
		child.stdin?.on("error", (error) => reject(error));
		child.stdin?.end(image.data);
	});
}

/** Apply the finish to an opaque H3 picture, respecting the guard's feathered mask. */
export async function denoiseH3Picture(
	image: RawImage,
	signal: AbortSignal,
	mask?: Float32Array,
): Promise<RawImage> {
	signal.throwIfAborted();
	if (mask && !mask.some((weight) => weight > 0)) return image;
	// RGB under transparent pixels can bleed into visible edges during filtering.
	// Preserve the guard's exact RGBA when it returns a picture with transparency.
	for (let i = 3; i < image.data.length; i += 4) {
		if (image.data[i] !== 255) return image;
	}

	let rgb: Buffer;
	try {
		rgb = await bilateralRgb(image, signal);
	} catch {
		signal.throwIfAborted();
		console.warn("[IMAGES] H3 denoising failed; using the original pixels");
		return image;
	}

	const data = image.data.slice();
	for (let pixel = 0; pixel < rgb.length / 3; pixel++) {
		const weight = mask?.[pixel] ?? 1;
		if (weight === 0) continue;
		for (let channel = 0; channel < 3; channel++) {
			const dst = pixel * 4 + channel;
			const original = data[dst];
			data[dst] = Math.round(
				original + (rgb[pixel * 3 + channel] - original) * weight,
			);
		}
	}
	return { ...image, data };
}
