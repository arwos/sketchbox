import type { ReactNode } from "react";

export type PreviewScalar = string | number | boolean;
export type PreviewValues = Readonly<Record<string, PreviewScalar>>;

const lineClass = "h-2 rounded-sm bg-neutral-200";
const textClass = "min-w-0 truncate text-xs leading-5 text-neutral-800";

export function PreviewFrame({
  componentId,
  displayName,
  showLabel = true,
  rendererKind,
  className = "",
  children,
}: {
  componentId: string;
  displayName: string;
  showLabel?: boolean;
  rendererKind?: "specific" | "fallback" | "unknown";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-component-id={componentId}
      data-renderer={rendererKind}
      className={`min-w-0 text-neutral-950 ${className}`}
    >
      <div className="min-w-0">{children}</div>
      {showLabel ? (
        <div className="mt-3 border-t border-neutral-200 pt-2 text-xs font-medium leading-5 text-neutral-800">
          {displayName}
        </div>
      ) : null}
    </div>
  );
}

export function PreviewHeading({ children }: { children: ReactNode }) {
  return <div className="mb-2 truncate text-sm font-semibold leading-5 text-neutral-950">{children}</div>;
}

export function PreviewText({ children, muted = false, attribute = false }: { children: ReactNode; muted?: boolean; attribute?: boolean }) {
  return <p data-preview-attribute={attribute || undefined} className={`m-0 text-xs leading-5 ${muted ? "text-neutral-700" : "text-neutral-900"}`}>{children}</p>;
}

export function PreviewLine({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`${lineClass} ${className}`} />;
}

export function PreviewDivider({ vertical = false }: { vertical?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={vertical ? "mx-2 w-px self-stretch bg-neutral-300" : "my-2 h-px w-full bg-neutral-300"}
    />
  );
}

export function PreviewButton({
  children,
  variant = "default",
  size = "default",
  disabled = false,
  pressed = false,
}: {
  children: ReactNode;
  variant?: string;
  size?: string;
  disabled?: boolean;
  pressed?: boolean;
}) {
  const variantClass =
    variant === "default"
      ? "border-neutral-950 bg-neutral-950 text-white"
      : variant === "secondary"
        ? "border-neutral-300 bg-neutral-100 text-neutral-950"
        : variant === "destructive"
          ? "border-2 border-neutral-950 bg-white text-neutral-950"
          : variant === "ghost" || variant === "link"
            ? "border-transparent bg-white text-neutral-950"
            : "border-neutral-400 bg-white text-neutral-950";
  const sizeClass =
    size === "sm" || size === "icon-sm"
      ? "min-h-7 px-2 py-1"
      : size === "lg" || size === "icon-lg"
        ? "min-h-11 px-4 py-2"
        : size.startsWith("icon")
          ? "size-9 px-0 py-0"
          : "min-h-9 px-3 py-1.5";
  return (
    <div
      aria-disabled={disabled || undefined}
      data-pressed={pressed || undefined}
      className={`inline-flex max-w-full items-center justify-center truncate rounded-md border text-xs font-medium leading-5 ${variantClass} ${sizeClass} ${pressed ? "ring-1 ring-neutral-500 ring-offset-1" : ""} ${variant === "link" ? "underline underline-offset-2" : ""} ${disabled ? "border-neutral-400 bg-neutral-100 text-neutral-700" : ""}`}
    >
      {children}
    </div>
  );
}

export function PreviewField({
  label,
  value,
  placeholder,
  disabled = false,
  invalid = false,
}: {
  label?: string;
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      {label ? <div className="truncate text-xs font-medium leading-5 text-neutral-900">{label}</div> : null}
      <div
        aria-disabled={disabled || undefined}
        className={`flex min-h-9 min-w-0 items-center rounded-md border px-3 py-1.5 text-xs leading-5 ${disabled ? "border-neutral-300 bg-neutral-100 text-neutral-700" : invalid ? "border-2 border-neutral-900 bg-white text-neutral-900" : "border-neutral-400 bg-white text-neutral-800"}`}
      >
        <span className="truncate">{value || placeholder || ""}</span>
      </div>
    </div>
  );
}

export function PreviewCheck({ checked = false, disabled = false, label }: { checked?: boolean; disabled?: boolean; label?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden="true"
        className={`grid size-4 shrink-0 place-items-center rounded-[3px] border ${disabled ? "border-neutral-400 bg-neutral-100 text-neutral-700" : checked ? "border-neutral-950 bg-neutral-950 text-white" : "border-neutral-500 bg-white text-transparent"}`}
      >
        <span className="text-[10px] leading-none">✓</span>
      </span>
      {label ? <span className={`${textClass} ${disabled ? "text-neutral-700" : ""}`}>{label}</span> : null}
    </div>
  );
}

export function PreviewSwitch({ checked = false, disabled = false, label }: { checked?: boolean; disabled?: boolean; label?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden="true"
        className={`flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 ${disabled ? "border-neutral-400 bg-neutral-100" : checked ? "border-neutral-600 bg-neutral-900" : "border-neutral-600 bg-neutral-100"} ${checked ? "justify-end" : "justify-start"}`}
      >
        <span className={`size-3.5 rounded-full ${disabled ? "bg-neutral-500" : checked ? "bg-white" : "bg-neutral-700"}`} />
      </span>
      {label ? <span className={textClass}>{label}</span> : null}
    </div>
  );
}

export function PreviewTag({ children, variant = "default", outline = false }: { children: ReactNode; variant?: string; outline?: boolean }) {
  const variantClass =
    outline || variant === "outline"
      ? "border-neutral-400 bg-white text-neutral-900"
      : variant === "secondary"
        ? "border-neutral-300 bg-neutral-100 text-neutral-900"
        : variant === "destructive"
          ? "border-2 border-neutral-950 bg-white text-neutral-950"
          : "border-neutral-900 bg-neutral-900 text-white";
  return (
    <span className={`inline-flex max-w-full truncate rounded-sm border px-2 py-0.5 text-xs font-medium leading-4 ${variantClass}`}>
      {children}
    </span>
  );
}

export function PreviewProgress({ value, max = 100, disabled = false }: { value: number; max?: number; disabled?: boolean }) {
  const percent = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div
      role="img"
      aria-label={`Progress ${Math.round(percent)} percent`}
      className={`h-2 overflow-hidden rounded-full border ${disabled ? "border-neutral-300 bg-neutral-100" : "border-neutral-400 bg-neutral-100"}`}
    >
      <div className={`h-full ${disabled ? "bg-neutral-500" : "bg-neutral-900"}`} style={{ width: `${percent}%` }} />
    </div>
  );
}

export function PreviewValueRow({ label, value }: { label: string; value: PreviewScalar }) {
  const display = typeof value === "boolean" ? (value ? "On" : "Off") : String(value);
  return (
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-xs leading-5">
      <span className="truncate text-neutral-700">{label}</span>
      <span className="min-w-0 truncate text-right text-neutral-950">{display}</span>
    </div>
  );
}

export function safeCount(value: PreviewScalar | undefined, fallback: number, maximum = 12): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(maximum, Math.floor(value)));
}

export function safeText(value: PreviewScalar | undefined, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  if (value.length <= 240) return value;
  return `${value.slice(0, 237)}…`;
}

export function safeBoolean(value: PreviewScalar | undefined, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function safeNumber(value: PreviewScalar | undefined, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
