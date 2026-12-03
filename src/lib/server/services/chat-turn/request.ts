import type { ModelId } from "$lib/model-types";
import {
	parseReasoningDepth,
	reasoningDepthToThinkingMode,
} from "$lib/reasoning-depth-types";
import {
	getMaxMessageLength,
	normalizeModelSelection,
	type RuntimeConfig,
} from "$lib/server/config-store";
import { createAttachmentTraceId } from "$lib/server/services/attachment-trace";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";
import { listEnabledProviderModels } from "$lib/server/services/provider-models";
import {
	getProviderByName,
	getProviderWithSecrets,
} from "$lib/server/services/providers";
import type { PendingSkillSelection } from "$lib/server/services/skills/types";
import { parseCanvasSelection } from "$lib/shared/artifacts/canvas-selection";
import {
	type ImageMarksRequest,
	type PictureRef,
	parseImageMarks,
} from "$lib/shared/artifacts/image-body";
import type {
	AtlasAction,
	AtlasProfile,
	ChatTurnRequestError,
	ChatTurnRoute,
	ParsedChatTurnRequest,
} from "./types";

type ParseResult =
	| { ok: true; value: ParsedChatTurnRequest }
	| { ok: false; error: ChatTurnRequestError };

type RequestBody = {
	message?: unknown;
	userMessage?: unknown;
	conversationId?: unknown;
	streamId?: unknown;
	reconnectToStreamId?: unknown;
	model?: unknown;
	skipPersistUserMessage?: unknown;
	isEditResend?: unknown;
	editSourceMessageId?: unknown;
	attachmentIds?: unknown;
	pictureRefs?: unknown;
	imageMarks?: unknown;
	linkedSources?: unknown;
	pendingSkill?: unknown;
	selection?: unknown;
	activeDocumentArtifactId?: unknown;
	personalityProfileId?: unknown;
	reasoningDepth?: unknown;
	thinkingMode?: unknown;
	forceWebSearch?: unknown;
	enabledConnectionCapabilities?: unknown;
	atlasMode?: unknown;
	atlasProfile?: unknown;
	clientAtlasTurnId?: unknown;
	atlasAction?: unknown;
	parentAtlasId?: unknown;
};

type ParsedStreamIds = {
	streamId: string | undefined;
	reconnectToStreamId: string | undefined;
};

type ParsedMessage = {
	normalizedMessage: string;
	streamIds: ParsedStreamIds;
};

type ModelSelectionState = {
	modelId: ModelId | undefined;
	modelDisplayName: string;
	providerDisplayName: string | undefined;
	resolvedMaxMessageLength: number | null;
};

type ModelSelectionOutcome =
	| { ok: false; error: ChatTurnRequestError }
	| { ok: true; value: ModelSelectionState };

