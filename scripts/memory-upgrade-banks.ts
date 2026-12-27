#!/usr/bin/env tsx
/**
 * Queues one configuration job for each bank that is still on an older
 * configuration. Refuses an account whose labels are not verified for its
 * epoch, that is not on Hindsight, or that has Memory off; leaves a bank a
 * repair closed. A second run queues nothing new, and takes up an earlier job
 * that failed. A dry run unless --execute. Skips the account the tester rule
 * keeps out. Run from this release's checkout with the app's environment
 * loaded; the worker may run.
 *
 *   npx tsx scripts/memory-upgrade-banks.ts [--user <id>]
 *   npx tsx scripts/memory-upgrade-banks.ts --execute (--user <id> | --all) --backup <dir>
 */
import {
	accountToolMain,
	checkAccountsBackup,
	runAccountTool,
} from "./memory-accounts-cli";

await accountToolMain({
	usage:
		"usage: npx tsx scripts/memory-upgrade-banks.ts [--user <id> | --all] [--execute --backup <dir>]",
	run: async (args, live) => {
		const { upgradeBanksTool } = await import(
			"../src/lib/server/services/memory-profile/operator-accounts"
		);
		return runAccountTool({
			name: "upgrade-banks",
			args,
			tool: upgradeBanksTool,
			notDone: [
				"no bank was changed: the worker does that, when it is on and the account's lane is open",
				"run it again without --execute to see which banks are still on an older configuration",
			],
			checkBackup: (dir, accounts) => checkAccountsBackup(dir, accounts, live),
			log: console.log,
		});
	},
});
