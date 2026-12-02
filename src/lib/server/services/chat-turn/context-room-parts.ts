import type { ModelMessage } from "ai";
import type { ContextRoomPart } from "$lib/server/services/knowledge/context-types";
import { estimateTokenCount } from "$lib/utils/tokens";
import type { LegacyContextTraceSectionInput } from "./context-trace";

/** Attribute selected content, then scale these proportions to the measured
 * total. Providers report the prompt size without a breakdown by section. */
export function measureContextRoomParts(input: {
	message: string;
	packet: string;
	history: ModelMessage[];
	sections?: LegacyContextTraceSectionInput[];
	imageTokens: number;
}): ContextRoomPart[] {
	const weights = {
		you: estimateTokenCount(input.message) + input.imageTokens,
		alfy: 0,
		docs: 0,
		files: 0,
		memory: 0,
	};
	for (const message of input.history) {
		const text =
			typeof message.content === "string"
				? message.content
				: message.content
						.map((part) => (part.type === "text" ? part.text : ""))
						.join("\n");
		if (message.role === "user") weights.you += estimateTokenCount(text);
		if (message.role === "assistant") weights.alfy += estimateTokenCount(text);
	}
	for (const section of input.sections ?? []) {
		if (
			section.source === "user" ||
			!section.body ||
			section.inclusionLevel === "omitted"
		)
			continue;
		const header = `## ${section.name}\n`;
		const offset = input.packet.indexOf(header);
		if (offset < 0) continue;
		const tail = input.packet.slice(offset + header.length);
		const body = tail.startsWith(section.body)
			? section.body
			: input.packet
					.slice(offset + header.length)
					.split("\n## ", 1)[0]
					.trim();
		if (section.name === "Session Context") {
			for (const line of body.split("\n")) {
				if (/^user:/i.test(line)) weights.you += estimateTokenCount(line);
				else if (/^assistant:/i.test(line))
					weights.alfy += estimateTokenCount(line);
				else weights.memory += estimateTokenCount(line);
			}
			continue;
		}
		if (section.source === "working_set") {
			for (const item of body.split(/\n\n(?=(?:Result|Document):)/)) {
				weights[item.startsWith("Result:") ? "files" : "docs"] +=
					estimateTokenCount(item);
			}
			continue;
		}
		const part =
			section.source === "generated_output" ||
			["File Jobs", "Conversation Files"].includes(section.name)
				? "files"
				: ["attachment", "document", "working_set"].includes(section.source)
					? "docs"
					: "memory";
		weights[part] += estimateTokenCount(body);
	}
	const total = Object.values(weights).reduce((sum, value) => sum + value, 0);
	return (Object.keys(weights) as ContextRoomPart["id"][])
		.filter((id) => weights[id] > 0)
		.map((id) => ({ id, share: weights[id] / total }));
}
