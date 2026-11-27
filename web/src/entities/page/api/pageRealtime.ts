import type { PageActivity, PageDocument } from "../model/page";

export type PageConnectionStatus = "connecting" | "connected" | "disconnected";

export interface PageSaveResult {
  page: PageDocument;
  indexStale: boolean;
  undoAvailable: boolean;
}

export interface PageUndoResult extends PageSaveResult {
  activity: PageActivity[];
}

export class PageRPCError extends Error {
  readonly code: number;
  readonly currentPage?: PageDocument;
  readonly currentRevision?: number;

  constructor(message: string, code: number, currentPage?: PageDocument, currentRevision?: number) {
    super(message);
    this.name = "PageRPCError";
    this.code = code;
    this.currentPage = currentPage;
    this.currentRevision = currentRevision;
  }
}

export interface PageRealtimeSession {
  readonly ready: Promise<PageDocument>;
  save(page: PageDocument): Promise<PageSaveResult>;
  undo(expectedRevision: number): Promise<PageUndoResult>;
  setMCPEnabled(enabled: boolean): Promise<boolean>;
  close(): void;
}

interface PageRealtimeCallbacks {
  onPage: (page: PageDocument, source: string, activity?: PageActivity[], undoAvailable?: boolean) => void;
  onMCPStatus: (enabled: boolean) => void;
  onStatus: (status: PageConnectionStatus) => void;
}

interface PendingRequest {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
}

interface RPCErrorPayload {
  code?: unknown;
  message?: unknown;
  data?: unknown;
}

interface RPCMessage {
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
  result?: unknown;
  error?: RPCErrorPayload;
}

const pageChangedMethod = "page/changed";

function normalizePageActivity(value: unknown): PageActivity | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const activity = value as PageActivity;
  return {
    ...activity,
    changes: Array.isArray(activity.changes) ? activity.changes : [],
  };
}

function normalizePageActivities(value: unknown): PageActivity[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((entry) => {
    const activity = normalizePageActivity(entry);
    return activity ? [activity] : [];
  });
}

