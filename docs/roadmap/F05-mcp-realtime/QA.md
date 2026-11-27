# QA F05 — MCP и синхронизация

## Планируемые сценарии

- MCP handshake, tools/list, чтение документа и component catalog.
- Изменить документ MCP-клиентом и проверить обновление в подключённом браузере без reload.
- Проверить add/move/update/delete, пакетную мутацию, expectedRevision и одну ревизию на атомарную операцию.
- Передать неизвестный тип компонента, неправильные единицы, пустой ID, неверные типы и превышающие лимиты значения; документ не должен измениться.
- Подключиться с неподходящим Origin и убедиться в отказе; проверить, что сервер слушает только loopback и MCP можно отключить.
- В UI проверить обозначение MCP-источника, остановку новых MCP-вызовов и Undo для применённого изменения.

## Команды и результаты

- PASS `node web/scripts/export-component-catalog.mjs` — JSON snapshot создан из TypeScript-каталога.
- PASS `pnpm --dir web run build` — TypeScript и Vite production build.
- PASS `pnpm --dir web run export:component-catalog` — штатный pnpm entrypoint snapshot exporter.
- PASS `go generate ./internal/transport/handlers/mcp` — easyjson MCP input/output модели сгенерированы.
- PASS `go build ./cmd/sketchbox` — MCP transport и embedded catalog компилируются. Команда завершилась кодом 0; Go сообщил, что не смог записать stat cache вне workspace.
- PASS `go vet ./...`.
- PASS `pnpm --dir web run lint`.
- PASS `git diff --check`.
- PASS после F05-T02 `pnpm --dir web run build` — TypeScript и Vite production build с общим `acceptsChildren` из каталога.
- PASS после F05-T02 `pnpm --dir web run export:component-catalog` — snapshot содержит capability-флаг для всех 66 компонентов.
- PASS после F05-T02 `go generate ./internal/transport/handlers/mcp` и `go build -o /tmp/sketchbox-build-check ./cmd/sketchbox`.
- PASS после F05-T02 `go vet ./...` и `pnpm --dir web run lint`.
- BLOCKED `make build` — `pnpm install --frozen-lockfile` не смог открыть store operation lock из-за read-only файловой системы. Отдельные frontend build, catalog export и Go build завершились успешно.
- NOT RUN: MCP client handshake, `tools/list`, вызовы read/write tools, проверка конфликтующей revision, атомарности пакета, runtime Origin и `mcp_enabled false`. Также не запускались unit/browser tests.

## F05-T03 — UI JSON-RPC и события документа

- PASS `GOCACHE=/tmp/sketchbox-f05-t03-gocache go build -o /tmp/sketchbox-f05-t03-build ./cmd/sketchbox` — Go binary собран. Go вывел предупреждение, что stat cache вне workspace недоступен для записи; команда завершилась кодом 0.
- PASS `GOCACHE=/tmp/sketchbox-f05-t03-gocache go vet ./...`.
- PASS `pnpm --dir web run build` — TypeScript и Vite production build.
- PASS `pnpm --dir web run lint` — Oxlint.
- PASS `git diff --check`.
- NOT RUN — браузерное подключение к `/api/rpc`, изменение страницы из MCP с открытым UI, stale-revision ответ `-32009`, Origin rejection, переподключение после потери связи и runtime shutdown WebSocket. Автоматические tests не добавлялись и не запускались.
- Для оставшегося runtime-плана F05 выполнить MCP transport/tool сценарии и проверку F05-T04.

## F05-T04 — журнал активности, управление MCP и Undo

- PASS `GOCACHE=/tmp/sketchbox-f05-t04-gocache go build -o /tmp/sketchbox-f05-t04-build ./cmd/sketchbox` — Go binary собран. Go вывел предупреждение о недоступной записи stat cache вне workspace; команда завершилась кодом 0.
- PASS `GOCACHE=/tmp/sketchbox-f05-t04-gocache go vet ./...`.
- PASS `pnpm --dir web run build` — TypeScript и Vite production build.
- PASS `pnpm --dir web run lint` — Oxlint.
- PASS `git diff --check`.
- NOT RUN — runtime MCP disable и проверка 404 после отключения; журнал после вызова MCP; Undo add/update/move/delete; конфликт revision во время Undo; синхронизация статуса в нескольких вкладках. Автоматические tests не добавлялись и не запускались.
- Исправление после runtime-отчёта: пустой список изменений сохраняется как JSON `[]`, а realtime-клиент приводит `null` или отсутствующий `changes` к пустому списку.
- PASS `pnpm --dir web run build` — TypeScript и production Vite build после нормализации activity.
- PASS `GOCACHE=/tmp/sketchbox-fix-gocache go build -o /tmp/sketchbox-fix-build ./cmd/sketchbox` — Go binary собран после frontend build; Go вывел предупреждение о недоступной записи stat cache в read-only GVM cache, команда завершилась кодом 0.
- PASS `git diff --check`.
- NOT RUN — автоматические tests и runtime-повтор создания новой страницы после исправления.

## F05-T05 — тумблер MCP

- PASS `gofmt -w internal/deps/mcp_gate.go internal/deps/http.go internal/transport/handlers/rpcws/handler.go`.
- PASS `pnpm --dir web run build` — TypeScript и production Vite build.
- PASS `pnpm --dir web run lint` — Oxlint.
- PASS `GOCACHE=/tmp/sketchbox-f05-t05-gocache go build -o /tmp/sketchbox-f05-t05-build ./cmd/sketchbox` — Go-бинарник собран; Go не смог записать stat cache в read-only каталог GVM, завершение с кодом 0.
- PASS `git diff --check`.
- NOT RUN — runtime-сценарий: запустить с `mcp_enabled false`, включить MCP тумблером и подключить MCP-клиент; выключить и проверить 404 на `/mcp`; проверить обновление индикатора во второй вкладке и возврат исходного состояния после перезапуска.
- NOT RUN — автоматические tests не добавлялись и не запускались.
