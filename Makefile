GO ?= go
PNPM ?= pnpm

.DEFAULT_GOAL := build
.PHONY: export-component-catalog frontend-build backend-build build run

export-component-catalog:
	$(PNPM) --dir web run export:component-catalog

frontend-build:
	$(PNPM) --dir web install --frozen-lockfile
	$(PNPM) --dir web run build
	$(MAKE) export-component-catalog

backend-build:
	$(GO) build ./cmd/sketchbox

build: frontend-build
	$(MAKE) backend-build

run: frontend-build
	$(GO) run ./cmd/sketchbox $(ARGS)
