CREATE INDEX `usage_events_titled_conversation_idx` ON `usage_events` (`conversation_id`) WHERE conversation_title IS NOT NULL;
--> statement-breakpoint
UPDATE `usage_events`
SET `conversation_title` = NULL
WHERE `conversation_title` IS NOT NULL AND NOT EXISTS (
	SELECT 1 FROM `conversations`
	WHERE `conversations`.`id` = `usage_events`.`conversation_id`
	  AND `conversations`.`user_id` = `usage_events`.`user_id`
	  AND `conversations`.`memory_incognito` = 0
);
--> statement-breakpoint
UPDATE `analytics_conversations`
SET `title` = NULL
WHERE `title` IS NOT NULL AND NOT EXISTS (
	SELECT 1 FROM `conversations`
	WHERE `conversations`.`id` = `analytics_conversations`.`conversation_id`
	  AND `conversations`.`user_id` = `analytics_conversations`.`user_id`
	  AND `conversations`.`memory_incognito` = 0
);
--> statement-breakpoint
CREATE TRIGGER `conversations_scrub_usage_titles_delete`
AFTER DELETE ON `conversations`
BEGIN
	UPDATE `usage_events` SET `conversation_title` = NULL
	WHERE `conversation_id` = OLD.`id` AND `user_id` = OLD.`user_id` AND `conversation_title` IS NOT NULL;
	UPDATE `analytics_conversations` SET `title` = NULL
	WHERE `conversation_id` = OLD.`id` AND `user_id` = OLD.`user_id` AND `title` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `conversations_scrub_usage_titles_incognito`
AFTER UPDATE OF `memory_incognito` ON `conversations`
WHEN NEW.`memory_incognito` = 1
BEGIN
	UPDATE `usage_events` SET `conversation_title` = NULL
	WHERE `conversation_id` = OLD.`id` AND `user_id` = OLD.`user_id` AND `conversation_title` IS NOT NULL;
	UPDATE `analytics_conversations` SET `title` = NULL
	WHERE `conversation_id` = OLD.`id` AND `user_id` = OLD.`user_id` AND `title` IS NOT NULL;
END;
