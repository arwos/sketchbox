# Сборка и развёртывание

## Debian-пакет

Для сборки на Linux amd64 нужны `deb-builder` v1.2.0 и `dpkg-deb`:

```sh
go install github.com/osspkg/deb-builder/cmd/deb-builder@v1.2.0
make deb
```

Пакет появляется в `dist/deb/s/sketchbox/`. Установите последнюю собранную версию на Debian/Ubuntu:

```sh
sudo apt install "./$(ls -t dist/deb/s/sketchbox/sketchbox_*_amd64.deb | head -n 1)"
```

Пакет не устанавливает systemd unit и не включает автозапуск. Для пользовательского запуска через systemd на Linux используйте `sketchbox service install`.

## Podman

Соберите приложение и образ из корня репозитория:

```sh
make build
podman build -f deploy/image/Containerfile -t localhost/sketchbox:local .
```

Запустите Compose из каталога `deploy`:

```sh
podman-compose -f compose.yaml up -d
```

Редактор будет доступен на <http://127.0.0.1:8080>. Порт хоста можно изменить через `SKETCHBOX_HOST_PORT`, например:

```sh
SKETCHBOX_HOST_PORT=18080 podman-compose -f compose.yaml up -d
```

Данные хранятся в именованном volume `sketchbox-data`, смонтированном в `/var/lib/sketchbox`. `podman-compose -f compose.yaml down` останавливает контейнер, сохраняя volume; `down --volumes` удаляет данные.

## Nginx TLS gateway

Пример [deploy/nginx/sketchbox.conf](../deploy/nginx/sketchbox.conf) завершает TLS на `127.0.0.1:8443` и проксирует запросы на локальный Sketchbox. Замените пути сертификата и ключа и установите файл в Nginx `http` context, например `conf.d`. Сервис не имеет авторизации; оставляйте gateway доступным только с loopback.

Для Nginx-конфигурации и `allowed_origins` см. [configuration.md](configuration.md#nginx-и-browser-origin).
