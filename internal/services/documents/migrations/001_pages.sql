CREATE TABLE pages (
	id TEXT NOT NULL PRIMARY KEY,
	name TEXT NOT NULL,
	name_key TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX idx_pages_name_key ON pages(name_key, id);

PRAGMA user_version = 1;
