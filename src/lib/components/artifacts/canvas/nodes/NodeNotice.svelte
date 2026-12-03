<script lang="ts">
/**
 * What a block says in its own place when it cannot show itself: its content
 * could not be loaded (`LazyNode`) or could not be drawn (`NodeShell`'s
 * boundary), with the one thing a reader can do about it. One card for both, so
 * the two never drift apart and the editor's first paint carries the markup once.
 */
import { t } from "$lib/i18n";

let {
	message,
	testid,
	retry,
}: { message: string; testid: string; retry: () => void } = $props();
</script>

<div class="notice notice--card notice--compact flex-col items-start" role="alert" data-testid={testid}>
	<p class="notice-text">{message}</p>
	<button type="button" class="btn-secondary btn-sm nodrag" onclick={retry}>
		{$t("artifacts.canvas.chat.retry")}
	</button>
</div>
