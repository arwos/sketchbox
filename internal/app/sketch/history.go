/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package sketch

import (
	"encoding/json"
	"errors"
	"reflect"
	"sort"
	"strings"
	"time"

	"github.com/arwos/sketchbox/internal/services/documents"
)

const (
	maximumUndoEntriesPerPage = 30
	maximumUndoBytesPerPage   = 8 << 20
	maximumUndoBytesTotal     = 64 << 20
	maximumActivityEntries    = 50
	maximumActivityChanges    = 100
)

var ErrUndoUnavailable = errors.New("no page changes are available to undo")

type undoEntry struct {
	page     documents.Page
	bytes    int64
	sequence uint64
}

// NodeChange records one component-level change for the activity journal.
type NodeChange struct {
	Kind          string `json:"kind"`
	NodeID        string `json:"nodeId"`
	ComponentType string `json:"componentType"`
}

// PageActivity is one persisted operation in the in-memory page journal.
type PageActivity struct {
	Type             string       `json:"type"`
	Source           string       `json:"source"`
	Action           string       `json:"action"`
	Revision         uint64       `json:"revision"`
	OccurredAt       string       `json:"occurredAt"`
	Changes          []NodeChange `json:"changes"`
	ChangesTruncated bool         `json:"changesTruncated,omitempty"`
}

// PageHistory describes the available activity and whether the latest change can be undone.
type PageHistory struct {
	Activity      []PageActivity `json:"activity"`
	UndoAvailable bool           `json:"undoAvailable"`
}

// History returns the recent in-memory activity for a page and its undo state.
func (c *Controller) History(pageID string) PageHistory {
	c.historyMu.Lock()
	defer c.historyMu.Unlock()
	activity := c.activities[pageID]
	copyActivity := make([]PageActivity, len(activity))
	for index, item := range activity {
		copyActivity[index] = item
		copyActivity[index].Changes = cloneNodeChanges(item.Changes)
	}
	return PageHistory{
		Activity:      copyActivity,
		UndoAvailable: len(c.undoStacks[pageID]) > 0,
	}
}

// UndoPage restores the previous persisted page document if expectedRevision is current.
func (c *Controller) UndoPage(pageID string, expectedRevision uint64) (documents.Page, PageHistory, error) {
	pageID = strings.TrimSpace(pageID)
	if pageID == "" || expectedRevision == 0 {
		return documents.Page{}, PageHistory{}, ErrInvalidMutation
	}
	c.historyMu.Lock()
	defer c.historyMu.Unlock()
	current, err := c.store.Load(pageID)
	if err != nil {
		return documents.Page{}, PageHistory{}, err
	}
	if current.Revision != expectedRevision {
		return documents.Page{}, PageHistory{}, documents.ErrRevisionConflict
	}
	stack := c.undoStacks[pageID]
	if len(stack) == 0 {
		return documents.Page{}, PageHistory{}, ErrUndoUnavailable
	}
	entry := stack[len(stack)-1]
	c.undoStacks[pageID] = stack[:len(stack)-1]
	c.undoBytes[pageID] -= entry.bytes
	c.totalUndoBytes -= entry.bytes
	if len(c.undoStacks[pageID]) == 0 {
		delete(c.undoStacks, pageID)
		delete(c.undoBytes, pageID)
	}

	previous := entry.page
	previous.Revision = expectedRevision
	saved, saveErr := c.savePageLocked(pageID, previous, "ui", "undo", false)
	if !persisted(saveErr) {
		c.undoStacks[pageID] = append(c.undoStacks[pageID], entry)
		c.undoBytes[pageID] += entry.bytes
		c.totalUndoBytes += entry.bytes
		return documents.Page{}, PageHistory{}, saveErr
	}
	return saved, c.historyLocked(pageID), saveErr
}

func (c *Controller) historyLocked(pageID string) PageHistory {
	activity := c.activities[pageID]
	copyActivity := make([]PageActivity, len(activity))
	for index, item := range activity {
		copyActivity[index] = item
		copyActivity[index].Changes = cloneNodeChanges(item.Changes)
	}
	return PageHistory{Activity: copyActivity, UndoAvailable: len(c.undoStacks[pageID]) > 0}
}

func (c *Controller) persistPageLocked(routeID string, page documents.Page, source, action string, recordUndo bool) (documents.Page, error) {
	previous, err := c.store.Load(routeID)
	if err != nil {
		return documents.Page{}, err
	}
	saved, err := c.store.Save(page)
	if !persisted(err) {
		return documents.Page{}, err
	}
	changes, truncated := compareNodes(previous.Nodes, saved.Nodes)
	if recordUndo {
		c.pushUndoLocked(routeID, previous)
	}
	activity := PageActivity{
		Type:             "page.updated",
		Source:           source,
		Action:           action,
		Revision:         saved.Revision,
		OccurredAt:       saved.UpdatedAt.UTC().Format(time.RFC3339Nano),
		Changes:          changes,
		ChangesTruncated: truncated,
	}
	c.appendActivityLocked(routeID, activity)
	c.publish(PageEvent{
		Type:          "page.updated",
		Source:        source,
		Action:        action,
		Page:          saved,
		Activity:      activity,
		UndoAvailable: len(c.undoStacks[routeID]) > 0,
	})
	return saved, err
}

func (c *Controller) appendActivityLocked(pageID string, activity PageActivity) {
	activity.Changes = cloneNodeChanges(activity.Changes)
	entries := c.activities[pageID]
	entries = append([]PageActivity{activity}, entries...)
	if len(entries) > maximumActivityEntries {
		entries = entries[:maximumActivityEntries]
	}
	c.activities[pageID] = entries
}

