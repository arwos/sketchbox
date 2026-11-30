/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package sketch

import (
	"context"

	"github.com/arwos/sketchbox/internal/services/documents"
)

func (c *Controller) ListProjects(ctx context.Context) ([]documents.Project, error) {
	return c.store.ListProjects(ctx)
}

func (c *Controller) CreateProject(name string) (documents.Project, error) {
	return c.store.CreateProject(name)
}

func (c *Controller) RenameProject(id, name string) (documents.Project, error) {
	return c.store.RenameProject(id, name)
}

func (c *Controller) DeleteProject(id string) ([]string, error) {
	pageIDs, err := c.store.DeleteProject(id)
	if err != nil {
		return nil, err
	}
	c.historyMu.Lock()
	defer c.historyMu.Unlock()
	for _, pageID := range pageIDs {
		delete(c.undoStacks, pageID)
		delete(c.undoBytes, pageID)
		delete(c.activities, pageID)
	}
	return pageIDs, nil
}
