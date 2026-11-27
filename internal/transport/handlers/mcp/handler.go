// Package mcp registers read-only MCP tools and embeds the Streamable HTTP transport.
package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/arwos/sketchbox/internal/app/sketch"
	"github.com/arwos/sketchbox/internal/services/componentcatalog"
	"github.com/arwos/sketchbox/internal/services/documents"
	mcpserver "go.osspkg.com/mcp"
	mcphttp "go.osspkg.com/mcp/http"
)

const endpointPath = "/mcp"

// Handler mounts a Streamable HTTP MCP endpoint on the application's HTTP server.
type Handler struct {
	transport *mcphttp.Handler
}

// NewHandler constructs the MCP server and its HTTP transport.
func NewHandler(store *documents.Store, allowedOrigins []string) (*Handler, error) {
	controller, err := sketch.NewController(store)
	if err != nil {
		return nil, err
	}
	server, err := mcpserver.New(mcpserver.ServerInfo{Name: "sketchbox", Version: "dev"})
	if err != nil {
		return nil, fmt.Errorf("create MCP server: %w", err)
	}
	if err := registerReadOnlyTools(server, controller); err != nil {
		return nil, err
	}
	transport, err := mcphttp.NewHandler(server, mcphttp.Config{
		Path:           endpointPath,
		AllowedOrigins: allowedOrigins,
	})
	if err != nil {
		return nil, fmt.Errorf("create MCP Streamable HTTP handler: %w", err)
	}
	return &Handler{transport: transport}, nil
}

// ServeHTTP delegates requests to the MCP Streamable HTTP transport.
func (handler *Handler) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	handler.transport.ServeHTTP(writer, request)
}

// Close terminates MCP sessions and releases their peer callbacks.
func (handler *Handler) Close() {
	if handler != nil && handler.transport != nil {
		handler.transport.Close()
	}
}

func registerReadOnlyTools(server *mcpserver.Server, controller *sketch.Controller) error {
	readOnly := true
	options := mcpserver.ToolOptions{Annotations: &mcpserver.ToolAnnotations{ReadOnlyHint: &readOnly}}
	if err := mcpserver.RegisterToolWithOptions(server, "list_pages", "List saved Sketchbox pages with their stable IDs and last update times.", options,
		func(ctx context.Context, _ *listPagesInput) (*listPagesOutput, error) {
			pages, err := controller.ListPages(ctx)
			if err != nil {
				return nil, fmt.Errorf("list Sketchbox pages: %w", err)
			}
			output := &listPagesOutput{Pages: make([]pageSummary, 0, len(pages))}
			for _, page := range pages {
				output.Pages = append(output.Pages, pageSummary{
					ID:        page.ID,
					Name:      page.Name,
					UpdatedAt: page.UpdatedAt.UTC().Format(time.RFC3339Nano),
				})
			}
			return output, nil
		}); err != nil {
		return fmt.Errorf("register MCP list_pages tool: %w", err)
	}
	pageOptions := options
	pageOptions.OutputSchema = rawObjectOutputSchema("page")
	if err := mcpserver.RegisterToolWithOptions(server, "get_page", "Read a complete saved Sketchbox page document, including its layout and nested component tree.", pageOptions,
		func(_ context.Context, input *getPageInput) (*getPageOutput, error) {
			page, err := controller.LoadPage(input.PageID)
			if err != nil {
				return nil, fmt.Errorf("read Sketchbox page: %w", err)
			}
			encoded, err := json.Marshal(page)
			if err != nil {
				return nil, fmt.Errorf("encode Sketchbox page: %w", err)
			}
			return &getPageOutput{Page: encoded}, nil
		}); err != nil {
		return fmt.Errorf("register MCP get_page tool: %w", err)
	}
	catalogOptions := options
	catalogOptions.OutputSchema = rawObjectOutputSchema("catalog")
	if err := mcpserver.RegisterToolWithOptions(server, "get_component_catalog", "Read the same versioned shadcn-based component catalog available in the Sketchbox editor.", catalogOptions,
		func(_ context.Context, _ *getComponentCatalogInput) (*getComponentCatalogOutput, error) {
			return &getComponentCatalogOutput{Catalog: componentcatalog.Snapshot()}, nil
		}); err != nil {
		return fmt.Errorf("register MCP get_component_catalog tool: %w", err)
	}
	return nil
}

func rawObjectOutputSchema(field string) map[string]any {
	return map[string]any{
		"$schema": "https://json-schema.org/draft/2020-12/schema",
		"type":    "object",
		"properties": map[string]any{
			field: map[string]any{"type": "object"},
		},
		"required":             []string{field},
		"additionalProperties": false,
	}
}
