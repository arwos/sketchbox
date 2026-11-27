# QA F04 — Холст и редактирование

## Планируемые сценарии

- Открыть /pages/{pageID}, обновить браузер и убедиться, что выбраны тот же документ и режим просмотра.
- Перетащить контейнер с вложенными узлами в другой контейнер и проверить сохранность всего поддерева.
- Добавить, переместить, изменить порядок и удалить элемент мышью и клавиатурой.
- Проверить row/column, gap, padding, alignment, свободные x/y и значения размеров во всех согласованных единицах.
- Переключить пресеты устройств и убедиться, что значения страницы не перезаписываются отдельными breakpoint overrides.
- Проверить focus, объявление ошибок и отсутствие горизонтального переполнения на поддерживаемых ширинах.

## Команды и результаты

### F04-T01 — выбор и загрузка страниц

- PASS `GOCACHE=/tmp/sketchbox-gocache go build ./...` — Go-пакеты собраны.
- PASS `GOCACHE=/tmp/sketchbox-gocache go vet ./...` — статический анализ Go завершился без замечаний.
- PASS `pnpm --dir web run build` — TypeScript typecheck и Vite production build завершились с кодом 0.
- PASS `pnpm --dir web run lint` — Oxlint завершился с кодом 0.
- PASS `git diff --check` — проверка whitespace и конфликтных маркеров.
- PASS — code review маршрутизации и API-потока: создание переходит на `/pages/{id}`; прямая загрузка читает документ из `GET /api/pages/{id}`; создание и изменения используют persistent Store через API; список страниц берётся из SQLite-индекса.
- NOT RUN — браузерная проверка создания страницы, прямого открытия `/pages/{pageID}` и обновления браузера с повторной загрузкой того же JSON-документа.
- NOT RUN — автоматизированные тесты; в этой задаче они не добавлялись и не запускались.

### F04-T02 — дерево элементов, перенос и удаление

- PASS `pnpm --dir web run build` — TypeScript typecheck и Vite production build завершились с кодом 0.
- PASS `pnpm --dir web run lint` — Oxlint завершился с кодом 0.
- PASS `git diff --check` — проверка whitespace и конфликтных маркеров.
- PASS — code review операций дерева: вставка/перенос сохраняют исходный узел и его поддерево с теми же IDs; перенос в себя/потомка отклоняется; x/y нормализуются при смене режима родителя.
- PASS — code review UI-потока: component drag из палитры, node drag между холстом и слоями, drop before/inside/after/root, выбор и удаление доступны мышью; кнопки и Alt+стрелки/Delete обеспечивают клавиатурное управление.
- NOT RUN — браузерная проверка drag-and-drop между контейнерами, порядка, удаления и клавиатурных команд.
- NOT RUN — автоматизированные тесты; в этой задаче они не добавлялись и не запускались.

### F04-T03 — инспектор и отображение layout

- PASS `pnpm --dir web run build` — TypeScript typecheck и Vite production build завершились с кодом 0.
- PASS `pnpm --dir web run lint` — Oxlint завершился с кодом 0.
- PASS `GOCACHE=/tmp/sketchbox-gocache go build ./...` — Go-пакеты собраны, код 0; Go вывел некритичное предупреждение о read-only download stat cache в `/home/user/.gvm`.
- PASS `GOCACHE=/tmp/sketchbox-gocache go vet ./...` — статический анализ Go завершился с кодом 0.
- PASS `git diff --check` — проверка whitespace и конфликтных маркеров.
- PASS — code review потока инспектора: props, layout и Auto Layout обновляют дерево документа и проходят через общую очередь сохранения; поля текста/чисел фиксируются при blur/Enter.
- PASS — code review нормализации: включение Auto Layout подтверждает удаление заданных x/y у детей и сохраняет размеры/единицы; отключение создаёт недостающие координаты и оставляет настройки потока в документе неактивными.
- PASS — code review отрисовки: свойства preview влияют на WireframePreview; свободное позиционирование применяет x/y и размеры; Auto Layout управляет flex direction, gap, padding и alignment; vw/vh привязаны к размеру холста.
- NOT RUN — браузерная проверка редактирования полей, отображения разных режимов и подтверждения сброса координат.
- NOT RUN — автоматизированные тесты; в этой задаче они не добавлялись и не запускались.
- Runtime-отчёт на странице `/pages/9d4c77ad-735d-4112-ad7f-ac23280dbe65` показал Card с Auto Layout column и высотой `10em`, в который вложен Empty высотой `10em`; фиксированная высота родителя позволяла дочернему блоку выходить за рамку. В Auto Layout высота теперь задаёт минимум, а инспектор объясняет это поведение.

