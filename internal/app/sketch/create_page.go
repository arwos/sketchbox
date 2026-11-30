/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package sketch

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"
	"time"

	"github.com/arwos/sketchbox/internal/services/documents"
)

func (c *Controller) CreatePage(name string) (documents.Page, error) {
	return c.CreatePageFrom(name, "ui")
}

// CreatePageFrom creates and persists a page, then publishes it to subscribers.
func (c *Controller) CreatePageFrom(name string, source string) (documents.Page, error) {
	project, err := c.store.DefaultProject()
	if err != nil {
		return documents.Page{}, err
	}
	return c.CreatePageFromProject(name, project.ID, source)
}

func (c *Controller) CreatePageInProject(name, projectID string) (documents.Page, error) {
	return c.CreatePageFromProject(name, projectID, "ui")
}

func (c *Controller) CreatePageFromProject(name, projectID, source string) (documents.Page, error) {
	name = strings.TrimSpace(name)
	id, err := newPageID()
	if err != nil {
		return documents.Page{}, fmt.Errorf("generate page ID: %w", err)
	}
	now := time.Now().UTC()
	page := documents.Page{
		SchemaVersion: documents.CurrentSchemaVersion,
		ID:            id,
		ProjectID:     strings.TrimSpace(projectID),
		Name:          name,
		CreatedAt:     now,
		UpdatedAt:     now,
		Revision:      1,
		Nodes:         []documents.Node{},
	}
	if err := page.Validate(); err != nil {
		return documents.Page{}, fmt.Errorf("%w: %w", ErrInvalidPage, err)
	}
	c.historyMu.Lock()
	defer c.historyMu.Unlock()
	saved, err := c.store.Save(page)
	if persisted(err) {
		activity := PageActivity{
			Type:       "page.created",
			Source:     source,
			Action:     "create",
			Revision:   saved.Revision,
			OccurredAt: saved.UpdatedAt.UTC().Format(time.RFC3339Nano),
			Changes:    []NodeChange{},
		}
		c.appendActivityLocked(saved.ID, activity)
		c.publish(PageEvent{
			Type:          "page.created",
			Source:        source,
			Action:        "create",
			Page:          saved,
			Activity:      activity,
			UndoAvailable: false,
		})
	}
	return saved, err
}

func newPageID() (string, error) {
	var random [16]byte
	if _, err := rand.Read(random[:]); err != nil {
		return "", err
	}
	random[6] = random[6]&0x0f | 0x40
	random[8] = random[8]&0x3f | 0x80
	encoded := hex.EncodeToString(random[:])
	return encoded[:8] + "-" + encoded[8:12] + "-" + encoded[12:16] + "-" + encoded[16:20] + "-" + encoded[20:], nil
}
