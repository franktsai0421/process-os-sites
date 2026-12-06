CREATE TABLE `stage_generation` (
	`version` integer PRIMARY KEY NOT NULL,
	`kid` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stage_generation_kid_unique` ON `stage_generation` (`kid`);--> statement-breakpoint
CREATE TABLE `stage_job` (
	`id` text PRIMARY KEY NOT NULL,
	`scope` text NOT NULL,
	`security` text NOT NULL,
	`actor` text NOT NULL,
	`issued` integer NOT NULL,
	`confirmed` integer NOT NULL,
	`expires` integer NOT NULL,
	`generation` integer NOT NULL,
	`rev` integer DEFAULT 0 NOT NULL,
	`frames` integer DEFAULT 0 NOT NULL,
	`bytes` integer DEFAULT 0 NOT NULL,
	`reserved` integer DEFAULT 0 NOT NULL,
	`head` text DEFAULT '' NOT NULL,
	`cursor` text,
	`finished` integer DEFAULT 0 NOT NULL,
	`disk` text,
	`delivered` text,
	`closed` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stage_slot` (
	`job` text NOT NULL,
	`generation` integer NOT NULL,
	`rev` integer NOT NULL,
	`size` integer NOT NULL,
	`digest` text NOT NULL,
	`next` text,
	`charged` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`job`, `generation`, `rev`)
);
--> statement-breakpoint
CREATE TABLE `stage_frame` (
	`job` text NOT NULL,
	`ordinal` integer NOT NULL,
	`gen` integer NOT NULL,
	`rev` integer NOT NULL,
	`digest` text NOT NULL,
	`size` integer NOT NULL,
	PRIMARY KEY(`job`, `ordinal`)
);
