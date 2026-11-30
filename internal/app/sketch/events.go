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

const documentEventBufferSize = 16

// PageEvent describes a page document that has already been persisted.
type PageEvent struct {
	Type          string         `json:"type"`
	Source        string         `json:"source"`
	Action        string         `json:"action,omitempty"`
	Page          documents.Page `json:"page,omitempty"`
	Activity      PageActivity   `json:"activity,omitempty"`
	UndoAvailable bool           `json:"undoAvailable"`
	MCPEnabled    *bool          `json:"mcpEnabled,omitempty"`
}

// EventHub distributes persisted page events to live UI connections.
type EventHub struct {
	mu          sync.Mutex
	nextID      uint64
	subscribers map[uint64]pageSubscriber
	closed      bool
}

type pageSubscriber struct {
	pageID string
	events chan PageEvent
}

// NewEventHub creates a document event broker.
func NewEventHub() *EventHub {
	return &EventHub{subscribers: make(map[uint64]pageSubscriber)}
}

// Subscribe returns events for one page and an idempotent unsubscribe callback.
func (hub *EventHub) Subscribe(pageID string) (<-chan PageEvent, func(), error) {
	if hub == nil {
		return nil, nil, errors.New("page event hub is required")
	}
	if pageID == "" {
		return nil, nil, errors.New("page ID is required")
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if hub.closed {
		return nil, nil, errors.New("page event hub is closed")
	}
	hub.nextID++
	id := hub.nextID
	events := make(chan PageEvent, documentEventBufferSize)
	hub.subscribers[id] = pageSubscriber{pageID: pageID, events: events}
	return events, func() { hub.unsubscribe(id) }, nil
}

// Publish sends an event without blocking the document save path. A slow
// subscriber is disconnected so it can reload the latest persisted revision.
func (hub *EventHub) Publish(event PageEvent) {
	if hub == nil {
		return
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	for id, subscriber := range hub.subscribers {
		if event.Page.ID != "" && subscriber.pageID != event.Page.ID {
			continue
		}
		select {
		case subscriber.events <- event:
		default:
			delete(hub.subscribers, id)
			close(subscriber.events)
		}
	}
}

// Close ends active subscriptions and prevents new ones.
func (hub *EventHub) Close() {
	if hub == nil {
		return
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if hub.closed {
		return
	}
	hub.closed = true
	for id, subscriber := range hub.subscribers {
		delete(hub.subscribers, id)
		close(subscriber.events)
	}
}

func (hub *EventHub) unsubscribe(id uint64) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if subscriber, ok := hub.subscribers[id]; ok {
		delete(hub.subscribers, id)
		close(subscriber.events)
	}
}
