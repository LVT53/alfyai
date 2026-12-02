<script lang="ts">
import { CircleAlert, Clock, Server, TriangleAlert } from "@lucide/svelte";
import { tick, untrack } from "svelte";
import { goto, replaceState } from "$app/navigation";
import { page } from "$app/state";
import { login, verifyTwoStepSignIn } from "$lib/client/api/auth";
import { ApiError } from "$lib/client/api/http";
import { clearClientAccountState } from "$lib/client/session-boundary";
import LogoMark from "$lib/components/chat/LogoMark.svelte";
import PublicPage from "$lib/components/layout/PublicPage.svelte";
import PasswordVisibilityButton from "$lib/components/ui/PasswordVisibilityButton.svelte";
import Spinner from "$lib/components/ui/Spinner.svelte";
import { type I18nKey, t } from "$lib/i18n";
import {
	signInDestination,
	signInLocation,
} from "$lib/shared/sign-in-navigation";

const ERROR_KEYS = [
	"login.wrongCredentials",
	"login.pleaseFillAllFields",
	"login.tooManyAttempts",
	"login.twoStepWrongCode",
	"login.twoStepTooManyTries",
	"login.twoStepExpired",
	"login.twoStepRestart",
	"login.twoStepUnavailable",
	"login.twoStepTooManyAttempts",
	"login.twoStepCodeRequired",
	"login.twoStepBackupRequired",
	"login.unexpectedError",
] as const satisfies readonly I18nKey[];

type ErrorKey = (typeof ERROR_KEYS)[number];
type Step = "password" | "code" | "backup";

function knownError(key: unknown): ErrorKey | undefined {
	return ERROR_KEYS.find((known) => known === key);
}

function readStep(): Step {
	const requested = page.url.searchParams.get("step");
	if (requested === "two-step") return "code";
	if (requested === "backup") return "backup";
	return "password";
}

function readNumber(param: string): number {
	const raw = page.url.searchParams.get(param);
	return raw && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
		? Number(raw)
		: 0;
}

const next = $derived(page.url.searchParams.get("next"));
const origin = $derived(page.url.origin);
const sessionExpired = $derived(
	page.url.searchParams.get("session") === "expired",
);
let step = $state(untrack(readStep));
let notice = $state<ErrorKey | "login.restarting" | undefined>(
	untrack(() => knownError(page.url.searchParams.get("notice"))),
);
let triesLeft = $state(untrack(() => readNumber("tries")));
let retryUntil = $state(untrack(() => readNumber("retryAt")));
let secondsLeft = $state(
	Math.max(0, Math.ceil((untrack(() => retryUntil) - Date.now()) / 1000)),
);
let hydrated = $state(false);
let email = $state("");
let password = $state("");
let shown = $state(false);
let rememberMe = $state(false);
let busy = $state(false);
let code = $state("");
let emailInput = $state<HTMLInputElement>();
let passwordInput = $state<HTMLInputElement>();
let codeInput = $state<HTMLInputElement>();

const errorNotice = $derived(
	notice !== undefined &&
		notice !== "login.tooManyAttempts" &&
		notice !== "login.twoStepTooManyAttempts" &&
		notice !== "login.restarting",
);
const emailInvalid = $derived(
	notice === "login.wrongCredentials" ||
		(notice === "login.pleaseFillAllFields" && !email.trim()),
);
const passwordInvalid = $derived(
	notice === "login.wrongCredentials" ||
		(notice === "login.pleaseFillAllFields" && !password.trim()),
);
const codeInvalid = $derived(
	notice === "login.twoStepWrongCode" ||
		notice === "login.twoStepCodeRequired" ||
		notice === "login.twoStepBackupRequired",
);
const noticeText = $derived(
	secondsLeft > 0
		? $t("login.waitSeconds", { seconds: secondsLeft })
		: notice === "login.twoStepWrongCode"
			? $t(notice, { count: triesLeft })
			: notice
				? $t(notice)
				: sessionExpired && step === "password"
					? $t("sessionExpired.loginNotice")
					: "",
);
const NoticeIcon = $derived(
	errorNotice
		? CircleAlert
		: notice === "login.restarting"
			? Server
			: !notice && sessionExpired
				? Clock
				: TriangleAlert,
);
const actionQuery = $derived(
	next
		? `?${new URLSearchParams({ next: signInDestination(next, origin) })}`
		: "",
);

$effect(() => {
	hydrated = true;
	if (step !== "password") void tick().then(() => codeInput?.focus());
});

$effect(() => {
	const deadline = retryUntil;
	if (!deadline) return;
	function update() {
		secondsLeft = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
		if (!secondsLeft) {
			retryUntil = 0;
			if (
				notice === "login.tooManyAttempts" ||
				notice === "login.twoStepTooManyAttempts"
			)
				notice = undefined;
		}
	}
	update();
	const timer = setInterval(update, 250);
	return () => clearInterval(timer);
});

