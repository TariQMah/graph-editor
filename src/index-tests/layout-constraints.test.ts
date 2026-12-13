import * as React from "react";
import { graphlib, layout as dagreLayout } from "@dagrejs/dagre";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import {
  GraphWorkbench,
  createGraphEditorLayoutOperation,
  detectGraphEditorCycles,
  getGraphEditorNodeSize,
  layoutGraphEditorDocument,
  normalizeGraphEditorDocument,
  readGraphEditorOperationLog,
  serializeGraphEditorOperation,
  serializeGraphEditorOperationLog,
  type GraphEditorDocument,
  type GraphEditorLayoutOptions,
  type GraphEditorNode,
  type GraphWorkbenchController,
  type GraphWorkbenchProps,
} from "@moritzbrantner/graph-editor";

import {
  createLargeGraphEdges,
  createLargeGraphNodes,
} from "../../examples/workbench/src/large-graph-fixtures";
import { workbenchExamples } from "../../examples/workbench/src/workbench-examples";

type Rect = { x: number; y: number; width: number; height: number };

function chainDocument(count: number, groups?: GraphEditorDocument["groups"]): GraphEditorDocument {
  return normalizeGraphEditorDocument({
    nodes: Array.from({ length: count }, (_, index) => ({
      id: `n${index}`,
      label: `Node ${index}`,
      x: (index % 4) * 300,
      y: Math.floor(index / 4) * 200,
      inputs: [{ id: "in", label: "In" }],
      outputs: [{ id: "out", label: "Out" }],
    })),
    edges: Array.from({ length: count - 1 }, (_, index) => ({
      id: `e${index}`,
      sourceNodeId: `n${index}`,
      sourcePortId: "out",
      targetNodeId: `n${index + 1}`,
      targetPortId: "in",
    })),
    ...(groups ? { groups } : {}),
  });
}

function branchingDocument(): GraphEditorDocument {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const links: Array<[string, string]> = [
    ["a", "b"],
    ["a", "c"],
    ["b", "d"],
    ["c", "d"],
    ["d", "e"],
    ["a", "f"],
    ["f", "g"],
    ["g", "h"],
    ["c", "g"],
  ];
  return normalizeGraphEditorDocument({
    nodes: ids.map((id, index) => ({
      id,
      label: id.toUpperCase(),
      x: (index % 4) * 300,
      y: Math.floor(index / 4) * 200,
      inputs: [{ id: "in", label: "In" }],
      outputs: [{ id: "out", label: "Out" }],
    })),
    edges: links.map(([source, target]) => ({
      id: `${source}-${target}`,
      sourceNodeId: source,
      sourcePortId: "out",
      targetNodeId: target,
      targetPortId: "in",
    })),
  });
}

function rectOf(node: GraphEditorNode): Rect {
  return { x: node.x, y: node.y, ...getGraphEditorNodeSize(node) };
}

function overlaps(a: Rect, b: Rect) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function bounds(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  };
}

function positions(document: GraphEditorDocument) {
  return Object.fromEntries(document.nodes.map((node) => [node.id, { x: node.x, y: node.y }]));
}