func cloneNodeChanges(changes []NodeChange) []NodeChange {
	cloned := make([]NodeChange, len(changes))
	copy(cloned, changes)
	return cloned
}

func (c *Controller) pushUndoLocked(pageID string, page documents.Page) {
	encoded, err := json.Marshal(page)
	if err != nil || len(encoded) > maximumUndoBytesPerPage {
		c.totalUndoBytes -= c.undoBytes[pageID]
		delete(c.undoStacks, pageID)
		delete(c.undoBytes, pageID)
		return
	}
	c.undoSequence++
	entry := undoEntry{page: page, bytes: int64(len(encoded)), sequence: c.undoSequence}
	stack := c.undoStacks[pageID]
	bytes := c.undoBytes[pageID]
	for len(stack) >= maximumUndoEntriesPerPage || bytes+entry.bytes > maximumUndoBytesPerPage {
		if len(stack) == 0 {
			break
		}
		stack, bytes = c.removeOldestUndoLocked(pageID, stack, bytes)
	}
	for c.totalUndoBytes+entry.bytes > maximumUndoBytesTotal {
		oldestPageID, oldestStack, oldestBytes := c.oldestUndoStackLocked()
		if len(oldestStack) == 0 {
			break
		}
		_, _ = c.removeOldestUndoLocked(oldestPageID, oldestStack, oldestBytes)
		if oldestPageID == pageID {
			stack = c.undoStacks[pageID]
			bytes = c.undoBytes[pageID]
		}
	}
	c.undoStacks[pageID] = append(stack, entry)
	c.undoBytes[pageID] = bytes + entry.bytes
	c.totalUndoBytes += entry.bytes
}

func (c *Controller) removeOldestUndoLocked(pageID string, stack []undoEntry, pageBytes int64) ([]undoEntry, int64) {
	if len(stack) == 0 {
		return stack, pageBytes
	}
	removed := stack[0]
	stack = stack[1:]
	pageBytes -= removed.bytes
	c.totalUndoBytes -= removed.bytes
	if len(stack) == 0 {
		delete(c.undoStacks, pageID)
		delete(c.undoBytes, pageID)
		return stack, 0
	}
	c.undoStacks[pageID] = stack
	c.undoBytes[pageID] = pageBytes
	return stack, pageBytes
}

func (c *Controller) oldestUndoStackLocked() (string, []undoEntry, int64) {
	var oldestPageID string
	var oldest undoEntry
	var oldestStack []undoEntry
	var oldestBytes int64
	for pageID, stack := range c.undoStacks {
		if len(stack) == 0 {
			continue
		}
		if oldestStack == nil || stack[0].sequence < oldest.sequence {
			oldestPageID = pageID
			oldest = stack[0]
			oldestStack = stack
			oldestBytes = c.undoBytes[pageID]
		}
	}
	return oldestPageID, oldestStack, oldestBytes
}

func persisted(err error) bool {
	return err == nil || errors.Is(err, documents.ErrIndexSyncAfterSave)
}

type nodePosition struct {
	node     documents.Node
	parentID string
	index    int
}

func compareNodes(previous, current []documents.Node) ([]NodeChange, bool) {
	previousPositions := make(map[string]nodePosition)
	currentPositions := make(map[string]nodePosition)
	indexPageNodes(previous, "", previousPositions)
	indexPageNodes(current, "", currentPositions)
	changes := make([]NodeChange, 0)
	for id, old := range previousPositions {
		newNode, exists := currentPositions[id]
		if !exists {
			changes = append(changes, NodeChange{Kind: "delete", NodeID: id, ComponentType: old.node.Type})
			continue
		}
		if old.parentID != newNode.parentID || old.index != newNode.index || old.node.Slot != newNode.node.Slot || old.node.GroupType != newNode.node.GroupType || old.node.GroupID != newNode.node.GroupID {
			changes = append(changes, NodeChange{Kind: "move", NodeID: id, ComponentType: newNode.node.Type})
		}
		if old.node.Type != newNode.node.Type || !reflect.DeepEqual(old.node.Props, newNode.node.Props) || !reflect.DeepEqual(old.node.LegacyProps, newNode.node.LegacyProps) || !reflect.DeepEqual(old.node.Layout, newNode.node.Layout) || !reflect.DeepEqual(old.node.Groups, newNode.node.Groups) {
			changes = append(changes, NodeChange{Kind: "update", NodeID: id, ComponentType: newNode.node.Type})
		}
	}
	for id, currentNode := range currentPositions {
		if _, exists := previousPositions[id]; !exists {
			changes = append(changes, NodeChange{Kind: "add", NodeID: id, ComponentType: currentNode.node.Type})
		}
	}
	sort.Slice(changes, func(i, j int) bool {
		if changes[i].NodeID == changes[j].NodeID {
			return changes[i].Kind < changes[j].Kind
		}
		return changes[i].NodeID < changes[j].NodeID
	})
	truncated := len(changes) > maximumActivityChanges
	if truncated {
		changes = changes[:maximumActivityChanges]
	}
	return changes, truncated
}

func indexPageNodes(nodes []documents.Node, parentID string, positions map[string]nodePosition) {
	for index, node := range nodes {
		positions[node.ID] = nodePosition{node: node, parentID: parentID, index: index}
		indexPageNodes(node.Children, node.ID, positions)
	}
}
