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

Проверки F01-T01 выполнены только на Linux; macOS/Windows здесь не проверялись.

## Проверки F01-T02 (Linux, 2026-11-27)

- `GOCACHE=/tmp/sketchbox-gocache go test ./...` — успешно, включая settings: default при отсутствии файла, чтение порта UNIC, loopback address и ошибки для неверного порта/явно отсутствующего файла.
- `GOCACHE=/tmp/sketchbox-gocache go vet ./...` — успешно.
- `XDG_RUNTIME_DIR=/tmp/sketchbox-xdg-runtime GOCACHE=/tmp/sketchbox-gocache make frontend-build` — самостоятельно успешно установил lockfile-зависимости и собрал TypeScript/Vite; для store вне workspace понадобилось расширенное разрешение.
- `GOCACHE=/tmp/sketchbox-gocache make backend-build` — код завершения 0, создал `./sketchbox`; Go вывел нефатальное предупреждение о недоступном GVM stat cache.
- `XDG_RUNTIME_DIR=/tmp/sketchbox-xdg-runtime GOCACHE=/tmp/sketchbox-gocache make build` — успешно: `frontend-build` установил зависимости по frozen lockfile и собрал Vite assets, `backend-build` собрал root binary `sketchbox` с embedded assets. Для первой загрузки недостающих пакетов потребовался разрешённый сетевой доступ к npm.
- `XDG_RUNTIME_DIR=/tmp/sketchbox-xdg-runtime XDG_CONFIG_HOME=/tmp/sketchbox-no-config GOCACHE=/tmp/sketchbox-gocache make run` — сервис запустился без config-файла; `/` вернул `200 text/html`, `/api/unknown` — `404`. `ss` подтвердил `127.0.0.1:8080`, внешнего bind нет.
- `XDG_RUNTIME_DIR=/tmp/sketchbox-xdg-runtime XDG_CONFIG_HOME=/tmp/sketchbox-no-config GOCACHE=/tmp/sketchbox-gocache make run ARGS="-config /tmp/sketchbox-runtime-config.unic"` при содержимом config `port 9090;` — `/` вернул `200 text/html`; `ss` подтвердил `127.0.0.1:9090`, listener на 8080 отсутствовал.
- Оба foreground-процесса завершены через Ctrl+C. Go runtime раздавал собранные статические assets; Node.js используется только перед запуском для Vite build.
- Отдельно запущенный `XDG_CONFIG_HOME=/tmp/sketchbox-no-config ./sketchbox` без Node.js и `go run`: `/` вернул `200 text/html`, `/api/unknown` — `404`, `ss` подтвердил `127.0.0.1:8080`.

F01-T02 команды и запуск проверены только на Linux. Native Makefile/build на macOS и Windows остаются проверкой F06.
