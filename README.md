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

## Установка

Чтобы собрать Debian-пакет, установите `deb-builder` и `dpkg-deb`, затем выполните `make deb`. Команда печатает полный путь к amd64-пакету в каталоге `dist/deb/s/sketchbox/`. На Debian/Ubuntu установите последнюю созданную версию:

```sh
sudo apt install "./$(ls -t dist/deb/s/sketchbox/sketchbox_*_amd64.deb | head -n 1)"
```

После установки запустите `sketchbox` из терминала. Пакет не устанавливает systemd unit и не включает автозапуск. Для macOS и Windows собирайте бинарник нативно из исходников командой `make build`; Windows-исполняемый файл называется `sketchbox.exe`. Для SQLite нужны C toolchain соответствующей ОС.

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

## Экспорт страницы

ID можно скопировать из адреса открытой страницы (`/pages/<page-id>`). Экспортируйте её в отдельный JSON-файл:

```sh
./sketchbox export -o ./page.json <page-id>
```

Для установленного пакета используйте `sketchbox export -o ./page.json <page-id>`. Команда атомарно записывает версионированный JSON и не меняет исходную страницу. Каталог назначения должен существовать; путь файла должен быть вне внутренней папки `pages` и не совпадать с SQLite-индексом. Запускайте экспорт с тем же пользователем и теми же переменными окружения, что и Sketchbox, чтобы открыть то же хранилище.

## Каталоги данных

Папка данных — `sketchbox` внутри системного каталога конфигурации текущего пользователя:

| ОС | Папка Sketchbox |
| --- | --- |
| Linux | `${XDG_CONFIG_HOME:-$HOME/.config}/sketchbox` |
| macOS | `$HOME/Library/Application Support/sketchbox` |
| Windows | `%AppData%\sketchbox` |
| Podman Compose | `/var/lib/sketchbox` внутри контейнера, в volume `sketchbox-data` |

В корне лежат `config.unic` и производный SQLite-индекс `index.sqlite`; JSON-документы страниц — в `pages/`. Имена JSON-файлов вычисляются из ID страницы. JSON — источник истины, отсутствующий или повреждённый индекс можно восстановить из сохранённых документов. В Linux переменная `XDG_CONFIG_HOME` меняет общий корень конфигурации и данных. Флаг `-config` выбирает только файл настроек и не переносит данные; UNIC позволяет менять порт и отключать MCP.

Для резервной копии остановите Sketchbox и скопируйте всю папку `sketchbox`. JSON-файлы в `pages/` содержат страницы; `index.sqlite` можно восстановить при следующем запуске. Для отдельной копии одной страницы используйте CLI export.

## Конфигурация

Файл конфигурации необязательный. По умолчанию приложение ищет `sketchbox/config.unic` внутри каталога, возвращаемого `os.UserConfigDir()`. Если файла нет, используется порт `8080`, MCP включён. Пример безопасной конфигурации находится в `config/config.example.unic`.

Конфигурация позволяет менять порт и IP прослушивания, задавать начальное состояние MCP и необязательный список `allowed_origins` для браузерных MCP- и WebSocket-клиентов. Если `listen_host` не задан, используется `127.0.0.1`; допустимы IPv4- и IPv6-адреса. Если список `allowed_origins` не задан, MCP принимает запросы без заголовка `Origin`; для браузерного клиента укажите его точный origin, например `allowed_origins ["http://localhost:8080"];`. Допустимый порт — от 1 до 65535. Чтобы запускать MCP выключенным, укажите `mcp_enabled false;`. Тумблер в открытом редакторе меняет состояние MCP до следующего запуска и не изменяет конфигурационный файл. Чтобы выбрать другой файл:

```sh
make run ARGS="-config /path/to/config.unic"
```

Путь `-config`, который указан явно, должен существовать и содержать корректный UNIC.

## MCP

При стандартном порте MCP Streamable HTTP endpoint доступен локальному клиенту по адресу <http://127.0.0.1:8080/mcp>. Доступны tools чтения `list_pages`, `get_page`, `get_component_catalog`, создания страницы `create_page` и атомарного изменения дерева `mutate_page`. Для браузерных клиентов добавьте точные адреса в `allowed_origins`; без этой настройки MCP принимает клиентов без заголовка `Origin`.

## Nginx TLS gateway

Пример [deploy/nginx/sketchbox.conf](deploy/nginx/sketchbox.conf) завершает TLS в Nginx и проксирует HTTP на Sketchbox на том же компьютере. Замените пути сертификата и ключа в конфигурации и разместите её в Nginx `http` context, например в `conf.d`. Пример слушает только `127.0.0.1:8443`; после настройки локальный адрес — <https://localhost:8443>.

Sketchbox не имеет авторизации и рассчитан на локальный доступ. Оставляйте listener gateway на loopback и не публикуйте порт в локальную сеть или интернет. Nginx переписывает Origin для `/api/rpc` и `/mcp`, чтобы соответствовать локальному allowlist текущего сервиса. Если порт Sketchbox меняется, обновите upstream и эти Origin значения в примере.
