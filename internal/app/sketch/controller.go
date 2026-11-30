/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package sketch

import (
	"errors"
	"sync"

	"github.com/arwos/sketchbox/internal/services/documents"
)

var (
	ErrInvalidPage    = errors.New("invalid page")
	ErrPageIDMismatch = errors.New("page ID does not match route")
)

// Controller coordinates page operations for the application transports.
type Controller struct {
	store          *documents.Store
	events         *EventHub
	historyMu      sync.Mutex
	undoStacks     map[string][]undoEntry
	undoBytes      map[string]int64
	undoSequence   uint64
	totalUndoBytes int64
	activities     map[string][]PageActivity
}

func NewController(store *documents.Store, eventHubs ...*EventHub) (*Controller, error) {
	if store == nil {
		return nil, errors.New("page store is required")
	}
	controller := &Controller{
		store:      store,
		undoStacks: make(map[string][]undoEntry),
		undoBytes:  make(map[string]int64),
		activities: make(map[string][]PageActivity),
	}
	if len(eventHubs) > 0 {
		controller.events = eventHubs[0]
	}
	return controller, nil
}

func (c *Controller) publish(event PageEvent) {
	if c.events != nil {
		c.events.Publish(event)
	}
}
