import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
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
  deletePage,
  findNodeLocation,
  hasPageDragPayload,
  insertPageNode,
  listPages,
  movePageNode,
  readPageDragPayload,
  removePageNode,
  PageRPCError,
  setPageDragPayload,
  updatePageNode,
} from "@/entities/page";
import type { Dimension, NodeDropTarget, NodePlacement, PageActivity, PageConnectionStatus, PageDocument, PageDragPayload, PageNode, PageRealtimeSession, PageSummary } from "@/entities/page";
import { ComponentPalette } from "@/widgets/component-palette";
import { PageInspector } from "@/widgets/page-inspector";

interface PageRoute {
  pageID: string | null;
  valid: boolean;
}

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

function flattenPageNodes(nodes: readonly PageNode[]): PageNode[] {
  return nodes.flatMap((node) => [node, ...flattenPageNodes(node.children)]);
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

function addSubtreeIDs(node: PageNode, ids: Set<string>) {
  ids.add(node.id);
  node.children.forEach((child) => addSubtreeIDs(child, ids));
}

function dragLeftTarget(event: DragEvent<HTMLElement>): boolean {
  const relatedTarget = event.relatedTarget;
  return !(relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget));
}

function nextPageName(pages: readonly PageSummary[]): string {
  const names = new Set(pages.map((page) => page.name.toLocaleLowerCase()));
  let number = 1;
  while (true) {
    const name = number === 1 ? "Новый прототип" : `Новый прототип ${number}`;
    if (!names.has(name.toLocaleLowerCase())) return name;
    number += 1;
  }
}

function activityActor(source: PageActivity["source"]): string {
  if (source === "mcp") return "AI через MCP";
  if (source === "system") return "Sketchbox";
  return "Вы";
}

function activityAction(activity: PageActivity): string {
  if (activity.action === "create") return "создал страницу";
  if (activity.action === "undo") return "отменил последнее изменение";
  if (activity.changes.length === 0) return "сохранил страницу";
  return `изменил ${activity.changes.length} элементов`;
}

function nodeChangeLabel(kind: PageActivity["changes"][number]["kind"]): string {
  const labels = { add: "Добавлен", update: "Изменён", move: "Перемещён", delete: "Удалён" };
  return labels[kind];
}

