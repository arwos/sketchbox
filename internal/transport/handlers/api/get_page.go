/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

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
