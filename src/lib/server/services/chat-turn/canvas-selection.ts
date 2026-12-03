import { getArtifact } from "$lib/server/services/artifacts";
import { canvasSerializer } from "$lib/server/services/artifacts/serialize/canvas";
import type { CanvasSelection } from "$lib/shared/artifacts/canvas";

export async function resolveCanvasSelection(
	userId: string,
	conversationId: string,
	selection: CanvasSelection | undefined,
): Promise<CanvasSelection | undefined> {
	if (!selection) return;
	const record = await getArtifact({
		userId,
		conversationId,
		artifactId: selection.artifactId,
	});
	if (record?.kind !== "canvas" || record.conversationId !== conversationId)
		return;
	if (!selection.blockIds.length) return selection;
	const body = record.body ? canvasSerializer.parse(record.body) : null;
	if (!body) return;
	const nodeIds = new Set(
		[...body.nodes, ...body.edges].map((block) => block.id),
	);
	if (selection.blockIds.every((id) => nodeIds.has(id))) return selection;
}
