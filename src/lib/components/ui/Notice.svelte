<script lang="ts">
import { X } from "@lucide/svelte";
import type { Snippet } from "svelte";
import { fly } from "svelte/transition";
import {
	MOTION_DURATION,
	MOTION_EASE,
	MOTION_EASING,
	reducedMotionAnimate,
	reducedMotionAware,
} from "$lib/utils/motion";

let {
	shape,
	tone,
	role,
	title,
	text,
	label,
	icon,
	badge,
	action,
	close,
	hideDescriptionWhenNarrow = false,
	attention = 0,
	children,
	testId,
}: {
	shape: "card" | "float" | "band" | "note" | "inline";
	tone?: "accent" | "warning" | "error" | "success";
	role: "alert" | "region" | "status";
	title: string;
	text: string;
	label?: string;
	icon: Snippet;
	badge?: string;
	action?: Snippet;
	close?: { label: string; onclick: () => void };
	hideDescriptionWhenNarrow?: boolean;
	attention?: number;
	children?: Snippet;
	testId?: string;
} = $props();

const id = $props.id();
const actionsBelow = $derived(shape === "note" || shape === "inline");
const move = reducedMotionAware(fly);
const enter = {
	y: 12,
	duration: MOTION_DURATION.emphasis,
	easing: MOTION_EASE.emphasis,
};
const exit = {
	y: 8,
	duration: MOTION_DURATION.standard,
	easing: MOTION_EASE.in,
};
let notice = $state<HTMLDivElement>();
let lastAttention: number | undefined;
$effect(() => {
	const prior = lastAttention;
	lastAttention = attention;
	if (!notice?.animate || prior === undefined || attention <= prior) return;
	const pulse = reducedMotionAnimate(
		notice,
		[
			{ boxShadow: "0 0 0 0 var(--warning-tint)" },
			{ boxShadow: "0 0 0 5px var(--warning-tint)", offset: 0.45 },
			{ boxShadow: "0 0 0 0 transparent" },
		],
		{
			duration: MOTION_DURATION.settle,
			easing: MOTION_EASING.out,
			fill: "none",
		},
	);
	return () => pulse.cancel();
});
</script>

<div
	class={[
		"notice",
		hideDescriptionWhenNarrow && "notice--short-description",
		shape === "band" ? "notice--band" : "notice--card",
		shape === "float" && "notice--float",
		actionsBelow && "notice--note",
		shape === "inline" && "notice--inline",
		tone && `notice--${tone}`,
	]}
	{role}
	aria-labelledby={title ? `${id}-title` : undefined}
	aria-label={title ? undefined : label}
	aria-describedby={text ? `${id}-text` : undefined}
	data-testid={testId}
	bind:this={notice}
	in:move|global={enter}
	out:move={exit}
>
	<span class="notice-icon" aria-hidden="true">{@render icon()}</span>
	<div class="notice-body">
		{#if badge}
			<div class="notice-head">
				{#if title}<h2 class="notice-title" id={`${id}-title`}>{title}</h2>{/if}
				<span class="notice-pill" aria-hidden="true">{badge}</span>
			</div>
		{:else if title}
			<h2 class="notice-title" id={`${id}-title`}>{title}</h2>
		{/if}
		{#if text}<p class="notice-text" id={`${id}-text`}>{text}</p>{/if}
		{#if actionsBelow && action}
			<div class="notice-actions">{@render action()}</div>
		{/if}
	</div>
	{#if !actionsBelow}{@render action?.()}{/if}
	{#if close}
		<button
			type="button"
			class="btn-icon-bare btn-sm notice-close"
			aria-label={close.label}
			title={close.label}
			onclick={close.onclick}
		>
			<X size={16} aria-hidden="true" />
		</button>
	{/if}
	{@render children?.()}
</div>
