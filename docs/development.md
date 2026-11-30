# Разработка

## Требования

- Go 1.26.11 или новее;
- GNU Make;
- Node.js и pnpm 12.18.0;
- C toolchain для CGO и SQLite.

Сборка и запуск проверены на Linux. Проверки нативной сборки и запуска на macOS и Windows выполняются отдельно.

## Сборка и локальный запуск

```sh
make build
make run
make lint
make tests
```

- `make build` устанавливает frontend-зависимости по lockfile, проверяет TypeScript, собирает Vite assets и Go-бинарник со встроенным UI.
- `make run` запускает файловый watcher. При старте и изменениях поддерживаемых исходников он вызывает `make build` и перезапускает Sketchbox. Изменения группируются с задержкой в 5 секунд.
- Без `ARGS` команда запуска использует `config/config.dev.unic` (порт `18080`). Для другого файла: `make run ARGS="-config ./config.unic"`.
- `make lint` и `make tests` вызывают соответствующие цели `goppy`.

Для конфигурации и параметров запуска см. [configuration.md](configuration.md).
