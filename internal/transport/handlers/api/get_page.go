package api

import (
	"errors"
	"net/http"
	"os"
)

func (h pageHandler) getPage(w http.ResponseWriter, r *http.Request) {
	page, err := h.controller.LoadPage(r.PathValue("id"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			writeAPIError(w, http.StatusNotFound, "page not found")
			return
		}
		writeAPIError(w, http.StatusInternalServerError, "could not load page")
		return
	}
	writeJSON(w, http.StatusOK, page)
}
