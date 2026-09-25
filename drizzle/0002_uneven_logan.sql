CREATE TABLE `mail_aliases` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`import_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `mail_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`mailbox_id` text NOT NULL,
	`event_key` text NOT NULL,
	`event_id` text,
	`company_id` text,
	`company_key` text NOT NULL,
	`payload` text NOT NULL,
	`state` text NOT NULL,
	`applied_version` integer NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_mail_imports_owner` ON `mail_imports` (`owner_id`,`mailbox_id`);--> statement-breakpoint
CREATE TABLE `mail_sync_accounts` (
	`owner_id` text PRIMARY KEY NOT NULL,
	`mailbox_id` text NOT NULL,
	`mailbox_email` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`last_checked` text
);
