package deps

import (
	"net/http"
	"sync"

	"github.com/arwos/sketchbox/internal/app/sketch"
	mcphandler "github.com/arwos/sketchbox/internal/transport/handlers/mcp"
)

// mcpGate allows the editor to disable the endpoint for the current process.
type mcpGate struct {
	mu       sync.RWMutex
	enabled  bool
	closed   bool
	endpoint *mcphandler.Handler
	events   *sketch.EventHub
}

func newMCPGate(enabled bool, endpoint *mcphandler.Handler, events *sketch.EventHub) *mcpGate {
	return &mcpGate{enabled: enabled && endpoint != nil, endpoint: endpoint, events: events}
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
	endpoint := gate.closeEndpointLocked()
	gate.mu.Unlock()
	if endpoint != nil {
		endpoint.Close()
	}
	disabled := false
	gate.events.Publish(sketch.PageEvent{Type: "mcp.status.changed", Source: "system", MCPEnabled: &disabled})
	return true
}

func (gate *mcpGate) Close() {
	if gate == nil {
		return
	}
	gate.mu.Lock()
	gate.enabled = false
	endpoint := gate.closeEndpointLocked()
	gate.mu.Unlock()
	if endpoint != nil {
		endpoint.Close()
	}
}

func (gate *mcpGate) closeEndpointLocked() *mcphandler.Handler {
	if gate.closed {
		return nil
	}
	gate.closed = true
	return gate.endpoint
}
