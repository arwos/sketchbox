package sketch

import (
	"fmt"
	"strings"

	"github.com/arwos/sketchbox/internal/services/componentcatalog"
	"github.com/arwos/sketchbox/internal/services/documents"
)

func (c *Controller) SavePage(routeID string, page documents.Page) (documents.Page, error) {
	return c.SavePageFrom(routeID, page, "ui")
}

// SavePageFrom validates and persists a page, then publishes successful writes.
func (c *Controller) SavePageFrom(routeID string, page documents.Page, source string) (documents.Page, error) {
	c.historyMu.Lock()
	defer c.historyMu.Unlock()
	return c.savePageLocked(routeID, page, source, "update", true)
}

func (c *Controller) savePageLocked(routeID string, page documents.Page, source, action string, recordUndo bool) (documents.Page, error) {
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
	if err := validateComponentNodes(page.Nodes, "nodes"); err != nil {
		return documents.Page{}, fmt.Errorf("%w: %w", ErrInvalidPage, err)
	}
	return c.persistPageLocked(routeID, page, source, action, recordUndo)
}

func validateComponentNodes(nodes []documents.Node, path string) error {
	for index, node := range nodes {
		nodePath := fmt.Sprintf("%s[%d]", path, index)
		definition, ok, err := componentcatalog.Find(node.Type)
		if err != nil {
			return fmt.Errorf("%s.type: %w", nodePath, err)
		}
		if !ok {
			return fmt.Errorf("%s.type: %w %q", nodePath, componentcatalog.ErrUnknownComponent, node.Type)
		}
		if err := componentcatalog.ValidateProps(node.Type, node.Props); err != nil {
			return fmt.Errorf("%s.props: %w", nodePath, err)
		}
		if len(node.Children) > 0 && !definition.AcceptsChildren {
			return fmt.Errorf("%s.children: component %q does not accept children", nodePath, node.Type)
		}
		if err := validateComponentNodes(node.Children, nodePath+".children"); err != nil {
			return err
		}
	}
	return nil
}

func normalizeNodes(nodes []documents.Node) {
	for i := range nodes {
		nodes[i].ID = strings.TrimSpace(nodes[i].ID)
		nodes[i].Type = strings.TrimSpace(nodes[i].Type)
		normalizeNodes(nodes[i].Children)
	}
}
