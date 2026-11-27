package api

import (
	"net/http"
	"time"
)

type pageSummaryResponse struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	UpdatedAt time.Time `json:"updatedAt"`
}

func (h pageHandler) listPages(w http.ResponseWriter, r *http.Request) {
	pages, err := h.controller.ListPages(r.Context())
	if err != nil {
		writeAPIError(w, http.StatusInternalServerError, "could not list pages")
		return
	}
	response := make([]pageSummaryResponse, 0, len(pages))
	for _, page := range pages {
		response = append(response, pageSummaryResponse{
			ID:        page.ID,
			Name:      page.Name,
			UpdatedAt: page.UpdatedAt,
		})
	}
	writeJSON(w, http.StatusOK, response)
}
