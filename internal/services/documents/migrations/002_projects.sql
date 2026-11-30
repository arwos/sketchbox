ALTER TABLE pages ADD COLUMN project_id TEXT NOT NULL DEFAULT '';

CREATE TABLE projects (
	id TEXT NOT NULL PRIMARY KEY,
	name TEXT NOT NULL,
	name_key TEXT NOT NULL
);

CREATE INDEX idx_projects_name_key ON projects(name_key, id);

PRAGMA user_version = 2;
