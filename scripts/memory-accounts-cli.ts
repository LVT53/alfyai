/**
 * The shared command line of the Memory tools that go over accounts
 * (`memory-retry-failed.ts`, `memory-settle-dead.ts`, `memory-upgrade-banks.ts`,
 * `memory-lanes.ts`, `memory-fresh-start.ts`): their arguments, the paired
 * backup they need before they write, one printed line per account, what was
 * not done, the report as JSON last, and the exit code. Prints ids, counts and
 * code words only. Loads the app only once the arguments are good.
 */
import { join } from "node:path";
import Database from "better-sqlite3";
import type {
	AccountReport,
	AccountTool,
} from "../src/lib/server/services/memory-profile/operator-accounts";
import {
	checkPairedBackup,
	type PairedBackup,
} from "./memory-label-migration-cli";

export interface AccountToolArguments {
	user?: string;
	all: boolean;
	execute: boolean;
	/** The folder holding the paired backup: required with --execute. */
	backup?: string;
}

/**
 * `[--user <id> | --all] [--execute --backup <dir>]`. A dry run looks at every
 * account unless it is told one; acting needs `--user` or `--all` said.
 */
export function parseAccountToolArguments(
	args: readonly string[],
	/** The tool only ever takes one named account. */
	{ oneAccount = false } = {},
): AccountToolArguments {
	const parsed: AccountToolArguments = { all: false, execute: false };
	const seen = new Set<string>();
	for (let i = 0; i < args.length; i++) {
		const flag = args[i];
		if (seen.has(flag)) throw Error("duplicate_argument");
		seen.add(flag);
		if (flag === "--execute") parsed.execute = true;
		else if (flag === "--all" && !oneAccount) parsed.all = true;
		else if (flag === "--user" || flag === "--backup") {
			const value = args[++i];
			if (!value || value.startsWith("--")) throw Error("invalid_arguments");
			parsed[flag === "--user" ? "user" : "backup"] = value;
		} else throw Error("invalid_arguments");
	}
	if (oneAccount && !parsed.user) throw Error("user_required");
	if (parsed.user && parsed.all) throw Error("user_or_all_required");
	if (parsed.execute && !parsed.user && !parsed.all)
		throw Error("user_or_all_required");
	if (parsed.execute && !parsed.backup) throw Error("backup_required");
	return parsed;
}

/**
 * The label migration's paired-backup check (`checkPairedBackup`: the app's
 * database and Hindsight's dump and the settings bundle, recent, taken
 * together, and not the live database), and that it holds every account the
 * tool will touch. Unlike the label migration it does not ask that the banks
 * are as they were at the backup: a worker goes on learning beside these tools.
 */
export function checkAccountsBackup(
	dir: string,
	accounts: readonly string[],
	live: string,
	now = new Date(),
): PairedBackup {
	const paired = checkPairedBackup(dir, [], now, live);
	return paired.ok ? checkPairedBackup(dir, accounts, now) : paired;
}

/**
 * For the fresh start, which deletes the account's old Memory: the backup must
 * also hold every table of it as the live database does now (how many rows, and
 * the last one written), and the account on the same epoch.
 */
export function checkFreshStartBackup(
	dir: string,
	userId: string,
	live: string,
	tables: readonly string[],
	now = new Date(),
): PairedBackup {
	const paired = checkAccountsBackup(dir, [userId], live, now);
	if (!paired.ok) return paired;
	const state = (path: string) => {
		const database = new Database(path, {
			readonly: true,
			fileMustExist: true,
		});
		try {
			return JSON.stringify([
				database
					.prepare(
						"SELECT epoch, authority FROM memory_accounts WHERE user_id = ?",
					)
					.get(userId),
				...tables.map((table) =>
					database
						.prepare(
							`SELECT count(*) AS n, max(rowid) AS last FROM "${table}" WHERE user_id = ?`,
						)
						.get(userId),
				),
			]);
		} finally {
			database.close();
		}
	};
	try {
		if (state(join(dir, paired.sqlite.name)) !== state(live))
			return { ok: false, code: "backup_differs_from_live" };
	} catch {
		return { ok: false, code: "backup_sqlite_unreadable" };
	}
	return paired;
}

/** More counts than this are one to a line: the fresh start names its tables. */
const COUNTS_ON_A_LINE = 6;

