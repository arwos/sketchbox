# Контекст F01 — Локальный каркас

Дата: 2026-11-27.

- Существующий репозиторий содержит только go.mod: module github.com/arwos/sketchbox, go 1.26.11. Сохранить эти значения.
- Пользователь согласовал локальный запуск без авторизации и поддержку Linux, macOS и Windows; UI встраивается в Go.
- React, TypeScript, Tailwind, Vite, pnpm и go.osspkg.com/unic входят в обязательный стек app-prototyping.
- Целевой backend использует internal/deps как composition root; frontend организуется по FSD. Пути описаны в docs/roadmap/ARCHITECTURE.md.
- Vite производит статическую production-сборку, а Go раздаёт её как embedded assets: https://vite.dev/guide/build и https://vite.dev/guide/assets.
- `go.osspkg.com/unic` v1.0.2 — выбранная конфигурационная библиотека. Официальная документация подтверждает `unic.Unmarshal` и `unic` struct tags с default: https://pkg.go.dev/go.osspkg.com/unic.
- Прямые страницы редактора должны восстанавливаться по URL. Использовать History API без нового router-пакета, если реализация не обнаружит разрешённую существующую зависимость.
- CGO/SQLite появляются в F02; обычная сборка для целевых ОС требует toolchain каждой ОС. Не считать текущий Linux-хост проверкой macOS или Windows.
- F01-T02 добавляет `frontend-build`, `backend-build`, `build` и `run`. Полная сборка выполняет frontend до backend, чтобы встроить актуальные Vite assets; `run` собирает frontend и запускает `go run`.
- F01-T01 создаёт frontend в `web/` по FSD; Vite alias `@` указывает на `web/src` и совпадает с TypeScript paths.
- `pnpm --dir web run build` кладёт production assets в `internal/webui/assets/dist`. Go встраивает каталог `internal/webui/assets`; при наличии dist обслуживает его, иначе отдаёт встроенную fallback-страницу для сборки backend отдельно.
- HTTP composition root расположен в `internal/deps.NewHTTPHandler`; `internal/settings` читает необязательный UNIC config, а `cmd/sketchbox` принимает явный путь через `-config`.
- Default config path — `os.UserConfigDir()/sketchbox/config.unic`. Отсутствующий default-файл даёт настройки по умолчанию; отсутствующий явно переданный путь или некорректный config завершает запуск с ошибкой.
- Сейчас UNIC содержит только `port` (default 8080, допустимый диапазон 1–65535). `Settings.HTTPAddress` всегда строит `127.0.0.1:<port>`, без настройки внешнего bind address.
- pnpm lockfile фиксирует pnpm 12.18.0. Проверенные на Linux resolved versions: React/ReactDOM 19.3.1, Vite 8.3.8, plugin-react 6.3.0, Tailwind и Vite plugin 4.3.5, TypeScript 7.0.2, Oxlint 1.95.0. Прямые зависимости соответствуют allowlist app-prototyping.
- Стартовый экран использует плоскую чёрно-белую wireframe-подачу по требованию продукта; вспомогательный текст на узком экране увеличен до 16 px.
