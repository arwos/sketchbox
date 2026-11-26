package deps

import (
	"net/http"

	"github.com/arwos/sketchbox/internal/webui"
)

func NewHTTPHandler() (http.Handler, error) {
	ui, err := webui.NewHandler()
	if err != nil {
		return nil, err
	}

	mux := http.NewServeMux()
	mux.Handle("/api", http.NotFoundHandler())
	mux.Handle("/api/", http.NotFoundHandler())
	mux.Handle("/mcp", http.NotFoundHandler())
	mux.Handle("/mcp/", http.NotFoundHandler())
	mux.Handle("/", ui)
	return mux, nil
}
