import {
  createDefaultProps,
  getComponentDefinition,
  type ComponentDefinition,
  type ComponentProperty,
  type ComponentPropertyValue,
} from "../model/catalog";
import { renderComponentBody } from "./component-renderers";
import { PreviewFrame, type PreviewValues } from "./preview-primitives";

export interface WireframePreviewProps {
  componentId: string;
  properties?: Readonly<Record<string, unknown>>;
  className?: string;
  showLabel?: boolean;
  showAttributes?: boolean;
}

// WireframePreview renders a static, monochrome sketch from catalog metadata
// and plain JSON-compatible component properties.
export function WireframePreview({
  componentId,
  properties,
  className,
  showLabel = true,
  showAttributes = true,
}: WireframePreviewProps) {
  const definition = getComponentDefinition(componentId);
  if (!definition) {
    return (
      <PreviewFrame
        componentId={componentId.slice(0, 120)}
        displayName="Неизвестный компонент"
        rendererKind="unknown"
        showLabel={showLabel}
        className={className}
      >
        <div className="space-y-2 rounded-sm border border-dashed border-neutral-500 bg-neutral-50 p-3">
          <div className="text-xs font-semibold leading-5 text-neutral-900">Неизвестный тип компонента</div>
          <code className="block break-all font-mono text-xs leading-5 text-neutral-800">{componentId.slice(0, 120) || "(empty)"}</code>
        </div>
      </PreviewFrame>
    );
  }

  const values = resolvePreviewValues(definition, properties ?? {});
  const rendered = renderComponentBody(definition, values, { showAttributes });
  return (
    <PreviewFrame
      componentId={definition.id}
      displayName={definition.displayName}
      rendererKind={rendered.kind}
      showLabel={showLabel}
      className={className}
    >
      {rendered.content}
    </PreviewFrame>
  );
}

function resolvePreviewValues(
  definition: ComponentDefinition,
  source: Readonly<Record<string, unknown>>,
): PreviewValues {
  const values: Record<string, ComponentPropertyValue> = createDefaultProps(definition);
  for (const property of definition.properties) {
    const candidate = source[property.key];
    const accepted = validatePropertyValue(property, candidate);
    if (accepted !== undefined) {
      values[property.key] = accepted;
    }
  }
  return values;
}

function validatePropertyValue(
  property: ComponentProperty,
  value: unknown,
): ComponentPropertyValue | undefined {
  switch (property.type) {
    case "text":
      return typeof value === "string" ? value : undefined;
    case "select":
      return typeof value === "string" && property.options.includes(value) ? value : undefined;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
      if (property.min !== undefined && value < property.min) return undefined;
      if (property.max !== undefined && value > property.max) return undefined;
      return value;
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
  }
}