### F04-T04 — пресеты размера холста

- PASS `pnpm --dir web run build` — TypeScript typecheck и Vite production build завершились с кодом 0.
- PASS `pnpm --dir web run lint` — Oxlint завершился с кодом 0.
- PASS `git diff --check` — проверка whitespace и конфликтных маркеров.
- PASS — code review выбора preset: переключение обновляет только React-state и размеры CSS-контейнера; mutation queue, `page.nodes`, props/layout и API сохранения не вызываются.
- PASS — code review общей геометрии: viewport контейнер является size query container с явными размерами пресета; `%` reflow использует ширину общего родителя, `vw/vh` пересчитываются от активного canvas container, Auto Layout остаётся общим для всех пресетов.
- NOT RUN — браузерная проверка размеров 1440×900, 768×1024 и 390×844, прокрутки desktop/mobile canvas и визуального row/column/% reflow.
- NOT RUN — автоматизированные тесты; в этой задаче они не добавлялись и не запускались.
- UX-коррекция после пользовательского отчёта: убран max-width 1024 px у рамки холста. Она растягивается на всю центральную колонку; viewport сохраняет точные размеры preset, прокрутка нужна только когда preset шире доступного места.
- PASS `pnpm --dir web run build` — TypeScript и production Vite build; создан asset `index-PZlnCjJB.js`.
- PASS `GOCACHE=/tmp/sketchbox-canvas-gocache go build -o /tmp/sketchbox-canvas-build ./cmd/sketchbox` — backend собран со свежими embedded assets; команда завершилась кодом 0 с предупреждением о read-only GVM stat cache.
- PASS `git diff --check`.
- Позднейший browser follow-up для широкого Desktop viewport описан в разделе runtime review ниже.

## Runtime review after user report

- Из открытого пользователем URL `/pages/9d4c77ad-735d-4112-ad7f-ac23280dbe65` прочитан документ с корневым Card (`autoLayout=true`, `column`, заданная высота `10em`) и вложенным Empty (`10em`). До исправления DOM показывал переполнение: родитель заканчивался на y=462, ребёнок — на y=578.
- PASS frontend build `pnpm --dir web run build` и `pnpm --dir web run lint`; TypeScript и Oxlint прошли, новый embedded entry — `index-BeBVgIgv.js`.
- PASS backend build `GOCACHE=/tmp/sketchbox-autolayout-gocache go build -o /tmp/sketchbox-autolayout-build ./cmd/sketchbox`; exit code 0 с предупреждением о недоступной записи stat cache в read-only GVM cache.
- PASS после перезагрузки страницы с новым asset при viewport 2212×1094: центральная рамка занимает 1604 px; Desktop viewport шириной 1440 px помещается в stage шириной 1536 px без горизонтального overflow. Card вырос до 674 px, вложенный Empty имеет высоту 397 px и остаётся внутри Card (y=553…950 при нижней границе Card y=976).
- PASS browser console после перезагрузки — 0 errors и 0 warnings.
- OBSERVED — вертикальная прокрутка остаётся: viewport высотой 900 px выше доступной видимой области stage 742 px.
- NOT RUN — проверки Tablet/Mobile и автоматизированные тесты.
