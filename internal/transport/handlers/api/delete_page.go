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
