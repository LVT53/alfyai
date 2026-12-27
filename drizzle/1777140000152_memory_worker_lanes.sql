CREATE TABLE IF NOT EXISTS `memory_worker_lanes` (
	`user_id` text PRIMARY KEY NOT NULL,
	`worker_id` text,
	`release` text,
	`seen_at` integer,
	`paused_at` integer,
	`paused_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`paused_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
