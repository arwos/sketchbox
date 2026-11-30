/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package documents

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"

	sqlite3 "github.com/mattn/go-sqlite3"
)

const (
	indexDatabaseName   = "index.sqlite"
	indexSchemaVersion  = 2
	indexQueryByteLimit = 4096
)

//go:embed migrations/*.sql
var indexMigrations embed.FS

var (
	ErrIndexCorrupt       = errors.New("page index is corrupt")
	ErrIndexSyncAfterSave = errors.New("page JSON was saved but the SQLite index could not be updated")
)

// PageSummary contains the fields needed to list and find saved pages without
// loading every page tree from JSON.
type PageSummary struct {
	ID        string
	ProjectID string
	Name      string
	UpdatedAt time.Time
}

// ListPages returns indexed pages ordered by their case-folded name.
func (s *Store) ListPages(ctx context.Context) ([]PageSummary, error) {
	if s == nil {
		return nil, errors.New("page store is nil")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.closed || s.database == nil {
		return nil, errors.New("page store is closed")
	}
	return queryPageSummaries(ctx, s.database, `
		SELECT id, project_id, name, updated_at
		FROM pages
		ORDER BY name_key, id`)
}

// SearchPages performs a Unicode-aware, case-insensitive substring search by
// page name. An empty query has the same result as ListPages.
func (s *Store) SearchPages(ctx context.Context, query string) ([]PageSummary, error) {
	if s == nil {
		return nil, errors.New("page store is nil")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return s.ListPages(ctx)
	}
	v, err := getValidator()
	if err != nil {
		return nil, fmt.Errorf("initialize document validator: %w", err)
	}
	if err := require(ctx, v, "nonblank-string", query, "query"); err != nil {
		return nil, err
	}
	if err := require(ctx, v, "search-query-size", len(query), "query"); err != nil {
		return nil, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.closed || s.database == nil {
		return nil, errors.New("page store is closed")
	}
	return queryPageSummaries(ctx, s.database, `
		SELECT id, project_id, name, updated_at
		FROM pages
		WHERE instr(name_key, ?) > 0
		ORDER BY name_key, id`, strings.ToLower(query))
}

func (s *Store) indexPage(ctx context.Context, page Page) error {
	if s.database == nil {
		return errors.New("SQLite page index is not open")
	}
	_, err := s.database.ExecContext(ctx, `
		INSERT INTO pages (id, project_id, name, name_key, updated_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			project_id = excluded.project_id,
			name = excluded.name,
			name_key = excluded.name_key,
			updated_at = excluded.updated_at`,
		page.ID,
		page.ProjectID,
		page.Name,
		strings.ToLower(page.Name),
		page.UpdatedAt.UTC().Format(time.RFC3339Nano),
	)
	if err != nil {
		return fmt.Errorf("upsert page index record: %w", err)
	}
	return nil
}

func openPageIndex(path string, pages []Page) (*sql.DB, error) {
	_, statErr := os.Stat(path)
	exists := statErr == nil
	if statErr != nil && !errors.Is(statErr, os.ErrNotExist) {
		return nil, fmt.Errorf("inspect SQLite page index: %w", statErr)
	}
	if !exists {
		if err := removeIndexSidecars(path); err != nil {
			return nil, err
		}
	}
	database, err := openIndexDatabase(path)
	if err != nil {
		return nil, err
	}
	if err := database.Ping(); err != nil {
		if !exists || !isIndexCorruption(err) {
			_ = database.Close()
			return nil, fmt.Errorf("connect to SQLite page index: %w", err)
		}
		database, err = discardAndReopenIndex(database, path)
		if err != nil {
			return nil, err
		}
		exists = false
	}

	if exists {
		if err := checkIndexIntegrity(database); err != nil {
			if !isIndexCorruption(err) {
				_ = database.Close()
				return nil, fmt.Errorf("check SQLite page index: %w", err)
			}
			database, err = discardAndReopenIndex(database, path)
			if err != nil {
				return nil, err
			}
			exists = false
		}
	}

	if exists {
		version, err := readIndexSchemaVersion(database)
		if err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("read SQLite page index version: %w", err)
		}
		valid, err := hasExpectedIndexSchema(database)
		if err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("inspect SQLite page index schema: %w", err)
		}
		if version != indexSchemaVersion || !valid {
			database, err = discardAndReopenIndex(database, path)
			if err != nil {
				return nil, err
			}
			exists = false
		}
	}

	if err := initializeIndexSchema(database); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("initialize SQLite page index: %w", err)
	}
	if !exists {
		if err := rebuildPageIndex(database, pages); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("rebuild SQLite page index from JSON: %w", err)
		}
		return database, nil
	}

	matches, err := indexMatchesPages(database, pages)
	if err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("compare SQLite index with JSON pages: %w", err)
	}
	if !matches {
		if err := rebuildPageIndex(database, pages); err != nil {
			_ = database.Close()
			return nil, fmt.Errorf("rebuild stale SQLite page index from JSON: %w", err)
		}
	}
	return database, nil
}

