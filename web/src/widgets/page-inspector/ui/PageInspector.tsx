import { useEffect, useState } from "react";
import { getComponentDefinition, type ComponentProperty } from "@/entities/component-catalog";
import type { Dimension, DimensionUnit, PageNode } from "@/entities/page";
import { useLocale } from "@/app/i18n/LocaleProvider";
const inspectorControlClass = "min-h-10 w-full min-w-0 rounded-md border border-neutral-300 bg-white px-2 text-sm text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900";
const dimensionUnits: readonly DimensionUnit[] = ["%", "em", "vw", "vh"];

function NumberDraftField({
  label,
  value,
  min,
  max,
  step = 1,
  onCommit,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  function commit() {
    const next = Number(draft);
    if (draft.trim() && Number.isFinite(next) && (min === undefined || next >= min) && (max === undefined || next <= max)) {
      onCommit(next);
    } else {
      setDraft(String(value));
    }
  }

  return (
    <input
      aria-label={label}
      type="number"
      value={draft}
      min={min}
      max={max}
      step={step}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      className={inspectorControlClass}
    />
  );
}

function DimensionEditor({
  label,
  value,
  min,
  disabled = false,
  onCommit,
}: {
  label: string;
  value: Dimension;
  min?: number;
  disabled?: boolean;
  onCommit: (value: Dimension) => void;
}) {
  const { t } = useLocale();
  const [draft, setDraft] = useState(String(value.value));
  const [unit, setUnit] = useState<DimensionUnit>(value.unit);
  useEffect(() => {
    setDraft(String(value.value));
    setUnit(value.unit);
  }, [value.value, value.unit]);

  function parsedValue(): number | null {
    const next = Number(draft);
    if (!draft.trim() || !Number.isFinite(next) || (min !== undefined && next < min)) return null;
    return next;
  }

  function commitValue() {
    if (disabled) return;
    const next = parsedValue();
    if (next === null) {
      setDraft(String(value.value));
      return;
    }
    if (next !== value.value || unit !== value.unit) onCommit({ value: next, unit });
  }

  function changeUnit(nextUnit: DimensionUnit) {
    if (disabled) return;
    const next = parsedValue();
    if (next === null) {
      setDraft(String(value.value));
      if (value.unit !== nextUnit) onCommit({ ...value, unit: nextUnit });
    } else {
      if (next !== value.value || nextUnit !== value.unit) onCommit({ value: next, unit: nextUnit });
    }
    setUnit(nextUnit);
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_3.5rem] gap-1.5">
      <input
        aria-label={label}
        type="number"
        value={draft}
        disabled={disabled}
        min={min}
        step="0.1"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commitValue}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        className={inspectorControlClass}
      />
      <select
        aria-label={t("{label}: единица измерения", { label })}
        value={unit}
        disabled={disabled}
        onChange={(event) => changeUnit(event.target.value as DimensionUnit)}
        className={`${inspectorControlClass} px-1.5`}
      >
        {dimensionUnits.map((candidate) => <option key={candidate} value={candidate}>{candidate}</option>)}
      </select>
    </div>
  );
}

function DimensionOverride({
  label,
  value,
  fallback,
  defaultLabel,
  onCommit,
}: {
  label: string;
  value: Dimension | undefined;
  fallback: Dimension;
  defaultLabel: string;
  onCommit: (value: Dimension | undefined) => void;
}) {
  const { t } = useLocale();
  const overridden = value !== undefined;
  return (
    <div className="min-w-0 space-y-1 text-xs text-neutral-600">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <span className="min-w-0 truncate">{label}</span>
        <button
          type="button"
          aria-label={overridden
            ? t("Сбросить {label} к значению по умолчанию", { label: label.toLocaleLowerCase() })
            : t("Задать {label}", { label: label.toLocaleLowerCase() })}
          onClick={() => onCommit(overridden ? undefined : fallback)}
          className="shrink-0 whitespace-nowrap rounded px-1 py-0.5 text-[10px] text-neutral-700 underline underline-offset-2 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          {overridden ? t("Авто") : t("Задать")}
        </button>
      </div>
      <p className="m-0 h-4 truncate text-[10px] leading-4 text-neutral-500">{overridden ? t("Переопределено") : t(defaultLabel)}</p>
      <DimensionEditor label={label} value={value ?? fallback} disabled={!overridden} min={0.1} onCommit={(next) => onCommit(next)} />
    </div>
  );
}

