CREATE TABLE stage_generation(version INTEGER PRIMARY KEY, kid TEXT NOT NULL UNIQUE);
--> statement-breakpoint
CREATE TABLE stage_job(id TEXT PRIMARY KEY, scope TEXT NOT NULL, security TEXT NOT NULL, actor TEXT NOT NULL, issued INTEGER NOT NULL, confirmed INTEGER NOT NULL, expires INTEGER NOT NULL, generation INTEGER NOT NULL, rev INTEGER NOT NULL DEFAULT 0, frames INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, reserved INTEGER NOT NULL DEFAULT 0, head TEXT NOT NULL DEFAULT '', cursor TEXT, finished INTEGER NOT NULL DEFAULT 0, disk TEXT, delivered TEXT, closed INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE stage_slot(job TEXT NOT NULL, generation INTEGER NOT NULL, rev INTEGER NOT NULL, size INTEGER NOT NULL, digest TEXT NOT NULL, next TEXT, PRIMARY KEY(job,generation,rev));
--> statement-breakpoint
CREATE TRIGGER stage_slot_quota BEFORE INSERT ON stage_slot WHEN NOT EXISTS(SELECT 1 FROM stage_slot WHERE job=NEW.job AND generation=NEW.generation AND rev=NEW.rev) AND NOT EXISTS(SELECT 1 FROM stage_job WHERE id=NEW.job AND reserved+NEW.size<=536870912 AND expires>unixepoch()*1000 AND closed=0) BEGIN SELECT RAISE(ABORT,'quota'); END;
--> statement-breakpoint
CREATE TRIGGER stage_slot_reserve AFTER INSERT ON stage_slot BEGIN UPDATE stage_job SET reserved=reserved+NEW.size WHERE id=NEW.job; END;
--> statement-breakpoint
CREATE TABLE stage_frame(job TEXT NOT NULL, ordinal INTEGER NOT NULL, gen INTEGER NOT NULL, rev INTEGER NOT NULL, digest TEXT NOT NULL, size INTEGER NOT NULL, PRIMARY KEY(job,ordinal));
