# Контекст F05 — MCP и синхронизация

Дата: 2026-11-27.

- Пользователь выбрал Streamable HTTP на localhost внутри того же Go-сервиса. UI и MCP используют общий прикладной сервис и один документный revision stream.
- MCP-операции применяются сразу; UI показывает MCP-активность и предоставляет Undo. Подтверждение каждого вызова не требуется.
- Инструменты должны покрывать чтение каталога/страниц и создание, изменение, перемещение и удаление узлов. Мутация атомарна, ревизия монотонна, stale expectedRevision приводит к conflict.
- Официальный MCP transport specification: https://modelcontextprotocol.io/specification/2025-11-25/basic/transports. Она определяет Streamable HTTP и предупреждает о DNS rebinding: Origin должен проверяться, локальный сервер следует привязать к localhost. Спецификация рекомендует аутентификацию HTTP, но пользователь прямо потребовал отсутствие авторизации; это зафиксированное отклонение.
- Официальная MCP tools specification: https://modelcontextprotocol.io/specification/2025-11-25/server/tools. UI должен показывать, какие tools доступны и когда они вызываются; предусмотрена human-in-the-loop модель. Sketchbox использует видимую активность, отключение MCP и Undo без подтверждения каждого вызова.
- go.osspkg.com/mcp: https://pkg.go.dev/go.osspkg.com/mcp. Документированы MCP 2025-11-25, Streamable HTTP, middleware и типизированные tools. Проверить актуальные API в F05 до реализации.
- github.com/coder/websocket: https://pkg.go.dev/github.com/coder/websocket. Реализует RFC 6455, поддерживает context-aware I/O, JSON helper package и настройки Origin. WebSocket не является аутентификацией.
- Все входы UI/MCP проверяются go.osspkg.com/validate. Структурные проверки у транспорта, domain invariants у application service. После проверки и записи формируется WebSocket event.
- Предположение: undo-стек доступен до завершения процесса; долговременное version history не запрошено.