export async function parseChatTurnRequest(
	request: Request,
	runtimeConfig: RuntimeConfig,
	route: ChatTurnRoute,
): Promise<ParseResult> {
	const bodyResult = await parseJsonBody(request);
	if (!bodyResult.ok) {
		return bodyResult;
	}

	const body = bodyResult.value;
	const parsedMessage = parseRequestMessage(body);
	if (!parsedMessage.ok) {
		return parsedMessage;
	}

	if (
		typeof body.conversationId !== "string" ||
		body.conversationId.trim().length === 0
	) {
		return {
			ok: false,
			error: { status: 400, error: "conversationId is required" },
		};
	}

	const modelResult = await resolveModelSelection(body.model, runtimeConfig);
	if (!modelResult.ok) {
		return modelResult;
	}

	const maxLen =
		modelResult.value.resolvedMaxMessageLength ??
		getMaxMessageLength(modelResult.value.modelId);
	if (parsedMessage.value.normalizedMessage.length > maxLen) {
		return {
			ok: false,
			error: {
				status: 400,
				error: `Message exceeds maximum length of ${maxLen} characters`,
			},
		};
	}

	const safeAttachmentIds = parseAttachmentIds(body.attachmentIds);
	const pictureRefs = parsePictureRefs(body.pictureRefs);
	if (!pictureRefs.ok) return pictureRefs;
	const imageMarks = parseImageMarksRequest(body.imageMarks);
	if (!imageMarks.ok) return imageMarks;
	const atlasResult = parseAtlasTurnFields(body);
	if (!atlasResult.ok) {
		return atlasResult;
	}
	const atlasFields = atlasResult.value;
	const reasoningDepth = atlasFields.atlasMode
		? "thorough"
		: parseReasoningDepth(body.reasoningDepth, body.thinkingMode);

	return {
		ok: true,
		value: {
			conversationId: body.conversationId,
			normalizedMessage: parsedMessage.value.normalizedMessage,
			streamId: parsedMessage.value.streamIds.streamId,
			reconnectToStreamId: parsedMessage.value.streamIds.reconnectToStreamId,
			modelId: modelResult.value.modelId,
			modelDisplayName: modelResult.value.modelDisplayName,
			providerDisplayName: modelResult.value.providerDisplayName,
			attachmentIds: safeAttachmentIds,
			pictureRefs: pictureRefs.value,
			imageMarks: imageMarks.value,
			linkedSources: parseLinkedSources(body.linkedSources),
			pendingSkill: atlasFields.atlasMode
				? null
				: parsePendingSkill(body.pendingSkill),
			selection: parseCanvasSelection(body.selection),
			activeDocumentArtifactId:
				typeof body.activeDocumentArtifactId === "string" &&
				body.activeDocumentArtifactId.trim().length > 0
					? body.activeDocumentArtifactId.trim()
					: undefined,
			personalityProfileId:
				typeof body.personalityProfileId === "string" &&
				body.personalityProfileId.trim().length > 0
					? body.personalityProfileId.trim()
					: undefined,
			reasoningDepth,
			thinkingMode: reasoningDepthToThinkingMode(reasoningDepth),
			forceWebSearch: atlasFields.atlasMode
				? false
				: body.forceWebSearch === true,
			enabledConnectionCapabilities: atlasFields.atlasMode
				? undefined
				: parseEnabledConnectionCapabilities(
						body.enabledConnectionCapabilities,
					),
			skipPersistUserMessage: body.skipPersistUserMessage === true,
			// A body can claim an edit-and-resend and nothing else; the
			// regenerate family is stamped by chat-turn/retry.ts.
			turnOrigin: body.isEditResend === true ? "edit_resend" : "send",
			editSourceMessageId:
				body.isEditResend === true &&
				typeof body.editSourceMessageId === "string" &&
				body.editSourceMessageId.length <= 200
					? body.editSourceMessageId.trim() || undefined
					: undefined,
			attachmentTraceId:
				safeAttachmentIds.length > 0
					? createAttachmentTraceId(route)
					: undefined,
			...atlasFields,
		},
	};
}

async function parseJsonBody(
	request: Request,
): Promise<
	{ ok: true; value: RequestBody } | { ok: false; error: ChatTurnRequestError }
> {
	try {
		const body = await request.json();
		return { ok: true, value: body as RequestBody };
	} catch {
		return { ok: false, error: { status: 400, error: "Invalid JSON body" } };
	}
}

function parseRequestMessage(
	body: RequestBody,
):
	| { ok: true; value: ParsedMessage }
	| { ok: false; error: ChatTurnRequestError } {
	const safeStreamId = normalizeStreamId(body.streamId);
	const safeReconnectToStreamId = normalizeStreamId(body.reconnectToStreamId);

	const isReconnect = Boolean(safeReconnectToStreamId);
	const rawMessage =
		isReconnect && typeof body.userMessage === "string"
			? body.userMessage
			: body.message;
	const normalizedMessage =
		typeof rawMessage === "string" ? rawMessage.trim() : "";

	if (!isReconnect && normalizedMessage.length === 0) {
		return {
			ok: false,
			error: { status: 400, error: "Message must be a non-empty string" },
		};
	}

	return {
		ok: true,
		value: {
			normalizedMessage,
			streamIds: {
				streamId: safeReconnectToStreamId ?? safeStreamId,
				reconnectToStreamId: safeReconnectToStreamId,
			},
		},
	};
}

function normalizeStreamId(value: unknown): string | undefined {
	return typeof value === "string" && value.trim().length > 0
		? value.trim()
		: undefined;
}

// Exported for the vision gate (vision/model-vision.ts), which asks the same
// question about "no model chosen" that this answers for the turn.
export async function resolveModelSelection(
	model: unknown,
	runtimeConfig: RuntimeConfig,
): Promise<ModelSelectionOutcome> {
	const modelStr = typeof model === "string" ? model.trim() : "";

	if (modelStr === "model1" || modelStr === "model2") {
		const providerModel = await resolveModelFromNewProvidersTable(modelStr);
		if (providerModel) {
			return {
				ok: true,
				value: {
					modelId: modelStr as ModelId,
					modelDisplayName: providerModel.displayName,
					providerDisplayName: undefined,
					resolvedMaxMessageLength: providerModel.maxMessageLength,
				},
			};
		}

		const resolvedModelId = normalizeModelSelection(modelStr, runtimeConfig);
		return {
			ok: true,
			value: {
				modelId: resolvedModelId,
				modelDisplayName:
					resolvedModelId === "model2"
						? runtimeConfig.model2.displayName
						: runtimeConfig.model1.displayName,
				providerDisplayName: undefined,
				resolvedMaxMessageLength: null,
			},
		};
	}

	if (modelStr.startsWith("provider:")) {
		return resolveProviderModelSelection(modelStr, runtimeConfig);
	}

	if (modelStr !== "") {
		return {
			ok: true,
			value: {
				modelId: undefined,
				modelDisplayName: runtimeConfig.model1.displayName,
				providerDisplayName: undefined,
				resolvedMaxMessageLength: null,
			},
		};
	}

	return {
		ok: true,
		value: {
			modelId: "model1",
			modelDisplayName: runtimeConfig.model1.displayName,
			providerDisplayName: undefined,
			resolvedMaxMessageLength: null,
		},
	};
}