/** The pre-constraint layout implementation, kept verbatim as the differential reference. */
function legacyLayout(
  document: GraphEditorDocument,
  options: Pick<
    GraphEditorLayoutOptions,
    | "nodeIds"
    | "direction"
    | "rankSeparation"
    | "nodeSeparation"
    | "edgeSeparation"
    | "marginX"
    | "marginY"
  > = {},
) {
  const selected = options.nodeIds ? new Set(options.nodeIds) : null;
  const nodes = document.nodes.filter((node) => !selected || selected.has(node.id));
  if (nodes.length === 0) {
    return positions(document);
  }
  const graph = new graphlib.Graph();
  graph.setGraph({
    rankdir: options.direction === "down" ? "TB" : "LR",
    acyclicer: "greedy",
    ranksep: options.rankSeparation ?? 96,
    nodesep: options.nodeSeparation ?? 48,
    edgesep: options.edgeSeparation ?? 24,
    marginx: options.marginX ?? 0,
    marginy: options.marginY ?? 0,
  });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of nodes) {
    graph.setNode(node.id, getGraphEditorNodeSize(node));
  }
  const nodeIds = new Set(nodes.map((node) => node.id));
  for (const edge of document.edges) {
    if (nodeIds.has(edge.sourceNodeId) && nodeIds.has(edge.targetNodeId)) {
      graph.setEdge(edge.sourceNodeId, edge.targetNodeId, { id: edge.id });
    }
  }
  dagreLayout(graph);
  const positioned = nodes.map((node) => {
    const value = graph.node(node.id) as { x: number; y: number; width: number; height: number };
    return {
      id: node.id,
      x: Math.round(value.x - value.width / 2),
      y: Math.round(value.y - value.height / 2),
    };
  });
  const offsetX =
    Math.min(...nodes.map((node) => node.x)) - Math.min(...positioned.map((node) => node.x));
  const offsetY =
    Math.min(...nodes.map((node) => node.y)) - Math.min(...positioned.map((node) => node.y));
  const result = positions(document);
  for (const node of positioned) {
    result[node.id] = { x: Math.round(node.x + offsetX), y: Math.round(node.y + offsetY) };
  }
  return result;
}

describe("layoutGraphEditorDocument differential behavior", () => {
  const fixtures: Array<[string, GraphEditorDocument]> = [
    // Simple layouts: the shipped examples without groups (grouped layout is covered below).
    ...workbenchExamples
      .filter((example) => !example.document.groups?.length)
      .map(
        (example) =>
          [example.id, normalizeGraphEditorDocument(structuredClone(example.document))] as [
            string,
            GraphEditorDocument,
          ],
      ),
    ["branching", branchingDocument()],
    ["chain", chainDocument(12)],
    [
      "large-grid-120",
      normalizeGraphEditorDocument({
        nodes: createLargeGraphNodes(120),
        edges: createLargeGraphEdges(120, 240),
      } as GraphEditorDocument),
    ],
  ];

  test.each(fixtures)("full layout of %s matches the reference", (_name, document) => {
    for (const direction of ["right", "down"] as const) {
      const result = layoutGraphEditorDocument(document, { direction, nodeSeparation: 80 });
      expect(positions(result.document)).toEqual(
        legacyLayout(document, { direction, nodeSeparation: 80 }),
      );
    }
  });

  test.each(fixtures)("partial layout of %s without overlap avoidance matches", (_, document) => {
    const nodeIds = document.nodes.filter((_node, index) => index % 2 === 0).map((node) => node.id);
    const result = layoutGraphEditorDocument(document, { nodeIds, avoidOverlaps: false });
    expect(positions(result.document)).toEqual(legacyLayout(document, { nodeIds }));
  });
});

