/**
 * A read a page repeats on its own while it is open. One timer: each plan
 * replaces the last, and a read plans the next only when it has ended, so none
 * overlap. The wait starts at `fastest`, doubles while nothing changes and stops
 * at `slowest`. Nothing is planned while the tab is hidden: whoever plans it
 * does so again when the tab is shown.
 */
export function createRepeatedRead(
	read: () => void,
	{ fastest = 3000, slowest = 30_000 } = {},
) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let wait = 0;
	const stop = () => clearTimeout(timer);
	return {
		stop,
		/** The person acted, so the next read is a quick one. */
		quicken() {
			wait = 0;
		},
		plan(changed: boolean) {
			stop();
			wait = changed || !wait ? fastest : Math.min(wait * 2, slowest);
			if (!document.hidden) timer = setTimeout(read, wait);
		},
	};
}
