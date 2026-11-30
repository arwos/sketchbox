/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package api

import (
	"net/http"
	"time"
)

type pageSummaryResponse struct {
	ID        string    `json:"id"`
	ProjectID string    `json:"projectId"`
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
			ProjectID: page.ProjectID,
			Name:      page.Name,
			UpdatedAt: page.UpdatedAt,
		})
	}
	writeJSON(w, http.StatusOK, response)
}