describe("layoutGraphEditorDocument constraints", () => {
  test("is deterministic across runs and object identities", () => {
    const document = branchingDocument();
    const options: GraphEditorLayoutOptions = {
      pinnedNodeIds: ["d"],
      nodeIds: ["a", "b", "c", "d", "e", "f"],
    };
    const first = layoutGraphEditorDocument(document, options);
    for (let run = 0; run < 5; run += 1) {
      const next = layoutGraphEditorDocument(structuredClone(document), { ...options });
      expect(positions(next.document)).toEqual(positions(first.document));
      expect(next.changedNodeIds).toEqual(first.changedNodeIds);
      expect(next.diagnostics).toEqual(first.diagnostics);
    }
  });

  test("breaks ties by document order", () => {
    const document = normalizeGraphEditorDocument({
      nodes: ["x", "y", "z"].map((id) => ({ id, label: id, x: 0, y: 0 })),
      edges: [],
    });
    const forward = layoutGraphEditorDocument(document);
    const reversed = layoutGraphEditorDocument({
      ...document,
      nodes: [...document.nodes].reverse(),
    });
    const order = (result: typeof forward) =>
      [...result.document.nodes].sort((a, b) => a.y - b.y).map((node) => node.id);
    expect(order(forward)).toEqual(["x", "y", "z"]);
    expect(order(reversed)).toEqual(["z", "y", "x"]);
  });

  test("keeps pinned nodes exactly in place and anchors the arrangement on them", () => {
    const document = branchingDocument();
    const before = positions(document);
    const result = layoutGraphEditorDocument(document, { pinnedNodeIds: ["d", "g"] });

    expect(positions(result.document).d).toEqual(before.d);
    expect(positions(result.document).g).toEqual(before.g);
    expect(result.changedNodeIds).not.toContain("d");
    expect(result.changedNodeIds).not.toContain("g");
    expect(result.changedNodeIds.length).toBeGreaterThan(0);

    const rects = result.document.nodes.map(rectOf);
    for (let left = 0; left < rects.length; left += 1) {
      for (let right = left + 1; right < rects.length; right += 1) {
        expect(overlaps(rects[left]!, rects[right]!)).toBe(false);
      }
    }
    // Arranged nodes still flow left-to-right around the anchor.
    const after = positions(result.document);
    expect(after.c!.x).toBeLessThan(after.d!.x);
    expect(after.e!.x).toBeGreaterThan(after.d!.x);
  });

  test("returns the input document untouched when everything in scope is pinned", () => {
    const document = branchingDocument();
    const result = layoutGraphEditorDocument(document, {
      nodeIds: ["a", "b"],
      pinnedNodeIds: ["a", "b"],
    });
    expect(result.document).toBe(document);
    expect(result.changedNodeIds).toEqual([]);
  });

  test("arranges a selection without moving or overlapping nodes outside it", () => {
    const document = chainDocument(16);
    const nodeIds = ["n5", "n6", "n7", "n8", "n9"];
    const before = positions(document);
    const result = layoutGraphEditorDocument(document, { nodeIds });
    const after = positions(result.document);

    for (const node of document.nodes) {
      if (!nodeIds.includes(node.id)) {
        expect(after[node.id]).toEqual(before[node.id]);
      }
    }
    expect(result.changedNodeIds.every((id) => nodeIds.includes(id))).toBe(true);

    const arranged = result.document.nodes.filter((node) => nodeIds.includes(node.id));
    const fixed = result.document.nodes.filter((node) => !nodeIds.includes(node.id));
    for (const node of arranged) {
      for (const other of fixed) {
        expect(overlaps(rectOf(node), rectOf(other))).toBe(false);
      }
    }
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === "overlap-resolved")).toBe(
      true,
    );
    // The arranged selection keeps its rank flow along the main axis.
    expect(arranged.map((node) => node.x)).toEqual(
      arranged.map((node) => node.x).sort((a, b) => a - b),
    );
  });

  test("keeps group members contiguous and leaves non-members outside their bounds", () => {
    const document = normalizeGraphEditorDocument({
      ...branchingDocument(),
      groups: [{ id: "lower", label: "Lower", nodeIds: ["b", "e", "h"] }],
    });
    const result = layoutGraphEditorDocument(document);
    const members = result.document.nodes.filter((node) => ["b", "e", "h"].includes(node.id));
    const groupBounds = bounds(members.map(rectOf));
    for (const node of result.document.nodes) {
      if (!["b", "e", "h"].includes(node.id)) {
        expect(overlaps(rectOf(node), groupBounds)).toBe(false);
      }
    }
    expect(result.document.groups).toEqual(document.groups);

    const ignored = layoutGraphEditorDocument(document, { groups: "ignore" });
    expect(positions(ignored.document)).toEqual(legacyLayout(document));
  });

  test("treats fixed groups as obstacles for arranged nodes", () => {
    const document = normalizeGraphEditorDocument({
      nodes: [
        { id: "g1", label: "G1", x: 0, y: 0 },
        { id: "g2", label: "G2", x: 0, y: 400 },
        { id: "a", label: "A", x: 0, y: 200, outputs: [{ id: "out", label: "Out" }] },
        { id: "b", label: "B", x: 20, y: 220, inputs: [{ id: "in", label: "In" }] },
      ],
      edges: [
        {
          id: "a-b",
          sourceNodeId: "a",
          sourcePortId: "out",
          targetNodeId: "b",
          targetPortId: "in",
        },
      ],
      groups: [{ id: "fixed", label: "Fixed", nodeIds: ["g1", "g2"] }],
    });
    const result = layoutGraphEditorDocument(document, { nodeIds: ["a", "b"] });
    const groupBounds = bounds(
      result.document.nodes.filter((node) => node.id.startsWith("g")).map(rectOf),
    );
    for (const node of result.document.nodes.filter((node) => !node.id.startsWith("g"))) {
      expect(overlaps(rectOf(node), groupBounds)).toBe(false);
    }
    expect(
      result.diagnostics.find((diagnostic) => diagnostic.code === "overlap-resolved")?.groupIds,
    ).toEqual(["fixed"]);
  });

  test("reports partially arranged and overlapping groups", () => {
    // Normalization keeps groups disjoint, so feed the raw document to exercise shared members.
    const document: GraphEditorDocument = {
      ...chainDocument(6),
      groups: [
        { id: "left", label: "Left", nodeIds: ["n0", "n1", "n2"] },
        { id: "right", label: "Right", nodeIds: ["n2", "n3"] },
      ],
    };
    const result = layoutGraphEditorDocument(document, { nodeIds: ["n1", "n2", "n3"] });
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "group-partially-arranged",
          groupIds: ["left"],
          nodeIds: ["n0"],
        }),
        expect.objectContaining({
          code: "group-overlap",
          groupIds: ["left", "right"],
          nodeIds: ["n2"],
        }),
      ]),
    );
  });

  test("arranges a selection inside a 20k-node chain without exhausting the stack", () => {
    const count = 20_000;
    const document: GraphEditorDocument = {
      nodes: Array.from({ length: count }, (_, index) => ({
        id: `n${index}`,
        label: `Node ${index}`,
        x: index * 400,
        y: 0,
      })),
      edges: Array.from({ length: count }, (_, index) => ({
        id: `e${index}`,
        sourceNodeId: `n${index}`,
        sourcePortId: "out",
        targetNodeId: `n${(index + 1) % count}`,
        targetPortId: "in",
      })),
    };
    expect(detectGraphEditorCycles(document)).toHaveLength(1);
    const result = layoutGraphEditorDocument(document, { nodeIds: ["n10", "n11", "n12"] });
    expect(result.cycles[0]).toHaveLength(count + 1);
    expect(result.changedNodeIds.every((id) => ["n10", "n11", "n12"].includes(id))).toBe(true);
  });

  test("reports cycles, unknown ids and pinned overlaps it cannot honor", () => {
    const document = normalizeGraphEditorDocument(
      {
        nodes: [
          { id: "a", label: "A", x: 0, y: 0 },
          { id: "b", label: "B", x: 10, y: 10 },
          { id: "c", label: "C", x: 600, y: 0 },
        ],
        edges: [
          {
            id: "a-b",
            sourceNodeId: "a",
            sourcePortId: "out",
            targetNodeId: "b",
            targetPortId: "in",
          },
          {
            id: "b-a",
            sourceNodeId: "b",
            sourcePortId: "out",
            targetNodeId: "a",
            targetPortId: "in",
          },
        ],
      },
      { allowCycles: true },
    );
    const result = layoutGraphEditorDocument(document, { pinnedNodeIds: ["a", "b", "missing"] });
    const codes = result.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toEqual(expect.arrayContaining(["unknown-node", "cycle", "fixed-overlap"]));
    expect(result.diagnostics.find((d) => d.code === "unknown-node")?.nodeIds).toEqual(["missing"]);
    expect(result.diagnostics.find((d) => d.code === "fixed-overlap")?.nodeIds).toEqual(["a", "b"]);
    expect(result.cycles.length).toBeGreaterThan(0);
  });

  test("layout operations round-trip pinned and group options through the operation log", () => {
    const document = branchingDocument();
    const operation = createGraphEditorLayoutOperation({
      nodeIds: ["a", "b", "c"],
      pinnedNodeIds: ["a"],
      groups: "ignore",
      avoidOverlaps: false,
    });
    expect(positions(operation.apply(document)).a).toEqual(positions(document).a);

    const options = {
      nodeIds: ["a", "b"],
      pinnedNodeIds: ["a"],
      groups: "cluster",
      avoidOverlaps: true,
    } as const;
    const log = serializeGraphEditorOperationLog([
      serializeGraphEditorOperation("graph.layout", { type: "graph.layout", options }),
    ]);
    expect(readGraphEditorOperationLog(log)[0]?.payload).toEqual({ type: "graph.layout", options });
    expect(() =>
      readGraphEditorOperationLog(
        serializeGraphEditorOperationLog([
          serializeGraphEditorOperation("graph.layout", {
            type: "graph.layout",
            options: { groups: "nested" as "cluster" },
          }),
        ]),
      ),
    ).toThrow();
  });
});

