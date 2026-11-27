import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from "react";
import {
  createDefaultProps,
  getComponentDefinition,
  WireframePreview,
} from "@/entities/component-catalog";
import {
  countPageNodes,
  connectPage,
  createPage,
  findNodeLocation,
  hasPageDragPayload,
  insertPageNode,
  listPages,
  movePageNode,
  readPageDragPayload,
  removePageNode,
  PageRPCError,
  setPageNodeAutoLayout,
  setPageDragPayload,
  updatePageNode,
} from "@/entities/page";
import type { Dimension, NodeDropTarget, PageActivity, PageConnectionStatus, PageDocument, PageDragPayload, PageNode, PageRealtimeSession, PageSummary } from "@/entities/page";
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

function acceptsChildren(node: PageNode): boolean {
  return getComponentDefinition(node.type)?.acceptsChildren ?? false;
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
  if (acceptsChildren(node) && relativeY >= 0.25 && relativeY <= 0.75) {
    return { target: { kind: "inside", parentID: node.id }, placement: "inside" };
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
  const selected = selectedNodeID === node.id;
  const index = siblings.findIndex((sibling) => sibling.id === node.id);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const previous = siblings[index - 1];
    const next = siblings[index + 1];
    if (event.altKey && event.key === "ArrowUp" && previous) {
      event.preventDefault();
      onMoveNode(node.id, { kind: "before", nodeID: previous.id });
    } else if (event.altKey && event.key === "ArrowDown" && next) {
      event.preventDefault();
      onMoveNode(node.id, { kind: "after", nodeID: next.id });
    } else if (event.altKey && event.key === "ArrowRight" && previous && acceptsChildren(previous)) {
      event.preventDefault();
      onMoveNode(node.id, { kind: "inside", parentID: previous.id });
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
        <span className="shrink-0 text-xs text-neutral-600">{node.children.length > 0 ? node.children.length : ""}</span>
      </button>
      {node.children.length > 0 ? (
        <ul className="m-0 list-none space-y-1 p-0 pt-1">
          {node.children.map((child) => (
            <LayerBranch
              key={child.id}
              node={child}
              siblings={node.children}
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
  const containers = flattenPageNodes(nodes).filter((node) => acceptsChildren(node) && !excludedIDs.has(node.id));
  const validDestinationID = containers.some((node) => node.id === destinationID) ? destinationID : "";
  const buttonClass = "min-h-11 rounded-md border border-neutral-300 bg-white px-2 text-left text-xs text-neutral-900 hover:border-neutral-600 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="mt-3 border-t border-neutral-200 pt-3">
      <h3 className="text-xs font-semibold text-neutral-800">Действия со слоем</h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" aria-label="Переместить выбранный элемент выше" className={buttonClass} disabled={!previous} onClick={() => previous && onMoveNode(location.node.id, { kind: "before", nodeID: previous.id })}>Выше</button>
        <button type="button" aria-label="Переместить выбранный элемент ниже" className={buttonClass} disabled={!next} onClick={() => next && onMoveNode(location.node.id, { kind: "after", nodeID: next.id })}>Ниже</button>
        <button type="button" aria-label="Вложить выбранный элемент в предыдущий контейнер" className={buttonClass} disabled={!previous || !acceptsChildren(previous)} onClick={() => previous && onMoveNode(location.node.id, { kind: "inside", parentID: previous.id })}>Вложить</button>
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
          onClick={() => validDestinationID && onMoveNode(location.node.id, { kind: "inside", parentID: validDestinationID })}
        >
          Переместить внутрь
        </button>
        <button type="button" aria-label="Удалить выбранный элемент и все его вложения" className={`${buttonClass} col-span-2 border-neutral-500`} onClick={() => onDeleteNode(location.node.id)}>Удалить выбранный элемент</button>
      </div>
      <p className="mt-2 text-xs leading-5 text-neutral-600">Клавиши на выбранном слое: Alt+↑/↓ — порядок, Alt+→/← — вложить или вынести, Delete — удалить.</p>
    </div>
  );
}

function dimensionToCSS(value: Dimension | undefined, fallback: Dimension): string {
  const dimension = value ?? fallback;
  if (dimension.unit === "vw") return `${dimension.value}cqw`;
  if (dimension.unit === "vh") return `${dimension.value}cqh`;
  return `${dimension.value}${dimension.unit}`;
}

function CanvasNode({
  node,
  parentAutoLayout,
  selectedNodeID,
  onSelect,
  onDropPayload,
}: {
  node: PageNode;
  parentAutoLayout: boolean;
  selectedNodeID: string;
  onSelect: (id: string) => void;
  onDropPayload: (payload: PageDragPayload, target: NodeDropTarget) => void;
}) {
  const [dropPlacement, setDropPlacement] = useState<DropPlacement | null>(null);
  const definition = getComponentDefinition(node.type);
  const selected = selectedNodeID === node.id;
  const nodeHeight = dimensionToCSS(node.layout.height, { value: 10, unit: "em" });
  const nodeStyle: CSSProperties = {
    position: parentAutoLayout ? "relative" : "absolute",
    left: parentAutoLayout ? undefined : dimensionToCSS(node.layout.x, { value: 0, unit: "%" }),
    top: parentAutoLayout ? undefined : dimensionToCSS(node.layout.y, { value: 0, unit: "em" }),
    width: dimensionToCSS(node.layout.width, { value: 100, unit: "%" }),
    height: node.layout.autoLayout ? "auto" : nodeHeight,
    minHeight: node.layout.autoLayout ? nodeHeight : undefined,
    flexShrink: 0,
  };
  const childLayoutStyle: CSSProperties = node.layout.autoLayout
    ? {
        position: "relative",
        display: "flex",
        flex: "1 1 auto",
        flexDirection: node.layout.direction ?? "column",
        flexWrap: node.layout.direction === "row" ? "wrap" : "nowrap",
        gap: dimensionToCSS(node.layout.gap, { value: 1, unit: "em" }),
        paddingTop: dimensionToCSS(node.layout.padding?.top, { value: 1, unit: "em" }),
        paddingRight: dimensionToCSS(node.layout.padding?.right, { value: 1, unit: "em" }),
        paddingBottom: dimensionToCSS(node.layout.padding?.bottom, { value: 1, unit: "em" }),
        paddingLeft: dimensionToCSS(node.layout.padding?.left, { value: 1, unit: "em" }),
        alignItems: node.layout.alignItems === "start" ? "flex-start" : node.layout.alignItems === "end" ? "flex-end" : node.layout.alignItems ?? "stretch",
        justifyContent: node.layout.justifyContent === "start" ? "flex-start" : node.layout.justifyContent === "end" ? "flex-end" : node.layout.justifyContent ?? "flex-start",
        minHeight: "4rem",
        minWidth: 0,
      }
    : {
        position: "relative",
        flex: "1 1 auto",
        minHeight: "4rem",
        minWidth: 0,
      };

  function handleInsideDragOver(event: DragEvent<HTMLDivElement>) {
    if (!hasPageDragPayload(event.dataTransfer) || !acceptsChildren(node)) return;
    event.preventDefault();
    event.stopPropagation();
    setDropPlacement("inside");
  }

  function handleInsideDrop(event: DragEvent<HTMLDivElement>) {
    const payload = readPageDragPayload(event.dataTransfer);
    if (!payload || !acceptsChildren(node)) return;
    event.preventDefault();
    event.stopPropagation();
    setDropPlacement(null);
    onDropPayload(payload, { kind: "inside", parentID: node.id });
  }

  return (
    <article
      draggable
      style={nodeStyle}
      onClick={(event) => {
        event.stopPropagation();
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
      className={`flex min-w-0 flex-col cursor-grab rounded-md border p-2 active:cursor-grabbing ${selected ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-300"} ${dropPlacementClass(dropPlacement)}`}
    >
      <div className="mb-2 flex min-h-11 items-center justify-between gap-2 px-1">
        <span className="min-w-0 truncate text-xs font-medium text-neutral-800">{definition?.displayName ?? node.type}</span>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onSelect(node.id);
          }}
          aria-pressed={selected}
          className="min-h-11 shrink-0 rounded-sm px-2 text-xs font-medium text-neutral-900 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          {selected ? "Выбран" : "Выбрать"}
        </button>
      </div>
      <WireframePreview componentId={node.type} properties={node.props} />
      {node.children.length > 0 || acceptsChildren(node) ? (
        <div
          onDragOver={handleInsideDragOver}
          onDragLeave={(event) => {
            if (dragLeftTarget(event)) setDropPlacement(null);
          }}
          onDrop={handleInsideDrop}
          style={childLayoutStyle}
          className={`mt-3 rounded border border-dashed border-neutral-300 ${dropPlacement === "inside" ? "bg-neutral-100 text-neutral-950" : "text-neutral-600"}`}
        >
          {node.children.map((child) => (
            <CanvasNode key={child.id} node={child} parentAutoLayout={node.layout.autoLayout} selectedNodeID={selectedNodeID} onSelect={onSelect} onDropPayload={onDropPayload} />
          ))}
          {acceptsChildren(node) && node.children.length === 0 ? (
            <div className="grid min-h-11 flex-1 place-items-center px-2 py-2 text-center text-xs">
              Перетащите компонент или слой сюда, чтобы вложить
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function HomePage() {
  const [route, setRoute] = useState(readPageRoute);
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [page, setPage] = useState<PageDocument | null>(null);
  const [selectedNodeID, setSelectedNodeID] = useState("");
  const [canvasPresetID, setCanvasPresetID] = useState<CanvasPresetID>("desktop");
  const [rootDropActive, setRootDropActive] = useState(false);
  const [isPageListLoading, setIsPageListLoading] = useState(true);
  const [isPageLoading, setIsPageLoading] = useState(Boolean(route.pageID));
  const [isCreatingPage, setIsCreatingPage] = useState(false);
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
  const pageRealtimeRef = useRef<PageRealtimeSession | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  function selectNode(nodeID: string) {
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
        const nextSelection = selectionStillExists ? selectedID : updatedPage.nodes[0]?.id ?? "";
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
    if (payload.kind === "component") {
      const definition = getComponentDefinition(payload.id);
      if (!definition) return;
      const nodeID = crypto.randomUUID();
      const node: PageNode = {
        id: nodeID,
        type: definition.id,
        props: createDefaultProps(definition),
        layout: {
          width: { value: 100, unit: "%" },
          height: { value: 10, unit: "em" },
          autoLayout: false,
        },
        children: [],
      };
      enqueuePageMutation((current) => {
        const nodes = insertPageNode(current.nodes, node, target, acceptsChildren);
        return nodes ? {
          nodes,
          selectedNodeID: nodeID,
          announcement: `${definition.displayName} добавлен и сохранён`,
        } : null;
      }, "Компонент не добавлен: это место не принимает вложенные элементы.");
      return;
    }

    enqueuePageMutation((current) => {
      const nodes = movePageNode(current.nodes, payload.id, target, acceptsChildren);
      return nodes ? { nodes, selectedNodeID: payload.id, announcement: "Элемент перемещён и сохранён" } : null;
    }, "Перенос не выполнен: выберите другое место.");
  }

  function addComponent(componentID: string) {
    handlePageDrop({ kind: "component", id: componentID }, { kind: "root" });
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
      if (!location || location.node.props[property] === value) return null;
      const nodes = updatePageNode(current.nodes, nodeID, (node) => ({
        ...node,
        props: { ...node.props, [property]: value },
      }));
      return nodes ? { nodes, announcement: "Свойство элемента сохранено" } : null;
    }, "Свойство не изменилось.");
  }

  function toggleNodeAutoLayout(nodeID: string, autoLayout: boolean) {
    const current = pageRef.current;
    const location = current ? findNodeLocation(current.nodes, nodeID) : null;
    if (!location || location.node.layout.autoLayout === autoLayout) return;
    if (autoLayout && location.node.children.some((child) => child.layout.x !== undefined || child.layout.y !== undefined)) {
      const confirmed = window.confirm(
        "Включение Auto Layout очистит свободные координаты x/y вложенных элементов. Ширина, высота, их единицы и настройки layout сохранятся. Продолжить?",
      );
      if (!confirmed) return;
    }
    enqueuePageMutation((latest) => {
      const nodes = setPageNodeAutoLayout(latest.nodes, nodeID, autoLayout);
      return nodes ? {
        nodes,
        announcement: autoLayout ? "Auto Layout включён" : "Auto Layout выключен",
      } : null;
    }, "Слой уже удалён.");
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
  const selectedParent = page && selectedLocation?.parentID ? findNodeLocation(page.nodes, selectedLocation.parentID)?.node ?? null : null;
  const canvasPreset = canvasPresets.find((preset) => preset.id === canvasPresetID) ?? canvasPresets[0];
  const routePageMissingFromList = route.pageID && page && !pages.some((summary) => summary.id === route.pageID);

  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-950">
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-neutral-300 bg-white px-3 py-2 sm:flex-nowrap sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center border border-neutral-900 text-xs font-bold">S</span>
          <span className="shrink-0 text-sm font-semibold tracking-tight">Sketchbox</span>
          <span className="hidden border-l border-neutral-300 pl-3 text-sm text-neutral-600 lg:inline">Редактор прототипов</span>
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-initial">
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
            className="min-h-11 shrink-0 rounded-md border border-neutral-900 bg-neutral-950 px-3 text-sm font-medium text-white hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
          >
            {isCreatingPage ? "Создаём…" : "Новая страница"}
          </button>
        </div>
        <span role="status" aria-live="polite" className="w-full text-right text-xs text-neutral-600 sm:w-auto">
          {isSaving ? "Сохранение…" : connectionStatus === "connected" ? "Синхронизация активна" : connectionStatus === "connecting" ? "Подключение…" : page ? "Связь потеряна · переподключение" : "Локальное рабочее пространство"}
        </span>
      </header>

      {page ? (
        <section aria-label="Активность и действия страницы" className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-300 bg-white px-3 py-2 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-neutral-700">
            <span className="font-medium">MCP</span>
            <button
              type="button"
              role="switch"
              aria-label="MCP"
              aria-checked={mcpEnabled === true}
              aria-busy={mcpEnabled === null || isChangingMCP}
              onClick={handleToggleMCP}
              disabled={mcpEnabled === null || isChangingMCP || connectionStatus !== "connected"}
              className="inline-flex min-h-11 items-center rounded-md px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span
                aria-hidden="true"
                className={`relative h-6 w-11 rounded-full border border-neutral-500 transition-colors duration-150 ${mcpEnabled ? "bg-neutral-950" : "bg-neutral-200"}`}
              >
                <span
                  className={`absolute left-0.5 top-0.5 size-5 rounded-full border border-neutral-500 bg-white transition-transform duration-150 ${mcpEnabled ? "translate-x-5" : "translate-x-0"}`}
                />
              </span>
            </button>
            <span className="min-w-16 text-neutral-700" role="status" aria-live="polite">
              {isChangingMCP ? "переключение…" : mcpEnabled === null ? "проверяется…" : mcpEnabled ? "включён" : "отключён"}
            </span>
            {mcpEnabled ? <span className="text-neutral-500">MCP-изменения применяются сразу</span> : null}
            <span className="text-neutral-500">Состояние тумблера действует до перезапуска</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!undoAvailable || isUndoing || connectionStatus !== "connected"}
              className="min-h-11 rounded-md border border-neutral-900 bg-neutral-950 px-3 text-xs font-medium text-white hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-neutral-300 disabled:bg-neutral-100 disabled:text-neutral-500"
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
        </section>
      ) : null}

      {error || pageListError ? (
        <div className="border-b border-neutral-300 bg-neutral-100 px-4 py-2 text-sm text-neutral-900" role="alert">
          {error || `Список страниц: ${pageListError}`}
        </div>
      ) : null}

      <div className="grid min-h-[calc(100vh-3.5rem)] grid-cols-1 md:grid-cols-[16rem_minmax(0,1fr)_18rem]">
        <aside
          aria-label="Каталог компонентов и слои"
          className="max-h-[55vh] overflow-y-auto border-b border-neutral-300 bg-white p-4 md:sticky md:top-14 md:h-[calc(100vh-3.5rem)] md:max-h-none md:border-b-0 md:border-r"
        >
          {page ? (
            <div className="space-y-6">
              <section aria-labelledby="components-title">
                <h2 id="components-title" className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">Компоненты</h2>
                <div className="mt-3"><ComponentPalette onAddComponent={addComponent} /></div>
              </section>
              <section aria-labelledby="layers-title">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 id="layers-title" className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">Слои</h2>
                  <span className="text-xs text-neutral-500">{countPageNodes(page.nodes)}</span>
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

        <main className="flex min-h-[22rem] min-w-0 items-start justify-center bg-neutral-100 p-4 sm:p-5 md:p-8">
          <section
            aria-labelledby="canvas-title"
            onDragOver={handleCanvasDragOver}
            onDragLeave={(event) => {
              if (dragLeftTarget(event)) setRootDropActive(false);
            }}
            onDrop={handleCanvasDrop}
            className={`min-h-80 w-full min-w-0 border border-dashed bg-white p-4 sm:p-5 md:p-8 ${rootDropActive ? "border-neutral-950 ring-2 ring-neutral-300" : "border-neutral-400"}`}
          >
            {isPageLoading ? (
              <div className="grid min-h-64 place-items-center text-sm text-neutral-600" role="status">Загружаем страницу…</div>
            ) : page ? (
              <div className="w-full">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Холст</p>
                    <h1 id="canvas-title" className="mt-1 truncate text-lg font-semibold tracking-tight">{page.name}</h1>
                    <p className="mt-1 text-[11px] leading-4 text-neutral-500">У всех устройств одно дерево слоёв и общие значения layout.</p>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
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
                    <span className="shrink-0 text-xs text-neutral-600">{countPageNodes(page.nodes)} элементов</span>
                  </div>
                </div>
                <div
                  className="w-full overflow-auto rounded-sm border border-neutral-300 bg-neutral-100 p-3"
                  style={{ height: "68vh", minHeight: "28rem", maxHeight: "calc(100vh - 12rem)" }}
                >
                  <div
                    role="region"
                    aria-label={`${canvasPreset.label}, холст ${canvasPreset.width} на ${canvasPreset.height} пикселей`}
                    className="relative mx-auto border border-neutral-300 bg-white"
                    style={{ width: canvasPreset.width, height: canvasPreset.height, containerType: "size" }}
                  >
                    {page.nodes.length === 0 ? (
                      <div className="absolute inset-0 grid place-items-center px-4 text-center">
                        <div className="max-w-md">
                          <h2 className="text-xl font-semibold tracking-tight">Пустая страница</h2>
                          <p className="mt-2 text-sm leading-6 text-neutral-600">Нажмите компонент в каталоге или перетащите его сюда. Изменения сохраняются в локальный JSON документа.</p>
                        </div>
                      </div>
                    ) : null}
                    {page.nodes.map((node) => (
                      <CanvasNode key={node.id} node={node} parentAutoLayout={false} selectedNodeID={selectedNodeID} onSelect={selectNode} onDropPayload={handlePageDrop} />
                    ))}
                  </div>
                </div>
              </div>
            ) : route.valid && !route.pageID ? (
              <div className="grid min-h-64 place-items-center px-4 text-center">
                <div className="max-w-md">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Sketchbox</p>
                  <h1 id="canvas-title" className="mt-3 text-2xl font-semibold tracking-tight">Начните прототип</h1>
                  <p className="mt-3 text-sm leading-6 text-neutral-600">Выберите страницу в верхней панели или создайте новую. Страница открывается по постоянному адресу и загружается из локального хранилища.</p>
                </div>
              </div>
            ) : (
              <div className="grid min-h-64 place-items-center px-4 text-center">
                <div>
                  <h1 id="canvas-title" className="text-xl font-semibold">Не удалось открыть страницу</h1>
                  <p className="mt-2 text-sm text-neutral-600">Проверьте адрес или выберите страницу в верхней панели.</p>
                </div>
              </div>
            )}
          </section>
          <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
        </main>

        <aside aria-label="Инспектор страницы" className="max-h-[55vh] overflow-y-auto border-t border-neutral-300 bg-white p-4 md:sticky md:top-14 md:h-[calc(100vh-3.5rem)] md:max-h-none md:border-l md:border-t-0">
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">Инспектор</h2>
          <PageInspector
            node={selectedNode}
            parentAutoLayout={Boolean(selectedParent?.layout.autoLayout)}
            onUpdateLayout={updateNodeLayout}
            onToggleAutoLayout={toggleNodeAutoLayout}
            onUpdateProperty={updateNodeProperty}
          />
        </aside>
      </div>
    </div>
  );
}
