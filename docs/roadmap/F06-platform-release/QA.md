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

### Оставшиеся проверки F06

Сборка .deb, аудит payload, Podman image/Compose и runtime-сценарии будут записаны после выполнения F06-T02–T04.