function clearError() {
	if (errorNotice) notice = undefined;
}

function stepHref(target: Step) {
	return signInLocation(next, origin, {
		...(sessionExpired && { session: "expired" }),
		...(target !== "password" && {
			step: target === "code" ? "two-step" : "backup",
		}),
	});
}

function showStep(target: Step) {
	step = target;
	code = "";
	notice = undefined;
	replaceState(stepHref(target), page.state);
}

function switchStep(event: MouseEvent, target: Step) {
	if (
		event.button !== 0 ||
		event.metaKey ||
		event.ctrlKey ||
		event.shiftKey ||
		event.altKey
	)
		return;
	event.preventDefault();
	if (busy || secondsLeft > 0) return;
	showStep(target);
	if (target === "password") void tick().then(() => passwordInput?.focus());
}

async function finish(backupLeft?: number) {
	clearClientAccountState();
	await goto(signInDestination(next, origin, backupLeft), {
		invalidateAll: true,
	});
}

function readError(error: unknown): ErrorKey | "login.restarting" {
	if (!(error instanceof ApiError)) return "login.unexpectedError";
	if (error.serverUnavailable) return "login.restarting";
	if (error.status === 429 && error.retryAfterSeconds) {
		secondsLeft = error.retryAfterSeconds;
		retryUntil = Date.now() + secondsLeft * 1000;
	}
	if (typeof error.details?.triesLeft === "number")
		triesLeft = error.details.triesLeft;
	return knownError(error.errorKey) ?? "login.unexpectedError";
}

async function submitPassword(event: SubmitEvent) {
	event.preventDefault();
	if (busy || secondsLeft > 0) return;
	if (!email.trim() || !password.trim()) {
		notice = "login.pleaseFillAllFields";
		await tick();
		(!email.trim() ? emailInput : passwordInput)?.focus();
		return;
	}
	notice = undefined;
	busy = true;
	try {
		const result = await login(email, password, rememberMe);
		if (result.twoStep) {
			password = "";
			shown = false;
			showStep("code");
		} else {
			await finish();
		}
	} catch (error) {
		notice = readError(error);
	} finally {
		busy = false;
	}
	if (notice === "login.wrongCredentials") {
		await tick();
		passwordInput?.focus();
		passwordInput?.select();
	}
}

function handleCodeInput(event: Event) {
	const input = event.currentTarget as HTMLInputElement;
	const previous = code;
	// Filter before capping at six so pasted spaces cannot consume a digit.
	code =
		step === "code" ? input.value.replace(/\D/g, "").slice(0, 6) : input.value;
	input.value = code;
	clearError();
	if (step === "code" && code.length === 6 && code !== previous)
		void verifyCode();
}

async function verifyCode(event?: SubmitEvent) {
	event?.preventDefault();
	if (busy || secondsLeft > 0) return;
	if (step === "code" ? code.length !== 6 : !code.trim()) {
		notice =
			step === "code"
				? "login.twoStepCodeRequired"
				: "login.twoStepBackupRequired";
		await tick();
		codeInput?.focus();
		return;
	}

	notice = undefined;
	busy = true;
	try {
		const result = await verifyTwoStepSignIn(
			step === "backup" ? { backupCode: code } : { code },
		);
		await finish(result.usedBackupCode ? result.backupCodesLeft : undefined);
	} catch (error) {
		notice = readError(error);
		switch (notice) {
			case "login.twoStepTooManyTries":
			case "login.twoStepExpired":
			case "login.twoStepRestart": {
				const restartNotice = notice;
				showStep("password");
				notice = restartNotice;
				break;
			}
			case "login.twoStepWrongCode":
				code = "";
				break;
		}
	} finally {
		busy = false;
	}
	if (notice) {
		await tick();
		(step === "password"
			? email
				? passwordInput
				: emailInput
			: codeInput
		)?.focus();
	}
}
</script>

<svelte:head>
	<title>{$t("login.signIn")}</title>
</svelte:head>

