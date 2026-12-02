import { buildUiKitFixture } from "./ui-kit-fixture";

// The app has no menu inside a DialogShell. Bundle that composition for the
// browser test against the stylesheet served by the regular app build.
export function buildDialogKitFixture(): Promise<string> {
	return buildUiKitFixture("dialog");
}