export function connectPage(pageID: string, callbacks: PageRealtimeCallbacks): PageRealtimeSession {
  let socket: WebSocket | null = null;
  let reconnectTimer: number | undefined;
  let reconnectAttempt = 0;
  let nextRequestID = 1;
  let closed = false;
  let initialSettled = false;
  const pending = new Map<string, PendingRequest>();

  let resolveReady!: (page: PageDocument) => void;
  let rejectReady!: (error: Error) => void;
  const ready = new Promise<PageDocument>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  function settleReady(page?: PageDocument, error?: Error) {
    if (initialSettled) return;
    initialSettled = true;
    if (page) resolveReady(page);
    else rejectReady(error ?? new Error("Не удалось открыть страницу."));
  }

  function rejectPending(error: Error) {
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  }

  function call(activeSocket: WebSocket, method: string, params: unknown): Promise<unknown> {
    if (activeSocket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("Нет соединения с сервером. Дождитесь переподключения и повторите действие."));
    }
    const id = String(nextRequestID++);
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        activeSocket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
      } catch (cause) {
        pending.delete(id);
        reject(cause instanceof Error ? cause : new Error("Не удалось отправить запрос серверу."));
      }
    });
  }

  function handleMessage(activeSocket: WebSocket, data: unknown) {
    if (typeof data !== "string") {
      activeSocket.close(1003, "JSON-RPC messages must be text");
      return;
    }
    let message: RPCMessage;
    try {
      message = JSON.parse(data) as RPCMessage;
    } catch {
      activeSocket.close(1002, "Invalid JSON-RPC message");
      return;
    }

    if (message.method === pageChangedMethod) {
      const params = message.params as {
        page?: PageDocument;
        source?: string;
        activity?: PageActivity;
        undoAvailable?: boolean;
      } | undefined;
      if (params?.page) {
        const activity = normalizePageActivity(params.activity);
        callbacks.onPage(
          params.page,
          params.source ?? "unknown",
          activity ? [activity] : undefined,
          params.undoAvailable,
        );
      }
      return;
    }
    if (message.method === "mcp/status_changed") {
      const params = message.params as { mcpEnabled?: boolean } | undefined;
      if (typeof params?.mcpEnabled === "boolean") callbacks.onMCPStatus(params.mcpEnabled);
      return;
    }
    if (message.id === undefined || message.id === null) return;

    const id = String(message.id);
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (message.error) {
      const error = message.error;
      const code = typeof error.code === "number" ? error.code : -32603;
      const payload = typeof error.data === "object" && error.data !== null
        ? error.data as { page?: PageDocument; currentRevision?: number; activity?: PageActivity[]; undoAvailable?: boolean }
        : undefined;
      if (payload?.page) {
        callbacks.onPage(payload.page, "sync", normalizePageActivities(payload.activity), payload.undoAvailable);
      }
      request.reject(new PageRPCError(
        typeof error.message === "string" ? error.message : "Ошибка JSON-RPC запроса.",
        code,
        payload?.page,
        payload?.currentRevision,
      ));
      return;
    }
    request.resolve(message.result);
  }

  function scheduleReconnect() {
    if (closed || reconnectTimer !== undefined) return;
    const delay = Math.min(500 * 2 ** reconnectAttempt, 5000);
    reconnectAttempt += 1;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = undefined;
      openSocket();
    }, delay);
  }

  function openSocket() {
    if (closed) return;
    callbacks.onStatus(reconnectAttempt === 0 ? "connecting" : "disconnected");
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const activeSocket = new WebSocket(`${protocol}//${window.location.host}/api/rpc`);
    socket = activeSocket;

    activeSocket.onopen = () => {
      void call(activeSocket, "page/subscribe", { pageId: pageID })
        .then((result) => {
          if (closed || socket !== activeSocket) return;
          const snapshot = result as {
            page?: PageDocument;
            activity?: PageActivity[];
            undoAvailable?: boolean;
            mcpEnabled?: boolean;
          } | undefined;
          const page = snapshot?.page;
          if (!page) throw new Error("Сервер не вернул документ страницы.");
          reconnectAttempt = 0;
          callbacks.onStatus("connected");
          callbacks.onPage(page, "snapshot", normalizePageActivities(snapshot.activity), snapshot.undoAvailable);
          if (typeof snapshot.mcpEnabled === "boolean") callbacks.onMCPStatus(snapshot.mcpEnabled);
          settleReady(page);
        })
        .catch((cause: unknown) => {
          if (closed || socket !== activeSocket) return;
          const error = cause instanceof Error ? cause : new Error("Не удалось подписаться на страницу.");
          if (error instanceof PageRPCError || activeSocket.readyState === WebSocket.OPEN) {
            settleReady(undefined, error);
            closed = true;
            rejectPending(error);
            callbacks.onStatus("disconnected");
            activeSocket.close(1008, "Page subscription was rejected");
            socket = null;
          }
        });
    };
    activeSocket.onmessage = (event) => handleMessage(activeSocket, event.data);
    activeSocket.onerror = () => callbacks.onStatus("disconnected");
    activeSocket.onclose = () => {
      if (socket === activeSocket) socket = null;
      rejectPending(new Error("Соединение прервано. Sketchbox переподключается."));
      if (closed) return;
      callbacks.onStatus("disconnected");
      scheduleReconnect();
    };
  }

  openSocket();

  return {
    ready,
    async save(page) {
      const activeSocket = socket;
      if (!activeSocket) {
        throw new Error("Нет соединения с сервером. Дождитесь переподключения и повторите действие.");
      }
      const result = await call(activeSocket, "page/save", { page }) as Partial<PageSaveResult> | undefined;
      if (!result?.page) throw new Error("Сервер не вернул сохранённую страницу.");
      return {
        page: result.page,
        indexStale: result.indexStale === true,
        undoAvailable: result.undoAvailable === true,
      };
    },
    async undo(expectedRevision) {
      const activeSocket = socket;
      if (!activeSocket) {
        throw new Error("Нет соединения с сервером. Дождитесь переподключения и повторите действие.");
      }
      const result = await call(activeSocket, "page/undo", { pageId: pageID, expectedRevision }) as Partial<PageUndoResult> | undefined;
      if (!result?.page) throw new Error("Сервер не вернул отменённую страницу.");
      const page = result.page;
      const activity = normalizePageActivities(result.activity) ?? [];
      const undoAvailable = result.undoAvailable === true;
      callbacks.onPage(page, "ui", activity, undoAvailable);
      return { page, indexStale: result.indexStale === true, activity, undoAvailable };
    },
    async setMCPEnabled(enabled) {
      const activeSocket = socket;
      if (!activeSocket) {
        throw new Error("Нет соединения с сервером. Дождитесь переподключения и повторите действие.");
      }
      const method = enabled ? "mcp/enable" : "mcp/disable";
      const result = await call(activeSocket, method, {}) as { enabled?: boolean } | undefined;
      if (typeof result?.enabled !== "boolean") throw new Error("Сервер не вернул состояние MCP.");
      callbacks.onMCPStatus(result.enabled);
      if (result.enabled !== enabled) throw new Error("Сервер не смог изменить состояние MCP.");
      return result.enabled;
    },
    close() {
      if (closed) return;
      closed = true;
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
      rejectPending(new Error("Соединение со страницей закрыто."));
      settleReady(undefined, new Error("Соединение со страницей закрыто."));
      callbacks.onStatus("disconnected");
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Page view changed");
      socket = null;
    },
  };
}
