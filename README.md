# Sketchbox

Локальный редактор статичных wireframe-прототипов для людей и AI-агентов. Страницы сохраняются в JSON и доступны для редактирования через веб-интерфейс и MCP. По умолчанию сервис слушает только `127.0.0.1`; авторизация не требуется.

Инструкции по разработке и развёртыванию: [сборка из исходников](docs/development.md), [пакет Debian и Podman](docs/deployment.md).

## Интерфейс

Прототип страницы входа в проекте «Тестовые»:

![Прототип страницы входа в Sketchbox](docs/images/sketchbox-interface.png)

## Технологии

| Область | Технологии |
| --- | --- |
| UI | React, TypeScript, Tailwind CSS, Vite |
| Backend | Go |
| Хранение | JSON-документы и SQLite-индекс |
| API | HTTP, WebSocket, JSON-RPC 2.0, MCP Streamable HTTP |
| Встраивание UI | Vite assets встраиваются в Go-бинарник |

## CLI и MCP

### CLI

- `sketchbox [-config <path>]` — запустить сервис.
- `sketchbox export -o <path> <page-id>` — экспортировать страницу в JSON.
- `sketchbox service install|uninstall` — установить или удалить пользовательский systemd-сервис и ярлык приложения в Linux.

### MCP

MCP endpoint: <http://127.0.0.1:8080/mcp>.

- Проекты: `list_projects`, `create_project`.
- Страницы: `list_pages`, `get_page`, `create_page`, `mutate_page`.
- Каталог: `get_component_catalog`.
- Prompt: `implement_page`.
- Resource: `sketchbox://guide/authoring`.

`mutate_page` добавляет, изменяет, перемещает и удаляет компоненты и группы. Подробности — в [руководстве по конфигурации](docs/configuration.md) и [MCP authoring guide](internal/transport/handlers/mcp/authoring.md).

## Пример конфигурации и запуска

Создайте `config.unic`:

```unic
port 8080;
listen_host "127.0.0.1";
mcp_enabled true;
# allowed_origins ["http://localhost:8080"];
```

Запустите бинарник с этим файлом:

```sh
./sketchbox -config ./config.unic
```

Полный список настроек и правила `Origin` описаны в [docs/configuration.md](docs/configuration.md).

## Каталоги данных

Папка данных `sketchbox` находится в системном каталоге конфигурации текущего пользователя:

| ОС | Путь |
| --- | --- |
| Linux | `${XDG_CONFIG_HOME:-$HOME/.config}/sketchbox` |
| macOS | `$HOME/Library/Application Support/sketchbox` |
| Windows | `%AppData%\sketchbox` |
| Podman Compose | `/var/lib/sketchbox` внутри контейнера |

`pages/` содержит JSON-документы — источник истины. `index.sqlite` — производный индекс, который можно восстановить из документов. `config.unic` хранится в той же папке. Остановка сервиса перед резервным копированием всей папки `sketchbox` сохраняет согласованный снимок данных.

## Лицензия

Sketchbox распространяется по лицензии [GNU GPL-3.0](LICENSE). Сторонние зависимости сохраняют собственные лицензии.
