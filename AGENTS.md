# Работа с дорожной картой

- Начинай с docs/roadmap/ARCHITECTURE.md и выбери одну незавершённую задачу, чьи зависимости выполнены.
- Перед изменениями прочитай TASK.md, CONTEXT.md и QA.md выбранной функции, затем проверь смежные пакеты и применимые инструкции.
- Выполняй ровно одну выбранную задачу за запрос. Не переходи к реализации, пока пользователь не выбрал задачу.
- После работы обнови статус этой задачи, CONTEXT.md с принятыми решениями и QA.md с точными выполненными проверками и их результатами.
- Не отмечай проверку пройденной, если она не запускалась. Различай сборку, статический анализ, тесты и runtime-проверки.
- Коммить только файлы выбранной задачи и её roadmap-записи. Формат сообщения: <TASK-ID>: <краткое название>.
- Сохраняй существующий go.mod и согласованные зависимости. Не добавляй прямые зависимости вне разрешённого набора без отдельного согласования.
- Поддерживай README и эту инструкцию в актуальном состоянии с проверенными командами сборки и запуска; не добавляй неподтверждённые команды.

## Текущие цели Makefile

Цели ниже сверены с исходниками на 2026-11-30, но после обновления Makefile не запускались.

- `make build` — устанавливает frontend-зависимости, собирает Vite assets и Go-бинарник со встроенным UI.
- `make run` — запускает `cmd/sketchbox-devwatch`; watcher вызывает `make build` при старте и перезапускает Sketchbox после изменений исходников. По умолчанию передаёт `-config config/config.dev.unic`.
- `make deb` — вызывает `make build` и собирает Debian-пакет только для native amd64; нужны `dpkg-deb` и `deb-builder` v1.2.0.
- `make lint` и `make tests` — запускают `goppy lint` и `goppy test` соответственно.

## Ранее проверенные локальные команды

Проверено на Linux 2026-11-27 с Go 1.26.11, GNU Make 4.4.1, Node.js 26.13.0 и pnpm 12.18.0. macOS и Windows этими командами не проверялись.

- `make build` — последовательно собирает frontend и Go-бинарник со встроенными Vite assets.
- Прямой запуск Go-бинарника без `-config` читает `os.UserConfigDir()/sketchbox/config.unic`; при отсутствии файла использует порт 8080 и адрес `127.0.0.1`. Адрес можно изменить параметром `listen_host`.
- `GOCACHE=/tmp/sketchbox-gocache go test ./...` и `GOCACHE=/tmp/sketchbox-gocache go vet ./...` — успешно на Linux.

## Дополнительная проверка F06-T02

- `make deb` теперь собирает полный frontend/backend build и amd64 Debian-пакет через `deb-builder`; для этого нужны `dpkg-deb` и `deb-builder` v1.2.0.
- В managed workspace полный target останавливается на `pnpm install --frozen-lockfile` с `ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK` из-за read-only store lock. Frontend build и catalog export проходят отдельно; после них проверен packaging stage через `make -o frontend-build deb`.
- Проверка пакета подтверждает payload и метаданные, но не заменяет установку и запуск в disposable Debian-среде; runtime acceptance ещё не выполнялась.

## Проверка F06-T03 — Podman

- Сначала `make build`, затем `podman build -f deploy/image/Containerfile -t localhost/sketchbox:local .`; Containerfile копирует готовый binary и собранные ресурсы.
- Проверенная Compose-команда: из `deploy` выполнить `podman-compose -f compose.yaml config`, затем `podman-compose -f compose.yaml up -d`; остановка — `podman-compose -f compose.yaml down`. `down` сохраняет именованный volume; `down --volumes` удаляет данные.
- Compose использует rootless `pasta`, порт хоста привязывается к loopback, данные приложения хранятся в `/var/lib/sketchbox`. Host override `SKETCHBOX_LISTEN_HOST=0.0.0.0` предназначен для контейнера; при отсутствии `listen_host` backend использует `127.0.0.1` по умолчанию.
- Runtime проверка F06-T03 прошла на Linux с Podman 5.4.2 и podman-compose 1.3.0. В managed workspace потребовались временные каталоги Podman runtime/storage; для обычной настройки использовать provider по выбору пользователя и учитывать, что `podman compose` передаёт вызов установленному внешнему Compose provider.

## Документация F06-T04 — установка и gateway

- Default data root — `os.UserConfigDir()/sketchbox`: Linux использует `XDG_CONFIG_HOME` или `~/.config`, macOS — `~/Library/Application Support`, Windows — `%AppData%`; контейнер F06-T03 — `/var/lib/sketchbox`.
- `sketchbox export -o <path> <page-id>` использует тот же default store, что и сервис. При смене data root сохраняйте одинаковое окружение для сервиса и CLI; `-config` меняет только UNIC-файл.
- Debian install path у build может получить новую revision. README выбирает последний `sketchbox_*_amd64.deb` из `dist/deb/s/sketchbox/`; фактический package install в managed workspace не прошёл из-за запрета `sudo` (`no new privileges`), и его нельзя считать проверенным.
- `deploy/nginx/sketchbox.conf` проверен через `nginx -t` в disposable `nginx:stable-alpine` container. Он завершает TLS на `127.0.0.1:8443`, upstream `127.0.0.1:8080`; Nginx host runtime и proxy end-to-end не проверялись. Не менять loopback bind для сервиса без отдельного решения по авторизации.

## Follow-up outside the current goal — F06-T01 native OS matrix

- The current roadmap goal covers the verified Linux native build and local UI run recorded in F06-T01/F01-T02 QA.
- Native builds and UI startup on macOS and Windows are separate checks outside this goal. Do not report the cross-platform matrix as verified until native acceptance runs on both systems; Linux cross-builds do not replace them.
