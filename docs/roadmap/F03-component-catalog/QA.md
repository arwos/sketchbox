# QA F03 — Каталог компонентов

## Планируемые сценарии

- Сверить ID каталога с сохранённым официальным снимком; проверить, что палитра доступна офлайн.
- Проверить renderer/fallback для каждого типа и корректное отображение common props: текст, variant, size, placeholder и состояния disabled/checked там, где они применимы.
- Убедиться, что неизвестный тип документа не ломает весь холст и выводится как диагностический placeholder.
- Проверить доступность palette search и добавления компонентов клавиатурой и мышью.

## Команды и результаты

Проверки определяются вместе с разрешённым toolchain в F01.

## F03-T01 — официальный каталог и метаданные

- PASS `rg -c '^    id: "' web/src/entities/component-catalog/model/catalog.ts` — 66 записей; IDs сверены с текущим разделом All Components: https://ui.shadcn.com/docs/components.
- PASS `pnpm --dir web run build` — TypeScript проверка и Vite production build завершились с кодом 0.
- PASS `pnpm --dir web run lint` — Oxlint завершился с кодом 0.
- PASS `git diff --check` — whitespace/conflict check.
- NOT RUN — runtime/UI проверка отображения списка и работы properties. UI-палитра и renderer относятся к F03-T02/T03. Автоматизированные тесты не добавлялись и не запускались.

## F03-T02 — монохромные wireframe-отрисовки

- PASS `pnpm --dir web run build` — TypeScript typecheck и Vite production build завершились с кодом 0.
- PASS `pnpm --dir web run lint` — Oxlint завершился с кодом 0.
- PASS `git diff --check` — whitespace/conflict check.
- PASS — code review renderer dispatch: специализированные previews покрывают записи каталога; отсутствующий renderer возвращает общий fallback с `data-renderer="fallback"`, названием, ID и всеми объявленными property values. Неизвестный ID возвращает `data-renderer="unknown"`.
- NOT RUN — браузерная визуальная проверка и интерактивное редактирование. Preview пока экспортируется entity, но не подключён к панели; подключение и end-to-end проверка относятся к F03-T03. Автоматизированные тесты не добавлялись и не запускались.

## F03-T03 — палитра компонентов

- PASS `pnpm --dir web run build` — TypeScript typecheck и Vite production build завершились с кодом 0.
- PASS `pnpm --dir web run lint` — Oxlint завершился с кодом 0.
- PASS `git diff --check` — whitespace/conflict check.
- PASS — code review потока данных: каталог и категории формируют фильтруемую палитру; выбор передаёт component ID в обработчик страницы; обработчик создаёт узел с type, catalog defaults, layout и children и отображает его preview.
- NOT RUN — браузерная проверка поиска и добавления мышью/клавиатурой. Автоматизированные тесты не добавлялись и не запускались.
- Ограничение — узлы находятся в in-memory черновике и теряются после reload; API к persistent Store пока отсутствует и планируется в F04-T01.
