<script lang="ts">
import { t } from "$lib/i18n";
let {
	text,
	scopeLabel,
	busy,
	disabled,
	onRemove,
	onCancel,
}: {
	text: string;
	scopeLabel: string;
	busy: boolean;
	disabled: boolean;
	onRemove: () => void;
	onCancel: () => void;
} = $props();
</script>
<section class="card memory-form" data-kit data-testid="memory-remove" aria-labelledby="memory-remove-title"><span class="memory-caption">{scopeLabel}</span><h2 class="card-title" tabindex="-1" data-memory-heading id="memory-remove-title">{$t('memoryNew.removeTitle')}</h2><p class="card-desc">{$t('memoryNew.removeHelp')}</p><blockquote class="memory-remove-quote">{text}</blockquote><p class="card-desc">{$t('memoryNew.removeAgain')}</p><footer class="memory-form-actions"><button type="button" class="btn-secondary btn-sm btn-touch" onclick={onCancel}>{$t('memoryNew.cancel')}</button><button type="button" class="btn-danger btn-solid btn-sm btn-touch" onclick={onRemove} disabled={busy||disabled}>{$t(busy?'memoryNew.removing':'memoryNew.remove')}</button></footer></section>
