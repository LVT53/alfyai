export function recentWindow(total: number, presses: number) {
	const shown = Math.min(total, 7 + presses * 20);
	return { shown, left: total - shown };
}
