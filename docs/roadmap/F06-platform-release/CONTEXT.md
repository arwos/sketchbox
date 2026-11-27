# Контекст F06 — Кроссплатформенная сборка и выпуск

Дата: 2026-11-27.

- Пользователь выбрал запуск из исходников и нативные бинарники для Linux, macOS и Windows; для Linux также нужен .deb и Podman.
- app-prototyping требует Makefile для frontend/backend/full build/local run, полной упаковки ресурсов, Debian package через github.com/osspkg/deb-builder, Containerfile/Compose для Podman и пример Nginx gateway. TLS завершается во внешнем gateway.
- deb-builder разрешён как инструмент упаковки: https://github.com/osspkg/deb-builder. README описывает .deb YAML-конфигурацию и build command; до реализации сверить актуальный CLI и выбрать архитектуры.
- Vite production build выдаёт статические ресурсы для раздачи: https://vite.dev/guide/build. Go binary включает эти ресурсы по завершении полного build.
- go-sqlite3 требует CGO и C toolchain. README: https://github.com/mattn/go-sqlite3#compilation. macOS использует установленный Xcode toolchain, Linux — development tools, Windows — GCC. Проверять нативно на каждой ОС; результат Linux-хоста не считать доказательством прохождения остальных.
- Release artifact QA по app-prototyping: проверить полный build, .deb, container image и Compose; изучить payload/configuration на наличие binary, assets, migrations, safe examples и отсутствие секретов. Artifact checks не заменяют runtime checks.
- Архитектуры и формат подписания бинарников/.deb не согласованы; зафиксировать их в F06 до публикации. Никаких ключей подписи или секретов в репозитории.

## F06-T01 — нативная сборка и встроенные ресурсы

- Корневой `make build` собирает frontend, затем вызывает нативный `go build ./cmd/sketchbox`; имя результата выбирает Go для целевой ОС (`sketchbox` на Unix-подобных системах и `sketchbox.exe` на Windows). CGO включается штатной конфигурацией Go и требует C toolchain целевой ОС для `go-sqlite3`.
- Backend встраивает production Vite assets через `internal/webui/handler.go` и каталог компонентов через `internal/services/componentcatalog`; JSON-страница остаётся отдельным рабочим документом пользователя. SQLite schema v1 хранится в `internal/services/documents/migrations/001_pages.sql` и включается через `embed.FS`.
- Проверена только Linux-сборка. Нативную сборку и запуск на macOS и Windows следует выполнить на соответствующих ОС до объявления полной release-матрицы; этот шаг не подтверждает их runtime-поведение.
- Повторный acceptance audit: F06-T01 оставлен в `[!]`, потому что критерий требует native build и запуск UI на всех трёх ОС, а текущий checkout работает только на Linux. Проверка `go env GOOS GOARCH CGO_ENABLED CC` подтвердила `linux/amd64`, CGO=1 и `gcc`; MinGW, osxcross/Xcode tools и Wine отсутствуют. Git remote, `.github/workflows` и подключённый GitHub runner недоступны. Разблокировать задачу можно только native acceptance на macOS и Windows runner’ах; Linux cross-build не заменит эти проверки.

## F06-T02 — Debian package

- `make deb` упаковывает нативную Linux-сборку через разрешённый `deb-builder` v1.2.0 и схему `.deb.yaml` v2. Целевая архитектура сейчас ограничена `amd64`; это проверка текущего host-пакета, не утверждённая матрица релиза.
- Пакет устанавливает бинарник в `/usr/bin/sketchbox`, отдельные копии Vite assets и SQL migrations в `/usr/share/sketchbox`, а README и безопасный пример UNIC-конфигурации — в `/usr/share/doc/sketchbox`. UI и миграции также уже встроены в Go-бинарник; отдельные файлы в пакете оставлены для явного аудита и доступа к ресурсам.
- SQLite driver в бинарнике динамически использует `libc.so.6`; package metadata декларирует `libc6`. Установочные maintainer scripts и автостарт не добавлялись, конфигурационный пример не регистрируется как conffile и не перезаписывает пользовательские настройки.
- Локальный пакет имеет версию `0:0.1.0` (deb-builder сформировал revision `-1`). Maintainer использует зарезервированный `.invalid` адрес; версию, maintainer, подпись и поддерживаемые архитектуры нужно утвердить перед публикацией.

## F06-T03 — Podman Containerfile и Compose

