/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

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
	if _, err := c.store.Load(routeID); err != nil {
		return documents.Page{}, err
	}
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
		validGroups := make(map[string]componentcatalog.Group, len(definition.Groups))
		for _, group := range definition.Groups {
			validGroups[group.ID] = group
		}
		groupIDs := make(map[string]map[string]struct{}, len(node.Groups))
		for groupType, groups := range node.Groups {
			if _, ok := validGroups[groupType]; !ok {
				return fmt.Errorf("%s.groups: component %q has no group type %q", nodePath, node.Type, groupType)
			}
			groupIDs[groupType] = make(map[string]struct{}, len(groups))
			for _, group := range groups {
				if group.ID == "" {
					return fmt.Errorf("%s.groups.%s: group ID is required", nodePath, groupType)
				}
				groupIDs[groupType][group.ID] = struct{}{}
			}
		}
		if err := validateComponentNodes(node.Children, nodePath+".children"); err != nil {
			return err
		}
		for childIndex, child := range node.Children {
			childPath := fmt.Sprintf("%s.children[%d]", nodePath, childIndex)
			if child.GroupType == "" {
				if !componentcatalog.HasSlot(definition, child.Slot) {
					return fmt.Errorf("%s.slot: component %q has no slot %q", childPath, node.Type, child.Slot)
				}
				continue
			}
			group, ok := validGroups[child.GroupType]
			if !ok || !componentcatalog.HasSlot(componentcatalog.Definition{Slots: group.Slots}, child.Slot) {
				return fmt.Errorf("%s: component %q group %q has no slot %q", childPath, node.Type, child.GroupType, child.Slot)
			}
			if _, ok := groupIDs[child.GroupType][child.GroupID]; !ok {
				return fmt.Errorf("%s: group %q of type %q was not found", childPath, child.GroupID, child.GroupType)
			}
		}
	}
	return nil
}

func normalizeNodes(nodes []documents.Node) {
	for i := range nodes {
		nodes[i].ID = strings.TrimSpace(nodes[i].ID)
		nodes[i].Type = strings.TrimSpace(nodes[i].Type)
		nodes[i].Slot = strings.TrimSpace(nodes[i].Slot)
		nodes[i].GroupType = strings.TrimSpace(nodes[i].GroupType)
		nodes[i].GroupID = strings.TrimSpace(nodes[i].GroupID)
		normalizeNodes(nodes[i].Children)
	}
}
