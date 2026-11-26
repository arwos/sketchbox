# Контекст F01 — Локальный каркас

Дата: 2026-11-27.

- Существующий репозиторий содержит только go.mod: module github.com/arwos/sketchbox, go 1.26.11. Сохранить эти значения.
- Пользователь согласовал локальный запуск без авторизации и поддержку Linux, macOS и Windows; UI встраивается в Go.
- React, TypeScript, Tailwind, Vite, pnpm и go.osspkg.com/unic входят в обязательный стек app-prototyping.
- Целевой backend использует internal/deps как composition root; frontend организуется по FSD. Пути описаны в docs/roadmap/ARCHITECTURE.md.
- Vite производит статическую production-сборку, а Go раздаёт её как embedded assets: https://vite.dev/guide/build и https://vite.dev/guide/assets.
- go.osspkg.com/unic является выбранной конфигурационной библиотекой: https://pkg.go.dev/go.osspkg.com/unic. Точные поля конфигурации выбрать во время F01.
- Прямые страницы редактора должны восстанавливаться по URL. Использовать History API без нового router-пакета, если реализация не обнаружит разрешённую существующую зависимость.
- CGO/SQLite появляются в F02; обычная сборка для целевых ОС требует toolchain каждой ОС. Не считать текущий Linux-хост проверкой macOS или Windows.
- Команды Makefile и запуска пока не существуют и не проверены. Добавить точные команды в эту запись после выполнения F01.
