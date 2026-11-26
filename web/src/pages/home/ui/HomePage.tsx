const sampleComponents = ["Button", "Card", "Input", "Table"];

export function HomePage() {
  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-950">
      <header className="flex h-14 items-center justify-between border-b border-neutral-300 bg-white px-5">
        <div className="flex items-center gap-3">
          <span className="flex size-7 items-center justify-center border border-neutral-900 text-xs font-bold">
            S
          </span>
          <span className="text-sm font-semibold tracking-tight">Sketchbox</span>
          <span className="hidden border-l border-neutral-300 pl-3 text-sm text-neutral-600 sm:inline">
            Новый прототип
          </span>
        </div>
        <span className="text-xs text-neutral-600">Локальное рабочее пространство</span>
      </header>

      <div className="grid min-h-[calc(100vh-3.5rem)] grid-cols-1 md:grid-cols-[14rem_minmax(0,1fr)_16rem]">
        <aside
          aria-label="Панель компонентов"
          className="border-b border-neutral-300 bg-white p-4 md:border-b-0 md:border-r"
        >
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">
            Компоненты
          </h2>
          <div className="mt-4 space-y-2">
            {sampleComponents.map((component) => (
              <div
                key={component}
                className="border border-neutral-300 bg-white px-3 py-2 text-base md:text-sm"
              >
                {component}
              </div>
            ))}
          </div>
        </aside>

        <main className="flex min-h-[22rem] items-center justify-center bg-neutral-100 p-5 md:p-8">
          <section
            aria-labelledby="canvas-title"
            className="flex min-h-80 w-full max-w-4xl items-center justify-center border border-dashed border-neutral-400 bg-white p-8 text-center"
          >
            <div className="max-w-md">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">
                Холст
              </p>
              <h1 id="canvas-title" className="mt-3 text-2xl font-semibold tracking-tight">
                Пространство для прототипа
              </h1>
              <p className="mt-3 text-sm leading-6 text-neutral-600">
                Здесь появится страница из компонентов. Её структура будет сохраняться
                локально и останется доступна AI-агенту.
              </p>
            </div>
          </section>
        </main>

        <aside
          aria-label="Свойства элемента"
          className="border-t border-neutral-300 bg-white p-4 md:border-l md:border-t-0"
        >
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-neutral-600">
            Свойства
          </h2>
          <p className="mt-4 text-base leading-6 text-neutral-600 md:text-sm">
            Выберите элемент на холсте, чтобы увидеть его настройки.
          </p>
        </aside>
      </div>
    </div>
  );
}