function LayerBranch({
  node,
  siblings,
  parentNode,
  parentID,
  depth,
  selectedNodeID,
  onSelect,
  onMoveNode,
  onDropPayload,
  onDeleteNode,
}: {
  node: PageNode;
  siblings: readonly PageNode[];
  parentNode: PageNode | null;
  parentID: string | null;
  depth: number;
  selectedNodeID: string;
  onSelect: (id: string) => void;
  onMoveNode: (id: string, target: NodeDropTarget) => void;
  onDropPayload: (payload: PageDragPayload, target: NodeDropTarget) => void;
  onDeleteNode: (id: string) => void;
}) {
  const [dropPlacement, setDropPlacement] = useState<DropPlacement | null>(null);
  const definition = getComponentDefinition(node.type);
  const parentDefinition = parentNode ? getComponentDefinition(parentNode.type) : undefined;
  const parentGroup = parentDefinition?.groups.find((group) => group.id === node.groupType);
  const parentSlot = node.groupType
    ? parentGroup?.slots.find((slot) => slot.id === node.slot)
    : parentDefinition?.slots.find((slot) => slot.id === node.slot);
  const placementLabel = [parentGroup?.label, parentSlot?.label].filter(Boolean).join(" · ");
  const selected = selectedNodeID === node.id;
  const index = siblings.findIndex((sibling) => sibling.id === node.id);
  const children = orderedChildren(node);
  const previous = siblings[index - 1];
  const next = siblings[index + 1];
  const previousPlacement = previous ? defaultDropTarget(previous) : null;

  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.altKey && event.key === "ArrowUp" && previous) {
      event.preventDefault();
      onMoveNode(node.id, { kind: "before", nodeID: previous.id });
    } else if (event.altKey && event.key === "ArrowDown" && next) {
      event.preventDefault();
      onMoveNode(node.id, { kind: "after", nodeID: next.id });
    } else if (event.altKey && event.key === "ArrowRight" && previousPlacement) {
      event.preventDefault();
      onMoveNode(node.id, previousPlacement);
    } else if (event.altKey && event.key === "ArrowLeft" && parentID) {
      event.preventDefault();
      onMoveNode(node.id, { kind: "after", nodeID: parentID });
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      onDeleteNode(node.id);
    }
  }

  function handleDragOver(event: DragEvent<HTMLButtonElement>) {
    if (!hasPageDragPayload(event.dataTransfer)) return;
    const { placement } = getNodeDropTarget(event, node);
    event.preventDefault();
    event.stopPropagation();
    setDropPlacement(placement);
  }

  function handleDrop(event: DragEvent<HTMLButtonElement>) {
    const payload = readPageDragPayload(event.dataTransfer);
    if (!payload) return;
    const { target } = getNodeDropTarget(event, node);
    event.preventDefault();
    event.stopPropagation();
    setDropPlacement(null);
    onDropPayload(payload, target);
  }

  return (
    <li className={`min-w-0 rounded-md ${dropPlacementClass(dropPlacement)}`} style={{ paddingInlineStart: `${Math.min(depth, 8) * 0.75}rem` }}>
      <button
        type="button"
        draggable
        onClick={() => onSelect(node.id)}
        onKeyDown={handleKeyDown}
        onDragStart={(event) => {
          event.stopPropagation();
          onSelect(node.id);
          setPageDragPayload(event.dataTransfer, { kind: "node", id: node.id }, "move");
        }}
        onDragEnd={() => setDropPlacement(null)}
        onDragOver={handleDragOver}
        onDragLeave={(event) => {
          if (dragLeftTarget(event)) setDropPlacement(null);
        }}
        onDrop={handleDrop}
        aria-pressed={selected}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowRight Alt+ArrowLeft Delete Backspace"
        title="Alt+↑/↓: порядок; Alt+→: вложить; Alt+←: вынести; Delete: удалить"
        className={`flex min-h-11 w-full min-w-0 cursor-grab items-center justify-between gap-2 rounded-md px-2.5 text-left text-sm active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${selected ? "border border-neutral-900 bg-neutral-100 font-medium text-neutral-950" : "border border-transparent text-neutral-800 hover:bg-neutral-100"}`}
      >
        <span className="min-w-0 truncate">{definition?.displayName ?? node.type}</span>
        <span className="shrink-0 truncate text-xs text-neutral-500">{placementLabel || (node.children.length > 0 ? node.children.length : "")}</span>
      </button>
      {children.length > 0 ? (
        <ul className="m-0 list-none space-y-1 p-0 pt-1">
          {children.map((child) => (
            <LayerBranch
              key={child.id}
              node={child}
              siblings={children}
              parentNode={node}
              parentID={node.id}
              depth={depth + 1}
              selectedNodeID={selectedNodeID}
              onSelect={onSelect}
              onMoveNode={onMoveNode}
              onDropPayload={onDropPayload}
              onDeleteNode={onDeleteNode}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function LayerTree({
  nodes,
  selectedNodeID,
  onSelect,
  onMoveNode,
  onDropPayload,
  onDeleteNode,
}: {
  nodes: readonly PageNode[];
  selectedNodeID: string;
  onSelect: (id: string) => void;
  onMoveNode: (id: string, target: NodeDropTarget) => void;
  onDropPayload: (payload: PageDragPayload, target: NodeDropTarget) => void;
  onDeleteNode: (id: string) => void;
}) {
  if (nodes.length === 0) {
    return <p className="px-2 py-2 text-sm text-neutral-600">На странице пока нет элементов</p>;
  }
  return (
    <ul className="m-0 list-none space-y-1 p-0">
      {nodes.map((node) => (
        <LayerBranch
          key={node.id}
          node={node}
          siblings={nodes}
          parentNode={null}
          parentID={null}
          depth={0}
          selectedNodeID={selectedNodeID}
          onSelect={onSelect}
          onMoveNode={onMoveNode}
          onDropPayload={onDropPayload}
          onDeleteNode={onDeleteNode}
        />
      ))}
    </ul>
  );
}

function LayerActions({
  nodes,
  selectedNodeID,
  onMoveNode,
  onDeleteNode,
}: {
  nodes: readonly PageNode[];
  selectedNodeID: string;
  onMoveNode: (id: string, target: NodeDropTarget) => void;
  onDeleteNode: (id: string) => void;
}) {
  const [destinationID, setDestinationID] = useState("");
  const location = findNodeLocation(nodes, selectedNodeID);
  if (!location) return null;
  const previous = location.siblings[location.index - 1];
  const next = location.siblings[location.index + 1];
  const excludedIDs = new Set<string>();
  addSubtreeIDs(location.node, excludedIDs);
  const containers = flattenPageNodes(nodes).filter((node) => defaultDropTarget(node) !== null && !excludedIDs.has(node.id));
  const validDestinationID = containers.some((node) => node.id === destinationID) ? destinationID : "";
  const buttonClass = "min-h-11 rounded-md border border-neutral-300 bg-white px-2 text-left text-xs text-neutral-900 hover:border-neutral-600 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="mt-3 border-t border-neutral-200 pt-3">
      <h3 className="text-xs font-semibold text-neutral-800">Действия со слоем</h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" aria-label="Переместить выбранный элемент выше" className={buttonClass} disabled={!previous} onClick={() => previous && onMoveNode(location.node.id, { kind: "before", nodeID: previous.id })}>Выше</button>
        <button type="button" aria-label="Переместить выбранный элемент ниже" className={buttonClass} disabled={!next} onClick={() => next && onMoveNode(location.node.id, { kind: "after", nodeID: next.id })}>Ниже</button>
        <button type="button" aria-label="Вложить выбранный элемент в предыдущий контейнер" className={buttonClass} disabled={!previous || !defaultDropTarget(previous)} onClick={() => { const target = previous ? defaultDropTarget(previous) : null; if (target) onMoveNode(location.node.id, target); }}>Вложить</button>
        <button type="button" aria-label="Вынести выбранный элемент на уровень выше" className={buttonClass} disabled={!location.parentID} onClick={() => location.parentID && onMoveNode(location.node.id, { kind: "after", nodeID: location.parentID })}>Вынести</button>
        <button type="button" aria-label="Переместить выбранный элемент на верхний уровень" className={`${buttonClass} col-span-2`} disabled={!location.parentID} onClick={() => onMoveNode(location.node.id, { kind: "root" })}>На верхний уровень</button>
        <label htmlFor="layer-container-destination" className="col-span-2 space-y-1 text-xs text-neutral-700">
          <span className="block">Вложить в любой контейнер</span>
          <select
            id="layer-container-destination"
            value={validDestinationID}
            onChange={(event) => setDestinationID(event.target.value)}
            className="min-h-11 w-full rounded-md border border-neutral-300 bg-white px-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
          >
            <option value="">Выберите контейнер</option>
            {containers.map((container) => (
              <option key={container.id} value={container.id}>
                {getComponentDefinition(container.type)?.displayName ?? container.type} — {container.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-label="Переместить выбранный элемент внутрь выбранного контейнера"
          className={`${buttonClass} col-span-2`}
          disabled={!validDestinationID}
          onClick={() => {
            const target = containers.find((container) => container.id === validDestinationID);
            const placement = target ? defaultDropTarget(target) : null;
            if (placement) onMoveNode(location.node.id, placement);
          }}
        >
          Переместить внутрь
        </button>
        <button type="button" aria-label="Удалить выбранный элемент и все его вложения" className={`${buttonClass} col-span-2 border-neutral-500`} onClick={() => onDeleteNode(location.node.id)}>Удалить выбранный элемент</button>
      </div>
      <p className="mt-2 text-xs leading-5 text-neutral-600">Клавиши на выбранном слое: Alt+↑/↓ — порядок, Alt+→/← — вложить или вынести, Delete — удалить.</p>
    </div>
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
          <span>{slot.label} · перетащите элемент сюда</span>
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
      aria-label={`${definition?.displayName ?? node.type}${selected ? ", выбран" : ""}`}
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
                    Добавить: {group.label}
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
  const [route, setRoute] = useState(readPageRoute);
  const [leftPanelTab, setLeftPanelTab] = useState<"components" | "layers">("components");
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [page, setPage] = useState<PageDocument | null>(null);
  const [selectedNodeID, setSelectedNodeID] = useState("");
  const [editingEnabled, setEditingEnabled] = useState(false);
  const [canvasPresetID, setCanvasPresetID] = useState<CanvasPresetID>(readCanvasPreset);
  const [canvasHeight, setCanvasHeight] = useState<number>(canvasPresets[0].height);
  const [rootDropActive, setRootDropActive] = useState(false);
  const [isPageListLoading, setIsPageListLoading] = useState(true);
  const [isPageLoading, setIsPageLoading] = useState(Boolean(route.pageID));
  const [isCreatingPage, setIsCreatingPage] = useState(false);
  const [isRenameDialogOpen, setIsRenameDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDeletingPage, setIsDeletingPage] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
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
  const canvasSizeBasisRef = useRef("");
  editingEnabledRef.current = editingEnabled;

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
        if (active) setPageListError(cause instanceof Error ? cause.message : "Не удалось загрузить список страниц");
      })
      .finally(() => {
        if (active) setIsPageListLoading(false);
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
      setError("Такой раздел Sketchbox не найден.");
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
          const summary = { id: updatedPage.id, name: updatedPage.name, updatedAt: updatedPage.updatedAt };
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
            ? "Страница обновлена через MCP"
            : "Загружена новая версия страницы");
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
          setError(cause instanceof Error ? cause.message : "Не удалось открыть страницу");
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
      setAnnouncement("Последнее изменение отменено");
    } catch (cause) {
      if (cause instanceof PageRPCError && cause.code === -32009) {
        setError("Страница уже изменилась в другом соединении. Загружена актуальная версия; Undo не выполнен.");
      } else {
        setError(cause instanceof Error ? cause.message : "Не удалось отменить последнее изменение");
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
      setAnnouncement(`MCP ${nextEnabled ? "включён" : "отключён"} до следующего запуска Sketchbox`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось изменить состояние MCP");
    } finally {
      setIsChangingMCP(false);
    }
  }

  async function handleCreatePage() {
    setIsCreatingPage(true);
    setError("");
    try {
      const createdPage = await createPage(nextPageName(pages));
      setPages((current) => [...current, {
        id: createdPage.id,
        name: createdPage.name,
        updatedAt: createdPage.updatedAt,
      }].sort((left, right) => left.name.localeCompare(right.name)));
      pageRef.current = createdPage;
      setPage(createdPage);
      selectNode("");
      navigateToPage(createdPage.id);
      setAnnouncement(`${createdPage.name} создана`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось создать страницу");
    } finally {
      setIsCreatingPage(false);
    }
  }

  function handleRenamePage() {
    const current = pageRef.current;
    if (!current) return;
    setRenameDraft(current.name);
    setIsRenameDialogOpen(true);
  }

  async function handleDeletePage() {
    const current = pageRef.current;
    if (!current || isDeletingPage) return;
    setIsDeletingPage(true);
    setError("");
    try {
      await saveQueue.current;
      await deletePage(current.id);
      const remainingPages = pages.filter((item) => item.id !== current.id);
      setPages(remainingPages);
      setIsDeleteDialogOpen(false);
      pageRealtimeRef.current?.close();
      pageRealtimeRef.current = null;
      pageRef.current = null;
      setPage(null);
      selectNode("");
      setAnnouncement(`Прототип «${current.name}» удалён`);
      const nextPage = remainingPages[0];
      if (nextPage) {
        navigateToPage(nextPage.id);
      } else {
        window.history.pushState(null, "", "/");
        setRoute({ pageID: null, valid: true });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось удалить прототип");
    } finally {
      setIsDeletingPage(false);
    }
  }

  function submitRenamePage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = pageRef.current;
    if (!current) return;
    const name = renameDraft.trim();
    if (!name || name === current.name) return;

    setIsSaving(true);
    const targetPageID = current.id;
    const saveRename = async () => {
      const latest = pageRef.current;
      if (!latest || latest.id !== targetPageID) return;
      const nextPage: PageDocument = { ...latest, name };
      pageRef.current = nextPage;
      setPage(nextPage);
      setIsSaving(true);
      setError("");
      try {
        const session = pageRealtimeRef.current;
        if (!session) throw new Error("Канал страницы отключён. Дождитесь переподключения и повторите действие.");
        const { page: savedPage } = await session.save(nextPage);
        if (pageRef.current?.id === targetPageID && pageRef.current.revision <= savedPage.revision) {
          pageRef.current = savedPage;
          setPage(savedPage);
        }
        setPages((currentPages) => currentPages
          .map((summary) => summary.id === savedPage.id
            ? { id: savedPage.id, name: savedPage.name, updatedAt: savedPage.updatedAt }
            : summary)
          .sort((left, right) => left.name.localeCompare(right.name)));
        setAnnouncement(`Прототип переименован: ${savedPage.name}`);
        setIsRenameDialogOpen(false);
      } catch (cause) {
        if (pageRef.current?.id === targetPageID && pageRef.current.name === name) {
          pageRef.current = latest;
          setPage(latest);
        }
        setError(cause instanceof Error ? cause.message : "Не удалось переименовать прототип");
      } finally {
        setIsSaving(false);
      }
    };
    saveQueue.current = saveQueue.current.then(saveRename, saveRename);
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
        if (!session) throw new Error("Канал страницы отключён. Дождитесь переподключения и повторите действие.");
        const { page: savedPage } = await session.save(nextPage);
        if (pageRef.current?.id === targetPageID && pageRef.current.revision <= savedPage.revision) {
          pageRef.current = savedPage;
          setPage(savedPage);
        }
        setPages((currentPages) => currentPages.map((summary) =>
          summary.id === savedPage.id ? { id: savedPage.id, name: savedPage.name, updatedAt: savedPage.updatedAt } : summary,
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
          setError("Страница уже изменилась в другом соединении. Загружена актуальная версия; ваше последнее действие не применено.");
        } else {
          setError(cause instanceof Error ? cause.message : "Не удалось сохранить страницу");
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
          announcement: `${definition.displayName} добавлен и сохранён`,
        } : null;
      }, "Компонент не добавлен: это место не принимает вложенные элементы.");
      return;
    }

    enqueuePageMutation((current) => {
      const nodes = movePageNode(current.nodes, payload.id, target, acceptsPlacement);
      return nodes ? { nodes, selectedNodeID: payload.id, announcement: "Элемент перемещён и сохранён" } : null;
    }, "Перенос не выполнен: выберите другое место.");
  }

  function moveNode(nodeID: string, target: NodeDropTarget) {
    handlePageDrop({ kind: "node", id: nodeID }, target);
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
      return { nodes, selectedNodeID: selectedAfter, announcement: "Элемент и его вложения удалены" };
    }, "Элемент уже удалён.");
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
      return nodes ? { nodes, announcement: "Настройки layout сохранены" } : null;
    }, "Слой уже удалён.");
  }

  function updateNodeProperty(nodeID: string, property: string, value: string | number | boolean) {
    enqueuePageMutation((current) => {
      const location = findNodeLocation(current.nodes, nodeID);
      if (!location || location.node.props?.[property] === value) return null;
      const nodes = updatePageNode(current.nodes, nodeID, (node) => ({
        ...node,
        props: { ...node.props, [property]: value },
      }));
      return nodes ? { nodes, announcement: "Свойство элемента сохранено" } : null;
    }, "Свойство не изменилось.");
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
      return nodes ? { nodes, announcement: `${group.label}: добавлен элемент` } : null;
    }, "Не удалось добавить элемент группы.");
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
      return nodes ? { nodes, announcement: "Элемент группы и его содержимое удалены" } : null;
    }, "Элемент группы уже удалён.");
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
      return nodes ? { nodes, announcement: "Порядок элементов группы обновлён" } : null;
    }, "Не удалось изменить порядок группы.");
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
  const routePageMissingFromList = route.pageID && page && !pages.some((summary) => summary.id === route.pageID);
  const canvasPresetControls = (
    <>
      <div role="group" aria-label="Размер холста" className="inline-flex rounded-md border border-neutral-300 bg-white p-1">
        {canvasPresets.map((preset) => {
          const active = preset.id === canvasPresetID;
          return (
            <button
              key={preset.id}
              type="button"
              aria-label={`${preset.label}: ${preset.width} на ${preset.height} пикселей`}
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
      <span className="shrink-0 text-xs text-neutral-600">{countPageNodes(page?.nodes ?? [])} элементов</span>
    </>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-neutral-100 text-neutral-950">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-8 gap-y-2 border-b border-neutral-300 bg-white px-3 py-2 lg:flex-nowrap sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center border border-neutral-900 text-xs font-bold">S</span>
          <span className="shrink-0 text-sm font-semibold tracking-tight">Sketchbox</span>
          <span className="hidden border-l border-neutral-300 pl-3 text-sm text-neutral-600 lg:inline">Редактор прототипов</span>
        </div>
        <div className="flex min-w-0 items-center justify-end gap-2">
          {page ? (
            <button
              type="button"
              onClick={handleRenamePage}
              disabled={isSaving || connectionStatus !== "connected"}
              aria-label="Переименовать"
              title="Переименовать"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-neutral-300 text-neutral-700 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="m15 5 4 4M4 20l4.2-.8L19 8.4a2.1 2.1 0 0 0-3-3L5.2 16.2 4 20Z" />
              </svg>
            </button>
          ) : null}
          <label htmlFor="page-select" className="sr-only">Открыть страницу</label>
          <select
            id="page-select"
            value={page?.id ?? ""}
            onChange={(event) => event.target.value && navigateToPage(event.target.value)}
            disabled={isPageListLoading || isPageLoading}
            className="min-h-11 min-w-0 max-w-56 flex-1 rounded-md border border-neutral-300 bg-white px-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:bg-neutral-100 sm:flex-initial"
          >
            <option value="">{isPageListLoading ? "Загрузка страниц…" : "Выберите страницу"}</option>
            {routePageMissingFromList ? <option value={page.id}>{page.name}</option> : null}
            {pages.map((summary) => <option key={summary.id} value={summary.id}>{summary.name}</option>)}
          </select>
          <button
            type="button"
            onClick={handleCreatePage}
            disabled={isCreatingPage || isPageListLoading}
            aria-label={isCreatingPage ? "Создаём страницу" : "Новая страница"}
            title="Новая страница"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-neutral-900 bg-neutral-950 text-white hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
          >
            {isCreatingPage ? (
              <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            ) : (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
            )}
          </button>
          {page ? (
            <button
              type="button"
              onClick={() => setIsDeleteDialogOpen(true)}
              disabled={isSaving || isDeletingPage}
              aria-label="Удалить прототип"
              title="Удалить прототип"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-neutral-300 text-neutral-700 hover:border-red-700 hover:bg-red-50 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3" />
              </svg>
            </button>
          ) : null}
        </div>
      {page ? (
        <div aria-label="Активность и действия страницы" className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-8 gap-y-1 lg:flex-nowrap">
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
            <span className="font-medium">Редактирование</span>
            <button type="button" role="switch" aria-label="Редактирование" aria-checked={editingEnabled} onClick={() => { setEditingEnabled((enabled) => !enabled); selectNode(""); }} className="inline-flex min-h-8 items-center rounded-md px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2">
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
              className="min-h-11 whitespace-nowrap rounded-md border border-neutral-900 bg-neutral-950 px-3 text-xs font-medium text-white hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-neutral-300 disabled:bg-neutral-100 disabled:text-neutral-500"
            >
              {isUndoing ? "Отменяем…" : "Отменить последнее изменение"}
            </button>
            <details className="relative">
              <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-md border border-neutral-300 px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900">
                Журнал ({pageActivity.length})
              </summary>
              <div className="absolute right-0 z-20 mt-2 max-h-80 w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-neutral-300 bg-white p-3 shadow-lg">
                {pageActivity.length === 0 ? (
                  <p className="text-xs leading-5 text-neutral-600">Изменений пока нет.</p>
                ) : (
                  <ol className="space-y-3">
                    {pageActivity.map((item) => (
                      <li key={`${item.revision}:${item.action}:${item.source}`} className="border-b border-neutral-200 pb-3 last:border-0 last:pb-0">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-medium text-neutral-900">{activityActor(item.source)} · {activityAction(item)}</span>
                          <time className="shrink-0 text-[10px] text-neutral-500" dateTime={item.occurredAt}>{new Date(item.occurredAt).toLocaleTimeString()}</time>
                        </div>
                        {item.changes.length > 0 ? (
                          <ul className="mt-1 space-y-1 text-xs leading-4 text-neutral-600">
                            {item.changes.slice(0, 5).map((change) => (
                              <li key={`${change.kind}:${change.nodeId}`}>
                                {nodeChangeLabel(change.kind)} {getComponentDefinition(change.componentType)?.displayName ?? change.componentType} · {change.nodeId.slice(0, 8)}
                              </li>
                            ))}
                            {item.changesTruncated ? <li>Остальные изменения скрыты</li> : null}
                          </ul>
                        ) : null}
                        <p className="mt-1 text-[10px] text-neutral-500">Ревизия {item.revision}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </details>
          </div>
        </div>
      ) : null}
        <span role="status" aria-live="polite" className="flex h-8 w-44 shrink-0 items-center justify-end whitespace-normal text-right text-xs leading-4 text-neutral-600">
          {isSaving ? "Сохранение…" : connectionStatus === "connected" ? "Синхронизация активна" : connectionStatus === "connecting" ? "Подключение…" : page ? "Связь потеряна · переподключение" : "Локальное рабочее пространство"}
        </span>
      </header>

      {error || pageListError ? (
        <div className="border-b border-neutral-300 bg-neutral-100 px-4 py-2 text-sm text-neutral-900" role="alert">
          {error || `Список страниц: ${pageListError}`}
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[16rem_minmax(0,1fr)_18rem] md:overflow-hidden">
        <aside
          aria-label="Каталог компонентов и слои"
          className="max-h-[55vh] overflow-y-auto border-b border-neutral-300 bg-white p-4 md:sticky md:top-0 md:h-full md:max-h-none md:border-b-0 md:border-r"
        >
          {page ? (
            <div>
              <div role="tablist" aria-label="Левая панель" className="mb-4 grid grid-cols-2 rounded-md border border-neutral-200 p-1">
                <button role="tab" id="components-tab" aria-selected={leftPanelTab === "components"} aria-controls="components-panel" onClick={() => setLeftPanelTab("components")} className="min-h-9 rounded px-2 text-sm aria-selected:bg-neutral-900 aria-selected:text-white">Компоненты</button>
                <button role="tab" id="layers-tab" aria-selected={leftPanelTab === "layers"} aria-controls="layers-panel" onClick={() => setLeftPanelTab("layers")} className="min-h-9 rounded px-2 text-sm aria-selected:bg-neutral-900 aria-selected:text-white">Слои <span className="text-xs">({countPageNodes(page.nodes)})</span></button>
              </div>
              <section id="components-panel" role="tabpanel" aria-labelledby="components-tab" hidden={leftPanelTab !== "components"}>
                <ComponentPalette />
              </section>
              <section id="layers-panel" role="tabpanel" aria-labelledby="layers-tab" hidden={leftPanelTab !== "layers"}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 id="layers-title" className="sr-only">Слои</h2>
                </div>
                <LayerTree
                  nodes={page.nodes}
                  selectedNodeID={selectedNodeID}
                  onSelect={selectNode}
                  onMoveNode={moveNode}
                  onDropPayload={handlePageDrop}
                  onDeleteNode={deleteNode}
                />
                {selectedNode ? (
                  <LayerActions nodes={page.nodes} selectedNodeID={selectedNode.id} onMoveNode={moveNode} onDeleteNode={deleteNode} />
                ) : null}
              </section>
            </div>
          ) : (
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">Страницы</h2>
              <p className="mt-3 text-sm leading-6 text-neutral-600">Создайте страницу или выберите существующую сверху.</p>
            </div>
          )}
        </aside>

        <main className="relative h-full min-h-0 min-w-0 overflow-auto bg-neutral-100">
            {isPageLoading ? (
            <div className="grid min-h-64 w-full place-items-center text-sm text-neutral-600" role="status">Загружаем страницу…</div>
            ) : page ? (
              <div
                role="region"
                aria-label={`${canvasPreset.label}, холст ${canvasPreset.width} на ${canvasPreset.height} пикселей`}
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
                          <h2 className="text-xl font-semibold tracking-tight">Пустая страница</h2>
                          <p className="mt-2 text-sm leading-6 text-neutral-600">Нажмите компонент в каталоге или перетащите его сюда. Изменения сохраняются в локальный JSON документа.</p>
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
                  <h1 id="canvas-title" className="mt-3 text-2xl font-semibold tracking-tight">Начните прототип</h1>
                  <p className="mt-3 text-sm leading-6 text-neutral-600">Выберите страницу в верхней панели или создайте новую. Страница открывается по постоянному адресу и загружается из локального хранилища.</p>
                </div>
              </div>
            ) : (
              <div className="grid min-h-64 w-full place-items-center border border-dashed border-neutral-400 bg-white px-4 text-center">
                <div>
                  <h1 id="canvas-title" className="text-xl font-semibold">Не удалось открыть страницу</h1>
                  <p className="mt-2 text-sm text-neutral-600">Проверьте адрес или выберите страницу в верхней панели.</p>
                </div>
              </div>
            )}
          <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
        </main>

        <aside aria-label="Инспектор страницы" className="max-h-[55vh] overflow-y-auto border-t border-neutral-300 bg-white p-4 md:sticky md:top-0 md:h-full md:max-h-none md:border-l md:border-t-0">
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">Инспектор</h2>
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
      {isRenameDialogOpen && page ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSaving) setIsRenameDialogOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !isSaving) setIsRenameDialogOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-dialog-title"
            onSubmit={submitRenamePage}
            className="w-full max-w-md rounded-lg border border-neutral-300 bg-white p-5 shadow-xl"
          >
            <h2 id="rename-dialog-title" className="text-lg font-semibold">Переименовать прототип</h2>
            <label htmlFor="rename-page-name" className="mt-4 block text-sm font-medium text-neutral-700">Название</label>
            <input
              id="rename-page-name"
              autoFocus
              required
              value={renameDraft}
              onChange={(event) => setRenameDraft(event.target.value)}
              disabled={isSaving}
              className="mt-1 min-h-11 w-full rounded-md border border-neutral-300 px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:bg-neutral-100"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsRenameDialogOpen(false)}
                disabled={isSaving}
                className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-50"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={isSaving || !renameDraft.trim()}
                className="min-h-11 rounded-md bg-neutral-950 px-3 text-sm font-medium text-white hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:opacity-50"
              >
                {isSaving ? "Сохраняем…" : "Сохранить"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
      {isDeleteDialogOpen && page ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isDeletingPage) setIsDeleteDialogOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !isDeletingPage) setIsDeleteDialogOpen(false);
          }}
        >
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-page-title" aria-describedby="delete-page-description" className="w-full max-w-md rounded-lg border border-neutral-300 bg-white p-5 shadow-xl">
            <h2 id="delete-page-title" className="text-lg font-semibold">Удалить прототип?</h2>
            <p id="delete-page-description" className="mt-2 text-sm leading-6 text-neutral-600">Прототип «{page.name}» и его локальный JSON-файл будут удалены. Это действие нельзя отменить.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setIsDeleteDialogOpen(false)} disabled={isDeletingPage} className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:opacity-50">Отмена</button>
              <button type="button" onClick={handleDeletePage} disabled={isDeletingPage} className="min-h-11 rounded-md border border-red-800 bg-red-800 px-3 text-sm font-medium text-white hover:bg-red-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-800 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60">{isDeletingPage ? "Удаляем…" : "Удалить прототип"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