function ComponentPropertyEditor({
  property,
  value,
  onCommit,
}: {
  property: ComponentProperty;
  value: unknown;
  onCommit: (value: string | number | boolean) => void;
}) {
  const { t } = useLocale();
  switch (property.type) {
    case "text": {
      const current = typeof value === "string" ? value : property.defaultValue;
      return (
        <TextDraftField label={t(property.label)} value={current} onCommit={onCommit} />
      );
    }
    case "select": {
      const current = typeof value === "string" && property.options.includes(value) ? value : property.defaultValue;
      return (
        <select aria-label={t(property.label)} value={current} onChange={(event) => onCommit(event.target.value)} className={inspectorControlClass}>
          {property.options.map((option) => <option key={option} value={option}>{t(option)}</option>)}
        </select>
      );
    }
    case "number": {
      const current = typeof value === "number" && Number.isFinite(value) ? value : property.defaultValue;
      return (
        <NumberDraftField
          label={t(property.label)}
          value={current}
          min={property.min}
          max={property.max}
          step={property.step}
          onCommit={onCommit}
        />
      );
    }
    case "boolean": {
      const current = typeof value === "boolean" ? value : property.defaultValue;
      return (
        <label className="flex min-h-10 items-center justify-between gap-2 rounded-md border border-neutral-300 px-2 text-sm text-neutral-900">
          <span>{t(current ? "Включено" : "Выключено")}</span>
          <input aria-label={t(property.label)} type="checkbox" checked={current} onChange={(event) => onCommit(event.target.checked)} className="size-4 accent-neutral-950" />
        </label>
      );
    }
  }
}

function TextDraftField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      aria-label={label}
      type="text"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      className={inspectorControlClass}
    />
  );
}

