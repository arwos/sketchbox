import type { ReactNode } from "react";
import type { ComponentDefinition, ComponentProperty, ComponentPropertyValue } from "../model/catalog";
import {
  PreviewButton,
  PreviewCheck,
  PreviewDivider,
  PreviewField,
  PreviewHeading,
  PreviewLine,
  PreviewProgress,
  PreviewSwitch,
  PreviewTag,
  PreviewText,
  PreviewValueRow,
  safeBoolean,
  safeCount,
  safeNumber,
  safeText,
  type PreviewValues,
} from "./preview-primitives";

export interface PreviewRenderResult {
  kind: "specific" | "fallback";
  content: ReactNode;
}

export function renderComponentBody(
  definition: ComponentDefinition,
  values: PreviewValues,
  options: { showAttributes?: boolean } = {},
): PreviewRenderResult {
  const specialized =
    renderAction(definition.id, values) ??
    renderForm(definition.id, values, options) ??
    renderData(definition.id, values) ??
    renderFeedback(definition.id, values) ??
    renderContent(definition.id, values) ??
    renderStructure(definition.id, values) ??
    renderNavigation(definition.id, values) ??
    renderOverlay(definition.id, values);

  if (specialized !== undefined) {
    return { kind: "specific", content: specialized };
  }

  return { kind: "fallback", content: <GenericComponentPreview definition={definition} values={values} /> };
}

function renderAction(id: string, values: PreviewValues): ReactNode | undefined {
  switch (id) {
    case "button":
      return (
        <PreviewButton
          variant={safeText(values.variant)}
          size={safeText(values.size)}
          disabled={safeBoolean(values.disabled)}
        >
          {safeText(values.text, "Button")}
        </PreviewButton>
      );
    case "button-group": {
      const count = safeCount(values.itemCount, 2, 6);
      const direction = safeText(values.orientation, "horizontal");
      return (
        <div className={`flex ${direction === "vertical" ? "flex-col" : "flex-row"} gap-1`}>
          {Array.from({ length: count }, (_, index) => (
            <PreviewButton key={index} variant={index === 0 ? "default" : "outline"}>
              {`Action ${index + 1}`}
            </PreviewButton>
          ))}
        </div>
      );
    }
    case "toggle":
      return (
        <PreviewButton
          variant={safeText(values.variant, "default")}
          size={safeText(values.size, "default")}
          pressed={safeBoolean(values.pressed)}
        >
          {safeText(values.text, "Toggle")}
        </PreviewButton>
      );
    case "toggle-group": {
      const count = safeCount(values.itemCount, 3, 8);
      const direction = safeText(values.orientation, "horizontal");
      const isMultiple = safeText(values.type, "single") === "multiple";
      return (
        <div className={`flex ${direction === "vertical" ? "flex-col" : "flex-row"} gap-1`}>
          {Array.from({ length: count }, (_, index) => (
            <PreviewButton key={index} variant={"outline"} pressed={index === 0}>
              {`Option ${index + 1}`}
            </PreviewButton>
          ))}
          <PreviewText muted>{isMultiple ? "Multiple selection" : "Single selection"}</PreviewText>
        </div>
      );
    }
    default:
      return undefined;
  }
}

