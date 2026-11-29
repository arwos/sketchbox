# QA F06 — Кроссплатформенная сборка и выпуск

## Планируемые проверки артефактов

- Для текущей цели: полный Go/Vite build с embedded UI и migrations на Linux; native run, loopback binding, data directory и отсутствие runtime-зависимости от Node.
- Собрать .deb через deb-builder, перечислить payload и подтвердить наличие binary/assets/migrations/safe config и отсутствие секретов.
- Собрать Podman image, проверить конфигурацию Compose и payload образа.

## Отдельная проверка вне текущей цели

- Выполнить native Go/Vite build и запуск UI на macOS и Windows; проверить loopback binding, data directory и отсутствие runtime-зависимости от Node.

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
- PASS Linux runtime evidence из F01-T02: `XDG_CONFIG_HOME=/tmp/sketchbox-no-config ./sketchbox` запускал native binary без Node.js; `/` вернул `200 text/html`, `/api/unknown` — `404`, `ss` подтвердил bind на `127.0.0.1:8080`.
- OUTSIDE GOAL — native build, startup и локальный UI на macOS и Windows не выполнены; их проверят отдельно на native runners. Текущий host сообщает `linux/amd64`, `CGO_ENABLED=1`, `CC=gcc`; результаты Linux не подтверждают поведение на macOS/Windows.
- NOT RUN — автоматические tests в рамках F06-T01.

### F06-T02 — Debian package amd64

- NOTE — Ранее записанные проверки payload описывают `.deb`, собранный до удаления неиспользуемой копии UI assets. После этого изменения выполнена статическая проверка конфигурации: `.deb` больше не объявляет `/usr/share/sketchbox/assets`. Повторная сборка и инспекция пакета не запускались.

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

### F06-T03 — Podman image, Compose и volume persistence

- NOTE — Ранее записанные проверки payload описывают image, собранный до удаления неиспользуемой копии UI assets. После этого изменения выполнена статическая проверка Containerfile: он больше не копирует `/usr/share/sketchbox/assets`. Повторная сборка image не запускалась.

