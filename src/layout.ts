import { graphlib, layout } from "@dagrejs/dagre";

import {
  detectGraphEditorCycles,
  normalizeGraphEditorDocument,
  type GraphEditorDocument,
  type GraphEditorNode,
} from "./core";
import {
  getGraphEditorNodeBodyHeight,
  getGraphEditorNodePortCenterOffset,
  getGraphEditorNodeSize,
  graphEditorNodePortRowGap,
  graphEditorNodePortRowHeight,
  type GraphEditorNodeBodyMetricsInput,
  type GraphEditorNodeLayoutOptions,
  type GraphEditorNodeSize,
} from "./node-metrics";

export type GraphEditorLayoutDirection = "right" | "down";

/**
 * How graph groups influence layout.
 *
 * - `"cluster"` keeps the members of each group contiguous and treats groups whose members all stay
 *   fixed as obstacles for other arranged nodes. Groups stay flat entities; they are never turned
 *   into nested graph documents.
 * - `"ignore"` lays nodes out as if the document had no groups.
 */
export type GraphEditorLayoutGroupMode = "cluster" | "ignore";

export type GraphEditorLayoutOptions<TNodeData = Record<string, unknown>> = {
  /** Arrange only these nodes. Every other node keeps its position and acts as a fixed anchor. */
  nodeIds?: readonly string[];
  direction?: GraphEditorLayoutDirection;
  nodeWidth?: number | ((node: GraphEditorNode<TNodeData>) => number);
  nodeHeight?: number | ((node: GraphEditorNode<TNodeData>) => number);
  rankSeparation?: number;
  nodeSeparation?: number;
  edgeSeparation?: number;
  marginX?: number;
  marginY?: number;
  /**
   * Nodes that keep their exact position. Pinned nodes still take part in ranking, so the free
   * nodes are arranged around them; the first pinned node (in document order) anchors the result.
   */
  pinnedNodeIds?: readonly string[];
  /** Defaults to `"cluster"`. */
  groups?: GraphEditorLayoutGroupMode;
  /**
   * Displace arranged nodes along the cross axis so they keep `nodeSeparation` clearance from fixed
   * nodes (pinned nodes and nodes outside `nodeIds`) and from fixed group bounds. Defaults to `true`.
   */
  avoidOverlaps?: boolean;
};

export {
  getGraphEditorNodeBodyHeight,
  getGraphEditorNodePortCenterOffset,
  getGraphEditorNodeSize,
  graphEditorNodePortRowGap,
  graphEditorNodePortRowHeight,
  type GraphEditorNodeBodyMetricsInput,
  type GraphEditorNodeLayoutOptions,
  type GraphEditorNodeSize,
};
export {
  getGraphEditorNodeGeometry,
  getGraphEditorNodePresentation,
  graphEditorNodeCompactHeight,
  graphEditorNodeCompactWidth,
  graphEditorNodeMinimizedHeight,
  graphEditorNodeMinimizedWidth,
  type GraphEditorNodeGeometry,
  type GraphEditorNodeMinimizedLayout,
  type GraphEditorNodePortAnchor,
  type GraphEditorNodePresentation,
} from "./node-metrics";

export type GraphEditorLayoutDiagnosticCode =
  /** A cycle among arranged nodes: at least one edge is reversed, so rank order cannot follow it. */
  | "cycle"
  /** `nodeIds` or `pinnedNodeIds` referenced a node that does not exist. */
  | "unknown-node"
  /** An arranged node was moved along the cross axis to clear a fixed node or fixed group. */
  | "overlap-resolved"
  /** A pinned node overlaps another fixed node; layout cannot separate two fixed nodes. */
  | "fixed-overlap"
  /** A group is only partly arranged; its other members stay put, so the group may stretch. */
  | "group-partially-arranged"
  /** A node belongs to several groups; it is clustered with the first group only. */
  | "group-overlap";

export type GraphEditorLayoutDiagnostic = {
  code: GraphEditorLayoutDiagnosticCode;
  severity: "info" | "warning";
  message: string;
  nodeIds: string[];
  groupIds?: string[];
};

