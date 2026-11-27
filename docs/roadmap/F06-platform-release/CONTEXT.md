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

## F06-T02 — Debian package

- `make deb` упаковывает нативную Linux-сборку через разрешённый `deb-builder` v1.2.0 и схему `.deb.yaml` v2. Целевая архитектура сейчас ограничена `amd64`; это проверка текущего host-пакета, не утверждённая матрица релиза.
- Пакет устанавливает бинарник в `/usr/bin/sketchbox`, отдельные копии Vite assets и SQL migrations в `/usr/share/sketchbox`, а README и безопасный пример UNIC-конфигурации — в `/usr/share/doc/sketchbox`. UI и миграции также уже встроены в Go-бинарник; отдельные файлы в пакете оставлены для явного аудита и доступа к ресурсам.
- SQLite driver в бинарнике динамически использует `libc.so.6`; package metadata декларирует `libc6`. Установочные maintainer scripts и автостарт не добавлялись, конфигурационный пример не регистрируется как conffile и не перезаписывает пользовательские настройки.
- Локальный пакет имеет версию `0:0.1.0` (deb-builder сформировал revision `-1`). Maintainer использует зарезервированный `.invalid` адрес; версию, maintainer, подпись и поддерживаемые архитектуры нужно утвердить перед публикацией.
