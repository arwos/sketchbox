/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package documents

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

const (
	pagesDirectoryName       = "pages"
	maximumPageDocumentBytes = 64 << 20
)

var ErrRevisionConflict = errors.New("page revision conflict")

// Store persists page documents as the source of truth. Each Save commits one
// complete document before returning; callers should use the returned revision
// for the next update.
type Store struct {
	directory string
	database  *sql.DB
	closed    bool
	mu        sync.RWMutex
}

// DefaultDataDir returns the Sketchbox data root under the current user's
// platform-specific configuration directory.
func DefaultDataDir() (string, error) {
	configDirectory, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("resolve Sketchbox data directory: %w", err)
	}
	return filepath.Join(configDirectory, "sketchbox"), nil
}

// OpenDefaultStore opens the page store under DefaultDataDir.
func OpenDefaultStore() (*Store, error) {
	directory, err := DefaultDataDir()
	if err != nil {
		return nil, err
	}
	return NewStore(directory)
}

// NewStore opens the pages directory inside dataDirectory, creating it if
// needed. Passing a directory is useful to callers that manage multiple
// isolated Sketchbox workspaces.
func NewStore(dataDirectory string) (*Store, error) {
	if dataDirectory == "" {
		return nil, errors.New("data directory for Sketchbox is required")
	}
	absoluteDirectory, err := filepath.Abs(dataDirectory)
	if err != nil {
		return nil, fmt.Errorf("resolve Sketchbox data directory %q: %w", dataDirectory, err)
	}
	pagesDirectory := filepath.Join(absoluteDirectory, pagesDirectoryName)
	if err := os.MkdirAll(pagesDirectory, 0o700); err != nil {
		return nil, fmt.Errorf("create Sketchbox pages directory %q: %w", pagesDirectory, err)
	}
	store := &Store{directory: pagesDirectory}
	pages, err := store.Recover()
	if err != nil {
		return nil, fmt.Errorf("recover Sketchbox pages: %w", err)
	}
	databasePath := filepath.Join(absoluteDirectory, indexDatabaseName)
	store.database, err = openPageIndex(databasePath, pages)
	if err != nil {
		return nil, fmt.Errorf("open Sketchbox page index: %w", err)
	}
	if err := store.ensureDefaultProject(); err != nil {
		_ = store.database.Close()
		return nil, fmt.Errorf("ensure Sketchbox default project: %w", err)
	}
	for _, page := range pages {
		if page.ProjectID != "" {
			if store.projectExists(page.ProjectID) {
				continue
			}
			if err := store.restoreMissingProject(page.ProjectID); err != nil {
				_ = store.database.Close()
				return nil, fmt.Errorf("restore project for page %q: %w", page.ID, err)
			}
			continue
		}
		page.ProjectID = store.defaultProjectID()
		if _, err := store.Save(page); err != nil {
			_ = store.database.Close()
			return nil, fmt.Errorf("assign legacy page %q to default project: %w", page.ID, err)
		}
	}
	return store, nil
}

// Directory returns the directory that contains page JSON documents.
func (s *Store) Directory() string {
	return s.directory
}

// Close releases the SQLite index connection. JSON page files remain intact.
func (s *Store) Close() error {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil
	}
	s.closed = true
	if s.database == nil {
		return nil
	}
	err := s.database.Close()
	s.database = nil
	return err
}

