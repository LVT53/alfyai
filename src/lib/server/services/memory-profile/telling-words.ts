// Which words tell one text from another, and whether a text has them.

import { foldForSearch } from "$lib/shared/workspace-search-text";
import { mentionWords, sameWord } from "../memory-context/earlier-mention";

export const wordsOf = (text: string) =>
	foldForSearch(text)
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

/** The words that tell one text from another: the significant ones and the numbers. */
export const tellingWords = (text: string) => [
	...mentionWords(text),
	...wordsOf(text).filter((word) => /\p{N}/u.test(word)),
];

export const standsIn = (text: string) => {
	const words = wordsOf(text);
	return (word: string) => words.some((mine) => sameWord(mine, word));
};

/** Whether every word that tells a fact stands in this text. */
export const tellsAll = (text: string, fact: string) =>
	tellingWords(fact).every(standsIn(text));
