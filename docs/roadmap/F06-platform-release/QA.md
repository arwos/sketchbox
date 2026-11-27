# QA F06 — Кроссплатформенная сборка и выпуск

## Планируемые проверки артефактов

- Полный Go/Vite build с embedded UI и migrations на Linux, macOS и Windows.
- Проверить native run каждой сборки, loopback binding, data directory и отсутствие runtime-зависимости от Node.
- Собрать .deb через deb-builder, перечислить payload и подтвердить наличие binary/assets/migrations/safe config и отсутствие секретов.
- Собрать Podman image, проверить конфигурацию Compose и payload образа.

## Планируемые runtime-проверки

- Запустить Podman Compose в disposable-среде, создать страницу и подтвердить сохранение после перезапуска контейнера.
- Установить .deb в disposable Linux-среде и запустить приложение; не выводить runtime acceptance только из сборки пакета.

## Команды и результаты

### F06-T01 — нативный бинарник и встроенные ресурсы

- PASS `GOCACHE=/tmp/sketchbox-f06-t01-gocache make backend-build` — Go-бинарник собран нативно для Linux; `file sketchbox` подтвердил ELF x86-64.
- PASS `go env CGO_ENABLED CC` — активны CGO и `gcc`.
- PASS `strings sketchbox | rg -m 3 'CREATE TABLE pages|CREATE INDEX idx_pages_name_key|PRAGMA user_version = 1'` и `go tool nm sketchbox | rg 'indexMigrations'` — SQL migration присутствует в бинарнике.
- PASS `strings sketchbox | rg -m 1 'assets/index-'` — ссылка на Vite production asset присутствует в бинарнике.
- PASS `go vet ./...`.
- PASS `pnpm --dir web run build` — TypeScript и production Vite assets собраны.
- PASS `git diff --check`.
- NOT RUN — запуск локального UI и проверка Node.js runtime-независимости; нативные сборки и запуск UI на macOS/Windows недоступны на этом Linux-хосте. Автоматические tests не запускались.

### F06-T02 — Debian package amd64

- PASS `pnpm --dir web run build` и `pnpm --dir web run export:component-catalog` — production assets и встроенный snapshot каталога обновлены.
- PASS `make -o frontend-build deb` — Go binary и `.deb` собраны; `-o frontend-build` пропустил pnpm install из-за ограничения хоста, сборка Vite и экспорт каталога выполнены отдельными командами выше.
- PASS `dpkg-deb --info dist/deb/s/sketchbox/sketchbox_0.0.1.0-1_amd64.deb` и `dpkg-deb --field dist/deb/s/sketchbox/sketchbox_0.0.1.0-1_amd64.deb Package Version Architecture Depends Maintainer Homepage` — формат Debian 2.0, пакет `sketchbox`, версия `0:0.1.0-1`, архитектура `amd64`, зависимость `libc6`.
- PASS `dpkg-deb --contents dist/deb/s/sketchbox/sketchbox_0.0.1.0-1_amd64.deb` — payload содержит `/usr/bin/sketchbox`, production HTML/JS/CSS, `001_pages.sql`, README и `config.example.unic`; нет maintainer scripts. Архивный executable — ELF x86-64; `ldd /tmp/sketchbox-f06-t02-inspect/root/usr/bin/sketchbox` показал `libc.so.6`.
- PASS `dpkg-deb --extract dist/deb/s/sketchbox/sketchbox_0.0.1.0-1_amd64.deb /tmp/sketchbox-f06-t02-inspect/root` и `dpkg-deb --control dist/deb/s/sketchbox/sketchbox_0.0.1.0-1_amd64.deb /tmp/sketchbox-f06-t02-inspect/control`; `find /tmp/sketchbox-f06-t02-inspect/control -maxdepth 1 -type f -printf '%f\n'` вывел только `control` и `md5sums`.
- PASS `cmp README.md /tmp/sketchbox-f06-t02-inspect/root/usr/share/doc/sketchbox/README.md`, `cmp config/config.example.unic /tmp/sketchbox-f06-t02-inspect/root/usr/share/doc/sketchbox/config.example.unic`, `cmp internal/services/documents/migrations/001_pages.sql /tmp/sketchbox-f06-t02-inspect/root/usr/share/sketchbox/migrations/sqlite/001_pages.sql` и `diff -qr internal/webui/assets/dist /tmp/sketchbox-f06-t02-inspect/root/usr/share/sketchbox/assets` — упакованные ресурсы совпадают с исходными.
- PASS `rg -n -i 'BEGIN [A-Z ]*PRIVATE KEY|sk_live_[A-Za-z0-9_]{12,}|gh[pousr]_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|(password|token|secret)[[:space:]]*[:=][[:space:]]*"[^\"]{8,}"' /tmp/sketchbox-f06-t02-inspect/root/usr/share/doc/sketchbox /tmp/sketchbox-f06-t02-inspect/root/usr/share/sketchbox` — credential-marker scan не нашёл секретов в packaged text resources.
- BLOCKED `make deb` — `pnpm install --frozen-lockfile` завершился `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK` (read-only filesystem) до сборки; повтор с store в `/tmp` дал тот же результат. Упаковка проверена с уже доступными production assets через `make -o frontend-build deb`.
- NOT AVAILABLE `lintian` — утилита отсутствует в среде.
- NOT RUN — установка `.deb` и запуск приложения в disposable Debian-среде; автоматические tests не запускались.

### Оставшиеся проверки F06

Podman image/Compose и runtime-сценарии будут записаны после выполнения F06-T03–T04.