// Save creates or updates a page atomically. For a new page, the store assigns
// revision 1 and initial timestamps. For an existing page, page.Revision must
// match the stored revision; the store then increments it and updates UpdatedAt.
func (s *Store) Save(page Page) (Page, error) {
	if s == nil {
		return Page{}, errors.New("page store is nil")
	}
	v, err := getValidator()
	if err != nil {
		return Page{}, fmt.Errorf("initialize document validator: %w", err)
	}
	if err := require(context.Background(), v, "nonblank-string", page.ID, "id"); err != nil {
		return Page{}, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.database == nil {
		return Page{}, errors.New("page store is closed")
	}

	path := s.pagePath(page.ID)
	stored, err := readPage(path)
	if err == nil {
		if stored.ID != page.ID {
			return Page{}, fmt.Errorf("page ID hash collision for %q", page.ID)
		}
		if err := require(context.Background(), v, "revision-update", revisionUpdateValidation{expected: page.Revision, stored: stored.Revision}, "revision"); err != nil {
			return Page{}, err
		}
		if page.ProjectID == "" {
			page.ProjectID = stored.ProjectID
		}
		if stored.ProjectID != "" && page.ProjectID != stored.ProjectID {
			return Page{}, ErrPageProjectMismatch
		}
		page.Revision = stored.Revision + 1
		page.CreatedAt = stored.CreatedAt
		page.UpdatedAt = nextTimestamp(stored.UpdatedAt)
	} else if errors.Is(err, os.ErrNotExist) {
		if page.ProjectID == "" {
			page.ProjectID = s.defaultProjectIDLocked()
		}
		if page.ProjectID == "" || !s.projectExistsLocked(page.ProjectID) {
			return Page{}, ErrProjectNotFound
		}
		page.Revision = 1
		page.CreatedAt = time.Now().UTC()
		page.UpdatedAt = page.CreatedAt
	} else {
		return Page{}, fmt.Errorf("read existing page before save: %w", err)
	}

	encoded, err := json.MarshalIndent(page, "", "  ")
	if err != nil {
		return Page{}, fmt.Errorf("encode page %q: %w", page.ID, err)
	}
	encoded = append(encoded, '\n')
	if err := require(context.Background(), v, "document-size", len(encoded), "page JSON"); err != nil {
		return Page{}, err
	}
	if err := writeAtomic(path, encoded); err != nil {
		return Page{}, fmt.Errorf("save page %q: %w", page.ID, err)
	}
	if err := s.indexPage(context.Background(), page); err != nil {
		return page, fmt.Errorf("%w: %w", ErrIndexSyncAfterSave, err)
	}
	return page, nil
}

// Load reads a page by its stable ID.
func (s *Store) Load(id string) (Page, error) {
	if s == nil {
		return Page{}, errors.New("page store is nil")
	}
	v, err := getValidator()
	if err != nil {
		return Page{}, fmt.Errorf("initialize document validator: %w", err)
	}
	if err := require(context.Background(), v, "nonblank-string", id, "id"); err != nil {
		return Page{}, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return Page{}, errors.New("page store is closed")
	}
	path := s.pagePath(id)
	page, migrated, err := readPageWithMigration(path)
	if err != nil {
		return Page{}, fmt.Errorf("load page %q: %w", id, err)
	}
	if page.ID != id {
		return Page{}, fmt.Errorf("page ID hash collision for %q", id)
	}
	if migrated {
		page, err = persistMigratedPage(path, page)
		if err != nil {
			return Page{}, fmt.Errorf("migrate page %q: %w", id, err)
		}
		if err := s.indexPage(context.Background(), page); err != nil {
			return page, fmt.Errorf("%w: %w", ErrIndexSyncAfterSave, err)
		}
	}
	return page, nil
}

// DeletePage removes a saved page document and its SQLite index entry.
func (s *Store) DeletePage(id string) error {
	if s == nil {
		return errors.New("page store is nil")
	}
	v, err := getValidator()
	if err != nil {
		return fmt.Errorf("initialize document validator: %w", err)
	}
	if err := require(context.Background(), v, "nonblank-string", id, "id"); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.database == nil {
		return errors.New("page store is closed")
	}
	path := s.pagePath(id)
	page, err := readPage(path)
	if err != nil {
		return fmt.Errorf("load page before deletion: %w", err)
	}
	if page.ID != id {
		return fmt.Errorf("page ID hash collision for %q", id)
	}
	temporaryPath := path + ".deleting"
	if err := os.Rename(path, temporaryPath); err != nil {
		return fmt.Errorf("stage page document for deletion: %w", err)
	}
	tx, err := s.database.Begin()
	if err != nil {
		_ = os.Rename(temporaryPath, path)
		return fmt.Errorf("begin page index deletion: %w", err)
	}
	if _, err := tx.Exec(`DELETE FROM pages WHERE id = ?`, id); err != nil {
		_ = tx.Rollback()
		_ = os.Rename(temporaryPath, path)
		return fmt.Errorf("delete page index entry: %w", err)
	}
	if err := tx.Commit(); err != nil {
		_ = os.Rename(temporaryPath, path)
		return fmt.Errorf("commit page index deletion: %w", err)
	}
	_ = os.Remove(temporaryPath)
	return nil
}

// Recover loads every saved page so the application can rebuild its in-memory
// state or derived indexes after a restart. A malformed document is returned
// as an error with its path; it is never silently discarded.
func (s *Store) Recover() ([]Page, error) {
	if s == nil {
		return nil, errors.New("page store is nil")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil, errors.New("page store is closed")
	}

	entries, err := os.ReadDir(s.directory)
	if err != nil {
		return nil, fmt.Errorf("read Sketchbox pages directory %q: %w", s.directory, err)
	}
	pages := make([]Page, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".json" {
			continue
		}
		path := filepath.Join(s.directory, entry.Name())
		page, migrated, err := readPageWithMigration(path)
		if err != nil {
			return nil, fmt.Errorf("recover page from %q: %w", path, err)
		}
		if migrated {
			page, err = persistMigratedPage(path, page)
			if err != nil {
				return nil, fmt.Errorf("migrate page from %q: %w", path, err)
			}
		}
		if entry.Name() != pageFilename(page.ID) {
			return nil, fmt.Errorf("recover page from %q: filename does not match its page ID", path)
		}
		pages = append(pages, page)
	}
	sort.Slice(pages, func(i, j int) bool { return pages[i].ID < pages[j].ID })
	return pages, nil
}

func (s *Store) pagePath(id string) string {
	return filepath.Join(s.directory, pageFilename(id))
}

func pageFilename(id string) string {
	digest := sha256.Sum256([]byte(id))
	return hex.EncodeToString(digest[:]) + ".json"
}

func readPage(path string) (Page, error) {
	page, _, err := readPageWithMigration(path)
	return page, err
}

func readPageWithMigration(path string) (page Page, migrated bool, result error) {
	file, err := os.Open(path)
	if err != nil {
		return Page{}, false, err
	}
	defer func() {
		if err := file.Close(); err != nil {
			result = errors.Join(result, fmt.Errorf("close page JSON: %w", err))
		}
	}()

	data, err := io.ReadAll(io.LimitReader(file, maximumPageDocumentBytes+1))
	if err != nil {
		return Page{}, false, fmt.Errorf("read page JSON: %w", err)
	}
	v, err := getValidator()
	if err != nil {
		return Page{}, false, fmt.Errorf("initialize document validator: %w", err)
	}
	if err := require(context.Background(), v, "document-size", len(data), "page JSON"); err != nil {
		return Page{}, false, err
	}
	page, err = UnmarshalPage(data)
	if err != nil {
		return Page{}, false, fmt.Errorf("decode page JSON: %w", err)
	}
	return page, page.migrated, nil
}

func persistMigratedPage(path string, page Page) (Page, error) {
	page.migrated = false
	page.Revision++
	page.UpdatedAt = nextTimestamp(page.UpdatedAt)
	encoded, err := json.MarshalIndent(page, "", "  ")
	if err != nil {
		return Page{}, fmt.Errorf("encode migrated page: %w", err)
	}
	encoded = append(encoded, '\n')
	if err := writeAtomic(path, encoded); err != nil {
		return Page{}, fmt.Errorf("write migrated page: %w", err)
	}
	return page, nil
}

func nextTimestamp(previous time.Time) time.Time {
	now := time.Now().UTC()
	if !now.After(previous) {
		return previous.Add(time.Nanosecond)
	}
	return now
}

type revisionUpdateValidation struct {
	expected uint64
	stored   uint64
}

func validateRevisionUpdate(_ context.Context, value any, _ ...any) error {
	input, ok := value.(revisionUpdateValidation)
	if !ok {
		return fmt.Errorf("expected revision update input, got %T", value)
	}
	if input.expected != input.stored {
		return fmt.Errorf("%w: stored revision is %d, received %d", ErrRevisionConflict, input.stored, input.expected)
	}
	if input.stored == ^uint64(0) {
		return errors.New("page revision cannot be incremented")
	}
	return nil
}

func validateDocumentSize(_ context.Context, value any, _ ...any) error {
	size, ok := value.(int)
	if !ok {
		return fmt.Errorf("expected document byte size, got %T", value)
	}
	if size < 0 {
		return errors.New("page JSON byte size must not be negative")
	}
	if size > maximumPageDocumentBytes {
		return fmt.Errorf("page JSON exceeds %d bytes", maximumPageDocumentBytes)
	}
	return nil
}

func writeAtomic(path string, data []byte) (result error) {
	directory := filepath.Dir(path)
	temporary, err := os.CreateTemp(directory, ".page-*.tmp")
	if err != nil {
		return fmt.Errorf("create temporary page file: %w", err)
	}
	temporaryPath := temporary.Name()
	defer func() {
		if err := os.Remove(temporaryPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			result = errors.Join(result, fmt.Errorf("remove temporary page file: %w", err))
		}
	}()

	if _, err := temporary.Write(data); err != nil {
		_ = temporary.Close()
		return fmt.Errorf("write temporary page file: %w", err)
	}
	if err := temporary.Sync(); err != nil {
		_ = temporary.Close()
		return fmt.Errorf("sync temporary page file: %w", err)
	}
	if err := temporary.Close(); err != nil {
		return fmt.Errorf("close temporary page file: %w", err)
	}
	if err := replaceFile(temporaryPath, path); err != nil {
		return fmt.Errorf("replace page file: %w", err)
	}
	if err := syncDirectory(directory); err != nil {
		return fmt.Errorf("sync pages directory: %w", err)
	}
	return nil
}