- PASS `pnpm --dir web run build` и `pnpm --dir web run export:component-catalog` — TypeScript/Vite production assets и компонентный snapshot обновлены.
- PASS `GOCACHE=/tmp/sketchbox-f06-t03-make-gocache make -o frontend-build build` — Makefile backend target собрал Linux binary из ранее созданных Vite assets; `-o frontend-build` использован из-за известной проблемы frozen pnpm store. Go сообщил только о невозможности записать stat cache в read-only `~/.gvm`, команда завершилась с кодом 0. Прямой `go build -o sketchbox ./cmd/sketchbox` также завершился с кодом 0.
- PASS `GOCACHE=/tmp/sketchbox-f06-t03-gocache go vet ./...` — статический анализ Go завершился без замечаний.
- PASS из `deploy`: `XDG_RUNTIME_DIR=/tmp/sketchbox-podman-runtime podman-compose -f compose.yaml config` и `XDG_RUNTIME_DIR=/tmp/sketchbox-podman-runtime SKETCHBOX_HOST_PORT=18080 podman-compose -f compose.yaml config` (Podman 5.4.2, podman-compose 1.3.0) — default и override разобраны; порты разрешились в `127.0.0.1:8080:8080` и `127.0.0.1:18080:8080`.
- PASS `podman build -f deploy/image/Containerfile -t localhost/sketchbox:local .` — Containerfile успешно создал OCI image `localhost/sketchbox:local` на Linux. `podman save --format oci-archive -o dist/sketchbox-image.oci.tar localhost/sketchbox:local` создал игнорируемый локальный release artifact.
- PASS `podman image inspect --format '{{.Config.User}}|{{json .Config.Env}}|{{json .Config.Entrypoint}}|{{json .Config.ExposedPorts}}|{{json .Config.Volumes}}|{{.Config.StopSignal}}' localhost/sketchbox:local` — финальный image содержит пользователя `10001:10001`, entrypoint `/usr/local/bin/sketchbox`, порт `8080/tcp`, volume `/var/lib/sketchbox`, `SIGINT` stop signal и `SKETCHBOX_LISTEN_HOST=0.0.0.0`.
- PASS final binary payload — `podman create --name sketchbox-f06-t03-final-inspect localhost/sketchbox:local`, `podman cp sketchbox-f06-t03-final-inspect:/usr/local/bin/sketchbox /tmp/sketchbox-f06-t03-final-binary`, `cmp sketchbox /tmp/sketchbox-f06-t03-final-binary` и `file /tmp/sketchbox-f06-t03-final-binary` подтвердили, что свежий image содержит Makefile-built ELF x86-64 binary; затем `podman rm --volumes sketchbox-f06-t03-final-inspect` удалил stopped inspection container.
- PASS payload inspection: `podman create --name sketchbox-f06-t03-image-inspect localhost/sketchbox:local`, затем `podman cp` для `/usr/local/bin/sketchbox`, `/usr/share/sketchbox/assets`, `/usr/share/sketchbox/migrations/sqlite` и `/usr/share/doc/sketchbox`. `cmp sketchbox ...`, `diff -qr` для assets/migrations и `cmp` для README/config example подтвердили совпадение с workspace; `file` распознал binary как ELF x86-64. `! rg -n -i 'BEGIN [A-Z ]*PRIVATE KEY|sk_live_[A-Za-z0-9_]{12,}|gh[pousr]_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|(password|token|secret)[[:space:]]*[:=][[:space:]]*"[^\"]{8,}"' /tmp/sketchbox-f06-t03-inspect/doc /tmp/sketchbox-f06-t03-inspect/assets /tmp/sketchbox-f06-t03-inspect/migrations` не нашёл credential markers.
- PASS disposable runtime: `env XDG_RUNTIME_DIR=/tmp/sketchbox-podman-runtime XDG_DATA_HOME=/tmp/sketchbox-podman-data XDG_CONFIG_HOME=/tmp/sketchbox-podman-config XDG_CACHE_HOME=/tmp/sketchbox-podman-cache TMPDIR=/tmp SKETCHBOX_HOST_PORT=18080 podman-compose --podman-args "--root=/tmp/sketchbox-podman-build-vfs/storage --runroot=/tmp/sketchbox-podman-build-vfs/runroot --storage-driver=vfs" -f /home/user/myspace/my-projects/arwos/sketchbox/deploy/compose.yaml -p sketchbox-f06-t03-acceptance up -d` — контейнер запустился. `podman port` показал только `127.0.0.1:18080`; `curl -i http://127.0.0.1:18080/` вернул 200 и embedded Vite HTML.
- PASS persistence scenario: `curl -sS -X POST -H 'Content-Type: application/json' -d '{"name":"Podman Persistence Acceptance"}' http://127.0.0.1:18080/api/pages` создал страницу с ID `875c7192-0e5e-4f14-9a2e-217076255eae`; после `podman-compose down` и повторного `up -d` `curl -sS http://127.0.0.1:18080/api/pages` вернул ту же страницу и ID.
- PASS cleanup runtime acceptance — `podman-compose down --volumes` завершился; disposable service container и volume удалены. Отдельные stopped image-inspection containers тоже удалены с `podman rm --volumes`.
- PASS `git diff --check` — whitespace/conflict-marker check завершился без ошибок.
- LIMITATION — runtime acceptance запускалась с временными rootless VFS storage/runtime каталогами, так как стандартный managed workspace Podman runtime недоступен для записи. Default bridge сначала не запустился из-за недоступного user D-Bus для `aardvark-dns`; после переключения Compose на `pasta` проверка прошла. Другая ОС и provider `podman compose` не проверялись.
- NOT RUN — автоматические tests, установка `.deb`, native build/runtime macOS и Windows. Эта задача не меняла приложение помимо точного host override для container startup.

### F06-T04 — установка, data directory, экспорт и Nginx gateway

