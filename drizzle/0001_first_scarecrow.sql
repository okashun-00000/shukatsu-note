CREATE TABLE `deleted_companies` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`version` integer NOT NULL,
	`deleted_at` text NOT NULL
);
