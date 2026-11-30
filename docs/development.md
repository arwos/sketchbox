# Разработка

## Требования

- Go 1.26.11 или новее;
- GNU Make;
- Node.js и pnpm 12.18.0;
- C toolchain для CGO и SQLite.

Сборка и запуск проверены на Linux. Проверки нативной сборки и запуска на macOS и Windows выполняются отдельно.

## Сборка и локальный запуск

```sh
make frontend-build
make backend-build
make build
make run
```

- `make frontend-build` устанавливает frontend-зависимости по lockfile и создаёт production assets.
- `make backend-build` собирает Go-бинарник `sketchbox` (на Windows — `sketchbox.exe`). Если frontend assets ещё не собраны, бинарник содержит fallback-страницу.
- `make build` собирает frontend, затем Go-бинарник со встроенными Vite assets.
- `make run` собирает frontend и запускает сервис в foreground.

Для конфигурации и параметров запуска см. [configuration.md](configuration.md).