- PASS `./sketchbox export -h` — CLI показывает `sketchbox export --output <path> <page-id>` и флаги `-o`, `-output`, `--output`; команда завершилась с кодом 0.
- PASS `GOCACHE=/tmp/sketchbox-f06-t04-gocache make -o frontend-build deb` — package artifact построен с актуальным README; `-o frontend-build` использовал отдельно собранные Vite assets. Путь из вывода: `dist/deb/s/sketchbox/sketchbox_0.0.1.0-3_amd64.deb`.
- PASS `dpkg-deb --field dist/deb/s/sketchbox/sketchbox_0.0.1.0-3_amd64.deb Package Version Architecture Depends Maintainer Homepage` — пакет `sketchbox`, metadata version `0.1.0-3`, `amd64`, dependency `libc6`.
- PASS `dpkg-deb --contents dist/deb/s/sketchbox/sketchbox_0.0.1.0-3_amd64.deb` и `dpkg-deb --extract dist/deb/s/sketchbox/sketchbox_0.0.1.0-3_amd64.deb /tmp/sketchbox-f06-t04-deb-inspect.ShOfsP/root` — package payload включает executable, embedded-resource copies и безопасный config example. `cmp README.md /tmp/sketchbox-f06-t04-deb-inspect.ShOfsP/root/usr/share/doc/sketchbox/README.md`, `cmp config/config.example.unic /tmp/sketchbox-f06-t04-deb-inspect.ShOfsP/root/usr/share/doc/sketchbox/config.example.unic`, `cmp internal/services/documents/migrations/001_pages.sql /tmp/sketchbox-f06-t04-deb-inspect.ShOfsP/root/usr/share/sketchbox/migrations/sqlite/001_pages.sql` и `diff -qr internal/webui/assets/dist /tmp/sketchbox-f06-t04-deb-inspect.ShOfsP/root/usr/share/sketchbox/assets` подтвердили совпадение с checkout; credential-marker scan не нашёл совпадений.
- PASS Nginx syntax validation — создан временный localhost certificate командой `openssl req -x509 -nodes -newkey rsa:2048 -keyout /tmp/sketchbox-f06-t04-nginx-check.qMKTsH/tls.key -out /tmp/sketchbox-f06-t04-nginx-check.qMKTsH/tls.crt -subj /CN=localhost -addext subjectAltName=DNS:localhost -days 1 -batch`; затем `podman run --rm --network=none -v /home/user/myspace/my-projects/arwos/sketchbox/deploy/nginx/sketchbox.conf:/etc/nginx/conf.d/sketchbox.conf:ro -v /tmp/sketchbox-f06-t04-nginx-check.qMKTsH/tls.crt:/etc/nginx/tls/sketchbox.crt:ro -v /tmp/sketchbox-f06-t04-nginx-check.qMKTsH/tls.key:/etc/nginx/tls/sketchbox.key:ro docker.io/library/nginx:stable-alpine nginx -t` вывел `syntax is ok` и `test is successful`.
- PASS `podman build -f deploy/image/Containerfile -t localhost/sketchbox:local .` и `podman save --format oci-archive -o dist/sketchbox-image.oci.tar localhost/sketchbox:local` — OCI image и archive обновлены после README; `podman create`/`podman cp` + `cmp README.md /tmp/sketchbox-f06-t04-image-readme.md` подтвердили embedded README.
- PASS `ls -t dist/deb/s/sketchbox/sketchbox_*_amd64.deb | head -n 1` после сборки вывел `dist/deb/s/sketchbox/sketchbox_0.0.1.0-3_amd64.deb`; README install command выбирает этот новейший artifact.
- BLOCKED install attempt `sudo apt install "./$(ls -t dist/deb/s/sketchbox/sketchbox_*_amd64.deb | head -n 1)"` — host `sudo` отказал до запуска apt из-за `no new privileges` в managed workspace; пакет не был установлен.
- LIMITATION — Nginx gateway проверен только на синтаксис в official container; HTTP/WebSocket/MCP runtime через gateway не запускались. Установка `.deb` в disposable Debian runtime также не выполнялась.
- NOT RUN — автоматические tests; native build/runtime на macOS и Windows остаются недоступны на Linux-хосте.