func openIndexDatabase(path string) (*sql.DB, error) {
	database, err := sql.Open("sqlite3", sqliteDataSourceName(path))
	if err != nil {
		return nil, fmt.Errorf("open SQLite page index: %w", err)
	}
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)
	return database, nil
}

func sqliteDataSourceName(path string) string {
	uriPath := filepath.ToSlash(path)
	if runtime.GOOS == "windows" && len(uriPath) >= 2 && uriPath[1] == ':' {
		uriPath = "/" + uriPath
	}
	return (&url.URL{Scheme: "file", Path: uriPath}).String()
}

func discardAndReopenIndex(database *sql.DB, path string) (*sql.DB, error) {
	if err := database.Close(); err != nil {
		return nil, fmt.Errorf("close invalid SQLite page index: %w", err)
	}
	if err := removeIndexFiles(path); err != nil {
		return nil, err
	}
	database, err := openIndexDatabase(path)
	if err != nil {
		return nil, err
	}
	if err := database.Ping(); err != nil {
		_ = database.Close()
		return nil, fmt.Errorf("create replacement SQLite page index: %w", err)
	}
	return database, nil
}

func removeIndexSidecars(path string) error {
	for _, suffix := range []string{"-wal", "-shm", "-journal"} {
		if err := os.Remove(path + suffix); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("remove stale SQLite index file %q: %w", path+suffix, err)
		}
	}
	return nil
}

func removeIndexFiles(path string) error {
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("remove invalid SQLite index file %q: %w", path, err)
	}
	return removeIndexSidecars(path)
}

