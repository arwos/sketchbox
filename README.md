# Sketchbox

Локальный редактор статичных wireframe-прототипов. Авторизация не требуется; HTTP-сервис слушает только loopback. Текущий интерфейс — стартовый каркас редактора.

## Требования для сборки из исходников

- Go 1.26.11 или новее;
- GNU Make;
- Node.js и pnpm 12.18.0 (эта версия указана в `web/package.json`).

Проверено на Linux с Go 1.26.11, GNU Make 4.4.1, Node.js 26.13.0 и pnpm 12.18.0. Сборка на macOS и Windows ещё не проверялась.

## Команды

```sh
make frontend-build
make backend-build
make build
make run
```

- `make frontend-build` устанавливает зависимости по lockfile и собирает Vite assets в `internal/webui/assets/dist`.
- `make backend-build` собирает Go-программу в корень репозитория (`sketchbox` или `sketchbox.exe`). Если Vite assets ещё не собраны, бинарник отдаёт встроенную fallback-страницу.
- `make build` сначала собирает frontend, затем backend; итоговый бинарник содержит UI и запускается без Node.js.
- `make run` собирает frontend и запускает сервис из исходников в foreground. Остановка — `Ctrl+C`.

После `make build` запустите `./sketchbox` (на Windows — `sketchbox.exe`) и откройте <http://127.0.0.1:8080>.

## Конфигурация

Файл конфигурации необязательный. По умолчанию приложение ищет `sketchbox/config.unic` внутри каталога, возвращаемого `os.UserConfigDir()`. Если файла нет, используется порт `8080`. Пример безопасной конфигурации находится в `config/config.example.unic`.

Сейчас конфигурация позволяет менять только порт. Сервис всегда привязывается к `127.0.0.1`; допустимый порт — от 1 до 65535. Чтобы выбрать другой файл:

```sh
make run ARGS="-config /path/to/config.unic"
```

Путь `-config`, который указан явно, должен существовать и содержать корректный UNIC.
