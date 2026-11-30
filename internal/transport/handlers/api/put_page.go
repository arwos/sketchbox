/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package api

import (
	"errors"
	"net/http"
	"os"

	"github.com/arwos/sketchbox/internal/app/sketch"
	"github.com/arwos/sketchbox/internal/services/documents"
)

type pageRequest documents.Page

func (h pageHandler) putPage(w http.ResponseWriter, r *http.Request) {
	var request pageRequest
	if err := decodeJSONBody(w, r, &request); err != nil {
		writeDecodeError(w, err)
		return
	}
	page, err := h.controller.SavePage(r.PathValue("id"), documents.Page(request))
	if err != nil {
		switch {
		case errors.Is(err, sketch.ErrPageIDMismatch):
			writeAPIError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, sketch.ErrInvalidPage):
			writeAPIError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, documents.ErrPageProjectMismatch):
			writeAPIError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, documents.ErrRevisionConflict):
			writeAPIError(w, http.StatusConflict, err.Error())
		case errors.Is(err, os.ErrNotExist):
			writeAPIError(w, http.StatusNotFound, "page not found")
		case errors.Is(err, documents.ErrIndexSyncAfterSave):
			w.Header().Set("X-Sketchbox-Index-Stale", "true")
			writeJSON(w, http.StatusOK, page)
		default:
			writeAPIError(w, http.StatusInternalServerError, "could not save page")
		}
		return
	}
	writeJSON(w, http.StatusOK, page)
}