export type GraphEditorLayoutResult<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = unknown,
> = {
  document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>;
  changedNodeIds: string[];
  cycles: string[][];
  diagnostics: GraphEditorLayoutDiagnostic[];
};

const defaultNodeWidth = 248;
const defaultNodeHeight = 124;
const defaultNodeSeparation = 48;
const groupBoundsPadding = 24;
const clusterKeyPrefix = "\u0000graph-editor-layout-group:";

type Rect = { x: number; y: number; width: number; height: number };
type Obstacle = Rect & { nodeId?: string; groupId?: string; memberIds?: ReadonlySet<string> };

/**
 * Lays out a graph document with Dagre while honoring pinned nodes, partial selections and groups.
 *
 * Output is deterministic: the same document and options always yield the same positions, and ties
 * are broken by document order. Without pins, groups or a selection the result is identical to a
 * plain Dagre layout aligned to the previous top-left corner.
 */
export function layoutGraphEditorDocument<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = unknown,
>(
  document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>,
  options: GraphEditorLayoutOptions<TNodeData> = {},
): GraphEditorLayoutResult<TNodeData, TEdgeData, TPortType> {
  const cycles = detectGraphEditorCycles(document);
  const diagnostics: GraphEditorLayoutDiagnostic[] = [];
  const nodeIndexById = new Map(document.nodes.map((node, index) => [node.id, index] as const));

  const unknownNodeIds = uniqueStrings([
    ...(options.nodeIds ?? []),
    ...(options.pinnedNodeIds ?? []),
  ]).filter((nodeId) => !nodeIndexById.has(nodeId));
  if (unknownNodeIds.length > 0) {
    diagnostics.push({
      code: "unknown-node",
      severity: "warning",
      message: `Layout ignored unknown node ids: ${unknownNodeIds.join(", ")}`,
      nodeIds: unknownNodeIds,
    });
  }

  const scopeIds = options.nodeIds ? new Set(options.nodeIds) : null;
  const nodes = document.nodes.filter((node) => !scopeIds || scopeIds.has(node.id));
  const unchanged = () => ({ document, changedNodeIds: [], cycles, diagnostics });
  if (nodes.length === 0) {
    return unchanged();
  }

  const inScope = (nodeId: string) => !scopeIds || scopeIds.has(nodeId);
  const pinnedIds = new Set((options.pinnedNodeIds ?? []).filter(inScope));
  const isFree = (nodeId: string) => inScope(nodeId) && !pinnedIds.has(nodeId);
  const freeNodes = nodes.filter((node) => !pinnedIds.has(node.id));

  for (const cycle of cycles) {
    if (cycle.length > 0 && cycle.every(inScope)) {
      diagnostics.push({
        code: "cycle",
        severity: "warning",
        message: `Layout reversed an edge to rank the cycle ${cycle.join(" → ")}.`,
        nodeIds: [...cycle],
      });
    }
  }

  if (freeNodes.length === 0) {
    return unchanged();
  }

  const sizeOf = (node: GraphEditorNode<TNodeData, TPortType>) => {
    const measured = getGraphEditorNodeSize(node);
    return {
      width: resolveDimension(options.nodeWidth, node, measured.width, defaultNodeWidth),
      height: resolveDimension(options.nodeHeight, node, measured.height, defaultNodeHeight),
    };
  };

  const clusters = resolveClusters(document, options, inScope, diagnostics);

  const graph = new graphlib.Graph({ compound: clusters.length > 0 });
  graph.setGraph({
    rankdir: options.direction === "down" ? "TB" : "LR",
    acyclicer: "greedy",
    ranksep: options.rankSeparation ?? 96,
    nodesep: options.nodeSeparation ?? defaultNodeSeparation,
    edgesep: options.edgeSeparation ?? 24,
    marginx: options.marginX ?? 0,
    marginy: options.marginY ?? 0,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const node of nodes) {
    graph.setNode(node.id, sizeOf(node));
  }
  for (const cluster of clusters) {
    const clusterKey = `${clusterKeyPrefix}${cluster.groupId}`;
    graph.setNode(clusterKey, {});
    for (const nodeId of cluster.nodeIds) {
      graph.setParent(nodeId, clusterKey);
    }
  }

  const scopeNodeIds = new Set(nodes.map((node) => node.id));
  for (const edge of document.edges) {
    if (scopeNodeIds.has(edge.sourceNodeId) && scopeNodeIds.has(edge.targetNodeId)) {
      graph.setEdge(edge.sourceNodeId, edge.targetNodeId, { id: edge.id });
    }
  }

  layout(graph);

  const laidOut = new Map<string, Rect>();
  for (const node of nodes) {
    const layoutNode = graph.node(node.id) as {
      x?: number;
      y?: number;
      width?: number;
      height?: number;
    };
    if (!Number.isFinite(layoutNode?.x) || !Number.isFinite(layoutNode?.y)) {
      continue;
    }
    const width = Number.isFinite(layoutNode.width) ? Number(layoutNode.width) : defaultNodeWidth;
    const height = Number.isFinite(layoutNode.height)
      ? Number(layoutNode.height)
      : defaultNodeHeight;
    laidOut.set(node.id, {
      x: Math.round(Number(layoutNode.x) - width / 2),
      y: Math.round(Number(layoutNode.y) - height / 2),
      width,
      height,
    });
  }

  const positionedFree = freeNodes.filter((node) => laidOut.has(node.id));
  if (positionedFree.length === 0) {
    return unchanged();
  }

  // Anchor: the first pinned node keeps its exact position; otherwise the arranged nodes keep the
  // previous top-left corner of the scope.
  const anchor = nodes.find((node) => pinnedIds.has(node.id) && laidOut.has(node.id));
  let offsetX: number;
  let offsetY: number;
  if (anchor) {
    const anchorRect = laidOut.get(anchor.id)!;
    offsetX = anchor.x - anchorRect.x;
    offsetY = anchor.y - anchorRect.y;
  } else {
    const previousBounds = pointBounds(nodes);
    const nextBounds = pointBounds(positionedFree.map((node) => laidOut.get(node.id)!));
    offsetX = previousBounds.x - nextBounds.x;
    offsetY = previousBounds.y - nextBounds.y;
  }

  const placed = new Map<string, Rect>(
    positionedFree.map((node) => {
      const rect = laidOut.get(node.id)!;
      return [
        node.id,
        {
          ...rect,
          x: Math.round(rect.x + offsetX),
          y: Math.round(rect.y + offsetY),
        },
      ];
    }),
  );

  const hasFixedNodes = pinnedIds.size > 0 || nodes.length < document.nodes.length;
  if (hasFixedNodes) {
    const fixedRects = new Map<string, Rect>();
    for (const node of document.nodes) {
      if (!isFree(node.id)) {
        fixedRects.set(node.id, { x: node.x, y: node.y, ...sizeOf(node) });
      }
    }
    reportFixedOverlaps(document, pinnedIds, fixedRects, diagnostics);
    if (options.avoidOverlaps !== false) {
      resolveOverlaps({
        axis: options.direction === "down" ? "x" : "y",
        clearance: Math.max(0, options.nodeSeparation ?? defaultNodeSeparation),
        diagnostics,
        nodeIndexById,
        obstacles: createObstacles(document, options, isFree, fixedRects),
        placed,
      });
    }
  }

  const changedNodeIds: string[] = [];
  const nextNodes = document.nodes.map((node) => {
    const position = placed.get(node.id);
    if (!position) {
      return node;
    }
    const nextNode = { ...node, x: Math.round(position.x), y: Math.round(position.y) };
    if (nextNode.x !== node.x || nextNode.y !== node.y) {
      changedNodeIds.push(node.id);
    }
    return nextNode;
  });

  return {
    document: normalizeGraphEditorDocument(
      { ...document, nodes: nextNodes },
      { allowCycles: true },
    ),
    changedNodeIds,
    cycles,
    diagnostics,
  };
}

function resolveClusters<TNodeData, TEdgeData, TPortType>(
  document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>,
  options: GraphEditorLayoutOptions<TNodeData>,
  inScope: (nodeId: string) => boolean,
  diagnostics: GraphEditorLayoutDiagnostic[],
) {
  if ((options.groups ?? "cluster") !== "cluster" || !document.groups?.length) {
    return [];
  }
  const existing = new Set(document.nodes.map((node) => node.id));
  const ownerByNodeId = new Map<string, string>();
  const clusters: Array<{ groupId: string; nodeIds: string[] }> = [];
  for (const group of document.groups) {
    const members = uniqueStrings(group.nodeIds).filter((nodeId) => existing.has(nodeId));
    const arranged = members.filter(inScope);
    if (arranged.length === 0) {
      continue;
    }
    if (arranged.length < members.length) {
      diagnostics.push({
        code: "group-partially-arranged",
        severity: "info",
        message: `Group ${group.id} is only partly arranged; its other members keep their positions.`,
        nodeIds: members.filter((nodeId) => !inScope(nodeId)),
        groupIds: [group.id],
      });
    }
    const clusterNodeIds: string[] = [];
    for (const nodeId of arranged) {
      const owner = ownerByNodeId.get(nodeId);
      if (owner === undefined) {
        ownerByNodeId.set(nodeId, group.id);
        clusterNodeIds.push(nodeId);
        continue;
      }
      diagnostics.push({
        code: "group-overlap",
        severity: "warning",
        message: `Node ${nodeId} belongs to groups ${owner} and ${group.id}; it is clustered with ${owner}.`,
        nodeIds: [nodeId],
        groupIds: [owner, group.id],
      });
    }
    if (clusterNodeIds.length > 0) {
      clusters.push({ groupId: group.id, nodeIds: clusterNodeIds });
    }
  }
  return clusters;
}

function createObstacles<TNodeData, TEdgeData, TPortType>(
  document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>,
  options: GraphEditorLayoutOptions<TNodeData>,
  isFree: (nodeId: string) => boolean,
  fixedRects: ReadonlyMap<string, Rect>,
): Obstacle[] {
  const obstacles: Obstacle[] = [];
  for (const [nodeId, rect] of fixedRects) {
    obstacles.push({ ...rect, nodeId });
  }
  if ((options.groups ?? "cluster") !== "cluster") {
    return obstacles;
  }
  for (const group of document.groups ?? []) {
    const members = uniqueStrings(group.nodeIds).filter((nodeId) => fixedRects.has(nodeId));
    if (members.length === 0 || group.nodeIds.some(isFree)) {
      continue;
    }
    const bounds = mergeRects(members.map((nodeId) => fixedRects.get(nodeId)!));
    obstacles.push({
      x: bounds.x - groupBoundsPadding,
      y: bounds.y - groupBoundsPadding,
      width: bounds.width + groupBoundsPadding * 2,
      height: bounds.height + groupBoundsPadding * 2,
      groupId: group.id,
      memberIds: new Set(members),
    });
  }
  return obstacles;
}

function reportFixedOverlaps<TNodeData, TEdgeData, TPortType>(
  document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>,
  pinnedIds: ReadonlySet<string>,
  fixedRects: ReadonlyMap<string, Rect>,
  diagnostics: GraphEditorLayoutDiagnostic[],
) {
  const reported = new Set<string>();
  for (const node of document.nodes) {
    if (!pinnedIds.has(node.id)) {
      continue;
    }
    const rect = fixedRects.get(node.id)!;
    for (const [otherId, otherRect] of fixedRects) {
      if (otherId === node.id || !rectsOverlap(rect, otherRect, 0)) {
        continue;
      }
      const pairKey = [node.id, otherId].sort().join("\u0000");
      if (reported.has(pairKey)) {
        continue;
      }
      reported.add(pairKey);
      diagnostics.push({
        code: "fixed-overlap",
        severity: "warning",
        message: `Pinned node ${node.id} overlaps fixed node ${otherId}; layout cannot separate them.`,
        nodeIds: [node.id, otherId],
      });
    }
  }
}

/**
 * Pushes arranged nodes along the cross axis until they clear every fixed obstacle. Ranks stay on
 * the main axis, so the arrangement keeps its flow; arranged nodes are processed in cross-axis order
 * (ties by document order) so displacement cascades deterministically.
 */
function resolveOverlaps({
  axis,
  clearance,
  diagnostics,
  nodeIndexById,
  obstacles,
  placed,
}: {
  axis: "x" | "y";
  clearance: number;
  diagnostics: GraphEditorLayoutDiagnostic[];
  nodeIndexById: ReadonlyMap<string, number>;
  obstacles: readonly Obstacle[];
  placed: Map<string, Rect>;
}) {
  if (obstacles.length === 0) {
    return;
  }
  const main = axis === "y" ? "x" : "y";
  const mainSize = axis === "y" ? "width" : "height";
  const crossSize = axis === "y" ? "height" : "width";
  const mainOverlaps = (a: Rect, b: Rect, gap: number) =>
    a[main] < b[main] + b[mainSize] + gap && b[main] < a[main] + a[mainSize] + gap;

  // Shifts never change main-axis coordinates, so obstacles outside the arranged band never matter.
  const rects = [...placed.values()];
  const band = mergeRects(rects);
  const relevant = obstacles.filter((obstacle) => mainOverlaps(obstacle, band, clearance));
  if (relevant.length === 0) {
    return;
  }

  const order = [...placed.keys()].sort(
    (left, right) =>
      placed.get(left)![axis] - placed.get(right)![axis] ||
      placed.get(left)![main] - placed.get(right)![main] ||
      nodeIndexById.get(left)! - nodeIndexById.get(right)!,
  );
  const settled: Array<{ rect: Rect; displaced: boolean }> = [];
  for (const nodeId of order) {
    const rect = { ...placed.get(nodeId)! };
    const candidates = relevant.filter(
      (obstacle) => !obstacle.memberIds?.has(nodeId) && mainOverlaps(obstacle, rect, clearance),
    );
    const peers = settled.filter((peer) => mainOverlaps(peer.rect, rect, clearance));
    const blockers = new Map<string, Obstacle>();
    let displaced = false;
    for (;;) {
      let pushTo = rect[axis];
      for (const obstacle of candidates) {
        if (rectsOverlap(rect, obstacle, clearance)) {
          pushTo = Math.max(pushTo, obstacle[axis] + obstacle[crossSize] + clearance);
          blockers.set(obstacle.groupId ? `group:${obstacle.groupId}` : obstacle.nodeId!, obstacle);
        }
      }
      for (const peer of peers) {
        const gap = displaced || peer.displaced ? clearance : 0;
        if (rectsOverlap(rect, peer.rect, gap)) {
          pushTo = Math.max(pushTo, peer.rect[axis] + peer.rect[crossSize] + gap);
        }
      }
      if (pushTo === rect[axis]) {
        break;
      }
      rect[axis] = Math.ceil(pushTo);
      displaced = true;
    }
    settled.push({ rect, displaced });
    placed.set(nodeId, rect);
    if (blockers.size > 0) {
      const values = [...blockers.values()];
      const groupIds = values.flatMap((obstacle) => (obstacle.groupId ? [obstacle.groupId] : []));
      diagnostics.push({
        code: "overlap-resolved",
        severity: "info",
        message: `Node ${nodeId} was moved to clear fixed ${values.length === 1 ? "content" : "contents"}.`,
        nodeIds: [
          nodeId,
          ...values.flatMap((obstacle) => (obstacle.nodeId ? [obstacle.nodeId] : [])),
        ],
        ...(groupIds.length > 0 ? { groupIds } : {}),
      });
    }
  }
}

function rectsOverlap(a: Rect, b: Rect, gap: number) {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

function mergeRects(rects: readonly Rect[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rect of rects) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function uniqueStrings(values: readonly string[]) {
  return [...new Set(values)];
}

function resolveDimension<TNodeData>(
  value: number | ((node: GraphEditorNode<TNodeData>) => number) | undefined,
  node: GraphEditorNode<TNodeData>,
  measured: number,
  fallback: number,
) {
  const resolved = typeof value === "function" ? value(node) : value;
  if (Number.isFinite(resolved) && Number(resolved) > 0) {
    return Number(resolved);
  }
  return Number.isFinite(measured) && measured > 0 ? measured : fallback;
}

function pointBounds(points: ReadonlyArray<{ x: number; y: number }>) {
  let x = Infinity;
  let y = Infinity;
  for (const point of points) {
    x = Math.min(x, point.x);
    y = Math.min(y, point.y);
  }
  return { x, y };
}
