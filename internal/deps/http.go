package deps

import (
	"fmt"
	"net/http"

	"github.com/arwos/sketchbox/internal/app/sketch"
	"github.com/arwos/sketchbox/internal/services/documents"
	"github.com/arwos/sketchbox/internal/settings"
	"github.com/arwos/sketchbox/internal/transport/handlers/api"
	mcphandler "github.com/arwos/sketchbox/internal/transport/handlers/mcp"
	rpcws "github.com/arwos/sketchbox/internal/transport/handlers/rpcws"
	"github.com/arwos/sketchbox/internal/webui"
)

// HTTPHandler composes the user interface, page API, and optional MCP endpoint.
type HTTPHandler struct {
	mux    *http.ServeMux
	mcp    *mcpGate
	rpc    *rpcws.Handler
	events *sketch.EventHub
}

func NewHTTPHandler(store *documents.Store, configuration settings.Settings) (*HTTPHandler, error) {
	events := sketch.NewEventHub()
	pageController, err := sketch.NewController(store, events)
	if err != nil {
		return nil, err
	}
	ui, err := webui.NewHandler()
	if err != nil {
		return nil, err
	}

	mux := http.NewServeMux()
	api.RegisterPageRoutes(mux, pageController)
	allowedMCPOrigins := []string{
		fmt.Sprintf("http://127.0.0.1:%d", configuration.Port),
		fmt.Sprintf("http://localhost:%d", configuration.Port),
	}
	mcpControl, err := newMCPGate(configuration.MCPEnabled, func() (*mcphandler.Handler, error) {
		return mcphandler.NewHandler(pageController, allowedMCPOrigins)
	}, events)
	if err != nil {
		events.Close()
		return nil, err
	}
	websocketEndpoint, err := rpcws.NewHandler(pageController, events, mcpControl, []string{
		fmt.Sprintf("http://127.0.0.1:%d", configuration.Port),
		fmt.Sprintf("http://localhost:%d", configuration.Port),
	})
	if err != nil {
		return nil, err
	}
	mux.Handle("GET "+rpcws.EndpointPath, websocketEndpoint)
	mux.Handle("/mcp", mcpControl)
	mux.Handle("/api", http.NotFoundHandler())
	mux.Handle("/api/", http.NotFoundHandler())
	handler := &HTTPHandler{mux: mux, mcp: mcpControl, rpc: websocketEndpoint, events: events}
	mux.Handle("/mcp/", http.NotFoundHandler())
	mux.Handle("/", ui)
	return handler, nil
}

func (handler *HTTPHandler) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	handler.mux.ServeHTTP(writer, request)
}

// Close releases long-lived transport resources owned by the composed handler.
func (handler *HTTPHandler) Close() {
	if handler == nil {
		return
	}
	if handler.rpc != nil {
		handler.rpc.Close()
	}
	if handler.events != nil {
		handler.events.Close()
	}
	if handler.mcp != nil {
		handler.mcp.Close()
	}
}