- `deploy/image/Containerfile` собирает runtime-образ из уже собранного host binary и готовых ресурсов. Перед `podman build` нужно выполнить `make build`; образ содержит binary, Vite assets, SQL migrations и безопасные примеры конфигурации.
- Контейнер запускается от UID/GID `10001:10001`, с read-only root filesystem, временным `/tmp`, сброшенными Linux capabilities и `no-new-privileges`. `XDG_CONFIG_HOME=/var/lib` направляет конфигурацию и документы в `/var/lib/sketchbox`, который смонтирован из именованного volume `sketchbox-data`.
- Приложение по умолчанию привязывает HTTP к `127.0.0.1`. Compose задаёт внутри контейнера `SKETCHBOX_LISTEN_HOST=0.0.0.0`, поскольку публикация порта требует доступного container interface; на хосте Compose публикует порт только как `127.0.0.1:${SKETCHBOX_HOST_PORT:-8080}:8080`. Override принимается backend только при точном значении `0.0.0.0`; обычный запуск без него остаётся loopback-only.
- Compose использует rootless-совместимый `network_mode: pasta` вместо host network. Порт остаётся явно опубликованным на loopback. Конфигурация проверена standalone provider `podman-compose` 1.3.0 с Podman 5.4.2; runtime приёмка выполнена на Linux с rootless Podman и временным VFS storage, чтобы обойти ограничения managed workspace. Стандартный provider `podman compose` и другие ОС отдельно не проверялись.
- Имя `sketchbox-data` относится к управляемому Podman volume: `podman-compose down` сохраняет его, а `podman-compose down --volumes` удаляет. Настройки пути данных через Compose не предусмотрено; backup/экспорт остаются отдельными операциями приложения и Podman.
- Первичные источники: [Podman run options](https://docs.podman.io/en/stable/markdown/podman-run.1.html) описывают публикацию портов и rootless networking; [podman-compose](https://github.com/containers/podman-compose) — standalone Compose provider. Валидация конкретной локальной версии записана в QA.

## F06-T04 — установка, каталоги данных, экспорт и Nginx

- Первоначальная проверка F06-T02 собрала native amd64 `.deb` `dist/deb/s/sketchbox/sketchbox_0.0.1.0-1_amd64.deb`; `make deb` требует `deb-builder` v1.2.0 и `dpkg-deb`. Пакет устанавливает `/usr/bin/sketchbox`, не создаёт systemd unit и не запускает сервис автоматически. Нативный `make build` на Linux/macOS/Windows создаёт бинарник в корне checkout; подтверждён build только на Linux.
- `documents.DefaultDataDir` использует `os.UserConfigDir()/sketchbox`. В этой папке лежат `pages/*.json` и производный `index.sqlite`; JSON является источником истины, индекс восстанавливается из JSON. `config.unic` находится рядом. `-config` меняет только путь к конфигурации; хранилище выбирается через системную конфигурационную директорию и окружение.
- Go `os.UserConfigDir` возвращает для Unix `XDG_CONFIG_HOME` либо `$HOME/.config`, для macOS `$HOME/Library/Application Support`, для Windows `%AppData%`; в контейнере F06-T03 `XDG_CONFIG_HOME=/var/lib` и volume закреплён в `/var/lib/sketchbox`. Источник: [Go os.UserConfigDir](https://pkg.go.dev/os#UserConfigDir).
- `sketchbox export -o <path> <page-id>` экспортирует одну сохранённую страницу в versioned JSON; CLI открывает default store и поэтому должен запускаться с тем же пользователем/окружением, что и сервис. Экспорт не меняет страницу; destination directory должен существовать и путь не может быть внутри `pages/` или заменять файлы SQLite index.
- `deploy/nginx/sketchbox.conf` предполагает Nginx и Sketchbox на одном хосте. TLS заканчивается в Nginx на loopback `127.0.0.1:8443`, upstream остаётся `http://127.0.0.1:8080`. Сертификат и ключ поступают извне и не входят в репозиторий.
- UI открывает `/api/rpc` как WebSocket и сервер разрешает только `http://127.0.0.1:<port>` и `http://localhost:<port>`; MCP `/mcp` имеет тот же allowlist. Пример Nginx переписывает Origin только на этих двух проксируемых endpoints к `http://127.0.0.1:8080`. Loopback-only gateway соответствует отсутствию авторизации; публичная публикация потребует отдельной авторизации и настройки доверенных origins и не входит в текущий продукт.
- Первичные источники: [Nginx WebSocket proxying](https://nginx.org/en/docs/http/websocket.html) требует явно проксировать `Upgrade`/`Connection` и документирует idle timeout; [Nginx proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) описывает `proxy_buffering off`; [Nginx HTTPS configuration](https://nginx.org/en/docs/http/configuring_https_servers.html) документирует TLS listener и certificate/key paths.
- Актуальный пакет, пересобранный после добавления инструкций, имеет файл `sketchbox_0.0.1.0-3_amd64.deb` и control version `0.1.0-3`; имя output-файла включает epoch, поэтому README выбирает новейший артефакт из каталога по mtime.
