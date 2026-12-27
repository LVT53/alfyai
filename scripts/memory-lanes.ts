#!/usr/bin/env tsx
/**
 * The Memory worker's lanes, one for each account: list them, or pause or
 * resume one or all. Never the person's own Memory switch. A pause holds what
 * has not started, except deletions; a job that is running finishes. It holds
 * from the first claim even when the worker was never on. `list` only reads;
 * `pause` and `resume` are a dry run unless --execute. In a hurry, use
 * Administration's Pause: it asks for no backup. Run from this release's
 * checkout with the app's environment loaded; the worker may run.
 *
 *   npx tsx scripts/memory-lanes.ts list [--user <id>]
 *   npx tsx scripts/memory-lanes.ts pause [--execute (--user <id> | --all) --backup <dir>]
 *   npx tsx scripts/memory-lanes.ts resume [--execute (--user <id> | --all) --backup <dir>]
 */
import {
	accountToolMain,
	checkAccountsBackup,
	runAccountTool,
} from "./memory-accounts-cli";

const usage =
	"usage: npx tsx scripts/memory-lanes.ts (list | pause | resume) [--user <id> | --all] [--execute --backup <dir>]";
const [command, ...argv] = process.argv.slice(2);
if (command !== "list" && command !== "pause" && command !== "resume") {
	console.error(`command_required\n${usage}`);
	process.exitCode = 2;
} else {
	await accountToolMain({
		usage,
		argv,
		run: async (args, live) => {
			const { laneTools } = await import(
				"../src/lib/server/services/memory-profile/operator-accounts"
			);
			const { readWorkerStatus } = await import(
				"../src/lib/server/services/memory-profile/worker-lanes"
			);
			console.log(
				`worker: ${readWorkerStatus().workerEnabled ? "switched on" : "switched off"}`,
			);
			return runAccountTool({
				name: `lanes-${command}`,
				args,
				tool: laneTools[command],
				notDone: [
					"the worker's switch and the people's own Memory switches were not touched",
					...(command === "pause"
						? [
								"a job that was running goes on to its end, and deletions still start",
								"an account made after this has an open lane",
							]
						: []),
				],
				checkBackup: (dir, accounts) =>
					checkAccountsBackup(dir, accounts, live),
				log: console.log,
			});
		},
	});
}
