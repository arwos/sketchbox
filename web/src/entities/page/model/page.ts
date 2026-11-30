export type DimensionUnit = "%" | "em" | "vw" | "vh";

export interface Dimension {
  value: number;
  unit: DimensionUnit;
}

export interface PageNode {
  id: string;
  type: string;
  props: Record<string, unknown>;
  legacyProps?: Record<string, unknown>;
  layout: {
    width?: Dimension;
    height?: Dimension;
    direction?: "row" | "column";
    gap?: Dimension;
    padding?: {
      top: Dimension;
      right: Dimension;
      bottom: Dimension;
      left: Dimension;
    };
    alignItems?: "start" | "center" | "end" | "stretch";
    justifyContent?: "start" | "center" | "end" | "space-between" | "space-around" | "space-evenly";
  };
  slot?: string;
  groupType?: string;
  groupId?: string;
  groups?: Record<string, PageNodeGroup[]>;
  children: PageNode[];
}

export interface PageNodeGroup {
  id: string;
}

export interface PageDocument {
  schemaVersion: 2;
  id: string;
  projectId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  nodes: PageNode[];
}

export interface PageSummary {
  id: string;
  projectId: string;
  name: string;
  updatedAt: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
}

export interface PageNodeChange {
  kind: "add" | "update" | "move" | "delete";
  nodeId: string;
  componentType: string;
}

export interface PageActivity {
  type: string;
  source: "ui" | "mcp" | "system";
  action: "create" | "update" | "undo";
  revision: number;
  occurredAt: string;
  changes: PageNodeChange[];
  changesTruncated?: boolean;
}
