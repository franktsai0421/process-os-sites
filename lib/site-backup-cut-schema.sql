-- Candidate schema. Not in a deployment migration directory.
-- One private catalog per Site. No source enrollment or public export switch.
CREATE TABLE backup_cut_site (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  project TEXT NOT NULL UNIQUE,
  program TEXT NOT NULL CHECK(length(program)=40)
);
--> statement-breakpoint
CREATE TABLE backup_cut_commit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  operation TEXT NOT NULL UNIQUE,
  plan_sha TEXT NOT NULL,
  valid INTEGER NOT NULL CHECK (valid = 1)
);
--> statement-breakpoint
CREATE TABLE backup_cut_entry (
  path TEXT NOT NULL,
  seq INTEGER NOT NULL REFERENCES backup_cut_commit(seq),
  descriptor TEXT,
  PRIMARY KEY (path, seq)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE backup_cut_path (
  born INTEGER NOT NULL REFERENCES backup_cut_commit(seq),
  path TEXT NOT NULL UNIQUE,
  PRIMARY KEY (born,path)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE backup_cut_pin (
  job TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  cut_id TEXT NOT NULL UNIQUE,
  program TEXT NOT NULL,
  seq INTEGER NOT NULL,
  cut_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  canceled INTEGER NOT NULL DEFAULT 0 CHECK (canceled IN (0,1))
);
--> statement-breakpoint
-- The future whole-Site verifier is the only permitted publisher. No production
-- publisher or route exists in this stage. Canceling a pin also disables delivery.
CREATE TABLE backup_cut_ready (
  job TEXT PRIMARY KEY NOT NULL REFERENCES backup_cut_pin(job),
  manifest_sha TEXT NOT NULL CHECK(length(manifest_sha)=64),
  file_sha TEXT NOT NULL CHECK(length(file_sha)=64),
  size INTEGER NOT NULL CHECK(size>0 AND size<=536870912),
  parts TEXT NOT NULL CHECK(length(parts)<=65536)
);
--> statement-breakpoint
CREATE INDEX backup_cut_pin_expiry ON backup_cut_pin(canceled,expires_at);
--> statement-breakpoint
CREATE TABLE backup_cut_page (
  job TEXT NOT NULL REFERENCES backup_cut_pin(job),
  page INTEGER NOT NULL CHECK(page>=1 AND page<=10001),
  start_cursor TEXT NOT NULL,
  next_cursor TEXT,
  page_sha TEXT NOT NULL,
  PRIMARY KEY(job,page)
) WITHOUT ROWID;
