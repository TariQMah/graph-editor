import type { GraphCanvasEdge, GraphCanvasNodeData } from "@moritzbrantner/graph-editor";

/** Representative large-graph sizes (nodes/edges) shared by work-counter tests and fixtures. */
export const largeGraphFixtureSizes = {
  small: { nodes: 500, edges: 1_000 },
  medium: { nodes: 2_000, edges: 5_000 },
  large: { nodes: 5_000, edges: 15_000 },
} as const;

export type LargeGraphFixtureSize = keyof typeof largeGraphFixtureSizes;

export const largeGraphFixtureColumns = 100;
export const largeGraphFixtureSpacing = { x: 480, y: 360 } as const;

/** Node `n{i}` of a row-major grid with one typed input and output. */
export function createLargeGraphNodes(count: number): GraphCanvasNodeData[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `n${index}`,
    label: `Node ${index}`,
    x: (index % largeGraphFixtureColumns) * largeGraphFixtureSpacing.x,
    y: Math.floor(index / largeGraphFixtureColumns) * largeGraphFixtureSpacing.y,
    inputs: [{ id: "in", label: "In", type: "event" }],
    outputs: [{ id: "out", label: "Out", type: "event" }],
  }));
}

/**
 * Deterministic edges over the grid. The chain `e{i}` (`n{i}` to `n{i + 1}`, wrapping from the
 * end of one row to the start of the next) comes first; above `nodeCount - 1` edges, `d{i}` link
 * downwards, `g{i}` diagonally, and `s{i}` skip one node, in that order, until `edgeCount`.
 */
export function createLargeGraphEdges(
  nodeCount: number,
  edgeCount = Math.max(nodeCount - 1, 0),
): GraphCanvasEdge[] {
  const offsets = [
    { prefix: "e", step: 1 },
    { prefix: "d", step: largeGraphFixtureColumns },
    { prefix: "g", step: largeGraphFixtureColumns + 1 },
    { prefix: "s", step: 2 },
  ];
  const edges: GraphCanvasEdge[] = [];
  for (const { prefix, step } of offsets) {
    for (let index = 0; index + step < nodeCount; index += 1) {
      if (edges.length >= edgeCount) {
        return edges;
      }
      edges.push({
        id: `${prefix}${index}`,
        sourceNodeId: `n${index}`,
        sourcePortId: "out",
        targetNodeId: `n${index + step}`,
        targetPortId: "in",
      });
    }
  }
  return edges;
}
