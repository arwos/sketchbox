# QA F01 — Локальный каркас

## Проверки F01-T01 (Linux, 2026-11-27)

- `XDG_RUNTIME_DIR=/tmp/sketchbox-xdg-runtime pnpm --config.store-dir=/tmp/sketchbox-pnpm-store --config.state-dir=/tmp/sketchbox-pnpm-state --config.cache-dir=/tmp/sketchbox-pnpm-cache --dir web install` — зависимости установлены.
- `XDG_RUNTIME_DIR=/tmp/sketchbox-xdg-runtime pnpm --config.store-dir=/tmp/sketchbox-pnpm-store --config.state-dir=/tmp/sketchbox-pnpm-state --config.cache-dir=/tmp/sketchbox-pnpm-cache --dir web install --frozen-lockfile` — успешно. Runtime lock, store и cache направлены в разрешённые временные каталоги.
- `XDG_RUNTIME_DIR=/tmp/sketchbox-xdg-runtime pnpm --dir web run build` — успешно: TypeScript проверен, Vite собрал HTML, JS и CSS в `internal/webui/assets/dist`.
- `XDG_RUNTIME_DIR=/tmp/sketchbox-xdg-runtime pnpm --dir web run lint` — успешно, Oxlint не нашёл замечаний.
- `GOCACHE=/tmp/sketchbox-gocache go test ./...` — успешно.
- `GOCACHE=/tmp/sketchbox-gocache go build -o /tmp/sketchbox-full ./cmd/sketchbox` — код завершения 0; бинарник включает production assets. Go напечатал нефатальное предупреждение о невозможности записать stat cache в `/home/user/.gvm/.cache/pkg/cache/download/github.com/arwos/sketchbox`.
- Запущенный `/tmp/sketchbox-full` без Node.js runtime: `/` и `/pages/demo` вернули `200 text/html`; `/assets/index-NvEaThOu.js` — `200 text/javascript`; `/assets/index-B9NL8lOO.css` — `200 text/css`; `/api/unknown` — `404`.
- Playwright в desktop (1440 px) и mobile (375 px): стартовый экран отрисован, горизонтального overflow нет, мобильные подписи основных панелей имеют размер 16 px, favicon возвращает 200, консоль браузера без ошибок.

Проверена только Linux-сборка и runtime. macOS/Windows здесь не проверялись. Makefile-команды и обычный локальный запуск документируются после F01-T02; конфигурация и проверка её отсутствия также остаются в F01-T02.
