GO ?= go
PNPM ?= pnpm
DEB_BUILDER ?= deb-builder
DEB_BASE_DIR ?= dist/deb
DEB_TMP_DIR ?= /tmp/sketchbox-deb-build
ARGS ?= -config config/config.example.unic
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)

.DEFAULT_GOAL := build
.PHONY: export-component-catalog frontend-build backend-build build run check-deb-arch deb

export-component-catalog:
	$(PNPM) --dir web run export:component-catalog

frontend-build:
	$(PNPM) --dir web install --frozen-lockfile
	$(PNPM) --dir web run build
	$(MAKE) export-component-catalog

backend-build:
	echo "Build version $(VERSION)"
	$(GO) build -ldflags "-X github.com/arwos/sketchbox/internal/buildinfo.Version=$(VERSION)" ./cmd/sketchbox

build: frontend-build
	$(MAKE) backend-build

run:
	cd cmd/sketchbox-devwatch && $(GO) run . -- $(ARGS)

check-deb-arch:
	@test "$$(dpkg --print-architecture)" = "amd64" || { echo "make deb currently supports native amd64 builds only" >&2; exit 1; }

deb: check-deb-arch build
	mkdir -p $(DEB_BASE_DIR) $(DEB_TMP_DIR)
	chmod 755 sketchbox
	find internal/webui/assets/dist -type d -exec chmod 755 {} +
	find internal/webui/assets/dist -type f -exec chmod 644 {} +
	chmod 644 internal/services/documents/migrations/*.sql README.md config/config.example.unic
	umask 022; $(DEB_BUILDER) build --config=deploy/deb/.deb.yaml --base-dir=$(DEB_BASE_DIR) --tmp-dir=$(DEB_TMP_DIR)
