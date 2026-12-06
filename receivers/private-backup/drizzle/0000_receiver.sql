CREATE TABLE `receiver_job` (
	`id` text PRIMARY KEY NOT NULL,
	`scope` text NOT NULL,
	`expires` integer NOT NULL,
	`step` integer DEFAULT 0 NOT NULL,
	`verified` integer DEFAULT 0 NOT NULL,
	`head` text DEFAULT '' NOT NULL,
	`acknowledged` integer DEFAULT 0 NOT NULL,
	`swept` integer DEFAULT 0 NOT NULL
);