function renderForm(id: string, values: PreviewValues, options: { showAttributes?: boolean }): ReactNode | undefined {
  switch (id) {
    case "calendar": {
      const days = Array.from({ length: 35 }, (_, index) => index + 1);
      const selected = safeText(values.selectedDate, "").slice(-2);
      return (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <PreviewHeading>{safeText(values.month, "November 2026")}</PreviewHeading>
            <div className="flex items-center gap-2"><PreviewTag outline>{safeText(values.mode, "single")}</PreviewTag><span className="text-xs text-neutral-700">‹ &nbsp; ›</span></div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-neutral-700">
            {["M", "T", "W", "T", "F", "S", "S"].map((day, index) => (
              <span key={`${day}-${index}`} className="py-1 font-medium">{day}</span>
            ))}
            {days.map((day) => (
              <span
                key={day}
                className={`rounded-sm py-1 ${String(day).padStart(2, "0") === selected ? "bg-neutral-900 font-medium text-white" : "text-neutral-900"}`}
              >
                {day <= 30 ? day : ""}
              </span>
            ))}
          </div>
        </div>
      );
    }
    case "checkbox":
      return <PreviewCheck checked={safeBoolean(values.checked)} disabled={safeBoolean(values.disabled)} label={safeText(values.label)} />;
    case "combobox":
    case "date-picker":
    case "native-select":
    case "select":
      return (
        <div className="space-y-1.5">
          <PreviewField
            label={safeText(values.label)}
            value={safeText(values.value)}
            placeholder={safeText(values.placeholder)}
            disabled={safeBoolean(values.disabled)}
          />
          {safeText(values.value) && safeText(values.placeholder) ? (
            <PreviewText muted>Placeholder: {safeText(values.placeholder)}</PreviewText>
          ) : null}
        </div>
      );
    case "field":
      return (
        <div className="space-y-1.5">
          <PreviewField
            label={`${safeText(values.label)}${safeBoolean(values.required) ? " *" : ""}`}
            placeholder=""
            invalid={Boolean(safeText(values.errorText))}
          />
          <PreviewText muted>{safeText(values.description)}</PreviewText>
          {safeText(values.errorText) ? <PreviewText>{safeText(values.errorText)}</PreviewText> : null}
        </div>
      );
    case "input":
      return (
        <div className="space-y-1.5">
          <PreviewField
            label={safeText(values.label)}
            value={safeText(values.value)}
            placeholder={safeText(values.placeholder)}
            disabled={safeBoolean(values.disabled)}
          />
          {options.showAttributes !== false ? <PreviewText muted attribute>Type: {safeText(values.type, "text")}</PreviewText> : null}
        </div>
      );
    case "input-group":
      return (
        <div className="space-y-1.5">
          <div aria-disabled={safeBoolean(values.disabled) || undefined} className={`flex min-h-9 min-w-0 items-center overflow-hidden rounded-md border text-xs ${safeBoolean(values.disabled) ? "border-neutral-300 bg-neutral-100 text-neutral-700" : "border-neutral-400 bg-white"}`}>
            {safeText(values.prefix) ? <span className="border-r border-neutral-300 px-2 py-1.5 text-neutral-700">{safeText(values.prefix)}</span> : null}
            <span className="min-w-0 flex-1 truncate px-3 py-1.5 text-neutral-700">{safeText(values.placeholder, "Search...")}</span>
            {safeText(values.suffix) ? <span className="border-l border-neutral-300 px-2 py-1.5 text-neutral-700">{safeText(values.suffix)}</span> : null}
          </div>
        </div>
      );
    case "input-otp": {
      const count = safeCount(values.length, 6, 8);
      const entered = safeText(values.value);
      return (
        <div aria-disabled={safeBoolean(values.disabled) || undefined} className="flex gap-1">
          {Array.from({ length: count }, (_, index) => (
            <span key={index} className={`grid size-8 place-items-center rounded-sm border text-sm font-medium ${safeBoolean(values.disabled) ? "border-neutral-300 bg-neutral-100 text-neutral-700" : "border-neutral-400 bg-white text-neutral-950"}`}>
              {entered[index] ?? ""}
            </span>
          ))}
        </div>
      );
    }
    case "label":
      return (
        <div className="flex items-center gap-1 text-xs font-medium leading-5 text-neutral-950">
          <span>{safeText(values.text, "Label")}</span>
          {safeBoolean(values.required) ? <span aria-hidden="true">*</span> : null}
        </div>
      );
    case "questionnaire": {
      const count = safeCount(values.optionCount, 3, 8);
      const allowMultiple = safeBoolean(values.allowMultiple);
      return (
        <div className="space-y-2">
          <PreviewHeading>{safeText(values.question)}</PreviewHeading>
          {Array.from({ length: count }, (_, index) => (
            allowMultiple ? (
              <PreviewCheck key={index} checked={index === 0} label={`Option ${index + 1}`} />
            ) : (
              <div key={index} className="flex items-center gap-2">
                <span className={`grid size-4 place-items-center rounded-full border ${index === 0 ? "border-neutral-950" : "border-neutral-500"}`}>
                  {index === 0 ? <span className="size-2 rounded-full bg-neutral-950" /> : null}
                </span>
                <span className="text-xs leading-5 text-neutral-900">Option {index + 1}</span>
              </div>
            )
          ))}
          {allowMultiple ? <PreviewText muted>Select all that apply</PreviewText> : null}
        </div>
      );
    }
    case "radio-group": {
      const count = safeCount(values.optionCount, 3, 8);
      const selectedIndex = Number(safeText(values.selectedValue, "option-1").slice(-1)) - 1;
      return (
        <div className="space-y-2">
          {safeText(values.label) ? <PreviewHeading>{safeText(values.label)}</PreviewHeading> : null}
          {Array.from({ length: count }, (_, index) => (
            <div key={index} className="flex items-center gap-2">
              <span className={`grid size-4 place-items-center rounded-full border ${safeBoolean(values.disabled) ? "border-neutral-400 bg-neutral-100" : index === selectedIndex ? "border-neutral-950" : "border-neutral-500"}`}>
                {index === selectedIndex ? <span className={`size-2 rounded-full ${safeBoolean(values.disabled) ? "bg-neutral-500" : "bg-neutral-950"}`} /> : null}
              </span>
              <span className={`text-xs leading-5 ${safeBoolean(values.disabled) ? "text-neutral-700" : "text-neutral-900"}`}>Option {index + 1}</span>
            </div>
          ))}
        </div>
      );
    }
    case "slider": {
      const min = safeNumber(values.min, 0);
      const max = Math.max(min + 1, safeNumber(values.max, 100));
      const value = Math.max(min, Math.min(max, safeNumber(values.value, 40)));
      return (
        <div className="space-y-2">
          <PreviewProgress value={value - min} max={max - min} disabled={safeBoolean(values.disabled)} />
          <div className="flex justify-between text-xs leading-5 text-neutral-700">
            <span>{min}</span><span>{value}</span><span>{max}</span>
          </div>
          {safeBoolean(values.disabled) ? <PreviewText muted>Disabled</PreviewText> : null}
        </div>
      );
    }
    case "switch":
      return <PreviewSwitch checked={safeBoolean(values.checked)} disabled={safeBoolean(values.disabled)} label={safeText(values.label)} />;
    case "textarea": {
      const rows = safeCount(values.rows, 4, 12);
      return (
        <div className="space-y-1.5">
          {safeText(values.label) ? <PreviewText>{safeText(values.label)}</PreviewText> : null}
          <div aria-disabled={safeBoolean(values.disabled) || undefined} className={`space-y-2 rounded-md border p-3 ${safeBoolean(values.disabled) ? "border-neutral-300 bg-neutral-100" : "border-neutral-400 bg-white"}`}>
            {Array.from({ length: Math.min(rows, 5) }, (_, index) => (
              <PreviewLine key={index} className={index === rows - 1 ? "w-2/3" : "w-full"} />
            ))}
            {safeText(values.placeholder) ? <PreviewText muted>{safeText(values.placeholder)}</PreviewText> : null}
          </div>
        </div>
      );
    }
    default:
      return undefined;
  }
}

