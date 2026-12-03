// Quotes go directly to the mounted composer for their conversation. A
// panel or message can request a quote without retaining it across navigation.
export type ComposerQuote =
	| { text: string; kind: "outline" }
	| {
			text: string;
			kind: "board";
			title: string;
			label: string;
			selection: import("$lib/shared/artifacts/canvas").CanvasSelection;
	  }
	| {
			text: string;
			kind: "passage";
			title: string;
			highlight?: () => () => void;
	  };

const receivers = new Map<string | null, (quote: ComposerQuote) => void>();

export function registerComposerQuotes(
	conversationId: string | null,
	receive: (quote: ComposerQuote) => void,
): () => void {
	receivers.set(conversationId, receive);
	return () => {
		if (receivers.get(conversationId) === receive)
			receivers.delete(conversationId);
	};
}

export function requestComposerQuote(
	conversationId: string | null,
	quote: ComposerQuote,
): boolean {
	const receive = receivers.get(conversationId);
	if (!receive) return false;
	receive(quote);
	return true;
}
