export type ComposerCommandPrefix = "/" | "$";

export type ComposerCommandToken = {
	prefix: ComposerCommandPrefix;
	query: string;
	start: number;
	end: number;
	token: string;
};

const PREFIXES = new Set(["/", "$"]);

function isTokenBoundary(char: string | undefined): boolean {
	return char === undefined || /\s/.test(char);
}

function isTokenTerminator(char: string | undefined): boolean {
	return char === undefined || /\s/.test(char);
}

/**
 * A `/` command is only a command when it opens the composer text (leading
 * whitespace aside). Typing "I want /remember to be a feature" is ordinary
 * prose: the tray must stay shut so Enter sends the sentence instead of
 * running the command. `$` skill mentions are deliberately unaffected —
 * they are designed to be dropped mid-sentence.
 */
function isAtComposerStart(text: string, start: number): boolean {
	return /^\s*$/.test(text.slice(0, start));
}

export function findActiveComposerCommandToken(
	text: string,
	cursor: number,
): ComposerCommandToken | null {
	const safeCursor = Math.max(0, Math.min(cursor, text.length));
	let start = safeCursor;

	while (start > 0 && !isTokenTerminator(text[start - 1])) {
		start -= 1;
	}

	const prefix = text[start] as ComposerCommandPrefix | undefined;
	if (!prefix || !PREFIXES.has(prefix)) return null;
	if (!isTokenBoundary(text[start - 1])) return null;
	if (prefix === "/" && !isAtComposerStart(text, start)) return null;

	let end = safeCursor;
	while (end < text.length && !isTokenTerminator(text[end])) {
		end += 1;
	}

	const token = text.slice(start, end);
	if (token.length === 0) return null;
	if (/\s/.test(token)) return null;

	const query = text.slice(start + 1, safeCursor);
	if (prefix === "$" && /^\d/.test(query)) return null;

	return {
		prefix,
		query,
		start,
		end,
		token,
	};
}

/**
 * An exact terminal /clear can offer the Clear command beside an existing
 * draft. Other mid-sentence tokens keep their usual meaning as text.
 */
export function findTerminalClearToken(
	text: string,
	cursor: number,
): ComposerCommandToken | null {
	const token = "/clear";
	const start = text.length - token.length;
	if (
		cursor !== text.length ||
		start < 1 ||
		!text.endsWith(token) ||
		!isTokenBoundary(text[start - 1]) ||
		isAtComposerStart(text, start)
	) {
		return null;
	}

	const preceding = text.slice(0, start);
	const line = preceding.slice(preceding.lastIndexOf("\n") + 1);
	if (/^(?: {4}|\t)/.test(line)) return null;

	// An open code fence or code span means the command is literal text.
	let openMarker = "";
	for (const match of preceding.matchAll(/(?<!\\)`+|^ {0,3}~{3,}/gm)) {
		const marker = match[0].trim();
		if (!openMarker) openMarker = marker;
		else if (
			marker === openMarker ||
			(openMarker.length >= 3 &&
				marker[0] === openMarker[0] &&
				marker.length > openMarker.length)
		) {
			openMarker = "";
		}
	}
	return openMarker
		? null
		: { prefix: "/", query: "clear", start, end: cursor, token };
}

export function replaceActiveComposerCommandToken(
	text: string,
	cursor: number,
	replacement: string,
): { text: string; cursor: number } | null {
	const token = findActiveComposerCommandToken(text, cursor);
	if (!token) return null;

	const nextText =
		text.slice(0, token.start) + replacement + text.slice(token.end);
	return {
		text: nextText,
		cursor: token.start + replacement.length,
	};
}

export type ComposerCommandTokenWithArgument = ComposerCommandToken & {
	/** The canonical command id the typed token matched (e.g. "document"). */
	command: string;
	/** Trimmed free-text typed after the command name, if any. */
	argument?: string;
};

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Generalizes the old `/document <query>`-only lookahead: recognizes
 * `/<commandId> rest of line` for any command id in `commandIds`, capturing
 * everything after the command name (up to the cursor, on the same line) as
 * its `argument`. Unlike `findActiveComposerCommandToken`, this only matches
 * a token that is anchored at the START of the composer text (leading
 * whitespace aside) — it does not match `$` tokens, bare command names
 * outside `commandIds`, or a slash typed mid-sentence.
 */
export function findActiveComposerCommandTokenWithArgument(
	text: string,
	cursor: number,
	commandIds: readonly string[],
): ComposerCommandTokenWithArgument | null {
	if (commandIds.length === 0) return null;

	const safeCursor = Math.max(0, Math.min(cursor, text.length));
	const beforeCursor = text.slice(0, safeCursor);
	const alternation = commandIds.map(escapeRegExp).join("|");
	const pattern = new RegExp(`^(\\s*)/(${alternation})(?:\\s+([^\\n\\r]*))?$`);
	const match = pattern.exec(beforeCursor);
	if (!match) return null;

	const start = match.index + match[1].length;
	const command = match[2];
	const argumentText = (match[3] ?? "").trim();

	return {
		prefix: "/",
		query: argumentText ? `${command} ${argumentText}` : command,
		start,
		end: safeCursor,
		token: text.slice(start, safeCursor),
		command,
		argument: argumentText || undefined,
	};
}
