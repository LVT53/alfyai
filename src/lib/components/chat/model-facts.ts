import type { ProviderModel } from "$lib/client/api/models";

const WORDS_PER_TOKEN = 0.75;
const FAST_TOKENS_PER_SECOND = 60;
const STEADY_TOKENS_PER_SECOND = 33;
const SLOWER_TOKENS_PER_SECOND = 20;
const TYPICAL_REPLY = { input: 1_000, output: 600 };

export function modelSpeed(tokensPerSecond: number | null, language: string) {
	if (tokensPerSecond === null || tokensPerSecond <= 0) return null;
	const speed =
		tokensPerSecond >= FAST_TOKENS_PER_SECOND
			? "fast"
			: tokensPerSecond >= STEADY_TOKENS_PER_SECOND
				? "steady"
				: tokensPerSecond >= SLOWER_TOKENS_PER_SECOND
					? "slower"
					: "slow";
	const words = new Intl.NumberFormat(language, {
		maximumFractionDigits: 0,
	}).format(Math.max(1, tokensPerSecond * WORDS_PER_TOKEN));
	return { speed, words } as const;
}

/**
 * Whether replies from this model cost nothing, which is what the Room used
 * card says "Free" for. Two signals, both read from the model list the
 * composer already holds:
 * - the admin's "Show as no cost" tick (`guideNoCost`), the one the guide
 *   uses for "Free";
 * - no price at all on a model that runs on a private host (a self-hosted
 *   model, which the admin may not have ticked). The price fields default to
 *   0, so "no price" alone cannot tell a free model from one whose price was
 *   never entered: on a public host that stays an unknown price, and the card
 *   leaves the cost out.
 * `allowsPersonalData` is the list's one flag for "private host" (it is also
 * set for a provider the admin marked "Keeps no data"), so it is read only
 * together with a missing price.
 */
export function modelRunsFree(
	model: Pick<
		ProviderModel,
		| "guideNoCost"
		| "inputUsdMicrosPer1m"
		| "outputUsdMicrosPer1m"
		| "allowsPersonalData"
	>,
	providerAllowsPersonalData?: boolean,
) {
	if (model.guideNoCost) return true;
	const unpriced =
		model.inputUsdMicrosPer1m <= 0 && model.outputUsdMicrosPer1m <= 0;
	return (
		unpriced &&
		(model.allowsPersonalData ?? providerAllowsPersonalData) === true
	);
}

export function modelReplyPrice(
	model: Pick<
		ProviderModel,
		"inputUsdMicrosPer1m" | "outputUsdMicrosPer1m" | "guideNoCost"
	>,
	language: string,
) {
	if (model.guideNoCost) return { kind: "free" } as const;
	// Prices are USD micros per million tokens, so both scales must be removed.
	const usd =
		(model.inputUsdMicrosPer1m * TYPICAL_REPLY.input +
			model.outputUsdMicrosPer1m * TYPICAL_REPLY.output) /
		1e12;
	if (usd <= 0) return null;
	const amount = new Intl.NumberFormat(language, {
		style: "currency",
		currency: "USD",
		currencyDisplay: "narrowSymbol",
		maximumFractionDigits: Math.max(2, 1 - Math.floor(Math.log10(usd))),
	}).format(usd);
	return { kind: "estimate", amount } as const;
}
