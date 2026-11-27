import { useState } from "react";
import {
  createDefaultProps,
  getComponentDefinition,
  WireframePreview,
  type ComponentPropertyValue,
} from "@/entities/component-catalog";
import { ComponentPalette } from "@/widgets/component-palette";

type DimensionUnit = "%" | "em" | "vw" | "vh";

interface Dimension {
  value: number;
  unit: DimensionUnit;
}

interface SketchNode {
  id: string;
  type: string;
  props: Record<string, ComponentPropertyValue>;
  layout: {
    x: Dimension;
    y: Dimension;
    width: Dimension;
    height: Dimension;
    autoLayout: false;
  };
  children: SketchNode[];
}

interface SketchPage {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  nodes: SketchNode[];
}

function createPageDraft(): SketchPage {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    name: "Новый прототип",
    createdAt: now,
    updatedAt: now,
    revision: 1,
    nodes: [],
  };
}

export function HomePage() {
  const [page, setPage] = useState(createPageDraft);
  const [announcement, setAnnouncement] = useState("");

  function addComponent(componentId: string) {
    const definition = getComponentDefinition(componentId);
    if (!definition) return;

    const nodeID = crypto.randomUUID();
    const nodeProps = createDefaultProps(definition);
    const updatedAt = new Date().toISOString();
    setPage((current) => {
      const nodeIndex = current.nodes.length;
      return {
        ...current,
        updatedAt,
        revision: current.revision + 1,
        nodes: [
          ...current.nodes,
          {
            id: nodeID,
            type: definition.id,
            props: nodeProps,
            layout: {
              x: { value: 0, unit: "%" },
              y: { value: nodeIndex * 12, unit: "em" },
              width: { value: 100, unit: "%" },
              height: { value: 10, unit: "em" },
              autoLayout: false,
            },
            children: [],
          },
        ],
      };
    });
    setAnnouncement(`${definition.displayName} добавлен в прототип`);
  }

  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-950">
      <header className="flex h-14 items-center justify-between border-b border-neutral-300 bg-white px-5">
        <div className="flex items-center gap-3">
          <span className="flex size-7 items-center justify-center border border-neutral-900 text-xs font-bold">
            S
          </span>
          <span className="text-sm font-semibold tracking-tight">Sketchbox</span>
          <span className="hidden border-l border-neutral-300 pl-3 text-sm text-neutral-600 sm:inline">
            {page.name}
          </span>
        </div>
        <span className="text-xs text-neutral-600">Черновик · {page.nodes.length} компонентов</span>
      </header>

      <div className="grid min-h-[calc(100vh-3.5rem)] grid-cols-1 md:grid-cols-[14rem_minmax(0,1fr)_16rem]">
        <aside
          aria-label="Панель компонентов"
          className="max-h-[55vh] overflow-y-auto border-b border-neutral-300 bg-white p-4 md:sticky md:top-14 md:h-[calc(100vh-3.5rem)] md:max-h-none md:border-b-0 md:border-r"
        >
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">
            Компоненты
          </h2>
          <div className="mt-3">
            <ComponentPalette onAddComponent={addComponent} />
          </div>
        </aside>

        <main className="flex min-h-[22rem] items-start justify-center bg-neutral-100 p-5 md:p-8">
          <section
            aria-labelledby="canvas-title"
            className={`min-h-80 w-full max-w-4xl border border-dashed border-neutral-400 bg-white p-5 md:p-8 ${page.nodes.length === 0 ? "flex items-center justify-center text-center" : ""}`}
          >
            {page.nodes.length === 0 ? (
              <div className="max-w-md">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Холст</p>
                <h1 id="canvas-title" className="mt-3 text-2xl font-semibold tracking-tight">Начните со скетча</h1>
                <p className="mt-3 text-sm leading-6 text-neutral-600">
                  Найдите компонент слева и добавьте его в прототип. Здесь появится его wireframe.
                </p>
              </div>
            ) : (
              <div className="w-full">
                <div className="mb-5 flex items-center justify-between gap-3 border-b border-neutral-200 pb-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Холст</p>
                    <h1 id="canvas-title" className="mt-1 text-lg font-semibold tracking-tight">{page.name}</h1>
                  </div>
                  <span className="text-xs text-neutral-600">{page.nodes.length} элементов</span>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {page.nodes.map((node) => (
                    <WireframePreview key={node.id} componentId={node.type} properties={node.props} />
                  ))}
                </div>
              </div>
            )}
          </section>
          <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
        </main>

        <aside
          aria-label="Свойства элемента"
          className="border-t border-neutral-300 bg-white p-4 md:border-l md:border-t-0"
        >
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">
            Свойства
          </h2>
          <p className="mt-4 text-base leading-6 text-neutral-600 md:text-sm">
            Инспектор параметров будет доступен на следующем этапе редактора.
          </p>
        </aside>
      </div>
    </div>
  );
}
