# Контекст F03 — Каталог компонентов

Дата: 2026-11-27.

- Пользователь выбрал полный каталог официального shadcn/ui, собственные упрощённые чёрно-белые wireframe-отрисовки и настройки визуально важных свойств по типу.
- Официальный каталог: https://ui.shadcn.com/docs/components. Каталог актуален на момент формирования снимка; обновлять набор компонентов отдельными изменениями.
- shadcn добавляет исходники компонентов непосредственно в проект через CLI: https://ui.shadcn.com/docs/new. Sketchbox не добавляет CLI, Radix или другие неразрешённые зависимости; для холста используются собственные React-отрисовки.
- Scope: официальные documented components, не community registry и не blocks.
- Английские component IDs и JSON-свойства сохраняют удобство для AI; русские подписи допустимы на UI.
- Иконки редактора — lucide-react из разрешённого списка. Иконки wireframe-компонентов тоже должны оставаться монохромными.
- Renderer получает только сериализованные свойства документа. Не выполнять код или выражения, пришедшие через JSON/MCP.

## Реализация F03-T01

- Каталог зафиксирован по официальному разделу [All Components](https://ui.shadcn.com/docs/components) на 2026-11-27: 66 core components, включая Code Block и Trace. AI Elements исключены как композиционные patterns, а blocks и community registry не входят в выбранный scope. В следующем снимке обновлять список только отдельным изменением.
- Записи с kebab-case IDs, английскими display names, Sketchbox-категориями и схемами визуальных properties находятся в `web/src/entities/component-catalog/model/catalog.ts`. Публичный API entity экспортирует список, категории, поиск по ID и создание default props.
- Категории (Actions, Data Display, Feedback, Forms, Layout, Navigation, Overlays, Text & Media) и набор полей — собственная метамодель Sketchbox для статичных wireframe previews, а не копия полного API shadcn. Поддержаны text/select/number/boolean значения с preset defaults.
- Модуль доступен фронтенду через обычный локальный TypeScript import и не запрашивает каталог по сети; подключение к видимой палитре запланировано в F03-T03. В этой задаче не добавлены shadcn исходники или runtime-зависимости.

## Реализация F03-T02

- `WireframePreview` экспортирован из entity каталога и принимает component ID с plain JSON-compatible properties. Значения проверяются по метаданным компонента: типы, варианты enum и числовые границы; неизвестные свойства игнорируются, строки выводятся как обычный React text без исполнения разметки или кода.
- Для каталога созданы собственные статические монохромные отрисовки по группам (actions, forms, data display, feedback, content, layout, navigation, overlays). Значимые варианты, размеры, текст, placeholder, disabled/checked/open и другие визуальные свойства меняют preview.
- Для записи без специализированной отрисовки включается общий fallback. Он отмечен `data-renderer="fallback"`, показывает component ID, категорию и значения всех объявленных свойств. Неизвестный ID получает диагностическую заглушку `data-renderer="unknown"`.
- Preview не реализует поведение controls/overlays и пока не подключён к панели каталога; это остаётся за F03-T03. Внешние UI-компонентные runtime-зависимости не добавлены.