func checkIndexIntegrity(database *sql.DB) (result error) {
	rows, err := database.Query(`PRAGMA quick_check`)
	if err != nil {
		return err
	}
	defer func() {
		if err := rows.Close(); err != nil {
			result = errors.Join(result, fmt.Errorf("close SQLite integrity check rows: %w", err))
		}
	}()

	checked := false
	for rows.Next() {
		var result string
		if err := rows.Scan(&result); err != nil {
			return err
		}
		checked = true
		if result != "ok" {
			return fmt.Errorf("%w: %s", ErrIndexCorrupt, result)
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if !checked {
		return fmt.Errorf("%w: quick_check returned no rows", ErrIndexCorrupt)
	}
	return nil
}

func isIndexCorruption(err error) bool {
	if errors.Is(err, ErrIndexCorrupt) {
		return true
	}
	var sqliteError sqlite3.Error
	if errors.As(err, &sqliteError) {
		return sqliteError.Code == sqlite3.ErrCorrupt || sqliteError.Code == sqlite3.ErrNotADB
	}
	return false
}

func readIndexSchemaVersion(database *sql.DB) (int, error) {
	var version int
	if err := database.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil {
		return 0, err
	}
	return version, nil
}

func hasExpectedIndexSchema(database *sql.DB) (bool, error) {
	columns, err := readIndexTableColumns(database, `PRAGMA table_info(pages)`)
	if err != nil {
		return false, err
	}
	if !hasIndexColumns(columns, "id", "project_id", "name", "name_key", "updated_at") {
		return false, nil
	}
	projectColumns, err := readIndexTableColumns(database, `PRAGMA table_info(projects)`)
	if err != nil {
		return false, err
	}
	return hasIndexColumns(projectColumns, "id", "name", "name_key"), nil
}

func readIndexTableColumns(database *sql.DB, query string) (columns map[string]bool, result error) {
	rows, err := database.Query(query)
	if err != nil {
		return nil, err
	}
	defer func() {
		if err := rows.Close(); err != nil {
			result = errors.Join(result, fmt.Errorf("close SQLite schema rows: %w", err))
		}
	}()
	columns = make(map[string]bool, 5)
	for rows.Next() {
		var cid, notNull, primaryKey int
		var name, dataType string
		var defaultValue sql.NullString
		if err := rows.Scan(&cid, &name, &dataType, &notNull, &defaultValue, &primaryKey); err != nil {
			return nil, err
		}
		columns[name] = strings.EqualFold(dataType, "TEXT")
		if name == "id" {
			columns[name] = columns[name] && primaryKey == 1
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return columns, nil
}

func hasIndexColumns(columns map[string]bool, names ...string) bool {
	for _, name := range names {
		if !columns[name] {
			return false
		}
	}
	return true
}

func initializeIndexSchema(database *sql.DB) error {
	currentVersion, err := readIndexSchemaVersion(database)
	if err != nil {
		return err
	}
	entries, err := indexMigrations.ReadDir("migrations")
	if err != nil {
		return err
	}
	type migration struct {
		version int
		name    string
	}
	migrations := make([]migration, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".sql" {
			continue
		}
		versionText, _, ok := strings.Cut(entry.Name(), "_")
		if !ok {
			return fmt.Errorf("invalid SQLite migration filename %q", entry.Name())
		}
		version, err := strconv.Atoi(versionText)
		if err != nil || version < 1 {
			return fmt.Errorf("invalid SQLite migration version in %q", entry.Name())
		}
		migrations = append(migrations, migration{version: version, name: entry.Name()})
	}
	sort.Slice(migrations, func(i, j int) bool { return migrations[i].version < migrations[j].version })
	for position, migration := range migrations {
		if position > 0 && migrations[position-1].version == migration.version {
			return fmt.Errorf("duplicate SQLite migration version %d", migration.version)
		}
		if migration.version <= currentVersion {
			continue
		}
		if migration.version != currentVersion+1 {
			return fmt.Errorf("SQLite migration sequence is missing version %d", currentVersion+1)
		}
		contents, err := indexMigrations.ReadFile(filepath.ToSlash(filepath.Join("migrations", migration.name)))
		if err != nil {
			return fmt.Errorf("read SQLite migration %q: %w", migration.name, err)
		}
		transaction, err := database.Begin()
		if err != nil {
			return fmt.Errorf("begin SQLite migration %d: %w", migration.version, err)
		}
		if _, err := transaction.Exec(string(contents)); err != nil {
			_ = transaction.Rollback()
			return fmt.Errorf("apply SQLite migration %d: %w", migration.version, err)
		}
		if err := transaction.Commit(); err != nil {
			return fmt.Errorf("commit SQLite migration %d: %w", migration.version, err)
		}
		currentVersion = migration.version
	}
	if currentVersion != indexSchemaVersion {
		return fmt.Errorf("SQLite migrations ended at schema version %d; expected %d", currentVersion, indexSchemaVersion)
	}
	return nil
}

func rebuildPageIndex(database *sql.DB, pages []Page) (result error) {
	transaction, err := database.Begin()
	if err != nil {
		return err
	}
	defer func() {
		if err := transaction.Rollback(); err != nil && !errors.Is(err, sql.ErrTxDone) {
			result = errors.Join(result, fmt.Errorf("rollback SQLite page index rebuild: %w", err))
		}
	}()
	if _, err := transaction.Exec(`DELETE FROM pages`); err != nil {
		return err
	}
	statement, err := transaction.Prepare(`
		INSERT INTO pages (id, project_id, name, name_key, updated_at)
		VALUES (?, ?, ?, ?, ?)`)
	if err != nil {
		return err
	}
	for _, page := range pages {
		if _, err := statement.Exec(page.ID, page.ProjectID, page.Name, strings.ToLower(page.Name), page.UpdatedAt.UTC().Format(time.RFC3339Nano)); err != nil {
			_ = statement.Close()
			return err
		}
	}
	if err := statement.Close(); err != nil {
		return err
	}
	return transaction.Commit()
}

func indexMatchesPages(database *sql.DB, pages []Page) (matches bool, result error) {
	rows, err := database.Query(`SELECT id, project_id, name, name_key, updated_at FROM pages ORDER BY id`)
	if err != nil {
		return false, err
	}
	defer func() {
		if err := rows.Close(); err != nil {
			result = errors.Join(result, fmt.Errorf("close SQLite page index rows: %w", err))
		}
	}()
	index := 0
	for rows.Next() {
		if index >= len(pages) {
			return false, nil
		}
		var id, projectID, name, nameKey, updatedAt string
		if err := rows.Scan(&id, &projectID, &name, &nameKey, &updatedAt); err != nil {
			return false, err
		}
		page := pages[index]
		if id != page.ID || projectID != page.ProjectID || name != page.Name || nameKey != strings.ToLower(page.Name) || updatedAt != page.UpdatedAt.UTC().Format(time.RFC3339Nano) {
			return false, nil
		}
		index++
	}
	if err := rows.Err(); err != nil {
		return false, err
	}
	return index == len(pages), nil
}

func queryPageSummaries(ctx context.Context, database *sql.DB, query string, args ...any) (pages []PageSummary, result error) {
	rows, err := database.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("query SQLite page index: %w", err)
	}
	defer func() {
		if err := rows.Close(); err != nil {
			result = errors.Join(result, fmt.Errorf("close SQLite page index rows: %w", err))
		}
	}()
	pages = make([]PageSummary, 0)
	for rows.Next() {
		var page PageSummary
		var updatedAt string
		if err := rows.Scan(&page.ID, &page.ProjectID, &page.Name, &updatedAt); err != nil {
			return nil, fmt.Errorf("read SQLite page index row: %w", err)
		}
		page.UpdatedAt, err = time.Parse(time.RFC3339Nano, updatedAt)
		if err != nil {
			return nil, fmt.Errorf("parse indexed page updatedAt: %w", err)
		}
		pages = append(pages, page)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate SQLite page index rows: %w", err)
	}
	return pages, nil
}

func validateSearchQuerySize(_ context.Context, value any, _ ...any) error {
	size, ok := value.(int)
	if !ok {
		return fmt.Errorf("expected search query byte size, got %T", value)
	}
	if size < 0 || size > indexQueryByteLimit {
		return fmt.Errorf("search query must not exceed %d bytes", indexQueryByteLimit)
	}
	return nil
}
