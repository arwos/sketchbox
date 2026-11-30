/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package documents

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strings"
)

var (
	ErrProjectNotFound     = errors.New("project not found")
	ErrInvalidProject      = errors.New("invalid project")
	ErrPageProjectMismatch = errors.New("a page cannot be moved to another project through a page update")
)

func (s *Store) ListProjects(ctx context.Context) (projects []Project, result error) {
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
	rows, err := s.database.QueryContext(ctx, `SELECT id, name FROM projects ORDER BY name_key, id`)
	if err != nil {
		return nil, fmt.Errorf("query SQLite projects: %w", err)
	}
	defer func() {
		if err := rows.Close(); err != nil {
			result = errors.Join(result, fmt.Errorf("close SQLite project rows: %w", err))
		}
	}()
	projects = make([]Project, 0)
	for rows.Next() {
		var project Project
		if err := rows.Scan(&project.ID, &project.Name); err != nil {
			return nil, fmt.Errorf("read SQLite project row: %w", err)
		}
		projects = append(projects, project)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate SQLite projects: %w", err)
	}
	return projects, nil
}

func (s *Store) DefaultProject() (Project, error) {
	if s == nil {
		return Project{}, errors.New("page store is nil")
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.closed || s.database == nil {
		return Project{}, errors.New("page store is closed")
	}
	var project Project
	if err := s.database.QueryRow(`SELECT id, name FROM projects ORDER BY rowid LIMIT 1`).Scan(&project.ID, &project.Name); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Project{}, ErrProjectNotFound
		}
		return Project{}, fmt.Errorf("read default project: %w", err)
	}
	return project, nil
}

func (s *Store) CreateProject(name string) (Project, error) {
	name = strings.TrimSpace(name)
	id, err := newProjectID()
	if err != nil {
		return Project{}, err
	}
	project := Project{ID: id, Name: name}
	if err := project.Validate(); err != nil {
		return Project{}, fmt.Errorf("%w: %w", ErrInvalidProject, err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.database == nil {
		return Project{}, errors.New("page store is closed")
	}
	if _, err := s.database.Exec(`INSERT INTO projects (id, name, name_key) VALUES (?, ?, ?)`, project.ID, project.Name, strings.ToLower(project.Name)); err != nil {
		return Project{}, fmt.Errorf("insert SQLite project: %w", err)
	}
	return project, nil
}

func (s *Store) RenameProject(id, name string) (Project, error) {
	id = strings.TrimSpace(id)
	name = strings.TrimSpace(name)
	project := Project{ID: id, Name: name}
	if err := project.Validate(); err != nil {
		return Project{}, fmt.Errorf("%w: %w", ErrInvalidProject, err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.database == nil {
		return Project{}, errors.New("page store is closed")
	}
	result, err := s.database.Exec(`UPDATE projects SET name = ?, name_key = ? WHERE id = ?`, name, strings.ToLower(name), id)
	if err != nil {
		return Project{}, fmt.Errorf("rename SQLite project: %w", err)
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return Project{}, err
	}
	if changed == 0 {
		return Project{}, ErrProjectNotFound
	}
	return project, nil
}

// DeleteProject removes the project and all its page documents and index rows.
func (s *Store) DeleteProject(id string) ([]string, error) {
	id = strings.TrimSpace(id)
	v, err := getValidator()
	if err != nil {
		return nil, fmt.Errorf("initialize project validator: %w", err)
	}
	if err := require(context.Background(), v, "nonblank-string", id, "id"); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidProject, err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.database == nil {
		return nil, errors.New("page store is closed")
	}
	if !s.projectExistsLocked(id) {
		return nil, ErrProjectNotFound
	}
	rows, err := s.database.Query(`SELECT id FROM pages WHERE project_id = ?`, id)
	if err != nil {
		return nil, fmt.Errorf("list pages for project deletion: %w", err)
	}
	var pageIDs []string
	for rows.Next() {
		var pageID string
		if err := rows.Scan(&pageID); err != nil {
			_ = rows.Close()
			return nil, err
		}
		pageIDs = append(pageIDs, pageID)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, err
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	staged := make([]struct{ original, temporary string }, 0, len(pageIDs))
	restore := func() {
		for index := len(staged) - 1; index >= 0; index-- {
			_ = os.Rename(staged[index].temporary, staged[index].original)
		}
	}
	for _, pageID := range pageIDs {
		path := s.pagePath(pageID)
		temporary := path + ".deleting"
		if err := os.Rename(path, temporary); err != nil {
			restore()
			return nil, fmt.Errorf("stage page %q for project deletion: %w", pageID, err)
		}
		staged = append(staged, struct{ original, temporary string }{path, temporary})
	}
	tx, err := s.database.Begin()
	if err != nil {
		restore()
		return nil, fmt.Errorf("begin project deletion: %w", err)
	}
	if _, err := tx.Exec(`DELETE FROM pages WHERE project_id = ?`, id); err != nil {
		_ = tx.Rollback()
		restore()
		return nil, fmt.Errorf("delete project pages from index: %w", err)
	}
	if _, err := tx.Exec(`DELETE FROM projects WHERE id = ?`, id); err != nil {
		_ = tx.Rollback()
		restore()
		return nil, fmt.Errorf("delete project from index: %w", err)
	}
	if err := tx.Commit(); err != nil {
		restore()
		return nil, fmt.Errorf("commit project deletion: %w", err)
	}
	for _, item := range staged {
		_ = os.Remove(item.temporary)
	}
	return pageIDs, nil
}

func (s *Store) ensureDefaultProject() error {
	var count int
	if err := s.database.QueryRow(`SELECT COUNT(*) FROM projects`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	id, err := newProjectID()
	if err != nil {
		return err
	}
	project := Project{ID: id, Name: "Мой проект"}
	if _, err := s.database.Exec(`INSERT INTO projects (id, name, name_key) VALUES (?, ?, ?)`, project.ID, project.Name, strings.ToLower(project.Name)); err != nil {
		return fmt.Errorf("create default project: %w", err)
	}
	return nil
}

func (s *Store) restoreMissingProject(id string) error {
	project := Project{ID: id, Name: "Восстановленный проект"}
	if err := project.Validate(); err != nil {
		return fmt.Errorf("validate restored project: %w", err)
	}
	if _, err := s.database.Exec(`INSERT OR IGNORE INTO projects (id, name, name_key) VALUES (?, ?, ?)`, project.ID, project.Name, strings.ToLower(project.Name)); err != nil {
		return fmt.Errorf("insert restored project: %w", err)
	}
	return nil
}

func (s *Store) defaultProjectID() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.defaultProjectIDLocked()
}

func (s *Store) defaultProjectIDLocked() string {
	var id string
	_ = s.database.QueryRow(`SELECT id FROM projects ORDER BY rowid LIMIT 1`).Scan(&id)
	return id
}

func (s *Store) projectExists(id string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.projectExistsLocked(id)
}

func (s *Store) projectExistsLocked(id string) bool {
	var exists int
	return s.database.QueryRow(`SELECT 1 FROM projects WHERE id = ?`, id).Scan(&exists) == nil
}

func newProjectID() (string, error) {
	var random [16]byte
	if _, err := rand.Read(random[:]); err != nil {
		return "", fmt.Errorf("generate project ID: %w", err)
	}
	random[6] = random[6]&0x0f | 0x40
	random[8] = random[8]&0x3f | 0x80
	encoded := hex.EncodeToString(random[:])
	return encoded[:8] + "-" + encoded[8:12] + "-" + encoded[12:16] + "-" + encoded[16:20] + "-" + encoded[20:], nil
}
