import type { PageDocument, PageSummary, ProjectSummary } from "../model/page";

async function requestJSON<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string"
        ? payload.error
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }
  return payload as T;
}

export function listPages(): Promise<PageSummary[]> {
  return requestJSON<PageSummary[]>("/api/pages");
}

export function listProjects(): Promise<ProjectSummary[]> {
  return requestJSON<ProjectSummary[]>("/api/projects");
}

export function createProject(name: string): Promise<ProjectSummary> {
  return requestJSON<ProjectSummary>("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export function renameProject(id: string, name: string): Promise<ProjectSummary> {
  return requestJSON<ProjectSummary>(`/api/projects/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export function deleteProject(id: string): Promise<{ deletedPageIds: string[] }> {
  return requestJSON<{ deletedPageIds: string[] }>(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function createPage(name: string, projectId: string): Promise<PageDocument> {
  return requestJSON<PageDocument>("/api/pages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, projectId }),
  });
}

export function deletePage(id: string): Promise<void> {
  return requestJSON<void>(`/api/pages/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function loadPage(id: string): Promise<PageDocument> {
  return requestJSON<PageDocument>(`/api/pages/${encodeURIComponent(id)}`);
}

export function savePage(page: PageDocument): Promise<PageDocument> {
  return requestJSON<PageDocument>(`/api/pages/${encodeURIComponent(page.id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(page),
  });
}
