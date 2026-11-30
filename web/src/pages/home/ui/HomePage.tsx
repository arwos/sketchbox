import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  createDefaultProps,
  getComponentDefinition,
  type ComponentGroupDefinition,
  type ComponentSlotDefinition,
  WireframePreview,
} from "@/entities/component-catalog";
import {
  countPageNodes,
  connectPage,
  createPage,
  createProject,
  deletePage,
  deleteProject,
  findNodeLocation,
  hasPageDragPayload,
  insertPageNode,
  listPages,
  listProjects,
  loadPage,
  movePageNode,
  readPageDragPayload,
  removePageNode,
  renameProject,
  savePage,
  PageRPCError,
  setPageDragPayload,
  updatePageNode,
} from "@/entities/page";
import type { Dimension, NodeDropTarget, NodePlacement, PageActivity, PageConnectionStatus, PageDocument, PageDragPayload, PageNode, PageRealtimeSession, PageSummary, ProjectSummary } from "@/entities/page";
import { ComponentPalette } from "@/widgets/component-palette";
import { PageInspector } from "@/widgets/page-inspector";
import { useLocale } from "@/app/i18n/LocaleProvider";
import type { Translate } from "@/app/i18n/LocaleProvider";

interface PageRoute {
  pageID: string | null;
  valid: boolean;
}

type NameDialogState = { entity: "project" | "page"; action: "create" | "rename"; targetID?: string };
type DeleteTarget = { entity: "project" | "page"; id: string; name: string };

const canvasPresets = [
  { id: "desktop", label: "Desktop", width: 1440, height: 900 },
  { id: "tablet", label: "Tablet", width: 768, height: 1024 },
  { id: "mobile", label: "Mobile", width: 390, height: 844 },
] as const;

type CanvasPresetID = (typeof canvasPresets)[number]["id"];

const canvasPresetStorageKey = "sketchbox.canvasPreset";

function readCanvasPreset(): CanvasPresetID {
  try {
    const savedPreset = window.localStorage.getItem(canvasPresetStorageKey);
    return canvasPresets.find((preset) => preset.id === savedPreset)?.id ?? "desktop";
  } catch {
    return "desktop";
  }
}

function readPageRoute(): PageRoute {
  const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
  if (pathname === "/") return { pageID: null, valid: true };
  const match = /^\/pages\/([^/]+)$/.exec(pathname);
  if (!match) return { pageID: null, valid: false };
  try {
    const pageID = decodeURIComponent(match[1]);
    return { pageID, valid: pageID.length > 0 };
  } catch {
    return { pageID: null, valid: false };
  }
}

function acceptsPlacement(parent: PageNode, placement: NodePlacement): boolean {
  const definition = getComponentDefinition(parent.type);
  if (!definition) return false;
  if (placement.groupType) {
    const group = definition.groups.find((candidate) => candidate.id === placement.groupType);
    return Boolean(
      group?.slots.some((slot) => slot.id === placement.slotID)
      && placement.groupID
      && parent.groups?.[placement.groupType]?.some((instance) => instance.id === placement.groupID),
    );
  }
  return definition.slots.some((slot) => slot.id === placement.slotID);
}

function defaultDropTarget(node: PageNode): NodeDropTarget | null {
  const definition = getComponentDefinition(node.type);
  if (!definition) return null;
  const defaultGroup = definition.groups.find((candidate) => candidate.id === definition.defaultGroupType);
  const defaultInstance = defaultGroup ? node.groups?.[defaultGroup.id]?.[0] : undefined;
  const defaultGroupSlot = defaultGroup?.slots.find((candidate) => candidate.id === definition.defaultSlot) ?? defaultGroup?.slots[0];
  if (defaultGroup && defaultInstance && defaultGroupSlot) {
    return { kind: "inside", parentID: node.id, slotID: defaultGroupSlot.id, groupType: defaultGroup.id, groupID: defaultInstance.id };
  }
  if (defaultGroup) return null;
  const slot = definition.slots.find((candidate) => candidate.id === definition.defaultSlot) ?? definition.slots[0];
  if (slot) return { kind: "inside", parentID: node.id, slotID: slot.id };
  const group = defaultGroup ?? definition.groups[0];
  const instance = group ? node.groups?.[group.id]?.[0] : undefined;
  const groupSlot = group?.slots[0];
  if (!group || !instance || !groupSlot) return null;
  return { kind: "inside", parentID: node.id, slotID: groupSlot.id, groupType: group.id, groupID: instance.id };
}

type DropPlacement = "before" | "inside" | "after";

interface PageMutationResult {
  nodes: PageNode[];
  announcement: string;
  selectedNodeID?: string;
}

type PageNodeMutation = (page: PageDocument) => PageMutationResult | null;

function getNodeDropTarget(event: DragEvent<HTMLElement>, node: PageNode): { target: NodeDropTarget; placement: DropPlacement } {
  const bounds = event.currentTarget.getBoundingClientRect();
  const relativeY = bounds.height > 0 ? (event.clientY - bounds.top) / bounds.height : 0.5;
  const insideTarget = defaultDropTarget(node);
  if (insideTarget && relativeY >= 0.25 && relativeY <= 0.75) {
    return { target: insideTarget, placement: "inside" };
  }
  const placement: DropPlacement = relativeY < 0.5 ? "before" : "after";
  return { target: { kind: placement, nodeID: node.id }, placement };
}

function dropPlacementClass(placement: DropPlacement | null): string {
  if (placement === "before") return "border-t-2 border-t-neutral-950";
  if (placement === "after") return "border-b-2 border-b-neutral-950";
  if (placement === "inside") return "ring-2 ring-inset ring-neutral-800 bg-neutral-50";
  return "";
}

function orderedChildren(parent: PageNode): PageNode[] {
  const definition = getComponentDefinition(parent.type);
  if (!definition) return parent.children;
  const originalIndex = new Map(parent.children.map((child, index) => [child.id, index]));
  const placementOrder = (node: PageNode): number[] => {
    if (node.groupType) {
      const groupIndex = definition.groups.findIndex((group) => group.id === node.groupType);
      const group = definition.groups[groupIndex];
      const instanceIndex = parent.groups?.[node.groupType]?.findIndex((instance) => instance.id === node.groupId) ?? -1;
      const slotIndex = group?.slots.findIndex((slot) => slot.id === node.slot) ?? -1;
      return [1, groupIndex < 0 ? Number.MAX_SAFE_INTEGER : groupIndex, instanceIndex < 0 ? Number.MAX_SAFE_INTEGER : instanceIndex, slotIndex < 0 ? Number.MAX_SAFE_INTEGER : slotIndex];
    }
    const slotIndex = definition.slots.findIndex((slot) => slot.id === node.slot);
    return [0, slotIndex < 0 ? Number.MAX_SAFE_INTEGER : slotIndex, 0, 0];
  };
  return [...parent.children].sort((left, right) => {
    const leftOrder = placementOrder(left);
    const rightOrder = placementOrder(right);
    for (let index = 0; index < leftOrder.length; index += 1) {
      const delta = (leftOrder[index] ?? 0) - (rightOrder[index] ?? 0);
      if (delta !== 0) return delta;
    }
    return (originalIndex.get(left.id) ?? 0) - (originalIndex.get(right.id) ?? 0);
  });
}

function dragLeftTarget(event: DragEvent<HTMLElement>): boolean {
  const relatedTarget = event.relatedTarget;
  return !(relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget));
}

function activityActor(source: PageActivity["source"], t: Translate): string {
  if (source === "mcp") return t("AI через MCP");
  if (source === "system") return "Sketchbox";
  return t("Вы");
}

function activityAction(activity: PageActivity, t: Translate): string {
  if (activity.action === "create") return t("создал страницу");
  if (activity.action === "undo") return t("отменил последнее изменение");
  if (activity.changes.length === 0) return t("сохранил страницу");
  return t("изменил {count} элементов", { count: activity.changes.length });
}

function nodeChangeLabel(kind: PageActivity["changes"][number]["kind"], t: Translate): string {
  const labels = { add: "Добавлен", update: "Изменён", move: "Перемещён", delete: "Удалён" };
  return t(labels[kind]);
}

