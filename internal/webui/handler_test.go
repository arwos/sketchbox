package webui

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func TestHandlerServesIndexAndClientRoutes(t *testing.T) {
	handler := newHandler(testFiles())

	for _, requestPath := range []string{"/", "/pages/demo"} {
		t.Run(requestPath, func(t *testing.T) {
			response := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodGet, requestPath, nil)
			handler.ServeHTTP(response, request)

			if response.Code != http.StatusOK {
				t.Fatalf("status = %d, want %d", response.Code, http.StatusOK)
			}
			if got := response.Body.String(); got != "Sketchbox shell" {
				t.Fatalf("body = %q, want %q", got, "Sketchbox shell")
			}
		})
	}
}

func TestHandlerServesAssetsAndRejectsMissingAssets(t *testing.T) {
	handler := newHandler(testFiles())

	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/assets/app.js", nil))
	if response.Code != http.StatusOK || response.Body.String() != "window.sketchbox = true" {
		t.Fatalf("asset response = (%d, %q)", response.Code, response.Body.String())
	}

	response = httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/assets/missing.js", nil))
	if response.Code != http.StatusNotFound {
		t.Fatalf("missing asset status = %d, want %d", response.Code, http.StatusNotFound)
	}
}

func TestHandlerRejectsUnsupportedMethods(t *testing.T) {
	handler := newHandler(testFiles())
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodPost, "/", nil))

	if response.Code != http.StatusMethodNotAllowed {
		t.Fatalf("status = %d, want %d", response.Code, http.StatusMethodNotAllowed)
	}
}

func testFiles() fs.FS {
	return fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("Sketchbox shell")},
		"assets/app.js": &fstest.MapFile{
			Data: []byte("window.sketchbox = true"),
		},
	}
}
