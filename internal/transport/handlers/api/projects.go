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

type projectHandler struct {
	controller *sketch.Controller
}

func RegisterProjectRoutes(mux *http.ServeMux, controller *sketch.Controller) {
	handler := projectHandler{controller: controller}
	mux.HandleFunc("GET /api/projects", handler.list)
	mux.HandleFunc("POST /api/projects", handler.create)
	mux.HandleFunc("PUT /api/projects/{id}", handler.rename)
	mux.HandleFunc("DELETE /api/projects/{id}", handler.delete)
}

type projectRequest struct {
	Name string `json:"name"`
}

func (h projectHandler) list(w http.ResponseWriter, r *http.Request) {
	projects, err := h.controller.ListProjects(r.Context())
	if err != nil {
		writeAPIError(w, http.StatusInternalServerError, "could not list projects")
		return
	}
	writeJSON(w, http.StatusOK, projects)
}

func (h projectHandler) create(w http.ResponseWriter, r *http.Request) {
	var request projectRequest
	if err := decodeJSONBody(w, r, &request); err != nil {
		writeDecodeError(w, err)
		return
	}
	project, err := h.controller.CreateProject(request.Name)
	if err != nil {
		if errors.Is(err, documents.ErrInvalidProject) {
			writeAPIError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeAPIError(w, http.StatusInternalServerError, "could not create project")
		return
	}
	writeJSON(w, http.StatusCreated, project)
}

func (h projectHandler) rename(w http.ResponseWriter, r *http.Request) {
	var request projectRequest
	if err := decodeJSONBody(w, r, &request); err != nil {
		writeDecodeError(w, err)
		return
	}
	project, err := h.controller.RenameProject(r.PathValue("id"), request.Name)
	if err != nil {
		switch {
		case errors.Is(err, documents.ErrInvalidProject):
			writeAPIError(w, http.StatusBadRequest, err.Error())
		case errors.Is(err, documents.ErrProjectNotFound):
			writeAPIError(w, http.StatusNotFound, "project not found")
		default:
			writeAPIError(w, http.StatusInternalServerError, "could not rename project")
		}
		return
	}
	writeJSON(w, http.StatusOK, project)
}

func (h projectHandler) delete(w http.ResponseWriter, r *http.Request) {
	pageIDs, err := h.controller.DeleteProject(r.PathValue("id"))
	if err != nil {
		if errors.Is(err, documents.ErrProjectNotFound) {
			writeAPIError(w, http.StatusNotFound, "project not found")
			return
		}
		if errors.Is(err, documents.ErrInvalidProject) {
			writeAPIError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeAPIError(w, http.StatusInternalServerError, "could not delete project")
		return
	}
	writeJSON(w, http.StatusOK, struct {
		DeletedPageIDs []string `json:"deletedPageIds"`
	}{DeletedPageIDs: pageIDs})
}
