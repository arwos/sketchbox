/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package documents

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// ExportJSON writes a saved page to destination without changing the stored
// page or its revision. Destinations inside the page directory and the SQLite
// index files are rejected to protect Sketchbox's source data.
func (s *Store) ExportJSON(id, destination string) error {
	if s == nil {
		return errors.New("page store is nil")
	}
	validator, err := getValidator()
	if err != nil {
		return fmt.Errorf("initialize document validator: %w", err)
	}
	id = strings.TrimSpace(id)
	if err := require(context.Background(), validator, "nonblank-string", id, "id"); err != nil {
		return err
	}
	destination = strings.TrimSpace(destination)
	if err := require(context.Background(), validator, "nonblank-string", destination, "destination"); err != nil {
		return err
	}

	page, err := s.Load(id)
	if err != nil {
		return err
	}
	path, err := resolveExportDestination(s.directory, destination)
	if err != nil {
		return err
	}
	data, err := json.MarshalIndent(page, "", "  ")
	if err != nil {
		return fmt.Errorf("encode page %q for export: %w", id, err)
	}
	data = append(data, '\n')
	if err := writeAtomic(path, data); err != nil {
		return fmt.Errorf("export page %q to %q: %w", id, path, err)
	}
	return nil
}

func resolveExportDestination(pagesDirectory, destination string) (string, error) {
	absPath, err := filepath.Abs(destination)
	if err != nil {
		return "", fmt.Errorf("resolve export destination %q: %w", destination, err)
	}
	destinationDirectory, err := filepath.EvalSymlinks(filepath.Dir(absPath))
	if err != nil {
		return "", fmt.Errorf("resolve export directory %q: %w", filepath.Dir(absPath), err)
	}
	resolvedDestination := filepath.Join(destinationDirectory, filepath.Base(absPath))

	resolvedPagesDirectory, err := filepath.EvalSymlinks(pagesDirectory)
	if err != nil {
		return "", fmt.Errorf("resolve Sketchbox pages directory: %w", err)
	}
	relative, err := filepath.Rel(resolvedPagesDirectory, resolvedDestination)
	if err == nil && isWithinDirectory(relative) {
		return "", errors.New("export destination cannot be inside the Sketchbox pages directory")
	}

	dataDirectory, err := filepath.EvalSymlinks(filepath.Dir(pagesDirectory))
	if err != nil {
		return "", fmt.Errorf("resolve Sketchbox data directory: %w", err)
	}
	for _, name := range []string{indexDatabaseName, indexDatabaseName + "-wal", indexDatabaseName + "-shm", indexDatabaseName + "-journal"} {
		protectedPath := filepath.Join(dataDirectory, name)
		if sameExportPath(resolvedDestination, protectedPath) {
			return "", fmt.Errorf("export destination cannot replace Sketchbox index file %q", name)
		}
	}
	if info, err := os.Stat(resolvedDestination); err == nil && info.IsDir() {
		return "", errors.New("export destination must be a file, not a directory")
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", fmt.Errorf("inspect export destination %q: %w", resolvedDestination, err)
	}
	return resolvedDestination, nil
}

func isWithinDirectory(relative string) bool {
	return relative == "." || (relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator)))
}

func sameExportPath(left, right string) bool {
	left = filepath.Clean(left)
	right = filepath.Clean(right)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(left, right)
	}
	return left == right
}
