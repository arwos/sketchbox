import { useEffect, useState } from "react";
import { getComponentDefinition, type ComponentProperty } from "@/entities/component-catalog";
import type { Dimension, DimensionUnit, PageNode } from "@/entities/page";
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
  onCommit,
}: {
  label: string;
  value: Dimension;
  min?: number;
  onCommit: (value: Dimension) => void;
}) {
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
    const next = parsedValue();
    if (next === null) {
      setDraft(String(value.value));
      return;
    }
    onCommit({ value: next, unit });
  }

  function changeUnit(nextUnit: DimensionUnit) {
    const next = parsedValue();
    if (next === null) {
      setDraft(String(value.value));
      onCommit({ ...value, unit: nextUnit });
    } else {
      onCommit({ value: next, unit: nextUnit });
    }
    setUnit(nextUnit);
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_4.5rem] gap-1.5">
      <input
        aria-label={label}
        type="number"
        value={draft}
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
        aria-label={`${label}: единица измерения`}
        value={unit}
        onChange={(event) => changeUnit(event.target.value as DimensionUnit)}
        className={`${inspectorControlClass} px-1.5`}
      >
        {dimensionUnits.map((candidate) => <option key={candidate} value={candidate}>{candidate}</option>)}
      </select>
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
  switch (property.type) {
    case "text": {
      const current = typeof value === "string" ? value : property.defaultValue;
      return (
        <TextDraftField label={property.label} value={current} onCommit={onCommit} />
      );
    }
    case "select": {
      const current = typeof value === "string" && property.options.includes(value) ? value : property.defaultValue;
      return (
        <select aria-label={property.label} value={current} onChange={(event) => onCommit(event.target.value)} className={inspectorControlClass}>
          {property.options.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      );
    }
    case "number": {
      const current = typeof value === "number" && Number.isFinite(value) ? value : property.defaultValue;
      return (
        <NumberDraftField
          label={property.label}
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
          <span>{current ? "Включено" : "Выключено"}</span>
          <input aria-label={property.label} type="checkbox" checked={current} onChange={(event) => onCommit(event.target.checked)} className="size-4 accent-neutral-950" />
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
  parentAutoLayout,
  onUpdateLayout,
  onToggleAutoLayout,
  onUpdateProperty,
}: {
  node: PageNode | null;
  parentAutoLayout: boolean;
  onUpdateLayout: (nodeID: string, layout: Partial<PageNode["layout"]>) => void;
  onToggleAutoLayout: (nodeID: string, autoLayout: boolean) => void;
  onUpdateProperty: (nodeID: string, property: string, value: string | number | boolean) => void;
}) {
  const definition = node ? getComponentDefinition(node.type) : undefined;
  if (!node) {
    return <p className="mt-4 text-sm leading-6 text-neutral-600">Выберите слой, чтобы посмотреть его свойства.</p>;
  }
  const width = node.layout.width ?? { value: 100, unit: "%" as const };
  const height = node.layout.height ?? { value: 10, unit: "em" as const };
  const layout = node.layout;
  return (
    <div className="mt-4 space-y-4">
      <div className="min-w-0 border-b border-neutral-200 pb-3">
        <p className="truncate text-sm font-medium text-neutral-950">{definition?.displayName ?? "Неизвестный компонент"}</p>
        <code className="mt-1 block break-all font-mono text-xs text-neutral-600">{node.type}</code>
      </div>
      <section aria-labelledby="inspector-layout-title" className="space-y-3 border-b border-neutral-200 pb-4">
        <div className="flex items-center justify-between gap-2">
          <h3 id="inspector-layout-title" className="text-xs font-semibold uppercase tracking-[0.1em] text-neutral-700">Layout</h3>
          <label className="flex min-h-11 items-center gap-2 text-xs font-medium text-neutral-900">
            <input
              type="checkbox"
              aria-label="Auto Layout"
              checked={layout.autoLayout}
              onChange={(event) => onToggleAutoLayout(node.id, event.target.checked)}
              className="size-4 accent-neutral-950"
            />
            Auto Layout
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-xs text-neutral-600">
            <span className="block">Ширина</span>
            <DimensionEditor label="Ширина" value={width} min={0.1} onCommit={(next) => onUpdateLayout(node.id, { width: next })} />
          </label>
          <label className="space-y-1 text-xs text-neutral-600">
            <span className="block">{layout.autoLayout ? "Мин. высота" : "Высота"}</span>
            <DimensionEditor label={layout.autoLayout ? "Минимальная высота" : "Высота"} value={height} min={0.1} onCommit={(next) => onUpdateLayout(node.id, { height: next })} />
          </label>
        </div>
        {parentAutoLayout ? (
          <p className="text-xs leading-5 text-neutral-600">Положение задаёт поток Auto Layout родителя. Чтобы редактировать x/y, выключите его у родительского слоя.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-xs text-neutral-600">
              <span className="block">X</span>
              <DimensionEditor label="X" value={layout.x ?? { value: 0, unit: "%" }} onCommit={(next) => onUpdateLayout(node.id, { x: next })} />
            </label>
            <label className="space-y-1 text-xs text-neutral-600">
              <span className="block">Y</span>
              <DimensionEditor label="Y" value={layout.y ?? { value: 0, unit: "em" }} onCommit={(next) => onUpdateLayout(node.id, { y: next })} />
            </label>
          </div>
        )}
        {layout.autoLayout ? (
          <div className="space-y-3 border-t border-neutral-100 pt-3">
            <label className="block space-y-1 text-xs text-neutral-600">
              <span className="block">Направление потока</span>
              <select aria-label="Направление потока" value={layout.direction ?? "column"} onChange={(event) => onUpdateLayout(node.id, { direction: event.target.value as "row" | "column" })} className={inspectorControlClass}>
                <option value="column">Column</option>
                <option value="row">Row</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs text-neutral-600">
              <span className="block">Gap</span>
              <DimensionEditor label="Gap" value={layout.gap ?? { value: 1, unit: "em" }} min={0} onCommit={(next) => onUpdateLayout(node.id, { gap: next })} />
            </label>
            <fieldset className="space-y-2 border-0 p-0">
              <legend className="text-xs text-neutral-600">Padding</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["top", "right", "bottom", "left"] as const).map((side) => (
                  <label key={side} className="space-y-1 text-xs text-neutral-600">
                    <span className="block">{side === "top" ? "Сверху" : side === "right" ? "Справа" : side === "bottom" ? "Снизу" : "Слева"}</span>
                    <DimensionEditor
                      label={`Padding ${side}`}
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
                <span className="block">Выравнивание</span>
                <select aria-label="Выравнивание элементов" value={layout.alignItems ?? "stretch"} onChange={(event) => onUpdateLayout(node.id, { alignItems: event.target.value as NonNullable<PageNode["layout"]["alignItems"]> })} className={inspectorControlClass}>
                  <option value="start">Начало</option>
                  <option value="center">Центр</option>
                  <option value="end">Конец</option>
                  <option value="stretch">Растянуть</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-neutral-600">
                <span className="block">Распределение</span>
                <select aria-label="Распределение элементов" value={layout.justifyContent ?? "start"} onChange={(event) => onUpdateLayout(node.id, { justifyContent: event.target.value as NonNullable<PageNode["layout"]["justifyContent"]> })} className={inspectorControlClass}>
                  <option value="start">Начало</option>
                  <option value="center">Центр</option>
                  <option value="end">Конец</option>
                  <option value="space-between">Между</option>
                  <option value="space-around">Вокруг</option>
                  <option value="space-evenly">Равномерно</option>
                </select>
              </label>
            </div>
          </div>
        ) : null}
        <p className="text-[11px] leading-4 text-neutral-500">
          {layout.autoLayout ? "В Auto Layout контейнер растёт по содержимому; высота задаёт минимум. " : ""}
          При смене единицы сохраняется числовое значение. vw/vh считаются от холста.
        </p>
      </section>
      {definition?.properties.length ? (
        <section aria-labelledby="inspector-properties-title" className="space-y-2">
          <h3 id="inspector-properties-title" className="text-xs font-semibold uppercase tracking-[0.1em] text-neutral-700">Свойства элемента</h3>
          {definition.properties.map((property) => (
            <div key={property.key} className="block space-y-1 border-b border-neutral-100 pb-2 text-xs text-neutral-600">
              <span className="block">{property.label}</span>
              <ComponentPropertyEditor property={property} value={node.props[property.key]} onCommit={(value) => onUpdateProperty(node.id, property.key, value)} />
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
