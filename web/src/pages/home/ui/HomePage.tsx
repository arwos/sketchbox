import { useEffect, useRef, useState } from "react";
import {
  createDefaultProps,
  getComponentDefinition,
  WireframePreview,
} from "@/entities/component-catalog";
import { createPage, listPages, loadPage, savePage } from "@/entities/page";
import type { PageDocument, PageNode, PageSummary } from "@/entities/page";
import { ComponentPalette } from "@/widgets/component-palette";

interface PageRoute {
  pageID: string | null;
  valid: boolean;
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

function findNode(nodes: readonly PageNode[], id: string): PageNode | null {
  const pending = [...nodes];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node) continue;
    if (node.id === id) return node;
    pending.push(...node.children);
  }
  return null;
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

function displayProperty(value: unknown): string {
  if (typeof value === "string") return value || "—";
  if (typeof value === "boolean") return value ? "Включено" : "Выключено";
  if (typeof value === "number") return String(value);
  if (value === null || value === undefined) return "—";
  try {
    return JSON.stringify(value) ?? "—";
  } catch {
    return "—";
  }
}

function LayerBranch({
  node,
  depth,
  selectedNodeID,
  onSelect,
}: {
  node: PageNode;
  depth: number;
  selectedNodeID: string;
  onSelect: (id: string) => void;
}) {
  const definition = getComponentDefinition(node.type);
  const selected = selectedNodeID === node.id;
  return (
    <li className="min-w-0" style={{ paddingInlineStart: `${Math.min(depth, 8) * 0.75}rem` }}>
      <button
        type="button"
        onClick={() => onSelect(node.id)}
        aria-pressed={selected}
        className={`flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-md px-2.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${selected ? "border border-neutral-900 bg-neutral-100 font-medium text-neutral-950" : "border border-transparent text-neutral-800 hover:bg-neutral-100"}`}
      >
        <span className="min-w-0 truncate">{definition?.displayName ?? node.type}</span>
        <span className="shrink-0 text-xs text-neutral-600">{node.children.length > 0 ? node.children.length : ""}</span>
      </button>
      {node.children.length > 0 ? (
        <ul className="m-0 list-none space-y-1 p-0 pt-1">
          {node.children.map((child) => (
            <LayerBranch key={child.id} node={child} depth={depth + 1} selectedNodeID={selectedNodeID} onSelect={onSelect} />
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
}: {
  nodes: readonly PageNode[];
  selectedNodeID: string;
  onSelect: (id: string) => void;
}) {
  if (nodes.length === 0) {
    return <p className="px-2 py-2 text-sm text-neutral-600">На странице пока нет элементов</p>;
  }
  return (
    <ul className="m-0 list-none space-y-1 p-0">
      {nodes.map((node) => (
        <LayerBranch key={node.id} node={node} depth={0} selectedNodeID={selectedNodeID} onSelect={onSelect} />
      ))}
    </ul>
  );
}

function PageInspector({ node }: { node: PageNode | null }) {
  const definition = node ? getComponentDefinition(node.type) : undefined;
  if (!node) {
    return <p className="mt-4 text-sm leading-6 text-neutral-600">Выберите слой, чтобы посмотреть его свойства.</p>;
  }
  return (
    <div className="mt-4 space-y-4">
      <div className="min-w-0 border-b border-neutral-200 pb-3">
        <p className="truncate text-sm font-medium text-neutral-950">{definition?.displayName ?? "Неизвестный компонент"}</p>
        <code className="mt-1 block break-all font-mono text-xs text-neutral-600">{node.type}</code>
      </div>
      <dl className="m-0 space-y-2">
        {definition?.properties.map((property) => (
          <div key={property.key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-2 border-b border-neutral-100 pb-2">
            <dt className="min-w-0 text-xs text-neutral-600">{property.label}</dt>
            <dd className="m-0 min-w-0 break-words text-right text-xs text-neutral-900">
              {displayProperty(node.props[property.key])}
            </dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1 border-t border-neutral-200 pt-3 text-xs text-neutral-600">
        <p className="break-all">ID: {node.id}</p>
        <p>Auto Layout: {node.layout.autoLayout ? "Включён" : "Выключен"}</p>
      </div>
      <p className="text-xs leading-5 text-neutral-600">Настройка значений доступна в инспекторе следующего этапа.</p>
    </div>
  );
}

function CanvasNode({
  node,
  selected,
  onSelect,
}: {
  node: PageNode;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const definition = getComponentDefinition(node.type);
  return (
    <article className={`min-w-0 rounded-md border p-2 ${selected ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-300"}`}>
      <div className="mb-2 flex min-h-11 items-center justify-between gap-2 px-1">
        <span className="min-w-0 truncate text-xs font-medium text-neutral-800">{definition?.displayName ?? node.type}</span>
        <button
          type="button"
          onClick={() => onSelect(node.id)}
          aria-pressed={selected}
          className="min-h-11 shrink-0 rounded-sm px-2 text-xs font-medium text-neutral-900 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          {selected ? "Выбран" : "Выбрать"}
        </button>
      </div>
      <WireframePreview componentId={node.type} properties={node.props} />
    </article>
  );
}

export function HomePage() {
  const [route, setRoute] = useState(readPageRoute);
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [page, setPage] = useState<PageDocument | null>(null);
  const [selectedNodeID, setSelectedNodeID] = useState("");
  const [isPageListLoading, setIsPageListLoading] = useState(true);
  const [isPageLoading, setIsPageLoading] = useState(Boolean(route.pageID));
  const [isCreatingPage, setIsCreatingPage] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [pageListError, setPageListError] = useState("");
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const pageRef = useRef<PageDocument | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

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
    setSelectedNodeID("");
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
      return () => {
        active = false;
      };
    }

    setIsPageLoading(true);
    loadPage(route.pageID)
      .then((loadedPage) => {
        if (!active) return;
        pageRef.current = loadedPage;
        setPage(loadedPage);
        setSelectedNodeID(loadedPage.nodes[0]?.id ?? "");
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Не удалось открыть страницу");
      })
      .finally(() => {
        if (active) setIsPageLoading(false);
      });
    return () => {
      active = false;
    };
  }, [route]);

  function navigateToPage(pageID: string) {
    const nextURL = `/pages/${encodeURIComponent(pageID)}`;
    window.history.pushState(null, "", nextURL);
    setRoute({ pageID, valid: true });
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
      setSelectedNodeID("");
      navigateToPage(createdPage.id);
      setAnnouncement(`${createdPage.name} создана`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось создать страницу");
    } finally {
      setIsCreatingPage(false);
    }
  }

  function addComponent(componentID: string) {
    const definition = getComponentDefinition(componentID);
    const targetPageID = pageRef.current?.id;
    if (!definition || !targetPageID) return;

    const nodeID = crypto.randomUUID();
    const nodeProps = createDefaultProps(definition);
    const selectedBefore = selectedNodeID;
    const addAndSave = async () => {
      const current = pageRef.current;
      if (!current || current.id !== targetPageID) return;
      const node: PageNode = {
        id: nodeID,
        type: definition.id,
        props: nodeProps,
        layout: {
          x: { value: 0, unit: "%" },
          y: { value: current.nodes.length * 12, unit: "em" },
          width: { value: 100, unit: "%" },
          height: { value: 10, unit: "em" },
          autoLayout: false,
        },
        children: [],
      };
      const nextPage: PageDocument = {
        ...current,
        nodes: [...current.nodes, node],
      };
      pageRef.current = nextPage;
      setPage(nextPage);
      setSelectedNodeID(nodeID);
      setIsSaving(true);
      setError("");
      try {
        const savedPage = await savePage(nextPage);
        if (pageRef.current?.id === targetPageID) {
          pageRef.current = savedPage;
          setPage(savedPage);
        }
        setPages((currentPages) => currentPages.map((summary) =>
          summary.id === savedPage.id ? { id: savedPage.id, name: savedPage.name, updatedAt: savedPage.updatedAt } : summary,
        ));
        setAnnouncement(`${definition.displayName} добавлен и сохранён`);
      } catch (cause) {
        if (pageRef.current?.id === targetPageID) {
          pageRef.current = current;
          setPage(current);
          setSelectedNodeID(
            selectedBefore && findNode(current.nodes, selectedBefore)
              ? selectedBefore
              : current.nodes[0]?.id ?? "",
          );
        }
        setError(cause instanceof Error ? cause.message : "Не удалось сохранить страницу");
      } finally {
        setIsSaving(false);
      }
    };
    saveQueue.current = saveQueue.current.then(addAndSave, addAndSave);
  }

  const selectedNode = page && selectedNodeID ? findNode(page.nodes, selectedNodeID) : null;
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
        <span className="w-full text-right text-xs text-neutral-600 sm:w-auto">
          {isSaving ? "Сохранение…" : page ? "Сохранено локально" : "Локальное рабочее пространство"}
        </span>
      </header>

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
                  <span className="text-xs text-neutral-500">{page.nodes.length}</span>
                </div>
                <LayerTree nodes={page.nodes} selectedNodeID={selectedNodeID} onSelect={setSelectedNodeID} />
              </section>
            </div>
          ) : (
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">Страницы</h2>
              <p className="mt-3 text-sm leading-6 text-neutral-600">Создайте страницу или выберите существующую сверху.</p>
            </div>
          )}
        </aside>

        <main className="flex min-h-[22rem] items-start justify-center bg-neutral-100 p-4 sm:p-5 md:p-8">
          <section aria-labelledby="canvas-title" className="min-h-80 w-full max-w-5xl border border-dashed border-neutral-400 bg-white p-4 sm:p-5 md:p-8">
            {isPageLoading ? (
              <div className="grid min-h-64 place-items-center text-sm text-neutral-600" role="status">Загружаем страницу…</div>
            ) : page ? (
              <div className="w-full">
                <div className="mb-5 flex items-center justify-between gap-3 border-b border-neutral-200 pb-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Холст</p>
                    <h1 id="canvas-title" className="mt-1 truncate text-lg font-semibold tracking-tight">{page.name}</h1>
                  </div>
                  <span className="shrink-0 text-xs text-neutral-600">{page.nodes.length} элементов</span>
                </div>
                {page.nodes.length === 0 ? (
                  <div className="grid min-h-64 place-items-center px-4 text-center">
                    <div className="max-w-md">
                      <h2 className="text-xl font-semibold tracking-tight">Пустая страница</h2>
                      <p className="mt-2 text-sm leading-6 text-neutral-600">Добавьте компонент из каталога слева. Изменения сохраняются в локальный JSON документа.</p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {page.nodes.map((node) => (
                      <CanvasNode key={node.id} node={node} selected={selectedNodeID === node.id} onSelect={setSelectedNodeID} />
                    ))}
                  </div>
                )}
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

        <aside aria-label="Инспектор страницы" className="border-t border-neutral-300 bg-white p-4 md:border-l md:border-t-0">
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">Инспектор</h2>
          <PageInspector node={selectedNode} />
        </aside>
      </div>
    </div>
  );
}
