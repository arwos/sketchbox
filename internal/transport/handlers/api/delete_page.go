package api

import (
	"errors"
	"net/http"
	"os"
)

func (h pageHandler) deletePage(w http.ResponseWriter, r *http.Request) {
	if err := h.controller.DeletePage(r.PathValue("id")); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			writeAPIError(w, http.StatusNotFound, "page not found")
			return
		}
		writeAPIError(w, http.StatusInternalServerError, "could not delete page")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
