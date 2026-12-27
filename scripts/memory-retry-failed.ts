#!/usr/bin/env tsx
/**
 * Administration's Retry from the command line, for one account or for all:
 * takes up every failed chat still wanted (oldest first), the note or
 * replacement that holds a bank, a half-done edit, and every failed deletion.
 * In a bank that a sent chat holds, one goes at a time; the rest is counted as
 * going on by itself or as needing another run. A dry run unless --execute.
 * Every failed job that is left is listed with its reason. Skips the account
 * the tester rule keeps out. It queues; the worker does the work. Run from this
 * release's checkout with the app's environment loaded; the worker may run.
 *
 *   npx tsx scripts/memory-retry-failed.ts [--user <id>]
 *   npx tsx scripts/memory-retry-failed.ts --execute (--user <id> | --all) --backup <dir>
 */
import {
	accountToolMain,
	checkAccountsBackup,
	runAccountTool,
} from "./memory-accounts-cli";

await accountToolMain({
	usage:
		"usage: npx tsx scripts/memory-retry-failed.ts [--user <id> | --all] [--execute --backup <dir>]",
	run: async (args, live) => {
		const { retryFailedTool } = await import(
			"../src/lib/server/services/memory-profile/operator-accounts"
		);
		return runAccountTool({
			name: "retry-failed",
			args,
			tool: retryFailedTool,
			notDone: [
				"nothing was sent to Hindsight: the worker does that, when it is on and the account's lane is open",
				"the jobs listed as left were not touched",
			],
			checkBackup: (dir, accounts) => checkAccountsBackup(dir, accounts, live),
			log: console.log,
		});
	},
});
