package deps

import (
	"net/http"

	"github.com/arwos/sketchbox/internal/app/sketch"
	"github.com/arwos/sketchbox/internal/services/documents"
	"github.com/arwos/sketchbox/internal/transport/handlers/api"
	"github.com/arwos/sketchbox/internal/webui"
)

func NewHTTPHandler(store *documents.Store) (http.Handler, error) {
	pageController, err := sketch.NewController(store)
	if err != nil {
		return nil, err
	}
	ui, err := webui.NewHandler()
	if err != nil {
		return nil, err
	}

	mux := http.NewServeMux()
	api.RegisterPageRoutes(mux, pageController)
	mux.Handle("/api", http.NotFoundHandler())
	mux.Handle("/api/", http.NotFoundHandler())
	mux.Handle("/mcp", http.NotFoundHandler())
	mux.Handle("/mcp/", http.NotFoundHandler())
	mux.Handle("/", ui)
	return mux, nil
}
