GO ?= go
PNPM ?= pnpm

.DEFAULT_GOAL := build
.PHONY: frontend-build backend-build build run

frontend-build:
	$(PNPM) --dir web install --frozen-lockfile
	$(PNPM) --dir web run build

backend-build:
	$(GO) build ./cmd/sketchbox

build: frontend-build
	$(MAKE) backend-build

run: frontend-build
	$(GO) run ./cmd/sketchbox $(ARGS)
