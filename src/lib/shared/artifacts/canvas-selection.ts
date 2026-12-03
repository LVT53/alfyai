import { z } from "zod";
import type { CanvasSelection } from "./canvas";
import { idSchema } from "./canvas-blocks";
import { MAX_NODES_PER_BOARD } from "./canvas-body";

const selectionSchema = z.object({
	artifactId: idSchema,
	blockIds: z.array(idSchema).max(MAX_NODES_PER_BOARD),
});

export function parseCanvasSelection(
	input: unknown,
): CanvasSelection | undefined {
	const result = selectionSchema.safeParse(input);
	if (result.success) return result.data;
}
