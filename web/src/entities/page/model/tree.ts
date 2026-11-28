import type { PageNode } from "./page";

export type NodeDropTarget =
  | { kind: "root" }
  | { kind: "inside"; parentID: string; slotID: string; groupType?: string; groupID?: string }
  | { kind: "before" | "after"; nodeID: string };

export interface NodePlacement {
  slotID: string;
  groupType?: string;
  groupID?: string;
}

export type AcceptsChildren = (parent: PageNode, placement: NodePlacement) => boolean;

export interface NodeLocation {
  node: PageNode;
  parentID: string | null;
  index: number;
  siblings: readonly PageNode[];
}

interface ResolvedTarget {
  parent: PageNode | null;
  parentID: string | null;
  index: number;
  placement: NodePlacement;
}

export function findNodeLocation(nodes: readonly PageNode[], nodeID: string): NodeLocation | null {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (!node) continue;
    if (node.id === nodeID) return { node, parentID: null, index, siblings: nodes };
    const childLocation = findNodeLocationInChildren(node, nodeID);
    if (childLocation) return childLocation;
  }
  return null;
}

function findNodeLocationInChildren(parent: PageNode, nodeID: string): NodeLocation | null {
  for (let index = 0; index < parent.children.length; index += 1) {
    const node = parent.children[index];
    if (!node) continue;
    if (node.id === nodeID) return { node, parentID: parent.id, index, siblings: parent.children };
    const childLocation = findNodeLocationInChildren(node, nodeID);
    if (childLocation) return childLocation;
  }
  return null;
}

export function insertPageNode(
  nodes: readonly PageNode[],
  node: PageNode,
  target: NodeDropTarget,
  acceptsChildren: AcceptsChildren,
): PageNode[] | null {
  if (findNodeLocation(nodes, node.id)) return null;
  const resolved = resolveTarget(nodes, target);
  if (!resolved || (resolved.parent && !acceptsChildren(resolved.parent, resolved.placement))) return null;
  return insertAt(nodes, prepareNodeForParent(node, resolved), resolved.parentID, resolved.index);
}

export function movePageNode(
  nodes: readonly PageNode[],
  nodeID: string,
  target: NodeDropTarget,
  acceptsChildren: AcceptsChildren,
): PageNode[] | null {
  const source = findNodeLocation(nodes, nodeID);
  if (!source || targetContainsSource(source.node, target)) return null;

  const remaining = removePageNode(nodes, nodeID);
  if (!remaining) return null;
  const resolved = resolveTarget(remaining, target);
  if (!resolved || (resolved.parent && !acceptsChildren(resolved.parent, resolved.placement))) return null;
  if (
    source.parentID === resolved.parentID &&
    source.index === resolved.index &&
    (source.node.slot ?? "") === resolved.placement.slotID &&
    source.node.groupType === resolved.placement.groupType &&
    source.node.groupId === resolved.placement.groupID
  ) return null;

  const movedNode = prepareNodeForParent(source.node, resolved);
  return insertAt(remaining, movedNode, resolved.parentID, resolved.index);
}

export function removePageNode(nodes: readonly PageNode[], nodeID: string): PageNode[] | null {
  let removed = false;
  const next: PageNode[] = [];
  for (const node of nodes) {
    if (node.id === nodeID) {
      removed = true;
      continue;
    }
    const children = removePageNode(node.children, nodeID);
    if (children) {
      removed = true;
      next.push({ ...node, children });
    } else {
      next.push(node);
    }
  }
  return removed ? next : null;
}

export function countPageNodes(nodes: readonly PageNode[]): number {
  return nodes.reduce((count, node) => count + 1 + countPageNodes(node.children), 0);
}

export function updatePageNode(
  nodes: readonly PageNode[],
  nodeID: string,
  update: (node: PageNode) => PageNode,
): PageNode[] | null {
  let changed = false;
  const next = nodes.map((node) => {
    if (node.id === nodeID) {
      changed = true;
      return update(node);
    }
    const children = updatePageNode(node.children, nodeID, update);
    if (!children) return node;
    changed = true;
    return { ...node, children };
  });
  return changed ? next : null;
}

function resolveTarget(nodes: readonly PageNode[], target: NodeDropTarget): ResolvedTarget | null {
  if (target.kind === "root") {
    return { parent: null, parentID: null, index: nodes.length, placement: { slotID: "" } };
  }

  if (target.kind === "inside") {
    const parent = findNodeLocation(nodes, target.parentID)?.node;
    if (!parent) return null;
    return {
      parent,
      parentID: parent.id,
      index: parent.children.length,
      placement: { slotID: target.slotID, groupType: target.groupType, groupID: target.groupID },
    };
  }

  const relative = findNodeLocation(nodes, target.nodeID);
  if (!relative) return null;
  const parent = relative.parentID ? findNodeLocation(nodes, relative.parentID)?.node ?? null : null;
  return {
    parent,
    parentID: relative.parentID,
    index: relative.index + (target.kind === "after" ? 1 : 0),
    placement: {
      slotID: relative.node.slot ?? "",
      groupType: relative.node.groupType,
      groupID: relative.node.groupId,
    },
  };
}

function targetContainsSource(source: PageNode, target: NodeDropTarget): boolean {
  const destinationID = target.kind === "inside" ? target.parentID : target.kind === "root" ? null : target.nodeID;
  if (!destinationID) return false;
  if (destinationID === source.id) return true;
  return containsNode(source, destinationID);
}

function containsNode(node: PageNode, nodeID: string): boolean {
  return node.children.some((child) => child.id === nodeID || containsNode(child, nodeID));
}

function prepareNodeForParent(node: PageNode, target: ResolvedTarget): PageNode {
  return {
    ...node,
    slot: target.placement.slotID || undefined,
    groupType: target.placement.groupType,
    groupId: target.placement.groupID,
  };
}

function insertAt(
  nodes: readonly PageNode[],
  node: PageNode,
  parentID: string | null,
  index: number,
): PageNode[] | null {
  if (parentID === null) {
    const insertionIndex = Math.max(0, Math.min(index, nodes.length));
    return [...nodes.slice(0, insertionIndex), node, ...nodes.slice(insertionIndex)];
  }

  let inserted = false;
  const next = nodes.map((current) => {
    if (current.id === parentID) {
      const insertionIndex = Math.max(0, Math.min(index, current.children.length));
      inserted = true;
      return {
        ...current,
        children: [
          ...current.children.slice(0, insertionIndex),
          node,
          ...current.children.slice(insertionIndex),
        ],
      };
    }
    if (inserted) return current;
    const children = insertAt(current.children, node, parentID, index);
    if (!children) return current;
    inserted = true;
    return { ...current, children };
  });
  return inserted ? next : null;
}
