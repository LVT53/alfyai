#!/usr/bin/env tsx
/**
 * Cancels the queued deliveries that can never do anything: chats that never
 * reached Hindsight and were withdrawn, are gone, or were learned without being
 * sent. Nothing a person can still want is among them. A dry run unless
 * --execute, which cancels only jobs the dry run printed and that are still
 * dead at that moment. Never touches a deletion, an edit, a running job or a
 * chat that was sent. Skips the account the tester rule keeps out. Run from
 * this release's checkout with the app's environment loaded; the worker may run.
 *
 *   npx tsx scripts/memory-settle-dead.ts [--user <id>]
 *   npx tsx scripts/memory-settle-dead.ts --execute (--user <id> | --all) --backup <dir>
 */
import {
	accountToolMain,
	checkAccountsBackup,
	runAccountTool,
} from "./memory-accounts-cli";

await accountToolMain({
	usage:
		"usage: npx tsx scripts/memory-settle-dead.ts [--user <id> | --all] [--execute --backup <dir>]",
	run: async (args, live) => {
		const { settleDeadTool } = await import(
			"../src/lib/server/services/memory-profile/operator-accounts"
		);
		return runAccountTool({
			name: "settle-dead",
			args,
			tool: settleDeadTool,
			notDone: [
				"no row was deleted: the jobs are kept as cancelled",
				"deletions, edits, running jobs and chats that were sent were not looked at",
			],
			checkBackup: (dir, accounts) => checkAccountsBackup(dir, accounts, live),
			log: console.log,
		});
	},
});
