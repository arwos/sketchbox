/*
 *  Copyright (c) 2026 Mikhail Knyazhev <markus621@yandex.com>. All rights reserved.
 *  Use of this source code is governed by a GPL-3.0 license that can be found in the LICENSE file.
 */

package api

import (
	"net/http"

	"github.com/arwos/sketchbox/internal/app/sketch"
)

type pageHandler struct {
	controller *sketch.Controller
}

func RegisterPageRoutes(mux *http.ServeMux, controller *sketch.Controller) {
	handler := pageHandler{controller: controller}
	mux.HandleFunc("GET /api/pages", handler.listPages)
	mux.HandleFunc("POST /api/pages", handler.createPage)
	mux.HandleFunc("GET /api/pages/{id}", handler.getPage)
	mux.HandleFunc("PUT /api/pages/{id}", handler.putPage)
	mux.HandleFunc("DELETE /api/pages/{id}", handler.deletePage)
}
