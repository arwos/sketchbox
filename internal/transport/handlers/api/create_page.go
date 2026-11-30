/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package api

import (
	"errors"
	"net/http"

	"github.com/arwos/sketchbox/internal/app/sketch"
	"github.com/arwos/sketchbox/internal/services/documents"
)

type createPageRequest struct {
	Name      string `json:"name"`
	ProjectID string `json:"projectId"`
}

func (h pageHandler) createPage(w http.ResponseWriter, r *http.Request) {
	var request createPageRequest
	if err := decodeJSONBody(w, r, &request); err != nil {
		writeDecodeError(w, err)
		return
	}
	page, err := h.controller.CreatePageInProject(request.Name, request.ProjectID)
	if err != nil {
		if errors.Is(err, sketch.ErrInvalidPage) || errors.Is(err, documents.ErrProjectNotFound) {
			writeAPIError(w, http.StatusBadRequest, err.Error())
			return
		}
		if errors.Is(err, documents.ErrIndexSyncAfterSave) {
			w.Header().Set("X-Sketchbox-Index-Stale", "true")
			writeJSON(w, http.StatusCreated, page)
			return
		}
		writeAPIError(w, http.StatusInternalServerError, "could not create page")
		return
	}
	writeJSON(w, http.StatusCreated, page)
}
