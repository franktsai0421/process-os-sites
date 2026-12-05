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
  valid INTEGER NOT NULL CHECK (valid = 1),
  no_match INTEGER NOT NULL DEFAULT 0 CONSTRAINT backup_cut_matched CHECK (no_match = 0)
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
--> statement-breakpoint
CREATE TABLE backup_delivery_object (
  job TEXT NOT NULL REFERENCES backup_cut_pin(job), sha TEXT NOT NULL, size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 4194304),
  stored INTEGER NOT NULL DEFAULT 0 CHECK(stored IN (0,1)), PRIMARY KEY(job,sha)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE backup_delivery_attempt (
  job TEXT NOT NULL, sha TEXT NOT NULL, attempt TEXT NOT NULL PRIMARY KEY,
  FOREIGN KEY(job,sha) REFERENCES backup_delivery_object(job,sha)
);
--> statement-breakpoint
CREATE INDEX backup_delivery_attempt_object ON backup_delivery_attempt(job,sha);
--> statement-breakpoint
CREATE TABLE backup_pack (
  job TEXT PRIMARY KEY REFERENCES backup_cut_pin(job), header_sha TEXT NOT NULL, manifest_sha TEXT NOT NULL,
  members INTEGER NOT NULL, total INTEGER NOT NULL, indexed INTEGER NOT NULL DEFAULT 0,
  ordinal INTEGER NOT NULL DEFAULT 0, off INTEGER NOT NULL DEFAULT 0, part INTEGER NOT NULL DEFAULT 0,
  member_hash TEXT NOT NULL,file_hash TEXT NOT NULL, packed_sha TEXT
);
--> statement-breakpoint
CREATE TABLE backup_pack_member (
  job TEXT NOT NULL REFERENCES backup_pack(job), ordinal INTEGER NOT NULL, sha TEXT NOT NULL, size INTEGER NOT NULL,
  PRIMARY KEY(job,ordinal)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE backup_pack_part (
  job TEXT NOT NULL REFERENCES backup_pack(job), part INTEGER NOT NULL, sha TEXT NOT NULL,size INTEGER NOT NULL,
  PRIMARY KEY(job,part)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE backup_version_hold (
  sha TEXT PRIMARY KEY NOT NULL, size INTEGER NOT NULL CHECK(size>0 AND size<=33554432)
) WITHOUT ROWID;
--> statement-breakpoint
-- Only verified private projections enter this table. Version holds cannot be
-- released while any retained projection uses the body, even between two pins.
CREATE TABLE backup_cut_reference (
  id TEXT PRIMARY KEY CHECK(length(id)=64), proof TEXT NOT NULL CHECK(length(proof)<=65536)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE backup_cut_reference_hold (
  id TEXT NOT NULL REFERENCES backup_cut_reference(id),
  sha TEXT NOT NULL REFERENCES backup_version_hold(sha) ON DELETE RESTRICT,
  PRIMARY KEY(id,sha)
) WITHOUT ROWID;
--> statement-breakpoint
-- A NULL receipt is an explicit unavailable closure for this shared-row revision.
CREATE TABLE backup_cut_row_reference (
  seq INTEGER NOT NULL REFERENCES backup_cut_commit(seq), slot TEXT NOT NULL,
  receipt TEXT REFERENCES backup_cut_reference(id), PRIMARY KEY(seq,slot)
) WITHOUT ROWID;
--> statement-breakpoint
-- Trusted Local import acknowledgement. No filesystem path or account data.
CREATE TABLE backup_cut_local_import (
  id INTEGER PRIMARY KEY CHECK(id=1), seq INTEGER NOT NULL REFERENCES backup_cut_commit(seq),
  package_sha TEXT NOT NULL, previous_base TEXT NOT NULL, next_base TEXT NOT NULL,
  domain_sha TEXT NOT NULL, revision INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE backup_prepare_generation (
  id INTEGER PRIMARY KEY CHECK(id=1), epoch TEXT NOT NULL DEFAULT (lower(hex(randomblob(16))))
);
--> statement-breakpoint
INSERT INTO backup_prepare_generation(id) VALUES(1);
--> statement-breakpoint
CREATE TABLE backup_prepare_job (
  id TEXT PRIMARY KEY, epoch TEXT NOT NULL, project TEXT NOT NULL, program TEXT NOT NULL,
  plan TEXT NOT NULL, base INTEGER NOT NULL, revision INTEGER NOT NULL, members INTEGER NOT NULL CHECK(members BETWEEN 0 AND 65),
  cursor INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'open'
    CHECK(state IN ('open','published','closed')), published INTEGER REFERENCES backup_cut_commit(seq)
);
--> statement-breakpoint
CREATE TABLE backup_prepare_member (
  job TEXT NOT NULL REFERENCES backup_prepare_job(id), ordinal INTEGER NOT NULL, path TEXT NOT NULL, source TEXT,
  descriptor TEXT NOT NULL, private_key TEXT, done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(job,ordinal), UNIQUE(job,path)
);
--> statement-breakpoint
CREATE TABLE backup_prepare_attempt (
  job TEXT NOT NULL, ordinal INTEGER NOT NULL, attempt TEXT PRIMARY KEY,
  FOREIGN KEY(job,ordinal) REFERENCES backup_prepare_member(job,ordinal)
);
--> statement-breakpoint
CREATE TABLE backup_prepare_body (
  sha TEXT PRIMARY KEY REFERENCES backup_version_hold(sha), private_key TEXT NOT NULL UNIQUE
);