describe("GraphWorkbench layout command", () => {
  afterEach(() => cleanup());

  function renderLayoutWorkbench(
    initialDocument: GraphEditorDocument,
    layoutOptions?: GraphWorkbenchProps["layoutOptions"],
  ) {
    const controller: { current: GraphWorkbenchController | null } = { current: null };
    let latestDocument = initialDocument;
    function Harness() {
      const [document, setDocument] = React.useState(initialDocument);
      return React.createElement(GraphWorkbench<Record<string, unknown>>, {
        document,
        layoutOptions,
        onDocumentChange(nextDocument: GraphEditorDocument) {
          latestDocument = nextDocument;
          setDocument(nextDocument);
        },
        renderToolbar: () => null,
        renderPalette: () => null,
        renderInspector: () => null,
        renderContextPad(nextController: GraphWorkbenchController) {
          controller.current = nextController;
          return null;
        },
      });
    }
    render(React.createElement(Harness));
    return { controller, getDocument: () => latestDocument };
  }

  const layoutCommand = (controller: GraphWorkbenchController) =>
    controller.commands.find((command) => command.id === "auto-layout")!;

  test("arranges only the selected nodes and keeps the selection", () => {
    const document = chainDocument(8);
    const { controller, getDocument } = renderLayoutWorkbench(document);
    expect(layoutCommand(controller.current!).label).toBe("Auto layout");

    act(() =>
      controller.current!.actions.setSelection({ nodeIds: ["n2", "n3", "n4"], edgeIds: [] }),
    );
    expect(layoutCommand(controller.current!).label).toBe("Arrange selection");
    act(() => controller.current!.actions.autoLayout());

    const before = positions(document);
    const after = positions(getDocument());
    for (const id of ["n0", "n1", "n5", "n6", "n7"]) {
      expect(after[id]).toEqual(before[id]);
    }
    expect(
      ["n2", "n3", "n4"].some(
        (id) => after[id]!.x !== before[id]!.x || after[id]!.y !== before[id]!.y,
      ),
    ).toBe(true);
    expect(controller.current!.selection.nodeIds).toEqual(["n2", "n3", "n4"]);

    act(() => controller.current!.actions.undo());
    expect(positions(getDocument())).toEqual(before);
  });

  test("arranges members of a selected group and honors pinned layout options", () => {
    const document = normalizeGraphEditorDocument({
      ...chainDocument(6),
      groups: [{ id: "middle", label: "Middle", nodeIds: ["n1", "n2", "n3"] }],
    });
    const { controller, getDocument } = renderLayoutWorkbench(document, { pinnedNodeIds: ["n2"] });

    act(() =>
      controller.current!.actions.setSelection({ nodeIds: [], edgeIds: [], groupIds: ["middle"] }),
    );
    expect(layoutCommand(controller.current!).label).toBe("Arrange selection");
    act(() => controller.current!.actions.autoLayout());

    const before = positions(document);
    const after = positions(getDocument());
    expect(after.n2).toEqual(before.n2);
    for (const id of ["n0", "n4", "n5"]) {
      expect(after[id]).toEqual(before[id]);
    }
    expect(after.n1).not.toEqual(before.n1);
  });
});
