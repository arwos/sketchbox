/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package deps

import (
	"errors"
	"fmt"
	"net/http"
	"sync"

	"github.com/arwos/sketchbox/internal/app/sketch"
	mcphandler "github.com/arwos/sketchbox/internal/transport/handlers/mcp"
)

type mcpEndpointFactory func() (*mcphandler.Handler, error)

// mcpGate allows the editor to enable or disable the endpoint for the current process.
type mcpGate struct {
	mu          sync.RWMutex
	enabled     bool
	closed      bool
	endpoint    *mcphandler.Handler
	newEndpoint mcpEndpointFactory
	events      *sketch.EventHub
}

func newMCPGate(enabled bool, newEndpoint mcpEndpointFactory, events *sketch.EventHub) (*mcpGate, error) {
	if newEndpoint == nil {
		return nil, errors.New("MCP endpoint factory is required")
	}
	gate := &mcpGate{newEndpoint: newEndpoint, events: events}
	if !enabled {
		return gate, nil
	}

	endpoint, err := newEndpoint()
	if err != nil {
		return nil, fmt.Errorf("create MCP endpoint: %w", err)
	}
	if endpoint == nil {
		return nil, errors.New("MCP endpoint factory returned no endpoint")
	}
	gate.enabled = true
	gate.endpoint = endpoint
	return gate, nil
}

func (gate *mcpGate) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	gate.mu.RLock()
	endpoint := gate.endpoint
	enabled := gate.enabled && !gate.closed
	gate.mu.RUnlock()
	if !enabled || endpoint == nil {
		http.NotFound(writer, request)
		return
	}
	endpoint.ServeHTTP(writer, request)
}

func (gate *mcpGate) IsEnabled() bool {
	if gate == nil {
		return false
	}
	gate.mu.RLock()
	defer gate.mu.RUnlock()
	return gate.enabled && !gate.closed
}

// Enable turns MCP on for this process and broadcasts the new status to all UI subscriptions.
func (gate *mcpGate) Enable() error {
	if gate == nil {
		return errors.New("MCP gate is unavailable")
	}
	gate.mu.Lock()
	defer gate.mu.Unlock()
	if gate.closed {
		return errors.New("MCP gate is closed")
	}
	if gate.enabled && gate.endpoint != nil {
		return nil
	}
	endpoint, err := gate.newEndpoint()
	if err != nil {
		return fmt.Errorf("create MCP endpoint: %w", err)
	}
	if endpoint == nil {
		return errors.New("MCP endpoint factory returned no endpoint")
	}
	gate.endpoint = endpoint
	gate.enabled = true
	gate.publishStatusLocked(true)
	return nil
}

// Disable turns MCP off for this process and broadcasts the new status to all UI subscriptions.
func (gate *mcpGate) Disable() bool {
	if gate == nil {
		return false
	}
	gate.mu.Lock()
	if !gate.enabled || gate.closed {
		gate.mu.Unlock()
		return false
	}
	gate.enabled = false
	endpoint := gate.endpoint
	gate.endpoint = nil
	gate.publishStatusLocked(false)
	gate.mu.Unlock()
	if endpoint != nil {
		endpoint.Close()
	}
	return true
}

func (gate *mcpGate) Close() {
	if gate == nil {
		return
	}
	gate.mu.Lock()
	gate.enabled = false
	gate.closed = true
	endpoint := gate.endpoint
	gate.endpoint = nil
	gate.mu.Unlock()
	if endpoint != nil {
		endpoint.Close()
	}
}

func (gate *mcpGate) publishStatusLocked(enabled bool) {
	if gate.events == nil {
		return
	}
	gate.events.Publish(sketch.PageEvent{Type: "mcp.status.changed", Source: "system", MCPEnabled: &enabled})
}