async function resolveProviderModelSelection(
	providerValue: string,
	runtimeConfig: RuntimeConfig,
): Promise<ModelSelectionOutcome> {
	const providerId = providerValue.slice("provider:".length);
	if (providerId.length === 0) {
		return {
			ok: true,
			value: {
				modelId: undefined,
				modelDisplayName: runtimeConfig.model1.displayName,
				providerDisplayName: undefined,
				resolvedMaxMessageLength: null,
			},
		};
	}

	const actualProviderId = providerId.includes(":")
		? providerId.split(":")[0]
		: providerId;
	const provider = await getProviderWithSecrets(actualProviderId).catch(
		() => null,
	);
	if (!provider?.enabled) {
		return {
			ok: false,
			error: {
				status: 400,
				error: "Selected provider model is not available",
			},
		};
	}

	if (!providerId.includes(":")) {
		return {
			ok: true,
			value: {
				modelId: providerValue as ModelId,
				modelDisplayName: provider.displayName,
				providerDisplayName: provider.displayName,
				resolvedMaxMessageLength: null,
			},
		};
	}

	const modelUuid = providerId.split(":")[1];
	const models = await listEnabledProviderModels(actualProviderId).catch(
		() => [],
	);
	const found = models.find((m) => m.id === modelUuid);
	return {
		ok: true,
		value: {
			modelId: providerValue as ModelId,
			modelDisplayName: found?.displayName ?? provider.displayName,
			providerDisplayName: provider.displayName,
			resolvedMaxMessageLength: found?.maxMessageLength ?? null,
		},
	};
}

function parseAttachmentIds(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter(
				(candidate): candidate is string => typeof candidate === "string",
			)
		: [];
}

/**
 * The most picture refs one request may carry. An abuse guard that bounds the
 * work of one request, not a product limit (a message carries any number of
 * pictures; at most 8 are shown as pixels): the composer cannot produce a body
 * above it, so a body above it is malformed.
 */
const MAX_PICTURE_REFS = 64;

type ParsedField<T> =
	| { ok: true; value: T }
	| { ok: false; error: ChatTurnRequestError };

function parsePictureRefs(value: unknown): ParsedField<PictureRef[]> {
	if (value === undefined || value === null) return { ok: true, value: [] };
	const invalid = {
		ok: false as const,
		error: {
			status: 400,
			error: "pictureRefs must be a short list of picture files and numbers",
			code: "invalid_picture_refs",
		},
	};
	if (!Array.isArray(value) || value.length > MAX_PICTURE_REFS) return invalid;
	const refs: PictureRef[] = [];
	for (const entry of value) {
		if (typeof entry !== "object" || entry === null) return invalid;
		const { imageFileId, number } = entry as Record<string, unknown>;
		if (
			typeof imageFileId !== "string" ||
			imageFileId.trim().length === 0 ||
			typeof number !== "number" ||
			!Number.isInteger(number) ||
			number < 1
		) {
			return invalid;
		}
		refs.push({ imageFileId: imageFileId.trim(), number });
	}
	return { ok: true, value: refs };
}

function parseImageMarksRequest(
	value: unknown,
): ParsedField<ImageMarksRequest | null> {
	if (value === undefined || value === null) return { ok: true, value: null };
	const invalid = {
		ok: false as const,
		error: {
			status: 400,
			error: "imageMarks must name a picture and its boxes",
			code: "invalid_image_marks",
		},
	};
	if (typeof value !== "object") return invalid;
	const { imageFileId, uploadArtifactId, marks } = value as Record<
		string,
		unknown
	>;
	const fileId = typeof imageFileId === "string" ? imageFileId.trim() : "";
	const uploadId =
		typeof uploadArtifactId === "string" ? uploadArtifactId.trim() : "";
	if (Boolean(fileId) === Boolean(uploadId)) return invalid;
	const parsed = parseImageMarks(marks);
	if (!parsed) return invalid;
	// No boxes is no marks.
	if (parsed.length === 0) return { ok: true, value: null };
	return {
		ok: true,
		value: fileId
			? { imageFileId: fileId, marks: parsed }
			: { uploadArtifactId: uploadId, marks: parsed },
	};
}

