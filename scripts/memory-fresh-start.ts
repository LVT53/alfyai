#!/usr/bin/env tsx
/**
 * DELETES ONE ACCOUNT'S OLD MEMORY and starts it over on an empty Hindsight
 * one: for the account the tester rule keeps out of every migration, whose move
 * to Hindsight was begun and never finished. Refuses any other account, and
 * this one in any other state (mp/fresh-start.ts names each refusal).
 *
 * The dry run names every table it would delete from, with the number of rows.
 * --execute needs --backup <dir>, a paired backup that holds the account's old
 * Memory exactly as the live database does now. Everything is one write that
 * reads the account again. Chats, files, settings and the lane's pause stay;
 * no chat of before now is ever taken up; the tester rule no longer applies to
 * the account afterwards. If a bank ever reached Hindsight, its deletion there
 * is queued for the worker. Run it from this release's checkout with the app's
 * environment loaded, before the app's worker is switched on.
 *
 *   npx tsx scripts/memory-fresh-start.ts --user <id>
 *   npx tsx scripts/memory-fresh-start.ts --user <id> --execute --backup <dir>
 */
import {
	accountToolMain,
	checkFreshStartBackup,
	runAccountTool,
} from "./memory-accounts-cli";

await accountToolMain({
	usage:
		"usage: npx tsx scripts/memory-fresh-start.ts --user <id> [--execute --backup <dir>]",
	oneAccount: true,
	run: async (args, live) => {
		const { freshStartTool, OLD_MEMORY_TABLES } = await import(
			"../src/lib/server/services/memory-profile/fresh-start"
		);
		return runAccountTool({
			name: "fresh-start",
			args,
			tool: freshStartTool,
			notDone: [
				"chats, files, settings and the behaviour log (memory_events) were not touched",
				"earlier chats are not learned, now or later: the past stays closed",
				"the account's bank is made in Hindsight by the worker, with its first new chat",
				"a bank that had reached Hindsight is deleted there by the worker, not by this tool",
			],
			checkBackup: (dir, [userId]) =>
				checkFreshStartBackup(dir, userId, live, OLD_MEMORY_TABLES),
			log: console.log,
		});
	},
});
