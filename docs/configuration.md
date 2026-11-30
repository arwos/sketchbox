# Конфигурация

Файл конфигурации необязательный. По умолчанию Sketchbox ищет `config.unic` в `sketchbox` внутри `os.UserConfigDir()`. Если файла нет, используются значения по умолчанию. Явно указанный файл должен существовать; параметр `-config` меняет путь к настройкам, но не каталог данных.

## Параметры

| Параметр | Значение по умолчанию | Описание |
| --- | --- | --- |
| `port` | `8080` | HTTP-порт от 1 до 65535. |
| `listen_host` | `127.0.0.1` | IP-адрес прослушивания, IPv4 или IPv6. |
| `mcp_enabled` | `true` | Начальное состояние MCP endpoint. Переключение MCP из UI действует до перезапуска. |
| `allowed_origins` | пустой список | Точные browser origins, разрешённые для MCP и WebSocket. |

Пример:

```unic
port 8080;
listen_host "127.0.0.1";
mcp_enabled true;
allowed_origins ["http://localhost:8080", "http://127.0.0.1:8080"];
```

Пустой `allowed_origins` позволяет MCP-клиентам подключаться без заголовка `Origin`; запросы с непустым `Origin` отклоняются. WebSocket принимает same-origin соединения, а настроенный список разрешает указанные дополнительные origins. Для каждого адреса указывайте схему и порт.

В Podman Compose переменная `SKETCHBOX_LISTEN_HOST=0.0.0.0` задаёт адрес внутри контейнера, если `listen_host` не указан. Compose публикует порт хоста только на loopback.

## Запуск с отдельным файлом

```sh
./sketchbox -config ./config.unic
```

Для `make run` передайте тот же аргумент:

```sh
make run ARGS="-config ./config.unic"
```

## Nginx и browser Origin

Пример [deploy/nginx/sketchbox.conf](../deploy/nginx/sketchbox.conf) переписывает `Origin` на `http://127.0.0.1:8080`. Чтобы MCP и WebSocket принимали такие запросы, добавьте это значение в `allowed_origins`:

```unic
allowed_origins ["http://127.0.0.1:8080"];
```

При изменении порта Sketchbox обновите upstream, `Origin` в Nginx и значение `allowed_origins`.