function renderData(id: string, values: PreviewValues): ReactNode | undefined {
  switch (id) {
    case "avatar": {
      const size = safeText(values.size, "default");
      const sizeClass = size === "sm" ? "size-8 text-xs" : size === "lg" ? "size-16 text-base" : "size-12 text-sm";
      return (
        <div className={`grid place-items-center rounded-full border border-neutral-500 bg-neutral-100 font-semibold text-neutral-900 ${sizeClass}`}>
          {safeText(values.initials, "JD")}
        </div>
      );
    }
    case "chart": {
      const count = safeCount(values.dataPoints, 5, 12);
      const chartType = safeText(values.chartType, "bar");
      const points = Array.from({ length: count }, (_, index) => `${(index / Math.max(1, count - 1)) * 100},${78 - ((index * 29 + 13) % 68)}`).join(" ");
      return (
        <div className="space-y-2">
          <PreviewHeading>{chartType} chart</PreviewHeading>
          {chartType === "pie" ? (
            <div role="img" aria-label="Pie chart preview" className="mx-auto size-24 rounded-full border border-neutral-500" style={{ background: "conic-gradient(#171717 0 28%, #d4d4d4 28% 100%)" }} />
          ) : chartType === "bar" ? (
            <div className="flex h-24 items-end gap-2 border-b border-l border-neutral-400 px-2 pb-1">
              {Array.from({ length: count }, (_, index) => {
                const height = 24 + ((index * 29 + 13) % 68);
                return <div key={index} aria-hidden="true" className="min-w-2 flex-1 bg-neutral-400" style={{ height: `${height}%` }} />;
              })}
            </div>
          ) : (
            <svg role="img" aria-label={`${chartType} chart preview`} viewBox="0 0 100 80" className="h-24 w-full border-b border-l border-neutral-400">
              {chartType === "area" ? <polygon points={`0,80 ${points} 100,80`} fill="#f5f5f5" stroke="none" /> : null}
              <polyline points={points} fill="none" stroke="#171717" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          <div className="flex justify-between"><PreviewLine className="w-1/4" /><PreviewLine className="w-1/4" /></div>
        </div>
      );
    }
    case "data-table":
    case "table": {
      const columns = safeCount(values.columnCount, 3, 8);
      const rows = safeCount(values.rowCount, 4, 8);
      const showHeader = values.showHeader !== false;
      return (
        <div className="space-y-2">
          {safeText(values.caption) ? <PreviewText muted>{safeText(values.caption)}</PreviewText> : null}
          <div className="overflow-hidden rounded-sm border border-neutral-400">
            {showHeader ? <PreviewTableRow columns={columns} header /> : null}
            {Array.from({ length: rows }, (_, index) => <PreviewTableRow key={index} columns={columns} />)}
          </div>
        </div>
      );
    }
    default:
      return undefined;
  }
}

function PreviewTableRow({ columns, header = false }: { columns: number; header?: boolean }) {
  return (
    <div className={`grid ${header ? "bg-neutral-100" : "bg-white"}`} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {Array.from({ length: columns }, (_, index) => (
        <div key={index} className={`min-w-0 truncate border-b border-r border-neutral-300 px-2 py-1.5 text-xs leading-4 ${header ? "font-medium text-neutral-900" : "text-neutral-700"}`}>
          {header ? `Column ${index + 1}` : index === 0 ? `Row ${index + 1}` : "—"}
        </div>
      ))}
    </div>
  );
}

function renderFeedback(id: string, values: PreviewValues): ReactNode | undefined {
  switch (id) {
    case "alert":
      return (
        <div className={`space-y-1 rounded-md border bg-white p-3 ${values.variant === "destructive" ? "border-2 border-neutral-950" : "border-neutral-500"}`}>
          <PreviewHeading>{safeText(values.title, "Heads up")}</PreviewHeading>
          <PreviewText muted>{safeText(values.description)}</PreviewText>
          {values.variant === "destructive" ? <PreviewTag variant="destructive">Destructive</PreviewTag> : null}
        </div>
      );
    case "badge":
      return <PreviewTag variant={safeText(values.variant, "default")}>{safeText(values.text, "Badge")}</PreviewTag>;
    case "marker":
      return <div className="flex items-center gap-2"><PreviewTag variant={safeText(values.variant, "default")}>{safeText(values.text, "New messages")}</PreviewTag></div>;
    case "progress":
      return (
        <div className="space-y-2">
          {safeBoolean(values.showLabel) ? <PreviewText>{safeNumber(values.value, 60)}%</PreviewText> : null}
          <PreviewProgress value={safeNumber(values.value, 60)} disabled={safeBoolean(values.disabled)} />
        </div>
      );
    case "skeleton": {
      const count = safeCount(values.count, 3, 8);
      const shape = safeText(values.shape, "line");
      return (
        <div className="space-y-2">
          {Array.from({ length: count }, (_, index) => (
            <div
              key={index}
              aria-hidden="true"
              className={`border border-neutral-300 bg-neutral-100 ${shape === "circle" ? "size-8 rounded-full" : shape === "rectangle" ? "h-10 w-full rounded-md" : `h-3 rounded-full ${index === count - 1 ? "w-2/3" : "w-full"}`}`}
            />
          ))}
        </div>
      );
    }
    case "spinner":
      {
      const sizeClass = safeText(values.size, "default") === "sm" ? "size-4" : safeText(values.size, "default") === "lg" ? "size-7" : "size-5";
      return (
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className={`${sizeClass} rounded-full border-2 border-neutral-300 border-t-neutral-950`} />
          <PreviewText>{safeText(values.label, "Loading")}</PreviewText>
        </div>
      );
      }
    case "toast":
      return (
        <div className={`flex items-start gap-3 rounded-md border bg-white p-3 shadow-sm ${values.variant === "destructive" ? "border-2 border-neutral-950" : "border-neutral-500"}`}>
          <span aria-hidden="true" className="mt-1 size-2 rounded-full bg-neutral-900" />
          <div className="min-w-0 space-y-1">
            <PreviewHeading>{safeText(values.title, "Saved")}</PreviewHeading>
            <PreviewText muted>{safeText(values.description)}</PreviewText>
          </div>
        </div>
      );
    case "trace": {
      const count = safeCount(values.stepCount, 3, 8);
      return (
        <div className="space-y-2 rounded-md border border-neutral-400 bg-white p-3">
          <div className="flex items-center justify-between gap-2"><PreviewHeading>{safeText(values.title, "Agent activity")}</PreviewHeading><PreviewTag variant={values.status === "error" ? "destructive" : values.status === "complete" ? "secondary" : "default"}>{safeText(values.status, "running")}</PreviewTag></div>
          {Array.from({ length: count }, (_, index) => (
            <div key={index} className="flex items-center gap-2 border-l border-neutral-400 pl-3">
              <span aria-hidden="true" className="size-2 rounded-full border border-neutral-600 bg-neutral-200" />
              <PreviewText>Step {index + 1}</PreviewText>
            </div>
          ))}
        </div>
      );
    }
    default:
      return undefined;
  }
}

function renderContent(id: string, values: PreviewValues): ReactNode | undefined {
  switch (id) {
    case "attachment":
      return (
        <div className="flex min-w-0 items-center gap-3 rounded-md border border-neutral-400 bg-white p-2">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center border border-neutral-400 bg-neutral-100 text-xs font-semibold">PDF</span>
          <div className="min-w-0 flex-1"><PreviewText>{safeText(values.fileName, "Attachment")}</PreviewText><PreviewText muted>{safeText(values.fileSize)}</PreviewText></div>
          <PreviewTag outline>{safeText(values.status, "uploaded")}</PreviewTag>
        </div>
      );
    case "bubble": {
      const fromUser = safeText(values.role, "user") === "user";
      return <div className={`max-w-[85%] rounded-xl border border-neutral-500 px-3 py-2 ${fromUser ? "ml-auto bg-neutral-100" : "bg-white"}`}><PreviewText>{safeText(values.text, "A message from the user.")}</PreviewText></div>;
    }
    case "code-block": {
      const code = safeText(values.code, "const answer = 42");
      const showLineNumbers = safeBoolean(values.showLineNumbers, true);
      const lines = code.split("\n").slice(0, 5);
      return (
        <div className="overflow-hidden rounded-md border border-neutral-500 bg-white">
          <div className="flex items-center justify-between border-b border-neutral-300 bg-neutral-100 px-3 py-2 text-xs text-neutral-800"><span>{safeText(values.language, "text")}</span><span aria-hidden="true">•••</span></div>
          <pre className="m-0 overflow-hidden px-3 py-2 font-mono text-xs leading-5 text-neutral-950">{lines.map((line, index) => <span key={index} className="block truncate">{showLineNumbers ? `${index + 1}  ` : ""}{line}</span>)}</pre>
        </div>
      );
    }
    case "kbd":
      return <kbd className="inline-flex min-h-7 items-center rounded-md border border-neutral-400 bg-neutral-100 px-2 font-mono text-xs text-neutral-950">{safeText(values.keys, "⌘ K")}</kbd>;
    case "message":
      return (
        <div className="space-y-2 rounded-md border border-neutral-400 bg-white p-3">
          <div className="flex items-center gap-2"><span aria-hidden="true" className="size-6 rounded-full border border-neutral-500 bg-neutral-100" /><PreviewText>{safeText(values.author, "Assistant")}</PreviewText><PreviewTag outline>{safeText(values.role, "assistant")}</PreviewTag></div>
          <PreviewText>{safeText(values.text, "How can I help?")}</PreviewText>
        </div>
      );
    case "message-scroller": {
      const count = safeCount(values.messageCount, 4, 8);
      return (
        <div className="space-y-2 rounded-md border border-neutral-400 bg-neutral-50 p-3">
          {Array.from({ length: Math.min(count, 4) }, (_, index) => (
            <div key={index} className={`max-w-[85%] rounded-lg border border-neutral-400 px-2 py-1.5 ${index % 2 === 0 ? "ml-auto bg-neutral-100" : "bg-white"}`}><PreviewLine className="w-24" /></div>
          ))}
          {count > 4 ? <PreviewText muted>+{count - 4} more messages</PreviewText> : null}
          <PreviewText muted>{safeBoolean(values.autoScroll) ? "Auto-scroll on" : "Auto-scroll off"}</PreviewText>
        </div>
      );
    }
    case "typography": {
      const variant = safeText(values.variant, "p");
      const text = safeText(values.text, "Typography sample");
      const className = variant === "h1" ? "text-xl font-semibold" : variant === "h2" ? "text-lg font-semibold" : variant === "h3" ? "text-base font-semibold" : variant === "lead" || variant === "large" ? "text-base" : variant === "small" || variant === "muted" ? "text-xs text-neutral-700" : "text-sm";
      return <div className={`${className} leading-6 text-neutral-950 ${variant === "blockquote" ? "border-l-2 border-neutral-500 pl-3 italic" : ""}`}>{text}</div>;
    }
    default:
      return undefined;
  }
}

function renderStructure(id: string, values: PreviewValues): ReactNode | undefined {
  switch (id) {
    case "accordion": {
      const count = safeCount(values.itemCount, 3, 8);
      const expandedIndex = safeNumber(values.expandedIndex, 0);
      const expanded = expandedIndex >= 0 && expandedIndex < count ? expandedIndex : -1;
      return (
        <div className="overflow-hidden rounded-md border border-neutral-400">
          {Array.from({ length: count }, (_, index) => (
            <div key={index} className="border-b border-neutral-300 px-3 py-2 last:border-b-0">
              <div className="flex items-center justify-between gap-3"><PreviewText>Item {index + 1}</PreviewText><span aria-hidden="true" className="text-xs">{index === expanded ? "−" : "+"}</span></div>
              {index === expanded ? <PreviewText muted>Content for this item.</PreviewText> : null}
            </div>
          ))}
        </div>
      );
    }
    case "aspect-ratio": {
      const ratio = Math.max(0.25, Math.min(4, safeNumber(values.ratio, 1.7778)));
      return <div className="grid w-full place-items-center rounded-sm border border-dashed border-neutral-500 bg-neutral-50 text-xs text-neutral-700" style={{ aspectRatio: String(ratio) }}>Aspect ratio {ratio.toFixed(2)}</div>;
    }
    case "card":
      return (
        <div className="space-y-3 rounded-md border border-neutral-400 bg-white p-3">
          <div><PreviewHeading>{safeText(values.title, "Card title")}</PreviewHeading><PreviewText muted>{safeText(values.description)}</PreviewText></div>
          <PreviewLine className="w-3/4" />
          {safeBoolean(values.showFooter) ? <div className="border-t border-neutral-300 pt-2"><PreviewButton variant="outline">Continue</PreviewButton></div> : null}
        </div>
      );
    case "carousel": {
      const count = safeCount(values.itemCount, 3, 8);
      return (
        <div className="space-y-2">
          <div className={`flex gap-2 ${values.orientation === "vertical" ? "flex-col" : "flex-row overflow-hidden"}`}>
            {Array.from({ length: count }, (_, index) => <div key={index} className="grid min-h-16 min-w-16 flex-1 place-items-center border border-neutral-400 bg-neutral-100 text-xs text-neutral-700">{index + 1}</div>)}
          </div>
          <div className="flex justify-center gap-1" aria-hidden="true">{Array.from({ length: Math.min(count, 5) }, (_, index) => <span key={index} className={`size-1.5 rounded-full ${index === 0 ? "bg-neutral-900" : "bg-neutral-300"}`} />)}</div>
        </div>
      );
    }
    case "collapsible":
      return (
        <div className="rounded-md border border-neutral-400 bg-white p-3">
          <div className="flex items-center justify-between gap-2"><PreviewText>{safeText(values.title, "More information")}</PreviewText><span aria-hidden="true">{safeBoolean(values.open) ? "−" : "+"}</span></div>
          {safeBoolean(values.open) ? <div className="mt-2 border-t border-neutral-300 pt-2"><PreviewText muted>{safeText(values.content)}</PreviewText></div> : null}
        </div>
      );
    case "direction": {
      const direction = safeText(values.direction, "ltr") === "rtl" ? "rtl" : "ltr";
      return <div dir={direction} className="space-y-2 rounded-md border border-neutral-400 bg-white p-3 text-xs text-neutral-800"><PreviewText>{direction.toUpperCase()} layout</PreviewText><PreviewLine className="w-3/4" /><PreviewLine className="w-1/2" /></div>;
    }
    case "empty":
      return (
        <div className="flex min-h-28 flex-col items-center justify-center rounded-md border border-dashed border-neutral-400 bg-white p-4 text-center">
          <span aria-hidden="true" className="mb-2 grid size-8 place-items-center rounded-full border border-neutral-400 bg-neutral-100">∅</span>
          <PreviewHeading>{safeText(values.title, "No results")}</PreviewHeading>
          <PreviewText muted>{safeText(values.description)}</PreviewText>
          {safeText(values.actionLabel) ? <div className="mt-3"><PreviewButton variant="outline">{safeText(values.actionLabel)}</PreviewButton></div> : null}
        </div>
      );
    case "item":
      {
        const variant = safeText(values.variant, "default");
        const variantClass = variant === "outline" ? "border-neutral-500 bg-white" : variant === "muted" ? "border-neutral-300 bg-neutral-100" : "border-neutral-400 bg-white";
        return <div className={`flex items-start gap-3 rounded-md border p-3 ${variantClass}`}><span aria-hidden="true" className="size-8 shrink-0 rounded-sm border border-neutral-400 bg-neutral-100" /><div className="min-w-0"><PreviewHeading>{safeText(values.title, "Item title")}</PreviewHeading><PreviewText muted>{safeText(values.description)}</PreviewText></div></div>;
      }
    case "resizable": {
      const count = safeCount(values.panelCount, 2, 3);
      const vertical = values.direction === "vertical";
      return (
        <div className={`flex min-h-20 gap-1 ${vertical ? "flex-col" : "flex-row"}`}>
          {Array.from({ length: count }, (_, index) => <div key={index} className="grid min-h-10 min-w-0 flex-1 place-items-center rounded-sm border border-neutral-400 bg-white text-xs text-neutral-700">Panel {index + 1}</div>)}
          <PreviewDivider vertical={!vertical} />
        </div>
      );
    }
    case "scroll-area": {
      const count = safeCount(values.contentLines, 8, 12);
      const orientation = safeText(values.orientation, "vertical");
      return (
        <div className="space-y-1">
          <div className={`max-h-28 overflow-hidden rounded-md border border-neutral-400 bg-white p-3 ${orientation !== "vertical" ? "overflow-x-auto" : ""}`}>
            <div className={orientation === "vertical" ? "space-y-2" : "flex w-max gap-2"}>
              {Array.from({ length: count }, (_, index) => <PreviewLine key={index} className={orientation === "vertical" ? (index % 3 === 2 ? "w-2/3" : "w-full") : "h-8 w-14 shrink-0"} />)}
            </div>
          </div>
          <PreviewText muted>{orientation} scroll</PreviewText>
        </div>
      );
    }
    case "separator":
      return <div className="grid min-h-12 place-items-center"><PreviewDivider vertical={values.orientation === "vertical"} /></div>;
    case "sidebar": {
      const count = safeCount(values.itemCount, 5, 8);
      const active = safeText(values.activeItem, "Overview");
      const variant = safeText(values.variant, "sidebar");
      return (
        <div className={`min-w-36 p-2 ${variant === "floating" ? "rounded-lg border border-neutral-500 bg-white shadow-sm" : variant === "inset" ? "rounded-md border border-dashed border-neutral-400 bg-neutral-100" : "rounded-md border border-neutral-400 bg-white"}`}>
          <div className="mb-2 flex items-center justify-between gap-2"><PreviewHeading>{safeText(values.title, "Workspace")}</PreviewHeading><PreviewTag outline>{variant}</PreviewTag></div>
          <div className="space-y-1">{Array.from({ length: count }, (_, index) => {
            const label = index === 0 ? active : `Menu item ${index + 1}`;
            return <div key={index} className={`rounded-sm px-2 py-1.5 text-xs leading-5 ${index === 0 ? "bg-neutral-100 font-medium text-neutral-950" : "text-neutral-800"}`}>{label}</div>;
          })}</div>
        </div>
      );
    }
    case "tabs": {
      const count = safeCount(values.tabCount, 3, 8);
      const active = safeText(values.activeTab, "tab-1");
      return (
        <div className="space-y-3">
          <div className="flex gap-1 border-b border-neutral-400">{Array.from({ length: count }, (_, index) => {
            const label = `tab-${index + 1}`;
            return <div key={label} className={`border-b-2 px-2 py-1.5 text-xs ${label === active ? "border-neutral-950 font-medium text-neutral-950" : "border-transparent text-neutral-700"}`}>{`Tab ${index + 1}`}</div>;
          })}</div>
          <PreviewText>Tab content</PreviewText>
        </div>
      );
    }
    default:
      return undefined;
  }
}

function renderNavigation(id: string, values: PreviewValues): ReactNode | undefined {
  switch (id) {
    case "breadcrumb": {
      const count = safeCount(values.itemCount, 3, 7);
      return <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs leading-5">{Array.from({ length: count }, (_, index) => <span key={index} className="flex items-center gap-2"><span className={index === count - 1 ? "font-medium text-neutral-950" : "text-neutral-700"}>{index === count - 1 ? safeText(values.currentLabel, "Current page") : `Section ${index + 1}`}</span>{index < count - 1 ? <span aria-hidden="true" className="text-neutral-500">/</span> : null}</span>)}</div>;
    }
    case "command": {
      const count = safeCount(values.itemCount, 4, 8);
      return (
        <div className="overflow-hidden rounded-md border border-neutral-400 bg-white">
          <div className="border-b border-neutral-300 px-3 py-2 text-xs text-neutral-700">⌕ &nbsp; {safeText(values.placeholder, "Type a command or search...")}</div>
          <div className="space-y-1 p-2">{Array.from({ length: count }, (_, index) => <div key={index} className={`rounded-sm px-2 py-1.5 text-xs ${index === 0 ? "bg-neutral-100 text-neutral-950" : "text-neutral-800"}`}>Command {index + 1}</div>)}</div>
        </div>
      );
    }
    case "menubar": {
      const count = safeCount(values.menuCount, 3, 6);
      const itemCount = safeCount(values.itemCount, 3, 8);
      return <div className="flex flex-wrap gap-1 rounded-md border border-neutral-400 bg-white p-1">{Array.from({ length: count }, (_, index) => <span key={index} className="rounded-sm px-2 py-1.5 text-xs text-neutral-900">Menu {index + 1}<span className="ml-1 text-neutral-600">· {itemCount}</span></span>)}</div>;
    }
    case "navigation-menu": {
      const count = safeCount(values.itemCount, 4, 8);
      const active = safeText(values.activeItem, "Overview");
      return <div className="flex flex-wrap gap-1 border-b border-neutral-300">{Array.from({ length: count }, (_, index) => <span key={index} className={`px-2 py-2 text-xs ${index === 0 ? "border-b-2 border-neutral-950 font-medium text-neutral-950" : "text-neutral-700"}`}>{index === 0 ? active : `Section ${index + 1}`}</span>)}</div>;
    }
    case "pagination": {
      const current = safeCount(values.currentPage, 2, 20);
      const count = safeCount(values.totalPages, 10, 20);
      return <div className="flex flex-wrap items-center gap-1"><PreviewButton variant="outline">‹</PreviewButton>{Array.from({ length: Math.min(count, 5) }, (_, index) => <span key={index} className={`grid size-8 place-items-center rounded-md border text-xs ${index + 1 === current ? "border-neutral-950 bg-neutral-950 text-white" : "border-neutral-300 bg-white text-neutral-900"}`}>{index + 1}</span>)}<PreviewButton variant="outline">›</PreviewButton></div>;
    }
    default:
      return undefined;
  }
}

function renderOverlay(id: string, values: PreviewValues): ReactNode | undefined {
  switch (id) {
    case "alert-dialog":
      return <OverlayPanel title={safeText(values.title, "Are you sure?")} description={safeText(values.description)}><div className="mt-3 flex justify-end gap-2"><PreviewButton variant="outline">{safeText(values.cancelLabel, "Cancel")}</PreviewButton><PreviewButton>{safeText(values.actionLabel, "Continue")}</PreviewButton></div></OverlayPanel>;
    case "context-menu":
      return (
        <div className="space-y-2">
          <PreviewButton variant="outline">{safeText(values.triggerLabel, "Right-click here")}</PreviewButton>
          <OverlayPanel title="Context menu"><MenuRows count={safeCount(values.itemCount, 4, 8)} /></OverlayPanel>
        </div>
      );
    case "dropdown-menu": {
      const disabled = safeBoolean(values.disabled);
      return (
        <div className="space-y-2">
          <PreviewButton variant="outline" disabled={disabled}>{safeText(values.triggerLabel, "Open menu")}</PreviewButton>
          {disabled ? <PreviewText muted>Menu closed while disabled</PreviewText> : <OverlayPanel title="Menu"><MenuRows count={safeCount(values.itemCount, 4, 8)} /></OverlayPanel>}
        </div>
      );
    }
    case "dialog":
    case "drawer":
    case "sheet": {
      const isOpen = safeBoolean(values.open, true);
      const side = safeText(values.side);
      if (!isOpen) {
        return <PreviewButton variant="outline">Open {id === "dialog" ? "dialog" : id}</PreviewButton>;
      }
      const sideClass = side === "top" ? "border-t-4" : side === "right" ? "border-r-4" : side === "bottom" ? "border-b-4" : side === "left" ? "border-l-4" : "";
      return (
        <OverlayPanel className={sideClass} title={safeText(values.title, "Dialog title")} description={safeText(values.description)}>
          <PreviewText muted>{side ? `Open from ${side}` : "Open dialog"}</PreviewText>
        </OverlayPanel>
      );
    }
    case "hover-card":
      return <OverlayPanel title={safeText(values.title, "Jane Doe")} description={safeText(values.description)}><PreviewText muted>Trigger: {safeText(values.triggerLabel, "@username")}</PreviewText></OverlayPanel>;
    case "popover":
      return safeBoolean(values.open, true) ? (
        <div className="space-y-2">
          <PreviewButton variant="outline">{safeText(values.triggerLabel, "Open popover")}</PreviewButton>
          <OverlayPanel title={safeText(values.title, "Popover title")}><PreviewText muted>Popover content</PreviewText></OverlayPanel>
        </div>
      ) : <PreviewButton variant="outline">{safeText(values.triggerLabel, "Open popover")}</PreviewButton>;
    case "tooltip":
      return <div className="inline-flex flex-col items-center gap-1"><div className="rounded-md border border-neutral-400 bg-neutral-100 px-2 py-1 text-xs text-neutral-900">{safeText(values.content, "Helpful information")}</div><span aria-hidden="true" className="size-2 rotate-45 border-b border-r border-neutral-400 bg-neutral-100" /><PreviewText muted>{safeText(values.triggerLabel, "Hover or focus")}</PreviewText></div>;
    default:
      return undefined;
  }
}

function OverlayPanel({ title, description, children, className = "" }: { title: string; description?: string; children?: ReactNode; className?: string }) {
  return (
    <div className={`mx-auto max-w-sm rounded-md border border-neutral-500 bg-white p-3 shadow-sm ${className}`}>
      <PreviewHeading>{title}</PreviewHeading>
      {description ? <PreviewText muted>{description}</PreviewText> : null}
      {children}
    </div>
  );
}

function MenuRows({ count }: { count: number }) {
  return <div className="mt-2 space-y-1">{Array.from({ length: count }, (_, index) => <div key={index} className="border-b border-neutral-200 px-2 py-1.5 text-xs text-neutral-900 last:border-b-0">Menu item {index + 1}</div>)}</div>;
}

function GenericComponentPreview({
  definition,
  values,
}: {
  definition: ComponentDefinition;
  values: PreviewValues;
}) {
  return (
    <div className="space-y-2 rounded-sm border border-dashed border-neutral-400 bg-neutral-50 p-3">
      <div className="flex items-center justify-between gap-2">
        <PreviewHeading>{definition.displayName}</PreviewHeading>
        <PreviewTag outline>{definition.category}</PreviewTag>
      </div>
      <code className="block font-mono text-[11px] leading-4 text-neutral-700">{definition.id}</code>
      <div className="space-y-1">
        {definition.properties.map((property) => (
          <PreviewValueRow key={property.key} label={property.label} value={formatPropertyValue(property, values[property.key])} />
        ))}
      </div>
      <PreviewText muted>Shared wireframe fallback</PreviewText>
    </div>
  );
}

function formatPropertyValue(property: ComponentProperty, value: ComponentPropertyValue): ComponentPropertyValue {
  if (typeof value === "string" && value.length === 0) return "—";
  if (property.type === "text" && typeof value === "string") return safeText(value);
  return value;
}