{#snippet noticeRow(testId: string)}
	{#if noticeText}
		<div
			id="sign-in-notice"
			class={["notice", errorNotice ? "notice--error" : "notice--warning"]}
			role={errorNotice ? "alert" : secondsLeft > 0 ? "timer" : "status"}
			data-testid={testId}
		>
			<NoticeIcon size={14} strokeWidth={2} class="notice-icon" aria-hidden="true" />
			<div class="notice-body"><p class="notice-text">{noticeText}</p></div>
			{#if secondsLeft > 0}
				<span class="sr-only" role="status">{$t(step === "password" ? "login.tooManyAttempts" : "login.twoStepTooManyAttempts")}</span>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet submitButton(label: string, busyLabel: string, testId?: string)}
	<button
		type="submit"
		class="btn-primary btn-block"
		disabled={busy || (hydrated && secondsLeft > 0)}
		aria-busy={busy}
		data-testid={testId}
	>
		{#if busy}
			<Spinner size={16} />
			{busyLabel}
		{:else}
			{label}
		{/if}
	</button>
{/snippet}

<PublicPage placement="top">
	<div class="public-head">
		<div class="public-mark"><LogoMark size={44} /></div>
		<h1 class="public-title">
			{$t(step === "password" ? "login.signIn" : step === "backup" ? "login.twoStepBackupTitle" : "login.twoStepTitle")}
		</h1>
		<p class="public-line">
			{$t(step === "password" ? "login.welcomeBack" : step === "backup" ? "login.twoStepBackupLine" : "login.twoStepLine")}
		</p>
	</div>

	{#if step === "password"}
		<form class="public-body" method="post" action={"/api/auth/login" + actionQuery} onsubmit={submitPassword} novalidate>
			<div class="field">
				<label for="email" class="field-label">{$t("login.emailAddress")}</label>
				<input
					id="email"
					name="email"
					type="email"
					inputmode="email"
					autocomplete="username"
					autocapitalize="none"
					spellcheck="false"
					bind:this={emailInput}
					bind:value={email}
					disabled={busy}
					oninput={clearError}
					aria-invalid={emailInvalid || undefined}
					aria-describedby={emailInvalid ? "sign-in-notice" : undefined}
					class="input"
					placeholder="you@example.com"
				/>
			</div>
			<div class="field">
				<label for="password" class="field-label">{$t("login.password")}</label>
				<div class="input-wrap">
					<input
						id="password"
						name="password"
						type={shown ? "text" : "password"}
						autocomplete="current-password"
						bind:this={passwordInput}
						bind:value={password}
						disabled={busy}
						oninput={clearError}
						aria-invalid={passwordInvalid || undefined}
						aria-describedby={passwordInvalid ? "sign-in-notice" : undefined}
						class="input"
						placeholder="••••••••"
					/>
					{#if hydrated}
						<PasswordVisibilityButton bind:shown disabled={busy} pressedState />
					{/if}
				</div>
			</div>
			<label class="check" data-testid="login-remember">
				<input name="rememberMe" type="checkbox" value="true" bind:checked={rememberMe} disabled={busy} class="checkbox" />
				<span>{$t("login.rememberMe")}</span>
			</label>

			{@render noticeRow(notice?.startsWith("login.twoStep") ? "login-two-step-notice" : notice || secondsLeft ? "login-error" : "login-session-expired")}
			{@render submitButton($t("login.signIn"), $t("login.signingIn"))}
			<p class="public-fine">{$t("login.forgot")}</p>
		</form>
	{:else}
		{@const backup = step === "backup"}
		{@const inputId = backup ? "backup-code" : "two-step-code"}
		<form class="public-body" method="post" action={"/api/auth/login/two-step" + actionQuery} onsubmit={verifyCode} novalidate>
			<div class="field">
				<label for={inputId} class="field-label">{$t(backup ? "login.twoStepBackupLabel" : "login.twoStepCodeLabel")}</label>
				{#key step}
					<input
						id={inputId}
						name={backup ? "backupCode" : "code"}
						type="text"
						autocomplete={backup ? "off" : "one-time-code"}
						inputmode={backup ? undefined : "numeric"}
						autocapitalize={backup ? "characters" : undefined}
						spellcheck="false"
						bind:this={codeInput}
						value={code}
						oninput={handleCodeInput}
						disabled={busy}
						aria-invalid={codeInvalid || undefined}
						aria-describedby={codeInvalid ? "sign-in-notice" : undefined}
						class="input input--code public-code"
						placeholder={backup ? "XXXXX-XXXXX" : "000000"}
					/>
				{/key}
			</div>
			{@render noticeRow("login-code-error")}
			{@render submitButton($t("login.twoStepVerify"), $t("login.twoStepVerifying"), "login-verify")}
			<div class="flex min-w-0 flex-col gap-1">
				<a
					class="btn-ghost btn-block min-h-[44px]"
					href={stepHref(backup ? "code" : "backup")}
					onclick={(event) => switchStep(event, backup ? "code" : "backup")}
					aria-disabled={busy || (hydrated && secondsLeft > 0)}
				>{$t(backup ? "login.twoStepUseApp" : "login.twoStepUseBackup")}</a>
				<a
					class="btn-ghost btn-block min-h-[44px]"
					href={stepHref("password")}
					onclick={(event) => switchStep(event, "password")}
					aria-disabled={busy || (hydrated && secondsLeft > 0)}
				>{$t("login.twoStepBack")}</a>
			</div>
		</form>
	{/if}
</PublicPage>
