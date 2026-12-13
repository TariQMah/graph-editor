import type {
  GraphCanvasEdge,
  GraphCanvasGroup,
  GraphCanvasNodeData,
  GraphCanvasViewport,
} from "@moritzbrantner/graph-editor";

/**
 * The one small graph both comparison panes render (#56): four nodes with typed ports, two edges
 * and a group. Positions are graph coordinates; both panes start at the same viewport.
 */
export const comparisonNodes: GraphCanvasNodeData[] = [
  {
    id: "source",
    label: "Source",
    x: 40,
    y: 56,
    outputs: [{ id: "out", label: "Out", type: "event" }],
  },
  {
    id: "transform",
    label: "Transform",
    x: 320,
    y: 56,
    inputs: [{ id: "in", label: "In", type: "event" }],
    outputs: [{ id: "out", label: "Out", type: "event" }],
  },
  {
    id: "sink",
    label: "Sink",
    x: 320,
    y: 280,
    inputs: [{ id: "in", label: "In", type: "event" }],
  },
  {
    id: "audit",
    label: "Audit",
    x: 40,
    y: 280,
    inputs: [
      { id: "in", label: "In", type: "event" },
      { id: "alt", label: "Alt", type: "event" },
    ],
  },
];

export const comparisonEdges: GraphCanvasEdge[] = [
  {
    id: "e1",
    sourceNodeId: "source",
    sourcePortId: "out",
    targetNodeId: "transform",
    targetPortId: "in",
  },
  {
    id: "e2",
    sourceNodeId: "transform",
    sourcePortId: "out",
    targetNodeId: "sink",
    targetPortId: "in",
  },
];

export const comparisonGroups: GraphCanvasGroup[] = [
  { id: "pipeline", label: "Pipeline", nodeIds: ["source", "transform"] },
];

/** Group padding around member bounds; GraphCanvas's own group bounds use the same 24px. */
export const comparisonGroupPadding = 24;

export const comparisonInitialViewport: GraphCanvasViewport = { x: 0, y: 0, zoom: 1 };

/** A narrower node width than the default, so both panes fit side by side; same in both. */
export const comparisonNodeWidth = 200;
export const comparisonLayoutOptions = { nodeWidth: () => comparisonNodeWidth };

/**
 * The implementation-neutral model each pane publishes in its `<output>`, so the browser journey
 * asserts both libraries through the same shape. Edges are keyed by endpoints
 * (`source.port->target.port`), because each library mints its own ids for new edges.
 */
export type ComparisonModel = {
  nodes: Record<string, { x: number; y: number }>;
  edges: string[];
  selection: { nodes: string[]; edges: string[]; groups: string[] };
  viewport: GraphCanvasViewport;
};

export function comparisonEdgeKey(edge: {
  sourceNodeId: string;
  sourcePortId: string;
  targetNodeId: string;
  targetPortId: string;
}) {
  return `${edge.sourceNodeId}.${edge.sourcePortId}->${edge.targetNodeId}.${edge.targetPortId}`;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function createComparisonModel(input: {
  nodes: ReadonlyArray<{ id: string; x: number; y: number }>;
  edges: ReadonlyArray<Parameters<typeof comparisonEdgeKey>[0] & { id: string }>;
  selectedNodeIds: readonly string[];
  selectedEdgeIds: readonly string[];
  selectedGroupIds: readonly string[];
  viewport: GraphCanvasViewport;
}): ComparisonModel {
  const edgeKeyById = new Map(input.edges.map((edge) => [edge.id, comparisonEdgeKey(edge)]));
  return {
    nodes: Object.fromEntries(
      [...input.nodes]
        .sort((left, right) => left.id.localeCompare(right.id))
        .map((node) => [node.id, { x: round(node.x), y: round(node.y) }]),
    ),
    edges: [...edgeKeyById.values()].sort(),
    selection: {
      nodes: [...input.selectedNodeIds].sort(),
      edges: input.selectedEdgeIds.flatMap((id) => edgeKeyById.get(id) ?? []).sort(),
      groups: [...input.selectedGroupIds].sort(),
    },
    viewport: {
      x: round(input.viewport.x),
      y: round(input.viewport.y),
      zoom: round(input.viewport.zoom),
    },
  };
}
