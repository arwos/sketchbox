export const pageDragMimeType = "application/x-sketchbox-page-item";

export type PageDragPayload =
  | { kind: "component"; id: string }
  | { kind: "node"; id: string };

export function setPageDragPayload(
  dataTransfer: DataTransfer,
  payload: PageDragPayload,
  effect: "copy" | "move",
): void {
  const encoded = JSON.stringify(payload);
  dataTransfer.effectAllowed = effect;
  dataTransfer.setData(pageDragMimeType, encoded);
  dataTransfer.setData("text/plain", encoded);
}

export function hasPageDragPayload(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(pageDragMimeType);
}

export function readPageDragPayload(dataTransfer: DataTransfer): PageDragPayload | null {
  const raw = dataTransfer.getData(pageDragMimeType) || dataTransfer.getData("text/plain");
  if (!raw || raw.length > 1024) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || !("kind" in value) || !("id" in value)) return null;
    if ((value.kind !== "component" && value.kind !== "node") || typeof value.id !== "string") return null;
    if (value.id.length === 0 || value.id.length > 256 || value.id !== value.id.trim()) return null;
    return { kind: value.kind, id: value.id };
  } catch {
    return null;
  }
}
