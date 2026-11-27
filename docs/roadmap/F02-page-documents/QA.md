# QA F02 — Документы и хранение

## Планируемые сценарии

- Round-trip JSON сохраняет ID, порядок и вложенность детей.
- Пустой документ, неизвестный component type, неверные размеры, повреждённый JSON и неподдерживаемая schemaVersion не вызывают частичной записи.
- Перезапуск восстанавливает последнюю целую версию; SQLite-индекс пересоздаётся из страниц.
- Ошибки прав доступа или нехватка места показываются UI и не отмечают несохранённый документ сохранённым.
- Экспорт одного документа сохраняет его содержимое и не меняет timestamps/revision исходной страницы.

## F02-T01 — модель и сериализация

- PASS `gofmt -w internal/services/documents/model.go` — форматирование применено.
- PASS `go vet ./...` — exit code 0.
- PASS `go build ./...` — exit code 0; только компиляция пакетов.
- PASS `git diff --check` — пробелов и конфликтных маркеров нет.
- NOT RUN — поведенческие проверки round-trip, вложенности, невалидного layout и неподдерживаемой версии. Автоматизированные тесты не добавлялись и не запускались.
- Ограничение окружения: Go сообщил, что не может обновить stat cache в read-only `/home/user/.gvm/.cache/pkg/cache/download`; команды `go vet` и `go build` при этом завершились с кодом 0.

## F02-T02 — JSON-хранилище

- PASS `gofmt -w internal/services/documents/model.go internal/services/documents/store.go internal/services/documents/replace_unix.go internal/services/documents/replace_windows.go` — форматирование применено.
- PASS `go mod tidy` — зависимости согласованы, `golang.org/x/sys v0.50.0` записана как разрешённая прямая зависимость для Windows replace API.
- PASS `go vet ./... && go build ./...` — exit code 0 на Linux.
- PASS `GOOS=windows GOARCH=amd64 go build ./...` — Windows-код с `MoveFileEx` компилируется.
- PASS `GOOS=darwin GOARCH=amd64 go build ./...` и `GOOS=darwin GOARCH=arm64 go build ./...` — macOS-варианты компилируются.
- PASS `git diff --check` — whitespace/conflict check.
- NOT RUN — автоматические проверки Create/Update/Load, revision conflict, restart recovery, file-size limit и сохранения старой версии при ошибке записи. Автоматизированные тесты не добавлялись и не запускались.
- NOT RUN — native runtime проверки на macOS и Windows. Кросс-сборка подтверждает только компиляцию платформенных файлов.
- Ограничение окружения: Go сообщал о невозможности обновить stat cache в read-only `/home/user/.gvm/.cache/pkg/cache/download`; все перечисленные build/vet команды завершились с кодом 0.

## F02-T03 — SQLite-индекс

- PASS `go env CGO_ENABLED` — `1`; PASS `gcc --version` — GCC 14.2.0 доступен.
- PASS `go mod tidy` — `github.com/mattn/go-sqlite3 v1.14.53` записан как разрешённая прямая зависимость.
- PASS `gofmt -w internal/services/documents/model.go internal/services/documents/store.go internal/services/documents/index.go` — форматирование применено.
- PASS `go vet ./... && go build ./...` — exit code 0 на Linux; компиляция использует CGO.
- PASS `git diff --check` — whitespace/conflict check.
- NOT RUN — runtime-проверки list/search, reopen, удаления SQLite-файла, повреждения базы, рассогласованного индекса, JSON-неизменности и отказа транзакции. Автоматизированные тесты не добавлялись и не запускались.
- Ограничение окружения: Go вывел предупреждение о невозможности обновить stat cache в read-only `/home/user/.gvm/.cache/pkg/cache/download`, но `go vet` и `go build` завершились с кодом 0.

## F02-T04 — CLI-экспорт страницы

- PASS `gofmt -w cmd/sketchbox/main.go internal/commands/export/command.go internal/services/documents/export.go` — форматирование применено.
- PASS `GOCACHE=/tmp/sketchbox-gocache go vet ./...` — exit code 0.
- PASS `GOCACHE=/tmp/sketchbox-gocache go build ./...` — exit code 0 на Linux.
- PASS `git diff --check` — whitespace/conflict check.
- NOT RUN — runtime-экспорт реальной страницы, повторное чтение через `UnmarshalPage`, проверка отсутствия изменений исходного JSON/revision и ошибок пути/ID. Автоматизированные тесты не добавлялись и не запускались.
- Ограничение окружения: `go build` напечатал нефатальное предупреждение о read-only stat cache в `/home/user/.gvm/.cache/pkg/cache/download`; команда завершилась с кодом 0.

## Остальные сценарии F02

Автосохранение, восстановление после перезапуска, SQLite, атомарная запись, экспорт и связанные с ними проверки относятся к F02-T02–T04 и не выполнялись в F02-T01.
