# Sketchbox

Локальный редактор статичных wireframe-прототипов. Авторизация не требуется; HTTP-сервис слушает только loopback. Прототипы можно читать через MCP Streamable HTTP.

## Требования для сборки из исходников

- Go 1.26.11 или новее;
- GNU Make;
- Node.js и pnpm 12.18.0 (эта версия указана в `web/package.json`).
- C toolchain для CGO и SQLite: development tools на Linux, Xcode Command Line Tools на macOS, GCC на Windows.

Для сборки Debian-пакета на Linux amd64 дополнительно нужны `deb-builder` v1.2.0 и `dpkg-deb`. Установить упаковщик можно командой `go install github.com/osspkg/deb-builder/cmd/deb-builder@v1.2.0`.

Проверено на Linux с Go 1.26.11, GNU Make 4.4.1, Node.js 26.13.0 и pnpm 12.18.0. Сборка на macOS и Windows ещё не проверялась.

## Команды

```sh
make frontend-build
make backend-build
make build
make run
make deb
```

- `make frontend-build` устанавливает зависимости по lockfile и собирает Vite assets в `internal/webui/assets/dist`.
- `make backend-build` собирает Go-программу нативно в корень репозитория (`sketchbox` или `sketchbox.exe`). Если Vite assets ещё не собраны, бинарник отдаёт встроенную fallback-страницу.
- `make build` сначала собирает frontend, затем backend; итоговый бинарник содержит UI, каталог компонентов и SQLite-миграции и запускается без Node.js.
- `make run` собирает frontend и запускает сервис из исходников в foreground. Остановка — `Ctrl+C`.
- `make deb` собирает `.deb` для нативной Linux amd64 и складывает его в `dist/deb/s/sketchbox/`. Пакет содержит бинарник, Vite assets, SQL migrations, README и безопасный пример конфигурации; runtime использует ресурсы, встроенные в бинарник.

## Запуск через Podman

Соберите frontend и бинарник, затем образ:

```sh
make build
podman build -f deploy/image/Containerfile -t localhost/sketchbox:local .
```

Запустите Compose из каталога `deploy` с установленным `podman-compose`:

```sh
cd deploy
podman-compose -f compose.yaml up -d
```

Редактор будет доступен по адресу <http://127.0.0.1:8080>. Можно выбрать другой локальный порт через `SKETCHBOX_HOST_PORT=18080 podman-compose -f compose.yaml up -d`. Compose публикует порт только на `127.0.0.1`; документы и конфигурация контейнера находятся в именованном volume `sketchbox-data`, смонтированном в `/var/lib/sketchbox`. Остановка `podman-compose -f compose.yaml down` сохраняет volume.

После `make build` запустите `./sketchbox` (на Windows — `sketchbox.exe`) и откройте <http://127.0.0.1:8080>.

Экспортируйте сохранённую страницу в отдельный JSON-файл по её ID:

```sh
./sketchbox export --output ./page.json <page-id>
```

Также доступен короткий флаг `-o`. Команда атомарно записывает версионированный документ и не меняет сохранённую страницу; путь назначения должен находиться вне внутренней папки `pages`.

## Конфигурация

Файл конфигурации необязательный. По умолчанию приложение ищет `sketchbox/config.unic` внутри каталога, возвращаемого `os.UserConfigDir()`. Если файла нет, используется порт `8080`, MCP включён. Пример безопасной конфигурации находится в `config/config.example.unic`.

Конфигурация позволяет менять порт и отключать MCP. Сервис всегда привязывается к `127.0.0.1`; допустимый порт — от 1 до 65535. Чтобы отключить MCP endpoint, укажите `mcp_enabled false;`. Открытый редактор также может отключить MCP до следующего запуска. Чтобы выбрать другой файл:

```sh
make run ARGS="-config /path/to/config.unic"
```

Путь `-config`, который указан явно, должен существовать и содержать корректный UNIC.

## MCP

При стандартном порте MCP Streamable HTTP endpoint доступен локальному клиенту по адресу <http://127.0.0.1:8080/mcp>. Доступны tools чтения `list_pages`, `get_page`, `get_component_catalog`, создания страницы `create_page` и атомарного изменения дерева `mutate_page`. Origin браузерного клиента ограничен локальными адресами `127.0.0.1` и `localhost` на настроенном порту; MCP-клиент без заголовка Origin также может подключиться.
