#!/usr/bin/env tsx
// Create a user with optional admin role.
// Usage: npx tsx scripts/seed-admin.ts --email=admin@example.com --password=secret [--name="Admin"] [--admin]

import { config as dotenvConfig } from "dotenv";

dotenvConfig();

if (!process.env.SESSION_SECRET)
	process.env.SESSION_SECRET = "seed-placeholder-session-secret-12345678";
if (!process.env.DATABASE_PATH) process.env.DATABASE_PATH = "./data/chat.db";

import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const databasePath = process.env.DATABASE_PATH ?? "./data/chat.db";
const dbDir = dirname(databasePath);
if (!existsSync(dbDir)) mkdirSync(dbDir, { recursive: true });

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";

// Application modules are imported here, not statically: a static import is
// evaluated before the lines above run, so the app would read its settings
// without `.env` and open its database before the directory exists.
const { db } = await import("$lib/server/db/index");
const { users } = await import("$lib/server/db/schema");
const { initializeNewMemoryAccount } = await import(
	"$lib/server/services/memory-profile/migration"
);

async function main() {
	execSync("npm run db:prepare", { stdio: "inherit" });

	const args = process.argv.slice(2);

	const get = (flag: string) => {
		const a = args.find((a) => a.startsWith(`--${flag}=`));
		return a ? a.split("=").slice(1).join("=") : undefined;
	};
	const has = (flag: string) => args.includes(`--${flag}`);

	const email = get("email");
	const password = get("password");
	const name = get("name") ?? "Admin";
	const makeAdmin = has("admin");

	if (!email || !password) {
		console.error(
			"Usage: npx tsx scripts/seed-admin.ts --email=<email> --password=<password> [--name=<name>] [--admin]",
		);
		process.exit(1);
	}

	const passwordHash = bcrypt.hashSync(password, 12);
	const role = makeAdmin ? "admin" : "user";

	// Check if user already exists
	const existing = await db
		.select({ id: users.id, role: users.role })
		.from(users)
		.where(eq(users.email, email));

	if (existing.length > 0) {
		// Update existing user's role if --admin flag was passed
		if (makeAdmin) {
			await db
				.update(users)
				.set({ role: "admin", updatedAt: new Date() })
				.where(eq(users.email, email));
			console.log(`✓ Updated existing user ${email} to role: admin`);
		} else {
			console.log(
				`User ${email} already exists with role: ${existing[0].role}`,
			);
		}
		process.exit(0);
	}

	const id = randomUUID();
	// The account and its Memory start together, as in createManagedUser.
	db.transaction((tx) => {
		tx.insert(users).values({ id, email, name, passwordHash, role }).run();
		initializeNewMemoryAccount(tx, id);
	});
	console.log(`✓ Created ${role} user: ${email} (id: ${id})`);
}

main().catch((err) => {
	console.error("Error:", err);
	process.exit(1);
});
