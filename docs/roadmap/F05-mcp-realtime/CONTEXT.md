# Контекст F05 — MCP и синхронизация

Дата: 2026-11-27.

- Пользователь выбрал Streamable HTTP на localhost внутри того же Go-сервиса. UI и MCP используют общий прикладной сервис и один документный revision stream.
- MCP-операции применяются сразу; UI показывает MCP-активность и предоставляет Undo. Подтверждение каждого вызова не требуется.
- Инструменты должны покрывать чтение каталога/страниц и создание, изменение, перемещение и удаление узлов. Мутация атомарна, ревизия монотонна, stale expectedRevision приводит к conflict.
- Официальный MCP transport specification: https://modelcontextprotocol.io/specification/2025-11-25/basic/transports. Она определяет Streamable HTTP и предупреждает о DNS rebinding: Origin должен проверяться, локальный сервер следует привязать к localhost. Спецификация рекомендует аутентификацию HTTP, но пользователь прямо потребовал отсутствие авторизации; это зафиксированное отклонение.
- Официальная MCP tools specification: https://modelcontextprotocol.io/specification/2025-11-25/server/tools. UI должен показывать, какие tools доступны и когда они вызываются; предусмотрена human-in-the-loop модель. Sketchbox использует видимую активность, отключение MCP и Undo без подтверждения каждого вызова.
- go.osspkg.com/mcp: https://pkg.go.dev/go.osspkg.com/mcp. Документированы MCP 2025-11-25, Streamable HTTP, middleware и типизированные tools. API локально установленной версии проверен в F05-T01.
- github.com/coder/websocket: https://pkg.go.dev/github.com/coder/websocket. Реализует RFC 6455, поддерживает context-aware I/O, JSON helper package и настройки Origin. WebSocket не является аутентификацией.
- Все входы UI/MCP проверяются go.osspkg.com/validate. Структурные проверки у транспорта, domain invariants у application service. После проверки и записи формируется WebSocket event.
- Предположение: undo-стек доступен до завершения процесса; долговременное version history не запрошено.

## F05-T01 — read-only MCP

- MCP Streamable HTTP встроен в тот же Go HTTP-сервер по `POST/GET /mcp`; listener остаётся `127.0.0.1:<port>`. Использована библиотека `go.osspkg.com/mcp` версии `v0.1.2`, доступная локально при реализации.
- Разрешены точные Origin локального UI `http://127.0.0.1:<port>` и `http://localhost:<port>`. Любой другой непустой Origin отклоняет MCP transport; запросы локальных MCP клиентов без Origin разрешены.
- MCP включён по умолчанию. `mcp_enabled false;` в UNIC-конфиге отключает endpoint; его маршрут отвечает 404. Авторизация не включена по согласованному требованию.
- Реализованы read-only tools `list_pages`, `get_page` и `get_component_catalog`. Список и документы читаются через общий `sketch.Controller`; все tools помечены `readOnlyHint`.
- Каталог UI — источник истины. `make export-component-catalog` компилирует TypeScript-модуль через установленный TypeScript CLI и пишет JSON snapshot в `internal/services/componentcatalog/catalog.json`; `make frontend-build` обновляет snapshot перед Go-сборкой. Snapshot встраивается в бинарник через `go:embed`.
- MCP handshake, фактический `tools/list`/`tools/call`, запрет неподходящего Origin и реакция на отключение требуют отдельной runtime-проверки; в этом шаге проверены компиляция и статические контракты.

## F05-T02 — атомарные мутации

- Добавлены `create_page` и `mutate_page`. Второй принимает упорядоченный пакет до 100 операций `add`, `update`, `move`, `delete`; add требует caller-generated `nodeId` и `componentType`, move сохраняет всё поддерево, delete удаляет узел со всеми потомками.
- `update` принимает массив типизированных свойств (для каждого задаётся ровно одно строковое, числовое или boolean-значение) и/или полную замену `layout`. `add` начинает с каталожных defaults и накладывает переданные свойства. Для свободного родителя сервер дополняет недостающие размеры и позицию; для Auto Layout родителя очищает `x/y`.
- `mutate_page` требует `pageId` и ненулевой `expectedRevision`. Операции применяются к загруженной копии; только после успеха всех операций вызывается общий `Controller.SavePage`, поэтому пакет пишет один документ и повышает revision один раз. При stale revision возвращается структурированный `conflict` и текущая revision; при ошибке валидации пакет не сохраняется.
- Общий `SavePage` проверяет документы через `Page.Validate`, затем проверяет типы компонентов, допустимые props, варианты select, числовые границы и возможность компонента содержать дочерние элементы по тому же snapshot каталога. UI API и MCP используют одну проверку.
- Если JSON уже сохранён, но SQLite index не обновился, tool возвращает успешную страницу с `indexStale=true`, чтобы клиент не повторил уже выполненную мутацию.

## F05-T03 — UI JSON-RPC и realtime-события

- Go-композиция создаёт один `sketch.Controller` и один `EventHub`, которые передаются HTTP API, MCP и WebSocket `/api/rpc`. `CreatePageFrom` и `SavePageFrom` публикуют событие только после сохранения JSON; MCP tools помечают автора `mcp`, изменения браузера — `ui`.
- UI использует `page/subscribe` для получения документа и открытия потока, `page/save` для сохранения и `page/unsubscribe` для остановки подписки. Подписка создаётся до чтения snapshot, чтобы запись между загрузкой и подпиской не потерялась. Успешные записи рассылаются как notification `page/changed` с типом события, источником и документом.
- Переданные из UI страницы повторно проходят общую валидацию документа и каталога. JSON-RPC envelope проверяется через `go.osspkg.com/validate`, параметры имеют строгую JSON-форму, а `page/save` использует Store revision guard. Для stale revision возвращается JSON-RPC `-32009` с понятным сообщением и актуальной страницей.
- WebSocket принимает только локальные Origin `http://127.0.0.1:<port>` и `http://localhost:<port>`, ограничивает сообщения 64 MiB и отдельные записи ответа десятью секундами. EventHub держит до 16 событий на подписчика; при переполнении соединение закрывается, а UI переподключается и загружает свежий snapshot.
- UI показывает состояние WebSocket, автоматически переподключается с возрастающей задержкой и применяет только документы с более высокой revision. Если сохранение сталкивается с чужой revision, интерфейс сохраняет актуальную страницу и сообщает, что последнее действие не применено.
- F05-T03 использует `github.com/coder/websocket v1.8.15`, библиотека входит в заранее разрешённый список. Реальный браузерный обмен и MCP-to-UI runtime-проверка не выполнялись в этой задаче.