export function PageInspector({
  node,
  onUpdateLayout,
  onUpdateProperty,
  onAddGroup,
  onDeleteGroup,
  onMoveGroup,
}: {
  node: PageNode | null;
  onUpdateLayout: (nodeID: string, layout: Partial<PageNode["layout"]>) => void;
  onUpdateProperty: (nodeID: string, property: string, value: string | number | boolean) => void;
  onAddGroup: (nodeID: string, groupType: string) => void;
  onDeleteGroup: (nodeID: string, groupType: string, groupID: string) => void;
  onMoveGroup: (nodeID: string, groupType: string, groupID: string, offset: -1 | 1) => void;
}) {
  const { t } = useLocale();
  const definition = node ? getComponentDefinition(node.type) : undefined;
  if (!node) {
    return <p className="mt-4 text-sm leading-6 text-neutral-600">{t("Выберите слой, чтобы посмотреть его свойства.")}</p>;
  }
  const layout = node.layout;
  const isLayoutContainer = node.type === "flex" || node.type === "grid";
  return (
    <div className="mt-4 space-y-4">
      <div className="min-w-0 border-b border-neutral-200 pb-3">
        <p className="truncate text-sm font-medium text-neutral-950">{definition?.displayName ?? t("Неизвестный компонент")}</p>
        <code className="mt-1 block break-all font-mono text-xs text-neutral-600">{node.type}</code>
      </div>
      <section aria-labelledby="inspector-layout-title" className="space-y-3 border-b border-neutral-200 pb-4">
        <h3 id="inspector-layout-title" className="text-xs font-semibold uppercase tracking-[0.1em] text-neutral-700">{t("Размер и поток")}</h3>
        <div className="grid grid-cols-1 gap-3">
          <DimensionOverride
            label={t("Ширина")}
            value={layout.width}
            fallback={definition?.defaultWidth === "fit" ? { value: 12, unit: "em" } : { value: 100, unit: "%" }}
            defaultLabel={t(definition?.defaultWidth === "fit" ? "По размеру" : "На всю ширину")}
            onCommit={(next) => onUpdateLayout(node.id, { width: next })}
          />
          <DimensionOverride
            label={t("Высота")}
            value={layout.height}
            fallback={{ value: 10, unit: "em" }}
            defaultLabel={t("По содержимому")}
            onCommit={(next) => onUpdateLayout(node.id, { height: next })}
          />
        </div>
        {isLayoutContainer ? (
          <div className="space-y-3 border-t border-neutral-100 pt-3">
            {node.type !== "grid" ? (
              <label className="block space-y-1 text-xs text-neutral-600">
                <span className="block">{t("Направление")}</span>
                <select aria-label={t("Направление потока")} value={layout.direction ?? "column"} onChange={(event) => onUpdateLayout(node.id, { direction: event.target.value as "row" | "column" })} className={inspectorControlClass}>
                  <option value="column">{t("Column")}</option>
                  <option value="row">{t("Row")}</option>
                </select>
              </label>
            ) : null}
            <label className="block space-y-1 text-xs text-neutral-600">
              <span className="block">{t("Gap")}</span>
              <DimensionEditor label={t("Gap")} value={layout.gap ?? { value: 1, unit: "em" }} min={0} onCommit={(next) => onUpdateLayout(node.id, { gap: next })} />
            </label>
            <fieldset className="space-y-2 border-0 p-0">
              <legend className="text-xs text-neutral-600">{t("Padding")}</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["top", "right", "bottom", "left"] as const).map((side) => (
                  <label key={side} className="space-y-1 text-xs text-neutral-600">
                    <span className="block">{t(side === "top" ? "Сверху" : side === "right" ? "Справа" : side === "bottom" ? "Снизу" : "Слева")}</span>
                    <DimensionEditor
                      label={`${t("Padding")} ${t(side === "top" ? "Сверху" : side === "right" ? "Справа" : side === "bottom" ? "Снизу" : "Слева")}`}
                      value={layout.padding?.[side] ?? { value: 1, unit: "em" }}
                      min={0}
                      onCommit={(next) => onUpdateLayout(node.id, {
                        padding: { ...(layout.padding ?? {
                          top: { value: 1, unit: "em" },
                          right: { value: 1, unit: "em" },
                          bottom: { value: 1, unit: "em" },
                          left: { value: 1, unit: "em" },
                        }), [side]: next },
                      })}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs text-neutral-600">
                <span className="block">{t("Выравнивание")}</span>
                <select aria-label={t("Выравнивание элементов")} value={layout.alignItems ?? "stretch"} onChange={(event) => onUpdateLayout(node.id, { alignItems: event.target.value as NonNullable<PageNode["layout"]["alignItems"]> })} className={inspectorControlClass}>
                  <option value="start">{t("Начало")}</option>
                  <option value="center">{t("Центр")}</option>
                  <option value="end">{t("Конец")}</option>
                  <option value="stretch">{t("Растянуть")}</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-neutral-600">
                <span className="block">{t("Распределение")}</span>
                <select aria-label={t("Распределение элементов")} value={layout.justifyContent ?? "start"} onChange={(event) => onUpdateLayout(node.id, { justifyContent: event.target.value as NonNullable<PageNode["layout"]["justifyContent"]> })} className={inspectorControlClass}>
                  <option value="start">{t("Начало")}</option>
                  <option value="center">{t("Центр")}</option>
                  <option value="end">{t("Конец")}</option>
                  <option value="space-between">{t("Между")}</option>
                  <option value="space-around">{t("Вокруг")}</option>
                  <option value="space-evenly">{t("Равномерно")}</option>
                </select>
              </label>
            </div>
          </div>
        ) : null}
        <p className="text-[11px] leading-4 text-neutral-500">{t("Элементы идут сверху вниз. Только Flex и Grid задают поток дочерних элементов; размеры можно переопределить. vw/vh считаются от холста.")}</p>
      </section>
      {definition?.groups.length ? (
        <section aria-labelledby="inspector-groups-title" className="space-y-3 border-b border-neutral-200 pb-4">
          <h3 id="inspector-groups-title" className="text-xs font-semibold uppercase tracking-[0.1em] text-neutral-700">{t("Повторяемые элементы")}</h3>
          {definition.groups.map((group) => {
            const instances = node.groups?.[group.id] ?? [];
            return (
              <div key={group.id} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-neutral-800">{t(group.label)}</span>
                  <button type="button" onClick={() => onAddGroup(node.id, group.id)} className="min-h-9 rounded-md border border-neutral-300 px-2 text-xs text-neutral-800 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900">{t("Добавить")}</button>
                </div>
                {instances.length > 0 ? (
                  <ol className="m-0 list-none space-y-1 p-0">
                    {instances.map((instance, index) => (
                      <li key={instance.id} className="flex min-h-9 items-center justify-between gap-1 rounded-md bg-neutral-50 px-2">
                        <span className="min-w-0 truncate text-xs text-neutral-700">{t(group.label)} {index + 1}</span>
                        <span className="flex shrink-0 gap-1">
                          <button type="button" aria-label={t("Переместить {group} {index} выше", { group: t(group.label), index: index + 1 })} disabled={index === 0} onClick={() => onMoveGroup(node.id, group.id, instance.id, -1)} className="size-7 rounded border border-neutral-300 text-xs disabled:opacity-40">↑</button>
                          <button type="button" aria-label={t("Переместить {group} {index} ниже", { group: t(group.label), index: index + 1 })} disabled={index === instances.length - 1} onClick={() => onMoveGroup(node.id, group.id, instance.id, 1)} className="size-7 rounded border border-neutral-300 text-xs disabled:opacity-40">↓</button>
                          <button type="button" aria-label={t("Удалить {group} {index}", { group: t(group.label), index: index + 1 })} onClick={() => onDeleteGroup(node.id, group.id, instance.id)} className="size-7 rounded border border-neutral-300 text-xs hover:bg-white">×</button>
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-[11px] leading-4 text-neutral-500">{t("Добавьте элемент, затем заполните его именованные слоты на холсте.")}</p>
                )}
              </div>
            );
          })}
        </section>
      ) : null}
      {node.legacyProps && Object.keys(node.legacyProps).length > 0 ? (
        <details className="border-b border-neutral-200 pb-3">
          <summary className="min-h-9 cursor-pointer text-xs font-medium text-neutral-700">{t("Старые свойства компонента")}</summary>
          <pre className="mt-2 max-h-48 overflow-auto rounded-md bg-neutral-50 p-2 text-[10px] leading-4 text-neutral-700">{JSON.stringify(node.legacyProps, null, 2)}</pre>
          <p className="mt-1 text-[11px] leading-4 text-neutral-500">{t("Сохранены при обновлении формата. Перенесите нужный текст в дочерние компоненты вручную.")}</p>
        </details>
      ) : null}
      {definition?.properties.length ? (
        <section aria-labelledby="inspector-properties-title" className="space-y-2">
          <h3 id="inspector-properties-title" className="text-xs font-semibold uppercase tracking-[0.1em] text-neutral-700">{t("Свойства элемента")}</h3>
          {definition.properties.map((property) => (
            <div key={property.key} className="block space-y-1 border-b border-neutral-100 pb-2 text-xs text-neutral-600">
              <span className="block">{t(property.label)}</span>
              <ComponentPropertyEditor property={property} value={node.props?.[property.key]} onCommit={(value) => onUpdateProperty(node.id, property.key, value)} />
            </div>
          ))}
        </section>
      ) : null}
      <div className="space-y-1 border-t border-neutral-200 pt-3 text-xs text-neutral-600">
        <p className="break-all">ID: {node.id}</p>
      </div>
    </div>
  );
}
