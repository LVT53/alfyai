ALTER TABLE `users` ADD `owntracks_user` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `user_connections_owntracks_device_unique` ON `user_connections` (`account_identifier`) WHERE provider = 'owntracks' AND json_extract(config_json, '$.bindingVerified') = 1;
--> statement-breakpoint
UPDATE `user_connections` SET `status` = 'needs_reauth', `status_detail` = NULL, `status_changed_at` = unixepoch() WHERE `provider` = 'owntracks';
