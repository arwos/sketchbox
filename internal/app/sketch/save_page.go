package sketch

import (
	"fmt"
	"strings"

	"github.com/arwos/sketchbox/internal/services/documents"
)

func (c *Controller) SavePage(routeID string, page documents.Page) (documents.Page, error) {
	routeID = strings.TrimSpace(routeID)
	page.ID = strings.TrimSpace(page.ID)
	page.Name = strings.TrimSpace(page.Name)
	if routeID == "" || page.ID != routeID {
		return documents.Page{}, ErrPageIDMismatch
	}
	normalizeNodes(page.Nodes)
	if err := page.Validate(); err != nil {
		return documents.Page{}, fmt.Errorf("%w: %w", ErrInvalidPage, err)
	}
	if _, err := c.store.Load(page.ID); err != nil {
		return documents.Page{}, err
	}
	return c.store.Save(page)
}

func normalizeNodes(nodes []documents.Node) {
	for i := range nodes {
		nodes[i].ID = strings.TrimSpace(nodes[i].ID)
		nodes[i].Type = strings.TrimSpace(nodes[i].Type)
		normalizeNodes(nodes[i].Children)
	}
}
