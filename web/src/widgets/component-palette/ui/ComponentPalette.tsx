import { useState } from "react";
import {
  componentCatalog,
  componentCategories,
  type ComponentCategoryID,
} from "@/entities/component-catalog";
import { setPageDragPayload } from "@/entities/page";

export interface ComponentPaletteProps {
  onAddComponent: (componentId: string) => void;
}

const categoryLabels: Record<ComponentCategoryID, string> = {
  "layout-blocks": "Разметка",
  actions: "Действия",
  "data-display": "Данные",
  feedback: "Обратная связь",
  forms: "Формы",
  layout: "Структура",
  navigation: "Навигация",
  overlays: "Диалоги и меню",
  "text-media": "Текст и медиа",
};

export function ComponentPalette({ onAddComponent }: ComponentPaletteProps) {
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();

  const categories = componentCategories
    .map((category) => ({
      ...category,
      components: componentCatalog.filter((component) => {
        if (component.category !== category.id) return false;
        if (!normalizedQuery) return true;
        return `${component.displayName} ${component.id} ${category.displayName} ${categoryLabels[category.id]}`
          .toLocaleLowerCase()
          .includes(normalizedQuery);
      }),
    }))
    .filter((category) => category.components.length > 0);
  const resultCount = categories.reduce((total, category) => total + category.components.length, 0);

  return (
    <div className="flex min-h-0 flex-col">
      <label htmlFor="component-search" className="sr-only">Поиск компонентов</label>
      <input
        id="component-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Найти компонент…"
        autoComplete="off"
        className="min-h-11 w-full rounded-md border border-neutral-300 bg-white px-3 text-base text-neutral-950 placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 md:text-sm"
      />
      <p className="mt-2 text-xs leading-5 text-neutral-600" aria-live="polite">
        {normalizedQuery ? `Найдено: ${resultCount}` : `${componentCatalog.length} компонентов`}
      </p>
      <p className="text-xs leading-5 text-neutral-600">Нажмите компонент или перетащите его на холст.</p>

      <div className="mt-2 min-h-0 space-y-1">
        {categories.map((category) => (
          <details key={category.id} open={normalizedQuery.length > 0 || category.id === "actions" || category.id === "layout-blocks"}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-sm px-2 text-sm font-medium text-neutral-900 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 [&::-webkit-details-marker]:hidden">
              <span>{categoryLabels[category.id]}</span>
              <span className="text-xs font-normal text-neutral-600">{category.components.length}</span>
            </summary>
            <ul className="m-0 space-y-1 p-0 pb-2 pl-2 pt-1">
              {category.components.map((component) => (
                <li key={component.id}>
                  <button
                    type="button"
                    draggable
                    onClick={() => onAddComponent(component.id)}
                    onDragStart={(event) => setPageDragPayload(event.dataTransfer, { kind: "component", id: component.id }, "copy")}
                    className="group flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-left text-sm text-neutral-900 hover:border-neutral-500 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-1"
                    aria-label={`Добавить ${component.displayName}; компонент можно перетащить на холст`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{component.displayName}</span>
                      <code className="block truncate font-mono text-[10px] leading-4 text-neutral-600">{component.id}</code>
                    </span>
                    <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-sm border border-neutral-300 text-base leading-none text-neutral-700 group-hover:border-neutral-800 group-hover:text-neutral-950">+</span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ))}
        {resultCount === 0 ? (
          <p className="rounded-md border border-dashed border-neutral-300 px-3 py-4 text-sm text-neutral-600">
            Компоненты не найдены
          </p>
        ) : null}
      </div>
    </div>
  );
}
