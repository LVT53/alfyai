/**
 * What the completion engine reports of a call it announced and never started:
 * the model's reply ended (cut off, or lost) before the call was complete.
 *
 * A module without imports, so that the engine does not load every tool for it.
 */
export const CALL_NOT_STARTED_ERROR =
	"The call was not started: the model's reply ended before it was complete.";