// Issue 7.2 — the composer's per-turn connection capability selection. Only
// an array of strings is accepted; anything else (missing field, non-array,
// legacy client) becomes undefined so resolveActiveCapabilities falls back
// to the user's defaultOn set. Deliberately NOT validated against the
// Capability enum here — resolveActiveCapabilities intersects with the
// user's served capabilities server-side, so an unknown/bogus string is
// simply dropped there (fail-closed). Length is capped defensively; there
// are only a handful of capabilities today.
const MAX_ENABLED_CONNECTION_CAPABILITIES = 32;

function parseEnabledConnectionCapabilities(
	value: unknown,
): string[] | undefined {
	if (!Array.isArray(value)) return undefined;
	return value
		.filter((candidate): candidate is string => typeof candidate === "string")
		.slice(0, MAX_ENABLED_CONNECTION_CAPABILITIES);
}

// Exported for the retry path, which rebuilds a pending-skill selection from
// the persisted `userIntent` record instead of a request body and must run it
// through exactly the same validation a fresh send's `pendingSkill` gets.
export function parsePendingSkill(
	value: unknown,
): PendingSkillSelection | null {
	if (typeof value !== "object" || value === null) return null;
	const record = value as Record<string, unknown>;
	if (
		typeof record.id !== "string" ||
		(record.ownership !== "user" && record.ownership !== "system") ||
		typeof record.displayName !== "string"
	) {
		return null;
	}
	return {
		id: record.id,
		ownership: record.ownership,
		skillKind:
			record.skillKind === "user_skill" ||
			record.skillKind === "skill_pack" ||
			record.skillKind === "skill_variant"
				? record.skillKind
				: undefined,
		displayName: record.displayName,
		baseSkillId:
			typeof record.baseSkillId === "string" ? record.baseSkillId : null,
		baseSkillDisplayName:
			typeof record.baseSkillDisplayName === "string"
				? record.baseSkillDisplayName
				: null,
		unavailable: record.unavailable === true,
	};
}

function parseLinkedSources(value: unknown): LinkedContextSource[] {
	if (!Array.isArray(value)) return [];
	return value.filter(
		(source): source is LinkedContextSource =>
			typeof source === "object" &&
			source !== null &&
			"displayArtifactId" in source &&
			typeof source.displayArtifactId === "string" &&
			"name" in source &&
			typeof source.name === "string" &&
			"type" in source &&
			source.type === "document",
	);
}

type ParsedAtlasTurnFields = {
	atlasMode: boolean;
	atlasProfile: AtlasProfile | null;
	atlasAction: AtlasAction;
	parentAtlasId: string | null;
	clientAtlasTurnId: string | null;
};

function parseAtlasTurnFields(
	body: RequestBody,
):
	| { ok: true; value: ParsedAtlasTurnFields }
	| { ok: false; error: ChatTurnRequestError } {
	const atlasMode = body.atlasMode === true;
	if (!atlasMode) {
		return {
			ok: true,
			value: {
				atlasMode: false,
				atlasProfile: null,
				atlasAction: "create",
				parentAtlasId: null,
				clientAtlasTurnId: null,
			},
		};
	}

	const atlasProfile = parseAtlasProfile(body.atlasProfile);
	if (!atlasProfile) {
		return {
			ok: false,
			error: {
				status: 400,
				error: "atlasProfile must be one of overview, in-depth, or exhaustive",
				code: "INVALID_ATLAS_PROFILE",
			},
		};
	}

	return {
		ok: true,
		value: {
			atlasMode: true,
			atlasProfile,
			atlasAction: parseAtlasAction(body.atlasAction),
			parentAtlasId: parseOptionalTrimmedString(body.parentAtlasId),
			clientAtlasTurnId: parseOptionalTrimmedString(body.clientAtlasTurnId),
		},
	};
}

function parseAtlasProfile(value: unknown): AtlasProfile | null {
	return value === "overview" || value === "in-depth" || value === "exhaustive"
		? value
		: null;
}

function parseAtlasAction(value: unknown): AtlasAction {
	return value === "continue" || value === "fork" || value === "revise"
		? value
		: "create";
}

function parseOptionalTrimmedString(value: unknown): string | null {
	return typeof value === "string" && value.trim().length > 0
		? value.trim()
		: null;
}

type ModelFromProvidersTable = {
	displayName: string;
	maxMessageLength: number | null;
} | null;

async function resolveModelFromNewProvidersTable(
	name: string,
): Promise<ModelFromProvidersTable> {
	try {
		const provider = await getProviderByName(name);
		if (!provider?.enabled) return null;

		const models = await listEnabledProviderModels(provider.id);
		const model = models[0];
		if (!model) return null;

		return {
			displayName: model.displayName,
			maxMessageLength: model.maxMessageLength ?? null,
		};
	} catch {
		return null;
	}
}
