CREATE TABLE `records` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`company_id` text,
	`payload` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	CONSTRAINT "records_kind" CHECK("records"."kind" IN ('company','event','es')),
	CONSTRAINT "records_parent" CHECK(("records"."kind" = 'company' AND "records"."company_id" IS NULL) OR ("records"."kind" IN ('event','es') AND "records"."company_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `idx_records_owner_kind` ON `records` (`owner_id`,`kind`);--> statement-breakpoint
CREATE INDEX `idx_records_owner_company` ON `records` (`owner_id`,`company_id`);