function accountLines(report: AccountReport): string[] {
	const counts = Object.entries(report.counts).map(
		([name, n]) => `${name}=${n}`,
	);
	const listed = counts.length > COUNTS_ON_A_LINE;
	return [
		[
			`account ${report.userId}:`,
			report.refused ? `REFUSED ${report.refused}` : "ok",
			...(listed ? [] : counts),
			...report.notes,
			...(report.ids.length ? [`ids=${report.ids.join(",")}`] : []),
		].join(" "),
		...(listed ? counts.map((line) => `  ${line}`) : []),
		...report.left.map(({ id, kind, why }) => `  left ${id} ${kind} ${why}`),
	];
}

export interface AccountToolRun {
	name: string;
	args: AccountToolArguments;
	tool: AccountTool;
	/** Said at the end, whatever happened: what this tool does not do. */
	notDone: readonly string[];
	/** Checks the backup for the accounts that will be written to. */
	checkBackup: (dir: string, accounts: string[]) => PairedBackup;
	log: (line: string) => void;
}

/**
 * The dry run, then, with --execute, the backup's check and the act on exactly
 * the accounts the look found work in. One account that fails does not stop the
 * others. Returns the exit code: 0 when all went well.
 */
export async function runAccountTool({
	name,
	args,
	tool,
	notDone,
	checkBackup,
	log,
}: AccountToolRun): Promise<number> {
	const say = (reports: readonly AccountReport[]) => {
		for (const report of reports)
			for (const line of accountLines(report)) log(line);
	};
	const end = (outcome: string, accounts: readonly AccountReport[]) => {
		for (const line of notDone) log(`not done: ${line}`);
		log(`outcome: ${outcome}`);
		log(
			JSON.stringify({ tool: name, execute: args.execute, outcome, accounts }),
		);
		return outcome === "refused" || outcome === "failed" ? 1 : 0;
	};

	log("dry run:");
	const seen = (args.user ? [args.user] : tool.accounts()).map((userId) =>
		tool.look(userId),
	);
	say(seen);
	const work = seen.filter((report) => !report.refused && report.ids.length);
	if (args.user && seen[0].refused) return end("refused", seen);
	if (!args.execute || !args.backup) return end("dry_run", seen);
	if (!work.length) return end("nothing_to_do", seen);

	const backup = checkBackup(
		args.backup,
		work.map(({ userId }) => userId),
	);
	if (!backup.ok) {
		log(`backup: REFUSED ${backup.code}`);
		return end("refused", seen);
	}
	log(
		`backup: ok sqlite=${backup.sqlite.name} at=${backup.sqlite.modifiedAt} postgres=${backup.postgres.name} at=${backup.postgres.modifiedAt} bundle=${backup.bundle.name} at=${backup.bundle.modifiedAt}`,
	);

	log("execute:");
	const done: AccountReport[] = [];
	for (const look of work) {
		let report: AccountReport;
		try {
			report = await tool.act(look.userId, look);
		} catch (error) {
			// An error's own words can quote a row, so only a code word is shown.
			const code =
				error instanceof Error && /^[a-z][a-z0-9_]*$/.test(error.message)
					? error.message
					: "unexpected_error";
			report = { ...look, refused: code, counts: {}, ids: [], left: [] };
		}
		done.push(report);
		say([report]);
	}
	return end(done.some((report) => report.refused) ? "failed" : "done", done);
}

/**
 * Parses, loads the app with the settings Administration changed (the worker's
 * switch is one: without them a tool would call it off), and runs with the live
 * database's path. Exit code 2 for bad arguments.
 */
export async function accountToolMain(input: {
	usage: string;
	argv?: readonly string[];
	oneAccount?: boolean;
	run: (args: AccountToolArguments, live: string) => Promise<number>;
}): Promise<void> {
	let args: AccountToolArguments;
	try {
		args = parseAccountToolArguments(
			input.argv ?? process.argv.slice(2),
			input,
		);
	} catch (error) {
		console.error(
			`${error instanceof Error ? error.message : "invalid_arguments"}\n${input.usage}`,
		);
		process.exitCode = 2;
		return;
	}
	const { getDatabasePath } = await import("../src/lib/server/env");
	const { refreshConfig } = await import("../src/lib/server/config-store");
	await refreshConfig();
	process.exitCode = await input.run(args, getDatabasePath());
}
