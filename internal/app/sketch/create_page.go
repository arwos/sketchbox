package sketch

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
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
	name = strings.TrimSpace(name)
	id, err := newPageID()
	if err != nil {
		return documents.Page{}, fmt.Errorf("generate page ID: %w", err)
	}
	now := time.Now().UTC()
	page := documents.Page{
		SchemaVersion: documents.CurrentSchemaVersion,
		ID:            id,
		Name:          name,
		CreatedAt:     now,
		UpdatedAt:     now,
		Revision:      1,
		Nodes:         []documents.Node{},
	}
	if err := page.Validate(); err != nil {
		return documents.Page{}, fmt.Errorf("%w: %w", ErrInvalidPage, err)
	}
	saved, err := c.store.Save(page)
	if err == nil || errors.Is(err, documents.ErrIndexSyncAfterSave) {
		c.publish("page.created", source, saved)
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