function LayerBranch({
  node,
  parentNode,
  depth,
  selectedNodeID,
  onSelect,
  onDeleteNode,
  editingEnabled,
}: {
  node: PageNode;
  parentNode: PageNode | null;
  depth: number;
  selectedNodeID: string;
  onSelect: (id: string) => void;
  onDeleteNode: (id: string) => void;
  editingEnabled: boolean;
}) {
  const { t } = useLocale();
  const definition = getComponentDefinition(node.type);
  const parentDefinition = parentNode ? getComponentDefinition(parentNode.type) : undefined;
  const parentGroup = parentDefinition?.groups.find((group) => group.id === node.groupType);
  const parentSlot = node.groupType
    ? parentGroup?.slots.find((slot) => slot.id === node.slot)
    : parentDefinition?.slots.find((slot) => slot.id === node.slot);
  const placementLabel = [parentGroup?.label, parentSlot?.label].filter(Boolean).map((label) => t(label!)).join(" · ");
  const selected = selectedNodeID === node.id;
  const displayName = definition?.displayName ?? node.type;
  const contentLabel = [node.props?.text, node.props?.label, node.props?.title, node.props?.placeholder, node.props?.name]
    .find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim();
  const rowTitle = contentLabel ?? displayName;
  const rowSubtitle = [contentLabel ? displayName : "", placementLabel]
    .filter(Boolean)
    .join(" · ");
  const children = orderedChildren(node);

  return (
    <li className={`relative min-w-0 rounded-md ${depth > 0 ? "before:absolute before:-left-1.5 before:top-[18px] before:w-1.5 before:border-t before:border-dashed before:border-neutral-300" : ""}`}>
      <div className={`flex min-h-9 min-w-0 items-center gap-0.5 rounded-md ${selected ? "bg-neutral-100" : "hover:bg-neutral-50"}`}>
        <button
          type="button"
          onClick={() => onSelect(node.id)}
          aria-pressed={selected}
          className={`flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${selected ? "text-neutral-950" : "text-neutral-800"}`}
        >
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-xs leading-4 ${selected ? "font-semibold" : "font-medium"}`}>{rowTitle}</span>
          {rowSubtitle ? <span className="block truncate text-[10px] leading-3 text-neutral-500">{rowSubtitle}</span> : null}
        </span>
        {node.children.length > 0 ? <span className="grid size-5 shrink-0 place-items-center rounded-full bg-neutral-100 text-[9px] tabular-nums text-neutral-600" aria-label={t("{count} дочерних элементов", { count: node.children.length })}>{node.children.length}</span> : null}
        </button>
        <button
          type="button"
          aria-label={t("Удалить {name} и вложенные элементы", { name: rowTitle })}
          title={editingEnabled ? t("Удалить слой и его вложения") : t("Включите редактирование, чтобы удалить слой")}
          disabled={!editingEnabled}
          onClick={() => onDeleteNode(node.id)}
          className="mr-1 grid size-7 shrink-0 place-items-center rounded-md text-neutral-500 hover:bg-neutral-200 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-35"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4.5h10M6 4.5V3h4v1.5m-5.5 0 .6 8h5.8l.6-8M6.5 7v3.5m3-3.5v3.5" /></svg>
        </button>
      </div>
      {children.length > 0 ? (
        <ul className="m-0 ml-2 list-none space-y-0.5 border-l border-dashed border-neutral-300 p-0 pl-1.5 pt-0.5">
          {children.map((child) => (
            <LayerBranch
              key={child.id}
              node={child}
              parentNode={node}
              depth={depth + 1}
              selectedNodeID={selectedNodeID}
              onSelect={onSelect}
              onDeleteNode={onDeleteNode}
              editingEnabled={editingEnabled}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function LayerTree({ nodes, selectedNodeID, onSelect, onDeleteNode, editingEnabled }: {
  nodes: readonly PageNode[];
  selectedNodeID: string;
  onSelect: (id: string) => void;
  onDeleteNode: (id: string) => void;
  editingEnabled: boolean;
}) {
  const { t } = useLocale();
  if (nodes.length === 0) {
    return <p className="px-2 py-2 text-sm text-neutral-600">{t("На странице пока нет элементов")}</p>;
  }
  return (
    <ul className="m-0 list-none space-y-1 p-0">
      {nodes.map((node) => (
        <LayerBranch
          key={node.id}
          node={node}
          parentNode={null}
          depth={0}
          selectedNodeID={selectedNodeID}
          onSelect={onSelect}
          onDeleteNode={onDeleteNode}
          editingEnabled={editingEnabled}
        />
      ))}
    </ul>
  );
}

function dimensionToCSS(value: Dimension | undefined): string | undefined {
  if (!value) return undefined;
  if (value.unit === "vw") return `${value.value}cqw`;
  if (value.unit === "vh") return `${value.value}cqh`;
  return `${value.value}${value.unit}`;
}

type CanvasFlow = "block" | "flex-row" | "flex-column" | "grid";

function flowStyle(node: PageNode, empty: boolean): CSSProperties {
  const isGrid = node.type === "grid";
  const columns = typeof node.props?.columns === "number" && Number.isFinite(node.props.columns)
    ? Math.max(1, Math.min(12, Math.round(node.props.columns)))
    : 2;
  const padding = node.layout.padding;
  return {
    display: isGrid ? "grid" : "flex",
    flexDirection: isGrid ? undefined : node.layout.direction ?? "column",
    flexWrap: !isGrid && node.layout.direction === "row" ? "wrap" : undefined,
    gridTemplateColumns: isGrid ? `repeat(${columns}, minmax(0, 1fr))` : undefined,
    gridAutoRows: isGrid ? "minmax(3rem, auto)" : undefined,
    gap: dimensionToCSS(node.layout.gap) ?? "1em",
    paddingTop: dimensionToCSS(padding?.top) ?? "1em",
    paddingRight: dimensionToCSS(padding?.right) ?? "1em",
    paddingBottom: dimensionToCSS(padding?.bottom) ?? "1em",
    paddingLeft: dimensionToCSS(padding?.left) ?? "1em",
    alignItems: node.layout.alignItems === "start" ? "flex-start" : node.layout.alignItems === "end" ? "flex-end" : node.layout.alignItems ?? "stretch",
    justifyContent: node.layout.justifyContent === "start" ? "flex-start" : node.layout.justifyContent === "end" ? "flex-end" : node.layout.justifyContent ?? "flex-start",
    minWidth: 0,
    minHeight: empty ? "3rem" : undefined,
  };
}

function CanvasSlot({
  parent,
  slot,
  groupType,
  groupID,
  editingEnabled,
  selectedNodeID,
  onSelect,
  onDropPayload,
  onAddGroup,
}: {
  parent: PageNode;
  slot: ComponentSlotDefinition;
  groupType?: string;
  groupID?: string;
  editingEnabled: boolean;
  selectedNodeID: string;
  onSelect: (id: string) => void;
  onDropPayload: (payload: PageDragPayload, target: NodeDropTarget) => void;
  onAddGroup: (nodeID: string, groupType: string) => void;
}) {
  const { t } = useLocale();
  const [isDropTarget, setIsDropTarget] = useState(false);
  const children = parent.children.filter((child) =>
    child.slot === slot.id && child.groupType === groupType && child.groupId === groupID,
  );
  const empty = children.length === 0;
  if (empty && !editingEnabled) return null;
  const placement: NodeDropTarget = { kind: "inside", parentID: parent.id, slotID: slot.id, groupType, groupID };
  const style: CSSProperties = parent.type === "flex" || parent.type === "grid"
    ? flowStyle(parent, empty)
    : { display: "flex", flexDirection: "column", gap: "0.5em", minWidth: 0 };

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!hasPageDragPayload(event.dataTransfer) || !acceptsPlacement(parent, { slotID: slot.id, groupType, groupID })) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDropTarget(true);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    const payload = readPageDragPayload(event.dataTransfer);
    if (!payload || !acceptsPlacement(parent, { slotID: slot.id, groupType, groupID })) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDropTarget(false);
    onDropPayload(payload, placement);
  }

  const parentFlow: CanvasFlow = parent.type === "grid"
    ? "grid"
    : parent.type === "flex"
      ? parent.layout.direction === "row" ? "flex-row" : "flex-column"
      : "block";

  return (
    <div
      data-slot={slot.id}
      data-group-type={groupType}
      data-group-id={groupID}
      onDragOver={handleDragOver}
      onDragLeave={(event) => {
        if (dragLeftTarget(event)) setIsDropTarget(false);
      }}
      onDrop={handleDrop}
      style={style}
      className={`${empty ? "min-w-0 rounded-sm border border-dashed border-neutral-400 bg-neutral-50" : "min-w-0"} ${isDropTarget ? "outline outline-2 outline-neutral-800 outline-offset-1" : ""}`}
    >
      {children.map((child) => (
        <CanvasNode key={child.id} node={child} parentFlow={parentFlow} editingEnabled={editingEnabled} selectedNodeID={selectedNodeID} onSelect={onSelect} onDropPayload={onDropPayload} onAddGroup={onAddGroup} />
      ))}
      {empty ? (
        <div className="grid min-h-12 place-items-center px-2 py-2 text-center text-xs text-neutral-600">
          <span>{t("{slot} · перетащите элемент сюда", { slot: t(slot.label) })}</span>
        </div>
      ) : null}
    </div>
  );
}

function CanvasNode({
  node,
  parentFlow,
  editingEnabled,
  selectedNodeID,
  onSelect,
  onDropPayload,
  onAddGroup,
}: {
  node: PageNode;
  parentFlow: CanvasFlow;
  editingEnabled: boolean;
  selectedNodeID: string;
  onSelect: (id: string) => void;
  onDropPayload: (payload: PageDragPayload, target: NodeDropTarget) => void;
  onAddGroup: (nodeID: string, groupType: string) => void;
}) {
  const { t } = useLocale();
  const [dropPlacement, setDropPlacement] = useState<DropPlacement | null>(null);
  const definition = getComponentDefinition(node.type);
  const selected = selectedNodeID === node.id;
  const nodeProps = node.props ?? {};
  const hasComposition = Boolean(definition && (definition.slots.length > 0 || definition.groups.length > 0));
  const isLayoutContainer = node.type === "flex" || node.type === "grid";
  const width = dimensionToCSS(node.layout.width)
    ?? (definition?.defaultWidth === "fill" && parentFlow !== "flex-row" && parentFlow !== "grid" ? "100%" : undefined);
  const nodeStyle: CSSProperties = {
    position: "relative",
    width,
    height: dimensionToCSS(node.layout.height),
    minHeight: isLayoutContainer && !node.layout.height ? "3rem" : undefined,
    flex: parentFlow === "flex-row" && !node.layout.width && definition?.defaultWidth === "fill" ? "1 1 0" : undefined,
    flexShrink: parentFlow === "flex-row" && node.layout.width ? 0 : undefined,
    justifySelf: parentFlow === "grid" ? "stretch" : undefined,
    boxSizing: "border-box",
    maxWidth: "100%",
  };

  return (
    <article
      draggable
      tabIndex={0}
      aria-label={t("{name}{selected}", { name: definition?.displayName ?? node.type, selected: selected ? `, ${t("выбран")}` : "" })}
      style={nodeStyle}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(node.id);
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        onSelect(node.id);
      }}
      onDragStart={(event) => {
        event.stopPropagation();
        onSelect(node.id);
        setPageDragPayload(event.dataTransfer, { kind: "node", id: node.id }, "move");
      }}
      onDragEnd={() => setDropPlacement(null)}
      onDragOver={(event) => {
        if (!hasPageDragPayload(event.dataTransfer)) return;
        const { placement } = getNodeDropTarget(event, node);
        event.preventDefault();
        event.stopPropagation();
        setDropPlacement(placement);
      }}
      onDragLeave={(event) => {
        if (dragLeftTarget(event)) setDropPlacement(null);
      }}
      onDrop={(event) => {
        const payload = readPageDragPayload(event.dataTransfer);
        if (!payload) return;
        const { target } = getNodeDropTarget(event, node);
        event.preventDefault();
        event.stopPropagation();
        setDropPlacement(null);
        onDropPayload(payload, target);
      }}
      className={`flex min-w-0 flex-col cursor-grab rounded-md active:cursor-grabbing ${selected ? "ring-1 ring-neutral-900" : ""} ${dropPlacementClass(dropPlacement)}`}
    >
      {hasComposition && definition ? (
        <div className={`flex min-w-0 flex-col gap-2 ${isLayoutContainer ? "" : node.type === "card" ? "rounded-md border border-neutral-300 bg-white p-3" : ""}`}>
          {definition.slots.map((slot) => (
            <CanvasSlot key={slot.id} parent={node} slot={slot} editingEnabled={editingEnabled} selectedNodeID={selectedNodeID} onSelect={onSelect} onDropPayload={onDropPayload} onAddGroup={onAddGroup} />
          ))}
          {definition.groups.map((group: ComponentGroupDefinition) => {
            const instances = node.groups?.[group.id] ?? [];
            return (
              <div key={group.id} data-group-type={group.id} className={`flex min-w-0 gap-2 ${["tabs", "items", "pages", "options"].includes(group.id) ? "flex-row flex-wrap" : "flex-col"}`}>
                {instances.length > 0 ? instances.map((instance) => (
                  <div key={instance.id} data-group-id={instance.id} className={`flex min-w-0 gap-2 ${group.slots.length > 1 ? "flex-col" : "flex-1"}`}>
                    {group.slots.map((slot) => (
                      <CanvasSlot key={slot.id} parent={node} slot={slot} groupType={group.id} groupID={instance.id} editingEnabled={editingEnabled} selectedNodeID={selectedNodeID} onSelect={onSelect} onDropPayload={onDropPayload} onAddGroup={onAddGroup} />
                    ))}
                  </div>
                )) : (
                  editingEnabled ? <button type="button" onClick={() => onAddGroup(node.id, group.id)} className="grid min-h-12 min-w-0 flex-1 place-items-center rounded-sm border border-dashed border-neutral-400 bg-neutral-50 px-2 py-2 text-center text-xs text-neutral-600 hover:border-neutral-700 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900">
                    {t("Добавить: {group}", { group: t(group.label) })}
                  </button> : null
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <WireframePreview componentId={node.type} properties={nodeProps} showLabel={false} showAttributes={editingEnabled} />
      )}
    </article>
  );
}

export function HomePage() {
  const { language, setLanguage, t } = useLocale();
  const [route, setRoute] = useState(readPageRoute);
  const [isLanguagePopupOpen, setIsLanguagePopupOpen] = useState(false);
  const [isLayerPopoverOpen, setIsLayerPopoverOpen] = useState(false);
  const [layerPopoverPosition, setLayerPopoverPosition] = useState({ top: 0, left: 0 });
  const [isProjectPickerOpen, setIsProjectPickerOpen] = useState(false);
  const [projectPickerPosition, setProjectPickerPosition] = useState({ top: 0, left: 0 });
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectDraftID, setProjectDraftID] = useState("");
  const [pageDraftID, setPageDraftID] = useState("");
  const [nameDialog, setNameDialog] = useState<NameDialogState | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [isNameDialogBusy, setIsNameDialogBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isDeletingSelection, setIsDeletingSelection] = useState(false);
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [page, setPage] = useState<PageDocument | null>(null);
  const [selectedNodeID, setSelectedNodeID] = useState("");
  const [editingEnabled, setEditingEnabled] = useState(false);
  const [canvasPresetID, setCanvasPresetID] = useState<CanvasPresetID>(readCanvasPreset);
  const [canvasHeight, setCanvasHeight] = useState<number>(canvasPresets[0].height);
  const [rootDropActive, setRootDropActive] = useState(false);
  const [isPageLoading, setIsPageLoading] = useState(Boolean(route.pageID));
  const [isSaving, setIsSaving] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<PageConnectionStatus>("disconnected");
  const [mcpEnabled, setMCPEnabled] = useState<boolean | null>(null);
  const [pageActivity, setPageActivity] = useState<PageActivity[]>([]);
  const [undoAvailable, setUndoAvailable] = useState(false);
  const [isUndoing, setIsUndoing] = useState(false);
  const [isChangingMCP, setIsChangingMCP] = useState(false);
  const [pageListError, setPageListError] = useState("");
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const pageRef = useRef<PageDocument | null>(null);
  const selectedNodeIDRef = useRef("");
  const editingEnabledRef = useRef(editingEnabled);
  const pageRealtimeRef = useRef<PageRealtimeSession | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const canvasContentRef = useRef<HTMLDivElement>(null);
  const canvasFrameRef = useRef<HTMLDivElement>(null);
  const layerButtonRef = useRef<HTMLButtonElement>(null);
  const layerPopoverRef = useRef<HTMLDivElement>(null);
  const projectPickerButtonRef = useRef<HTMLButtonElement>(null);
  const projectPickerRef = useRef<HTMLDivElement>(null);
  const languagePopupRef = useRef<HTMLDivElement>(null);
  const languageButtonRef = useRef<HTMLButtonElement>(null);
  const canvasSizeBasisRef = useRef("");
  editingEnabledRef.current = editingEnabled;

  useEffect(() => {
    if (!isLanguagePopupOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && languagePopupRef.current?.contains(target)) return;
      setIsLanguagePopupOpen(false);
    }
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      setIsLanguagePopupOpen(false);
      languageButtonRef.current?.focus();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isLanguagePopupOpen]);

  useLayoutEffect(() => {
    if (!isLayerPopoverOpen) return;
    function positionPopover() {
      const button = layerButtonRef.current;
      if (!button) return;
      const width = Math.min(384, window.innerWidth - 16);
      const maxHeight = Math.min(window.innerHeight * 0.7, window.innerHeight - 16);
      const rect = button.getBoundingClientRect();
      setLayerPopoverPosition({
        top: Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - maxHeight - 8)),
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
    }
    positionPopover();
    window.addEventListener("resize", positionPopover);
    window.addEventListener("scroll", positionPopover, true);
    return () => {
      window.removeEventListener("resize", positionPopover);
      window.removeEventListener("scroll", positionPopover, true);
    };
  }, [isLayerPopoverOpen]);

  useEffect(() => {
    if (!isLayerPopoverOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && (layerPopoverRef.current?.contains(target) || layerButtonRef.current?.contains(target))) return;
      setIsLayerPopoverOpen(false);
    }
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      setIsLayerPopoverOpen(false);
      layerButtonRef.current?.focus();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isLayerPopoverOpen]);

  useLayoutEffect(() => {
    if (!isProjectPickerOpen) return;
    function positionPicker() {
      const button = projectPickerButtonRef.current;
      if (!button) return;
      const width = Math.min(520, window.innerWidth - 16);
      const maxHeight = Math.min(window.innerHeight * 0.8, window.innerHeight - 16);
      const rect = button.getBoundingClientRect();
      setProjectPickerPosition({
        top: Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - maxHeight - 8)),
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
    }
    positionPicker();
    window.addEventListener("resize", positionPicker);
    window.addEventListener("scroll", positionPicker, true);
    return () => {
      window.removeEventListener("resize", positionPicker);
      window.removeEventListener("scroll", positionPicker, true);
    };
  }, [isProjectPickerOpen]);

  useEffect(() => {
    if (!isProjectPickerOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && (projectPickerRef.current?.contains(target) || projectPickerButtonRef.current?.contains(target))) return;
      setIsProjectPickerOpen(false);
    }
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || nameDialog || deleteTarget) return;
      setIsProjectPickerOpen(false);
      projectPickerButtonRef.current?.focus();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isProjectPickerOpen, nameDialog, deleteTarget]);

  useLayoutEffect(() => {
    const preset = canvasPresets.find((item) => item.id === canvasPresetID) ?? canvasPresets[0];
    const basis = `${page?.id ?? ""}:${preset.id}`;
    if (canvasSizeBasisRef.current !== basis) {
      canvasSizeBasisRef.current = basis;
      if (canvasHeight !== preset.height) {
        setCanvasHeight(preset.height);
        return;
      }
    }
    const content = canvasContentRef.current;
    const frame = canvasFrameRef.current;
    if (!content || !frame) return;
    const frameTop = frame.getBoundingClientRect().top;
    const contentBottom = [...content.querySelectorAll<HTMLElement>("article")]
      .filter((element) => element.parentElement !== content)
      .reduce((bottom, element) => Math.max(bottom, element.getBoundingClientRect().bottom), frameTop);
    const nextHeight = Math.max(preset.height, Math.ceil(contentBottom - frameTop + 24));
    setCanvasHeight((current) => current === nextHeight ? current : nextHeight);
  }, [page, canvasPresetID, canvasHeight, editingEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(canvasPresetStorageKey, canvasPresetID);
    } catch {
      // Keep the current session usable when browser storage is unavailable.
    }
  }, [canvasPresetID]);

  function selectNode(nodeID: string) {
    if (!editingEnabled) nodeID = "";
    selectedNodeIDRef.current = nodeID;
    setSelectedNodeID(nodeID);
  }

  useEffect(() => {
    function handlePopState() {
      setRoute(readPageRoute());
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    let active = true;
    listPages()
      .then((result) => {
        if (active) {
          setPages(result);
          setPageListError("");
        }
      })
      .catch((cause: unknown) => {
        if (active) setPageListError(t(cause instanceof Error ? cause.message : "Не удалось загрузить список страниц"));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    listProjects()
      .then((result) => {
        if (active) setProjects(result);
      })
      .catch((cause: unknown) => {
        if (active) setPageListError(t(cause instanceof Error ? cause.message : "Не удалось загрузить список проектов"));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    pageRef.current = null;
    setPage(null);
    setPageActivity([]);
    setUndoAvailable(false);
    setMCPEnabled(null);
    selectNode("");
    setError("");

    if (!route.valid) {
      setIsPageLoading(false);
      setError(t("Такой раздел Sketchbox не найден."));
      return () => {
        active = false;
      };
    }
    if (!route.pageID) {
      setIsPageLoading(false);
      setConnectionStatus("disconnected");
      return () => {
        active = false;
      };
    }

    setIsPageLoading(true);
    const pageID = route.pageID;
    const session = connectPage(pageID, {
      onStatus: (status) => {
        if (active) setConnectionStatus(status);
      },
      onPage: (updatedPage, source, activity, nextUndoAvailable) => {
        if (!active || updatedPage.id !== pageID) return;
        if (activity) {
          setPageActivity((currentActivity) => {
            const combined = source === "snapshot" ? activity : [...activity, ...currentActivity];
            const unique = new Map<string, PageActivity>();
            for (const item of combined) unique.set(`${item.revision}:${item.action}:${item.source}`, item);
            return [...unique.values()]
              .sort((left, right) => right.revision - left.revision)
              .slice(0, 50);
          });
        }
        if (nextUndoAvailable !== undefined) setUndoAvailable(nextUndoAvailable);
        setPages((currentPages) => {
          const summary = { id: updatedPage.id, projectId: updatedPage.projectId, name: updatedPage.name, updatedAt: updatedPage.updatedAt };
          const found = currentPages.some((item) => item.id === updatedPage.id);
          return (found
            ? currentPages.map((item) => item.id === updatedPage.id ? summary : item)
            : [...currentPages, summary]
          ).sort((left, right) => left.name.localeCompare(right.name));
        });
        const current = pageRef.current;
        if (current?.id === updatedPage.id && current.revision >= updatedPage.revision) return;
        pageRef.current = updatedPage;
        setPage(updatedPage);
        const selectedID = selectedNodeIDRef.current;
        const selectionStillExists = selectedID && findNodeLocation(updatedPage.nodes, selectedID);
        const nextSelection = editingEnabledRef.current
          ? selectionStillExists ? selectedID : updatedPage.nodes[0]?.id ?? ""
          : "";
        selectedNodeIDRef.current = nextSelection;
        setSelectedNodeID(nextSelection);
        if (current?.id === updatedPage.id && source !== "snapshot") {
          setAnnouncement(source === "mcp"
            ? t("Страница обновлена через MCP")
            : t("Загружена новая версия страницы"));
        }
      },
      onMCPStatus: (enabled) => {
        if (active) setMCPEnabled(enabled);
      },
    });
    pageRealtimeRef.current = session;
    session.ready
      .then(() => {
        if (active) {
          setIsPageLoading(false);
          setError("");
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setIsPageLoading(false);
          setError(t(cause instanceof Error ? cause.message : "Не удалось открыть страницу"));
        }
      });
    return () => {
      active = false;
      if (pageRealtimeRef.current === session) pageRealtimeRef.current = null;
      session.close();
    };
  }, [route.pageID, route.valid]);

  function navigateToPage(pageID: string) {
    const nextURL = `/pages/${encodeURIComponent(pageID)}`;
    window.history.pushState(null, "", nextURL);
    setRoute({ pageID, valid: true });
  }

  async function handleUndo() {
    const current = pageRef.current;
    const session = pageRealtimeRef.current;
    if (!current || !session || !undoAvailable) return;
    setIsUndoing(true);
    setError("");
    try {
      const result = await session.undo(current.revision);
      pageRef.current = result.page;
      setPage(result.page);
      setPageActivity(result.activity);
      setUndoAvailable(result.undoAvailable);
      setAnnouncement(t("Последнее изменение отменено"));
    } catch (cause) {
      if (cause instanceof PageRPCError && cause.code === -32009) {
        setError(t("Страница уже изменилась в другом соединении. Загружена актуальная версия; Undo не выполнен."));
      } else {
        setError(t(cause instanceof Error ? cause.message : "Не удалось отменить последнее изменение"));
      }
    } finally {
      setIsUndoing(false);
    }
  }

  async function handleToggleMCP() {
    const session = pageRealtimeRef.current;
    if (!session || mcpEnabled === null) return;
    const nextEnabled = !mcpEnabled;
    setIsChangingMCP(true);
    setError("");
    try {
      await session.setMCPEnabled(nextEnabled);
      setAnnouncement(t("MCP {state} до следующего запуска Sketchbox", { state: t(nextEnabled ? "включён" : "отключён") }));
    } catch (cause) {
      setError(t(cause instanceof Error ? cause.message : "Не удалось изменить состояние MCP"));
    } finally {
      setIsChangingMCP(false);
    }
  }

  function openProjectPicker() {
    const initialProjectID = page?.projectId ?? projects[0]?.id ?? "";
    setProjectDraftID(initialProjectID);
    setPageDraftID(page && page.projectId === initialProjectID ? page.id : pages.find((item) => item.projectId === initialProjectID)?.id ?? "");
    setIsProjectPickerOpen(true);
    Promise.all([listProjects(), listPages()]).then(([nextProjects, nextPages]) => {
      setProjects(nextProjects);
      setPages(nextPages);
      const nextProjectID = nextProjects.some((project) => project.id === initialProjectID) ? initialProjectID : nextProjects[0]?.id ?? "";
      const preferredPageID = page?.id ?? pageDraftID;
      setProjectDraftID(nextProjectID);
      setPageDraftID(nextPages.find((summary) => summary.id === preferredPageID && summary.projectId === nextProjectID)?.id
        ?? nextPages.find((summary) => summary.projectId === nextProjectID)?.id
        ?? "");
    }).catch((cause: unknown) => {
      setPageListError(t(cause instanceof Error ? cause.message : "Не удалось обновить проекты и страницы"));
    });
  }

  function changeDraftProject(projectID: string) {
    setProjectDraftID(projectID);
    setPageDraftID(pages.find((item) => item.projectId === projectID)?.id ?? "");
  }

  function beginNameDialog(entity: "project" | "page", action: "create" | "rename") {
    const targetID = entity === "project" ? projectDraftID : pageDraftID;
    const currentName = entity === "project"
      ? projects.find((item) => item.id === targetID)?.name
      : pages.find((item) => item.id === targetID)?.name;
    if (action === "rename" && !targetID) return;
    setNameDraft(action === "rename" ? currentName ?? "" : "");
    setNameDialog({ entity, action, targetID: action === "rename" ? targetID : undefined });
    setIsProjectPickerOpen(false);
    setError("");
  }

  function requestDelete(entity: "project" | "page") {
    const id = entity === "project" ? projectDraftID : pageDraftID;
    const name = entity === "project"
      ? projects.find((item) => item.id === id)?.name
      : pages.find((item) => item.id === id)?.name;
    if (!id || !name) return;
    setDeleteTarget({ entity, id, name });
    setIsProjectPickerOpen(false);
  }

  async function submitNameDialog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!nameDialog) return;
    const name = nameDraft.trim();
    if (!name) return;
    setIsNameDialogBusy(true);
    setError("");
    try {
      if (nameDialog.entity === "project") {
        const project = nameDialog.action === "create"
          ? await createProject(name)
          : await renameProject(nameDialog.targetID ?? "", name);
        setProjects((current) => (nameDialog.action === "create"
          ? [...current, project]
          : current.map((item) => item.id === project.id ? project : item))
          .sort((left, right) => left.name.localeCompare(right.name)));
        if (nameDialog.action === "create") {
          setProjectDraftID(project.id);
          setPageDraftID("");
        }
        setAnnouncement(nameDialog.action === "create" ? t("Проект «{name}» создан", { name: project.name }) : t("Проект переименован: {name}", { name: project.name }));
      } else if (nameDialog.action === "create") {
        if (!projectDraftID) throw new Error(t("Сначала создайте или выберите проект."));
        const createdPage = await createPage(name, projectDraftID);
        setPages((current) => [...current, {
          id: createdPage.id,
          projectId: createdPage.projectId,
          name: createdPage.name,
          updatedAt: createdPage.updatedAt,
        }].sort((left, right) => left.name.localeCompare(right.name)));
        setPageDraftID(createdPage.id);
        setAnnouncement(t("Страница «{name}» создана", { name: createdPage.name }));
      } else {
        const targetID = nameDialog.targetID ?? "";
        await saveQueue.current;
        const currentPage = await loadPage(targetID);
        const savedPage = await savePage({ ...currentPage, name });
        setPages((current) => current.map((item) => item.id === targetID
          ? { ...item, name: savedPage.name, updatedAt: savedPage.updatedAt }
          : item).sort((left, right) => left.name.localeCompare(right.name)));
        if (pageRef.current?.id === targetID) {
          pageRef.current = savedPage;
          setPage(savedPage);
        }
        setAnnouncement(t("Страница переименована: {name}", { name: savedPage.name }));
      }
      setNameDialog(null);
      setIsProjectPickerOpen(true);
    } catch (cause) {
      setError(t(cause instanceof Error ? cause.message : "Не удалось сохранить название"));
    } finally {
      setIsNameDialogBusy(false);
    }
  }

  async function handleDeleteSelection() {
    if (!deleteTarget || isDeletingSelection) return;
    setIsDeletingSelection(true);
    setError("");
    try {
      if (deleteTarget.entity === "page") {
        await saveQueue.current;
        await deletePage(deleteTarget.id);
        const deletedPage = pages.find((item) => item.id === deleteTarget.id);
        const remainingPages = pages.filter((item) => item.id !== deleteTarget.id);
        setPages(remainingPages);
        if (pageRef.current?.id === deleteTarget.id) {
          pageRealtimeRef.current?.close();
          pageRealtimeRef.current = null;
          pageRef.current = null;
          setPage(null);
          selectNode("");
          const nextPage = remainingPages.find((item) => item.projectId === deletedPage?.projectId)
            ?? remainingPages.find((item) => item.projectId === projectDraftID)
            ?? remainingPages[0];
          if (nextPage) navigateToPage(nextPage.id);
          else {
            window.history.pushState(null, "", "/");
            setRoute({ pageID: null, valid: true });
          }
        }
        if (pageDraftID === deleteTarget.id) setPageDraftID(remainingPages.find((item) => item.projectId === deletedPage?.projectId)?.id ?? "");
        setAnnouncement(t("Страница «{name}» удалена", { name: deleteTarget.name }));
      } else {
        await saveQueue.current;
        const result = await deleteProject(deleteTarget.id);
        const removedPageIDs = new Set(result.deletedPageIds);
        const remainingPages = pages.filter((item) => !removedPageIDs.has(item.id));
        const remainingProjects = projects.filter((item) => item.id !== deleteTarget.id);
        setPages(remainingPages);
        setProjects(remainingProjects);
        if (pageRef.current && removedPageIDs.has(pageRef.current.id)) {
          pageRealtimeRef.current?.close();
          pageRealtimeRef.current = null;
          pageRef.current = null;
          setPage(null);
          selectNode("");
          const nextPage = remainingPages[0];
          if (nextPage) navigateToPage(nextPage.id);
          else {
            window.history.pushState(null, "", "/");
            setRoute({ pageID: null, valid: true });
          }
        }
        const nextProjectID = remainingProjects[0]?.id ?? "";
        setProjectDraftID(nextProjectID);
        setPageDraftID(remainingPages.find((item) => item.projectId === nextProjectID)?.id ?? "");
        setAnnouncement(t("Проект «{name}» и {count} страниц удалены", { name: deleteTarget.name, count: removedPageIDs.size }));
      }
      setDeleteTarget(null);
      setIsProjectPickerOpen(true);
    } catch (cause) {
      setError(t(cause instanceof Error ? cause.message : "Не удалось удалить проект или страницу"));
    } finally {
      setIsDeletingSelection(false);
    }
  }

  function enqueuePageMutation(mutate: PageNodeMutation, noChangeAnnouncement: string) {
    const targetPageID = pageRef.current?.id;
    if (!targetPageID) return;

    const saveAndApply = async () => {
      const current = pageRef.current;
      if (!current || current.id !== targetPageID) return;
      const selectedBefore = selectedNodeIDRef.current;
      const result = mutate(current);
      if (!result) {
        setAnnouncement(noChangeAnnouncement);
        return;
      }

      const nextPage: PageDocument = { ...current, nodes: result.nodes };
      pageRef.current = nextPage;
      setPage(nextPage);
      if (result.selectedNodeID !== undefined) selectNode(result.selectedNodeID);
      setIsSaving(true);
      setError("");
      try {
        const session = pageRealtimeRef.current;
        if (!session) throw new Error(t("Канал страницы отключён. Дождитесь переподключения и повторите действие."));
        const { page: savedPage } = await session.save(nextPage);
        if (pageRef.current?.id === targetPageID && pageRef.current.revision <= savedPage.revision) {
          pageRef.current = savedPage;
          setPage(savedPage);
        }
        setPages((currentPages) => currentPages.map((summary) =>
          summary.id === savedPage.id ? { id: savedPage.id, projectId: savedPage.projectId, name: savedPage.name, updatedAt: savedPage.updatedAt } : summary,
        ));
        setAnnouncement(result.announcement);
      } catch (cause) {
        const latestPage = pageRef.current;
        if (latestPage?.id === targetPageID && latestPage.revision <= current.revision) {
          pageRef.current = current;
          setPage(current);
          selectNode(
            selectedBefore && findNodeLocation(current.nodes, selectedBefore)
              ? selectedBefore
              : current.nodes[0]?.id ?? "",
          );
        }
        if (cause instanceof PageRPCError && cause.code === -32009) {
          setError(t("Страница уже изменилась в другом соединении. Загружена актуальная версия; ваше последнее действие не применено."));
        } else {
          setError(t(cause instanceof Error ? cause.message : "Не удалось сохранить страницу"));
        }
      } finally {
        setIsSaving(false);
      }
    };
    saveQueue.current = saveQueue.current.then(saveAndApply, saveAndApply);
  }

  function handlePageDrop(payload: PageDragPayload, target: NodeDropTarget) {
    if (!editingEnabled) return;
    if (payload.kind === "component") {
      const definition = getComponentDefinition(payload.id);
      if (!definition) return;
      const nodeID = crypto.randomUUID();
      const node: PageNode = {
        id: nodeID,
        type: definition.id,
        props: createDefaultProps(definition),
        layout: definition.id === "flex" || definition.id === "grid"
          ? {
              ...(definition.id === "flex" ? { direction: "column" as const } : {}),
              gap: { value: 1, unit: "em" },
              padding: {
                top: { value: 1, unit: "em" },
                right: { value: 1, unit: "em" },
                bottom: { value: 1, unit: "em" },
                left: { value: 1, unit: "em" },
              },
              alignItems: "stretch",
              justifyContent: "start",
            }
          : {},
        children: [],
      };
      enqueuePageMutation((current) => {
        const nodes = insertPageNode(current.nodes, node, target, acceptsPlacement);
        return nodes ? {
          nodes,
          selectedNodeID: nodeID,
          announcement: t("{name} добавлен и сохранён", { name: definition.displayName }),
        } : null;
      }, t("Компонент не добавлен: это место не принимает вложенные элементы."));
      return;
    }

    enqueuePageMutation((current) => {
      const nodes = movePageNode(current.nodes, payload.id, target, acceptsPlacement);
      return nodes ? { nodes, selectedNodeID: payload.id, announcement: t("Элемент перемещён и сохранён") } : null;
    }, t("Перенос не выполнен: выберите другое место."));
  }

  function deleteNode(nodeID: string) {
    enqueuePageMutation((current) => {
      const location = findNodeLocation(current.nodes, nodeID);
      const nodes = removePageNode(current.nodes, nodeID);
      if (!location || !nodes) return null;
      const selectedAfter = location.parentID
        ?? location.siblings[location.index + 1]?.id
        ?? location.siblings[location.index - 1]?.id
        ?? nodes[0]?.id
        ?? "";
      return { nodes, selectedNodeID: selectedAfter, announcement: t("Элемент и его вложения удалены") };
    }, t("Элемент уже удалён."));
  }

  useEffect(() => {
    function handleDeleteShortcut(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || !editingEnabled || !selectedNodeID || (event.key !== "Delete" && event.key !== "Backspace")) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role=\"textbox\"]"))) return;
      event.preventDefault();
      deleteNode(selectedNodeID);
    }
    window.addEventListener("keydown", handleDeleteShortcut);
    return () => window.removeEventListener("keydown", handleDeleteShortcut);
  }, [editingEnabled, selectedNodeID]);

  function updateNodeLayout(nodeID: string, layoutUpdate: Partial<PageNode["layout"]>) {
    enqueuePageMutation((current) => {
      const location = findNodeLocation(current.nodes, nodeID);
      if (!location) return null;
      const nodes = updatePageNode(current.nodes, nodeID, (node) => ({
        ...node,
        layout: { ...node.layout, ...layoutUpdate },
      }));
      return nodes ? { nodes, announcement: t("Настройки layout сохранены") } : null;
    }, t("Слой уже удалён."));
  }

  function updateNodeProperty(nodeID: string, property: string, value: string | number | boolean) {
    enqueuePageMutation((current) => {
      const location = findNodeLocation(current.nodes, nodeID);
      if (!location || location.node.props?.[property] === value) return null;
      const nodes = updatePageNode(current.nodes, nodeID, (node) => ({
        ...node,
        props: { ...node.props, [property]: value },
      }));
      return nodes ? { nodes, announcement: t("Свойство элемента сохранено") } : null;
    }, t("Свойство не изменилось."));
  }

  function addNodeGroup(nodeID: string, groupType: string) {
    enqueuePageMutation((current) => {
      const location = findNodeLocation(current.nodes, nodeID);
      const definition = location && getComponentDefinition(location.node.type);
      const group = definition?.groups.find((candidate) => candidate.id === groupType);
      if (!location || !group) return null;
      const instanceID = crypto.randomUUID();
      const nodes = updatePageNode(current.nodes, nodeID, (node) => ({
        ...node,
        groups: { ...node.groups, [groupType]: [...(node.groups?.[groupType] ?? []), { id: instanceID }] },
      }));
      return nodes ? { nodes, announcement: t("{group}: добавлен элемент", { group: t(group.label) }) } : null;
    }, t("Не удалось добавить элемент группы."));
  }

  function deleteNodeGroup(nodeID: string, groupType: string, groupID: string) {
    enqueuePageMutation((current) => {
      const location = findNodeLocation(current.nodes, nodeID);
      if (!location?.node.groups?.[groupType]?.some((group) => group.id === groupID)) return null;
      const nodes = updatePageNode(current.nodes, nodeID, (node) => {
        const nextGroups = { ...node.groups };
        const remaining = (nextGroups[groupType] ?? []).filter((group) => group.id !== groupID);
        if (remaining.length > 0) nextGroups[groupType] = remaining;
        else delete nextGroups[groupType];
        return {
          ...node,
          groups: nextGroups,
          children: node.children.filter((child) => child.groupType !== groupType || child.groupId !== groupID),
        };
      });
      return nodes ? { nodes, announcement: t("Элемент группы и его содержимое удалены") } : null;
    }, t("Элемент группы уже удалён."));
  }

  function moveNodeGroup(nodeID: string, groupType: string, groupID: string, offset: -1 | 1) {
    enqueuePageMutation((current) => {
      const location = findNodeLocation(current.nodes, nodeID);
      const groups = location?.node.groups?.[groupType];
      const index = groups?.findIndex((group) => group.id === groupID) ?? -1;
      const target = index + offset;
      if (!location || !groups || index < 0 || target < 0 || target >= groups.length) return null;
      const reordered = [...groups];
      [reordered[index], reordered[target]] = [reordered[target]!, reordered[index]!];
      const nodes = updatePageNode(current.nodes, nodeID, (node) => ({
        ...node,
        groups: { ...node.groups, [groupType]: reordered },
      }));
      return nodes ? { nodes, announcement: t("Порядок элементов группы обновлён") } : null;
    }, t("Не удалось изменить порядок группы."));
  }

  function handleCanvasDragOver(event: DragEvent<HTMLElement>) {
    if (!hasPageDragPayload(event.dataTransfer)) return;
    event.preventDefault();
    setRootDropActive(true);
  }

  function handleCanvasDrop(event: DragEvent<HTMLElement>) {
    const payload = readPageDragPayload(event.dataTransfer);
    if (!payload) return;
    event.preventDefault();
    setRootDropActive(false);
    handlePageDrop(payload, { kind: "root" });
  }

  const selectedLocation = page && selectedNodeID ? findNodeLocation(page.nodes, selectedNodeID) : null;
  const selectedNode = selectedLocation?.node ?? null;
  const canvasPreset = canvasPresets.find((preset) => preset.id === canvasPresetID) ?? canvasPresets[0];
  const selectedProject = projects.find((project) => project.id === page?.projectId);
  const projectButtonLabel = page ? `${selectedProject?.name ?? t("Проект")} / ${page.name}` : t("Выбрать проект");
  const projectDraftPages = pages.filter((summary) => summary.projectId === projectDraftID);
  const canvasPresetControls = (
    <>
      <div role="group" aria-label={t("Размер холста")} className="inline-flex rounded-md border border-neutral-300 bg-white p-1">
        {canvasPresets.map((preset) => {
          const active = preset.id === canvasPresetID;
          return (
            <button
              key={preset.id}
              type="button"
              aria-label={t("{label}: {width} на {height} пикселей", { label: preset.label, width: preset.width, height: preset.height })}
              aria-pressed={active}
              onClick={() => setCanvasPresetID(preset.id)}
              className={`min-h-11 min-w-16 cursor-pointer rounded-sm px-2 py-1 text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${active ? "bg-neutral-950 font-medium text-white" : "text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950"}`}
            >
              <span className="block">{preset.label}</span>
              <span className={`mt-0.5 block text-[10px] ${active ? "text-neutral-300" : "text-neutral-500"}`}>{preset.width}×{preset.height}</span>
            </button>
          );
        })}
      </div>
      {page ? (
        <button
          ref={layerButtonRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={isLayerPopoverOpen}
          aria-controls="layer-tree-popover"
          onClick={() => setIsLayerPopoverOpen((open) => !open)}
          className="inline-flex min-h-11 items-center gap-2 rounded-md border border-neutral-300 bg-white px-3 text-sm font-medium text-neutral-800 hover:border-neutral-500 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 3.5h3l1.2 1.5h6.8v7.5h-11zM2.5 6h11" /></svg>
          {t("Слои")}
        </button>
      ) : null}
    </>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-neutral-100 text-neutral-950">
      <header className="flex shrink-0 flex-wrap items-center justify-start gap-x-4 gap-y-2 border-b border-neutral-300 bg-white px-3 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center border border-neutral-900 text-xs font-bold">S</span>
          <span className="shrink-0 text-sm font-semibold tracking-tight">Sketchbox</span>
          <span className="hidden border-l border-neutral-300 pl-3 text-sm text-neutral-600 lg:inline">{t("Редактор прототипов")}</span>
        </div>
        <button
          ref={projectPickerButtonRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={isProjectPickerOpen}
          aria-controls="project-picker-popover"
          onClick={() => isProjectPickerOpen ? setIsProjectPickerOpen(false) : openProjectPicker()}
          title={projectButtonLabel}
          className="inline-flex min-h-11 min-w-0 max-w-[min(28rem,calc(100vw-2rem))] items-center gap-2 rounded-md border border-neutral-300 bg-white px-3 text-sm font-medium text-neutral-800 hover:border-neutral-500 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4 shrink-0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M2 4.5h4l1.2 1.5H14v7H2zM2 7h12" /></svg>
          <span className="truncate">{projectButtonLabel}</span>
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3 shrink-0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m4 6 4 4 4-4" /></svg>
        </button>
      {page ? (
        <>
          <div className="flex shrink-0 flex-col gap-0 text-xs text-neutral-700">
            <div className="flex min-h-7 items-center justify-between gap-2">
            <span className="font-medium">MCP</span>
            <button
              type="button"
              role="switch"
              aria-label="MCP"
              aria-checked={mcpEnabled === true}
              aria-busy={mcpEnabled === null || isChangingMCP}
              onClick={handleToggleMCP}
              disabled={mcpEnabled === null || isChangingMCP || connectionStatus !== "connected"}
              className="inline-flex min-h-8 items-center rounded-md px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span
                aria-hidden="true"
                className={`relative h-6 w-11 rounded-full border border-neutral-500 transition-colors duration-150 ${mcpEnabled ? "bg-neutral-950" : "bg-neutral-200"}`}
              >
                <span
                  className={`absolute left-0.5 top-1/2 size-5 -translate-y-1/2 rounded-full border border-neutral-500 bg-white transition-transform duration-150 ${mcpEnabled ? "translate-x-[18px]" : "translate-x-0"}`}
                />
              </span>
            </button>
            </div>
            <div className="flex min-h-7 items-center justify-between gap-2">
            <span className="font-medium">{t("Редактирование")}</span>
            <button type="button" role="switch" aria-label={t("Редактирование")} aria-checked={editingEnabled} onClick={() => { setEditingEnabled((enabled) => !enabled); selectNode(""); }} className="inline-flex min-h-8 items-center rounded-md px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2">
              <span aria-hidden="true" className={`relative h-6 w-11 rounded-full border border-neutral-500 transition-colors ${editingEnabled ? "bg-neutral-950" : "bg-neutral-200"}`}>
                <span className={`absolute left-0.5 top-1/2 size-5 -translate-y-1/2 rounded-full border border-neutral-500 bg-white transition-transform ${editingEnabled ? "translate-x-[18px]" : "translate-x-0"}`} />
              </span>
            </button>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            {canvasPresetControls}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!undoAvailable || isUndoing || connectionStatus !== "connected"}
              aria-label={t(isUndoing ? "Отменяем последнее изменение" : "Отменить последнее изменение")}
              title={t(isUndoing ? "Отменяем последнее изменение" : "Отменить последнее изменение")}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-neutral-900 bg-neutral-950 text-white hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-neutral-300 disabled:bg-neutral-100 disabled:text-neutral-500"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14 4 9l5-5M4 9h9a6 6 0 0 1 0 12h-2" /></svg>
            </button>
            <details className="relative">
              <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-md border border-neutral-300 px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900">
                {t("Журнал ({count})", { count: pageActivity.length })}
              </summary>
              <div className="absolute right-0 z-20 mt-2 max-h-80 w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-neutral-300 bg-white p-3 shadow-lg">
                {pageActivity.length === 0 ? (
                  <p className="text-xs leading-5 text-neutral-600">{t("Изменений пока нет.")}</p>
                ) : (
                  <ol className="space-y-3">
                    {pageActivity.map((item) => (
                      <li key={`${item.revision}:${item.action}:${item.source}`} className="border-b border-neutral-200 pb-3 last:border-0 last:pb-0">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-medium text-neutral-900">{activityActor(item.source, t)} · {activityAction(item, t)}</span>
                          <time className="shrink-0 text-[10px] text-neutral-500" dateTime={item.occurredAt}>{new Date(item.occurredAt).toLocaleTimeString()}</time>
                        </div>
                        {item.changes.length > 0 ? (
                          <ul className="mt-1 space-y-1 text-xs leading-4 text-neutral-600">
                            {item.changes.slice(0, 5).map((change) => (
                              <li key={`${change.kind}:${change.nodeId}`}>
                                {nodeChangeLabel(change.kind, t)} {getComponentDefinition(change.componentType)?.displayName ?? change.componentType} · {change.nodeId.slice(0, 8)}
                              </li>
                            ))}
                            {item.changesTruncated ? <li>{t("Остальные изменения скрыты")}</li> : null}
                          </ul>
                        ) : null}
                        <p className="mt-1 text-[10px] text-neutral-500">{t("Ревизия {revision}", { revision: item.revision })}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </details>
          </div>
          <span role="status" aria-live="polite" className="flex h-8 w-44 max-w-full shrink-0 items-center justify-end whitespace-normal text-right text-xs leading-4 text-neutral-600">
            {isSaving ? t("Сохранение…") : connectionStatus === "connected" ? t("Синхронизация активна") : connectionStatus === "connecting" ? t("Подключение…") : t("Связь потеряна · переподключение")}
          </span>
        </>
      ) : null}
        {!page ? (
          <span role="status" aria-live="polite" className="flex h-8 w-44 shrink-0 items-center justify-end whitespace-normal text-right text-xs leading-4 text-neutral-600">
            {t("Локальное рабочее пространство")}
          </span>
        ) : null}
        <div ref={languagePopupRef} className="relative ml-auto shrink-0">
          <button
            ref={languageButtonRef}
            type="button"
            aria-label={t("Язык интерфейса")}
            aria-expanded={isLanguagePopupOpen}
            aria-controls="language-menu"
            title={t("Язык интерфейса")}
            onClick={() => setIsLanguagePopupOpen((open) => !open)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2.5 text-xs font-medium text-neutral-800 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
          >
            <span>{language.toLocaleUpperCase()}</span>
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m4 6 4 4 4-4" /></svg>
          </button>
          {isLanguagePopupOpen ? (
            <div id="language-menu" role="group" aria-label={t("Язык интерфейса")} className="absolute right-0 top-full z-50 mt-1 min-w-36 rounded-md border border-neutral-300 bg-white p-1 shadow-lg">
              {(["ru", "en"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={language === option}
                  onClick={() => {
                    setLanguage(option);
                    setIsLanguagePopupOpen(false);
                    languageButtonRef.current?.focus();
                  }}
                  className={`flex min-h-10 w-full items-center justify-between rounded px-2 text-left text-sm hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${language === option ? "font-medium text-neutral-950" : "text-neutral-700"}`}
                >
                  <span>{option === "ru" ? "Русский" : "English"}</span>
                  {language === option ? <span aria-hidden="true">✓</span> : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </header>

      {isProjectPickerOpen ? createPortal(
        <div
          ref={projectPickerRef}
          id="project-picker-popover"
          role="dialog"
          aria-labelledby="project-picker-title"
          className="fixed z-50 w-[min(32rem,calc(100vw-1rem))] overflow-y-auto rounded-lg border border-neutral-300 bg-white p-4 shadow-xl"
          style={{ top: projectPickerPosition.top, left: projectPickerPosition.left, maxHeight: `calc(100vh - ${projectPickerPosition.top}px - 8px)` }}
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 id="project-picker-title" className="text-sm font-semibold text-neutral-950">{t("Проект и страница")}</h2>
              <p className="mt-0.5 text-xs text-neutral-500">{t("Создавайте и упорядочивайте прототипы.")}</p>
            </div>
            <button type="button" onClick={() => setIsProjectPickerOpen(false)} aria-label={t("Закрыть выбор проекта")} className="grid size-11 shrink-0 place-items-center rounded-md text-neutral-600 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900">
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="m4 4 8 8m0-8-8 8" /></svg>
            </button>
          </div>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="project-picker-project" className="text-xs font-medium text-neutral-700">{t("Проект")}</label>
              <div className="flex min-w-0 items-center gap-1.5">
                <select id="project-picker-project" value={projectDraftID} onChange={(event) => changeDraftProject(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-md border border-neutral-300 bg-white px-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900">
                  <option value="">{t("Выберите проект")}</option>
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                </select>
                <button type="button" onClick={() => beginNameDialog("project", "create")} aria-label={t("Создать проект")} title={t("Создать проект")} className="grid size-11 shrink-0 place-items-center rounded-md border border-neutral-300 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900">
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                </button>
                <button type="button" onClick={() => beginNameDialog("project", "rename")} disabled={!projectDraftID} aria-label={t("Переименовать проект")} title={t("Переименовать проект")} className="grid size-11 shrink-0 place-items-center rounded-md border border-neutral-300 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-40">
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="m10.5 2.5 3 3M2.5 13.5l3-.6 8-8a1.6 1.6 0 0 0-2.3-2.3l-8 8z" /></svg>
                </button>
                <button type="button" onClick={() => requestDelete("project")} disabled={!projectDraftID} aria-label={t("Удалить проект")} title={t("Удалить проект")} className="grid size-11 shrink-0 place-items-center rounded-md border border-neutral-300 text-neutral-700 hover:border-red-700 hover:bg-red-50 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-40">
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4.5h10M6 4.5V3h4v1.5m-5.5 0 .6 8h5.8l.6-8" /></svg>
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="project-picker-page" className="text-xs font-medium text-neutral-700">{t("Страница")}</label>
              <div className="flex min-w-0 items-center gap-1.5">
                <select id="project-picker-page" value={pageDraftID} onChange={(event) => setPageDraftID(event.target.value)} disabled={!projectDraftID} className="min-h-11 min-w-0 flex-1 rounded-md border border-neutral-300 bg-white px-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:bg-neutral-100">
                  <option value="">{projectDraftID ? t("Выберите страницу") : t("Сначала выберите проект")}</option>
                  {projectDraftPages.map((summary) => <option key={summary.id} value={summary.id}>{summary.name}</option>)}
                </select>
                <button type="button" onClick={() => beginNameDialog("page", "create")} disabled={!projectDraftID} aria-label={t("Создать страницу")} title={t("Создать страницу")} className="grid size-11 shrink-0 place-items-center rounded-md border border-neutral-300 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-40">
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                </button>
                <button type="button" onClick={() => beginNameDialog("page", "rename")} disabled={!pageDraftID} aria-label={t("Переименовать страницу")} title={t("Переименовать страницу")} className="grid size-11 shrink-0 place-items-center rounded-md border border-neutral-300 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-40">
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="m10.5 2.5 3 3M2.5 13.5l3-.6 8-8a1.6 1.6 0 0 0-2.3-2.3l-8 8z" /></svg>
                </button>
                <button type="button" onClick={() => requestDelete("page")} disabled={!pageDraftID} aria-label={t("Удалить страницу")} title={t("Удалить страницу")} className="grid size-11 shrink-0 place-items-center rounded-md border border-neutral-300 text-neutral-700 hover:border-red-700 hover:bg-red-50 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-40">
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4.5h10M6 4.5V3h4v1.5m-5.5 0 .6 8h5.8l.6-8" /></svg>
                </button>
              </div>
              {projectDraftID && projectDraftPages.length === 0 ? <p className="text-xs text-neutral-500">{t("В проекте пока нет страниц. Создайте первую.")}</p> : null}
            </div>
          </div>
          <div className="mt-5 flex justify-end border-t border-neutral-200 pt-3">
            <button type="button" onClick={() => { if (pageDraftID) navigateToPage(pageDraftID); setIsProjectPickerOpen(false); }} disabled={!pageDraftID} className="min-h-11 rounded-md bg-neutral-950 px-4 text-sm font-medium text-white hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40">{t("Выбрать")}</button>
          </div>
        </div>,
        document.body,
      ) : null}

      {error || pageListError ? (
        <div className="border-b border-neutral-300 bg-neutral-100 px-4 py-2 text-sm text-neutral-900" role="alert">
          {error || t("Список страниц: {error}", { error: pageListError })}
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[16rem_minmax(0,1fr)_18rem] md:overflow-hidden">
        <aside
          aria-label={t("Каталог компонентов и слои")}
          className="max-h-[55vh] overflow-y-auto border-b border-neutral-300 bg-white p-4 md:sticky md:top-0 md:h-full md:max-h-none md:border-b-0 md:border-r"
        >
          {page ? (
            <div>
              <ComponentPalette />
              {isLayerPopoverOpen ? createPortal(
                <div
                  ref={layerPopoverRef}
                  id="layer-tree-popover"
                  role="dialog"
                  aria-labelledby="layer-tree-title"
                  className="fixed z-50 flex max-h-[min(70vh,calc(100vh-1rem))] w-[min(24rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-lg border border-neutral-300 bg-white shadow-xl"
                  style={{ top: layerPopoverPosition.top, left: layerPopoverPosition.left }}
                >
                  <div className="flex shrink-0 items-center justify-between border-b border-neutral-200 px-4 py-3">
                    <div>
                      <h2 id="layer-tree-title" className="text-sm font-semibold text-neutral-950">{t("Слои страницы")}</h2>
                      <p className="mt-0.5 text-xs text-neutral-500">{t("{count} элементов", { count: countPageNodes(page.nodes) })}</p>
                    </div>
                    <button type="button" onClick={() => setIsLayerPopoverOpen(false)} aria-label={t("Закрыть список слоёв")} className="grid size-8 place-items-center rounded-md text-neutral-600 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900">
                      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="m4 4 8 8m0-8-8 8" /></svg>
                    </button>
                  </div>
                  <div className="min-h-0 overflow-y-auto p-2">
                    <LayerTree
                      nodes={page.nodes}
                      selectedNodeID={selectedNodeID}
                      onSelect={selectNode}
                      onDeleteNode={deleteNode}
                      editingEnabled={editingEnabled}
                    />
                  </div>
                  {!editingEnabled ? <p className="shrink-0 border-t border-neutral-200 px-4 py-2 text-xs text-neutral-500">{t("Включите редактирование, чтобы удалять элементы.")}</p> : null}
                </div>,
                document.body,
              ) : null}
            </div>
          ) : (
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">{t("Страницы")}</h2>
              <p className="mt-3 text-sm leading-6 text-neutral-600">{t("Создайте страницу или выберите существующую сверху.")}</p>
            </div>
          )}
        </aside>

        <main className="relative h-full min-h-0 min-w-0 overflow-auto bg-neutral-100">
            {isPageLoading ? (
            <div className="grid min-h-64 w-full place-items-center text-sm text-neutral-600" role="status">{t("Загружаем страницу…")}</div>
            ) : page ? (
              <div
                role="region"
                aria-label={t("{label}, холст {width} на {height} пикселей", { label: canvasPreset.label, width: canvasPreset.width, height: canvasPreset.height })}
                onDragOver={handleCanvasDragOver}
                onDragLeave={(event) => {
                  if (dragLeftTarget(event)) setRootDropActive(false);
                }}
                onDrop={handleCanvasDrop}
                className={`min-h-full min-w-full bg-neutral-100 p-3 ${rootDropActive ? "ring-2 ring-neutral-300" : ""}`}
              >
                <div
                  ref={canvasFrameRef}
                  className={`relative mx-auto border bg-white ${rootDropActive ? "border-neutral-950" : "border-neutral-300"}`}
                  style={{ width: canvasPreset.width, height: canvasHeight, containerType: "size" }}
                >
                    {page.nodes.length === 0 ? (
                      <div className="pointer-events-none absolute inset-0 z-0 grid place-items-center px-4 text-center">
                        <div className="max-w-md">
                          <h2 className="text-xl font-semibold tracking-tight">{t("Пустая страница")}</h2>
                          <p className="mt-2 text-sm leading-6 text-neutral-600">{t("Нажмите компонент в каталоге или перетащите его сюда. Изменения сохраняются в локальный JSON документа.")}</p>
                        </div>
                      </div>
                    ) : null}
                    <div ref={canvasContentRef} className={`relative z-10 flex min-h-full flex-col items-start gap-4 p-0 ${editingEnabled ? "" : "pointer-events-none"}`}>
                      {page.nodes.map((node) => (
                        <CanvasNode key={node.id} node={node} parentFlow="block" editingEnabled={editingEnabled} selectedNodeID={selectedNodeID} onSelect={selectNode} onDropPayload={handlePageDrop} onAddGroup={addNodeGroup} />
                      ))}
                    </div>
                </div>
              </div>
            ) : route.valid && !route.pageID ? (
              <div className="grid min-h-64 w-full place-items-center border border-dashed border-neutral-400 bg-white px-4 text-center">
                <div className="max-w-md">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Sketchbox</p>
                  <h1 id="canvas-title" className="mt-3 text-2xl font-semibold tracking-tight">{t("Начните прототип")}</h1>
                  <p className="mt-3 text-sm leading-6 text-neutral-600">{t("Выберите страницу в верхней панели или создайте новую. Страница открывается по постоянному адресу и загружается из локального хранилища.")}</p>
                </div>
              </div>
            ) : (
              <div className="grid min-h-64 w-full place-items-center border border-dashed border-neutral-400 bg-white px-4 text-center">
                <div>
                  <h1 id="canvas-title" className="text-xl font-semibold">{t("Не удалось открыть страницу")}</h1>
                  <p className="mt-2 text-sm text-neutral-600">{t("Проверьте адрес или выберите страницу в верхней панели.")}</p>
                </div>
              </div>
            )}
          <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
        </main>

        <aside aria-label={t("Инспектор страницы")} className="max-h-[55vh] overflow-y-auto border-t border-neutral-300 bg-white p-4 md:sticky md:top-0 md:h-full md:max-h-none md:border-l md:border-t-0">
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">{t("Инспектор")}</h2>
          <PageInspector
            node={selectedNode}
            onUpdateLayout={updateNodeLayout}
            onUpdateProperty={updateNodeProperty}
            onAddGroup={addNodeGroup}
            onDeleteGroup={deleteNodeGroup}
            onMoveGroup={moveNodeGroup}
          />
        </aside>
      </div>
      {nameDialog ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isNameDialogBusy) setNameDialog(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !isNameDialogBusy) setNameDialog(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="name-dialog-title"
            onSubmit={submitNameDialog}
            className="w-full max-w-md rounded-lg border border-neutral-300 bg-white p-5 shadow-xl"
          >
            <h2 id="name-dialog-title" className="text-lg font-semibold">
              {t(nameDialog.action === "create" ? "Создать" : "Переименовать")} {t(nameDialog.entity === "project" ? "проект" : "страницу")}
            </h2>
            <label htmlFor="managed-name" className="mt-4 block text-sm font-medium text-neutral-700">{t("Название")}</label>
            <input
              id="managed-name"
              autoFocus
              required
              maxLength={120}
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              disabled={isNameDialogBusy}
              className="mt-1 min-h-11 w-full rounded-md border border-neutral-300 px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:bg-neutral-100"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNameDialog(null)}
                disabled={isNameDialogBusy}
                className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-50"
              >
                {t("Отмена")}
              </button>
              <button
                type="submit"
                disabled={isNameDialogBusy || !nameDraft.trim()}
                className="min-h-11 rounded-md bg-neutral-950 px-3 text-sm font-medium text-white hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:opacity-50"
              >
                {isNameDialogBusy ? t("Сохраняем…") : t(nameDialog.action === "create" ? "Создать" : "Сохранить")}
              </button>
            </div>
          </form>
        </div>
      ) : null}
      {deleteTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isDeletingSelection) setDeleteTarget(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !isDeletingSelection) setDeleteTarget(null);
          }}
        >
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-selection-title" aria-describedby="delete-selection-description" className="w-full max-w-md rounded-lg border border-neutral-300 bg-white p-5 shadow-xl">
            <h2 id="delete-selection-title" className="text-lg font-semibold">{t("Удалить {entity}?", { entity: t(deleteTarget.entity === "project" ? "проект" : "страницу") })}</h2>
            <p id="delete-selection-description" className="mt-2 text-sm leading-6 text-neutral-600">
              {deleteTarget.entity === "project"
                ? t("Проект «{name}» и {count} страниц будут удалены без возможности восстановления.", { name: deleteTarget.name, count: pages.filter((item) => item.projectId === deleteTarget.id).length })
                : t("Страница «{name}» будет удалена без возможности восстановления.", { name: deleteTarget.name })}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setDeleteTarget(null)} disabled={isDeletingSelection} className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-50">{t("Отмена")}</button>
              <button type="button" onClick={handleDeleteSelection} disabled={isDeletingSelection} className="min-h-11 rounded-md border border-red-800 bg-red-800 px-3 text-sm font-medium text-white hover:bg-red-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60">{isDeletingSelection ? t("Удаляем…") : t(deleteTarget.entity === "project" ? "Удалить проект и страницы" : "Удалить страницу")}</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
