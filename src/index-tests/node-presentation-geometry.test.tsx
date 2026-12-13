import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import {
  getGraphEditorNodeGeometry,
  getGraphEditorNodePortCenterOffset,
  getGraphEditorNodePresentation,
  getGraphEditorNodeSize,
  graphEditorNodeCompactHeight,
  graphEditorNodeCompactWidth,
  graphEditorNodeMinimizedHeight,
  graphEditorNodeMinimizedWidth,
  type GraphEditorNodeGeometry,
  type GraphEditorNodeLayoutOptions,
} from "@moritzbrantner/graph-editor/layout";
import {
  GraphCanvas,
  GraphNode,
  type GraphCanvasEdge,
  type GraphCanvasNodeData,
} from "@moritzbrantner/graph-editor";

import {
  getGraphCanvasSnappedNodePosition,
  getGraphCanvasSnapQueryBounds,
  getWorkflowBounds,
  getWorkflowEdgeEndpointPoint,
} from "../react/graph-canvas/index-core";

afterEach(() => cleanup());

// Compact and minimized node contracts on one deterministic geometry model (#48).

const asPorts = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index}`,
    label: `${prefix.toUpperCase()} ${index}`,
  }));

const base = {
  id: "n",
  label: "Node",
  x: 40,
  y: 60,
  description: "A node with a description long enough to wrap onto a second header row.",
  inputs: asPorts("in", 3),
  outputs: asPorts("out", 1),
};

const presentations = {
  default: base,
  compact: { ...base, variant: "compact" as const },
  minimized: { ...base, minimized: true },
};

const optionSets: Record<string, GraphEditorNodeLayoutOptions> = {
  defaults: {},
  "no column headers + body + width": {
    showPortColumnHeaders: false,
    nodeBodyHeight: () => 44,
    nodeWidth: () => 360,
  },
};

const allPorts = (geometry: GraphEditorNodeGeometry) =>
  [...geometry.inputs, ...geometry.outputs].map((anchor) => `${anchor.direction}:${anchor.portId}`);

describe("node presentation contract", () => {
  test("compact is intrinsic, minimized is a temporary state of a normal node", () => {
    expect(getGraphEditorNodePresentation({})).toBe("default");
    expect(getGraphEditorNodePresentation({ minimized: false })).toBe("default");
    expect(getGraphEditorNodePresentation({ minimized: true })).toBe("minimized");
    expect(getGraphEditorNodePresentation({ variant: "compact" })).toBe("compact");
    // A compact node is already minimal; `minimized` never changes it.
    expect(getGraphEditorNodePresentation({ variant: "compact", minimized: true })).toBe("compact");
    expect(getGraphEditorNodeGeometry({ ...presentations.compact, minimized: true })).toEqual(
      getGraphEditorNodeGeometry(presentations.compact),
    );
  });

  test("one-line presentations have fixed sizes independent of content", () => {
    const busy = { ...base, inputs: asPorts("in", 8), description: "x".repeat(400) };
    expect(getGraphEditorNodeSize({ ...busy, variant: "compact" })).toEqual({
      width: graphEditorNodeCompactWidth,
      height: graphEditorNodeCompactHeight,
    });
    expect(getGraphEditorNodeSize({ ...busy, minimized: true })).toEqual({
      width: graphEditorNodeMinimizedWidth,
      height: graphEditorNodeMinimizedHeight,
    });
    // Composed bodies only exist on default nodes.
    const body = { nodeBodyHeight: () => 80 };
    expect(getGraphEditorNodeGeometry({ ...busy, minimized: true }, body).bodyHeight).toBe(0);
    expect(getGraphEditorNodeGeometry({ ...busy, variant: "compact" }, body).bodyHeight).toBe(0);
    expect(getGraphEditorNodeGeometry(busy, body).bodyHeight).toBe(80);
  });

  for (const [optionName, options] of Object.entries(optionSets)) {
    for (const [name, node] of Object.entries(presentations)) {
      test(`${name} geometry is deterministic and shared by every metric (${optionName})`, () => {
        const geometry = getGraphEditorNodeGeometry(node, options);
        // Equal inputs, equal geometry: no hidden state, object identity or call order.
        expect(getGraphEditorNodeGeometry(structuredClone(node), options)).toEqual(geometry);
        expect(geometry.presentation).toBe(name);
        expect(getGraphEditorNodeSize(node, options)).toEqual({
          width: geometry.width,
          height: geometry.height,
        });

        for (const anchor of [...geometry.inputs, ...geometry.outputs]) {
          expect(anchor.x).toBe(anchor.direction === "input" ? 0 : geometry.width);
          expect(anchor.y).toBe(
            getGraphEditorNodePortCenterOffset(node, anchor.index, options, anchor.direction),
          );
          // Anchors lie on the node's edges, inside its bounds.
          expect(anchor.y).toBeGreaterThan(0);
          expect(anchor.y).toBeLessThan(geometry.height);
        }
        // Anchors on one side never overlap and keep port order.
        for (const side of [geometry.inputs, geometry.outputs]) {
          for (let index = 1; index < side.length; index += 1) {
            expect(side[index]!.y).toBeGreaterThan(side[index - 1]!.y);
          }
        }
      });
    }
  }

  test("one-line presentations spread each side's anchors evenly over the line", () => {
    for (const node of [presentations.compact, presentations.minimized]) {
      const geometry = getGraphEditorNodeGeometry(node);
      expect(geometry.headerHeight).toBe(geometry.height);
      expect(geometry.inputs.map((anchor) => anchor.y)).toEqual(
        [1, 2, 3].map((slot) => (slot / 4) * geometry.height),
      );
      expect(geometry.outputs.map((anchor) => anchor.y)).toEqual([geometry.height / 2]);
    }
  });

  test("minimize and restore transitions keep every anchor and return to the same geometry", () => {
    for (const options of Object.values(optionSets)) {
      const expanded = getGraphEditorNodeGeometry(base, options);
      const minimized = getGraphEditorNodeGeometry({ ...base, minimized: true }, options);
      const restored = getGraphEditorNodeGeometry({ ...base, minimized: false }, options);

      expect(restored).toEqual(expanded);
      // No connection loses its endpoint in any presentation.
      expect(allPorts(minimized)).toEqual(allPorts(expanded));
      expect(allPorts(getGraphEditorNodeGeometry(presentations.compact, options))).toEqual(
        allPorts(expanded),
      );
      // The node's top-left stays put and inputs stay on the left edge.
      expect(minimized.inputs.every((anchor) => anchor.x === 0)).toBe(true);
      expect(minimized.height).toBeLessThan(expanded.height);
    }
  });
});

describe("geometry consumers agree with the model", () => {
  const nodes: GraphCanvasNodeData[] = [
    { ...presentations.default, id: "a", x: 0, y: 0 },
    { ...presentations.minimized, id: "b", x: 500, y: 40 },
    { ...presentations.compact, id: "c", x: 900, y: 300 },
  ];
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const edges: GraphCanvasEdge[] = [
    { id: "a-b", sourceNodeId: "a", sourcePortId: "out0", targetNodeId: "b", targetPortId: "in2" },
    { id: "b-c", sourceNodeId: "b", sourcePortId: "out0", targetNodeId: "c", targetPortId: "in1" },
  ];

  for (const [optionName, options] of Object.entries(optionSets)) {
    test(`edge routing, bounds, snapping and minimap read the same metrics (${optionName})`, () => {
      for (const edge of edges) {
        const source = nodeById.get(edge.sourceNodeId)!;
        const target = nodeById.get(edge.targetNodeId)!;
        const sourceAnchor = getGraphEditorNodeGeometry(source, options).outputs.find(
          (anchor) => anchor.portId === edge.sourcePortId,
        )!;
        const targetAnchor = getGraphEditorNodeGeometry(target, options).inputs.find(
          (anchor) => anchor.portId === edge.targetPortId,
        )!;
        expect(getWorkflowEdgeEndpointPoint(nodeById, edge, "source", {}, options)).toEqual({
          x: source.x + sourceAnchor.x,
          y: source.y + sourceAnchor.y,
        });
        expect(getWorkflowEdgeEndpointPoint(nodeById, edge, "target", {}, options)).toEqual({
          x: target.x + targetAnchor.x,
          y: target.y + targetAnchor.y,
        });
      }

      // Selection bounds, fit view and the minimap use `getWorkflowBounds`.
      const right = Math.max(
        ...nodes.map((node) => node.x + getGraphEditorNodeGeometry(node, options).width),
      );
      const bottom = Math.max(
        ...nodes.map((node) => node.y + getGraphEditorNodeGeometry(node, options).height),
      );
      expect(getWorkflowBounds(nodes, options)).toEqual({
        x: 0,
        y: 0,
        width: right,
        height: bottom,
      });

      // Snap queries cover the modelled size, and a snap aligns modelled anchors exactly.
      const minimized = nodeById.get("b")!;
      const geometry = getGraphEditorNodeGeometry(minimized, options);
      expect(getGraphCanvasSnapQueryBounds(minimized, { x: 1, y: 2 }, options)).toEqual({
        x: 1,
        y: 2,
        width: geometry.width,
        height: geometry.height,
      });
      const source = nodeById.get("a")!;
      const sourceGeometry = getGraphEditorNodeGeometry(source, options);
      const dragged = { ...minimized, inputs: [{ id: "out0", label: "Out" }] };
      const draggedAnchor = getGraphEditorNodeGeometry(dragged, options).inputs[0]!;
      const snapped = getGraphCanvasSnappedNodePosition(
        dragged,
        [source],
        {
          x: source.x + sourceGeometry.width + 3,
          y: source.y + sourceGeometry.outputs[0]!.y - draggedAnchor.y - 2,
        },
        options,
      );
      expect(snapped.x).toBe(source.x + sourceGeometry.width);
      expect(snapped.y + draggedAnchor.y).toBe(source.y + sourceGeometry.outputs[0]!.y);
    });
  }
});

describe("rendered nodes match the model", () => {
  const borderWidth = 1;

  for (const [name, node] of Object.entries(presentations)) {
    test(`GraphNode sizes the ${name} shell and places every anchor from the geometry`, () => {
      const options = { nodeWidth: () => 330 };
      const geometry = getGraphEditorNodeGeometry(node, options);
      const { container } = render(
        React.createElement(GraphNode, { node, nodeWidth: options.nodeWidth }),
      );
      const root = container.querySelector<HTMLElement>('[data-slot="workflow-node"]')!;
      expect(root.dataset.presentation).toBe(name);
      expect(root.style.width).toBe(`${geometry.width}px`);
      expect(root.style.height).toBe(`${geometry.height}px`);

      const portButtons = [
        ...container.querySelectorAll<HTMLElement>('[data-slot="workflow-node-port"]'),
      ];
      expect(
        portButtons.map((button) => `${button.dataset.portDirection}:${button.dataset.portId}`),
      ).toEqual(allPorts(geometry));

      if (name === "default") {
        // The header has the modelled height, so rows start where the model puts them.
        const header = container.querySelector<HTMLElement>('[data-slot="workflow-node-header"]')!;
        expect(header.style.height).toBe(`${geometry.headerHeight - borderWidth}px`);
        return;
      }

      // One-line nodes: no header growth, no body, no row layout; dots sit at the anchors.
      expect(container.querySelector('[data-slot="graph-node-body"]')).toBeNull();
      expect(container.querySelector('[data-slot="workflow-node-ports"]')).toBeNull();
      for (const button of portButtons) {
        const anchors =
          button.dataset.portDirection === "input" ? geometry.inputs : geometry.outputs;
        const anchor = anchors.find((candidate) => candidate.portId === button.dataset.portId)!;
        expect(button.style.top).toBe(`${anchor.y - borderWidth}px`);
      }
    });
  }

  test("compact nodes render their documented content only", () => {
    const { container } = render(
      React.createElement(GraphNode, {
        node: { ...presentations.compact, category: "Math" },
        body: React.createElement("span", null, "body"),
        nodeBodyHeight: () => 40,
        menuItems: [{ id: "x", label: "X" }],
      }),
    );
    expect(container.querySelector('[data-slot="workflow-node-inline"]')?.textContent).toContain(
      "Node",
    );
    expect(container.textContent).not.toContain(base.description);
    expect(container.textContent).not.toContain("body");
    expect(container.querySelector('[data-slot="graph-node-category"]')).toBeNull();
    expect(container.querySelector('[data-slot="workflow-node-minimize"]')).toBeNull();
  });
});

describe("GraphCanvas minimize and restore", () => {
  const canvasNodes: GraphCanvasNodeData[] = [
    { id: "src", label: "Source", x: 0, y: 0, outputs: asPorts("out", 1) },
    { ...base, id: "mid", label: "Middle", x: 400, y: 20, description: undefined },
  ];
  const canvasEdges: GraphCanvasEdge[] = [
    {
      id: "e",
      sourceNodeId: "src",
      sourcePortId: "out0",
      targetNodeId: "mid",
      targetPortId: "in2",
    },
  ];

  function edgeEnd(container: HTMLElement) {
    const path = container.querySelector('[data-slot="workflow-builder-edge"]')!.getAttribute("d")!;
    const parts = path.split(/[ ,]+/);
    return { x: Number(parts[8]), y: Number(parts[9]) };
  }

  test("edges follow the modelled anchor through minimize and restore", () => {
    let latest = canvasNodes;
    function Harness() {
      const [nodes, setNodes] = React.useState(canvasNodes);
      latest = nodes;
      return React.createElement(GraphCanvas, {
        nodes,
        edges: canvasEdges,
        onNodesChange: setNodes,
        showMiniMap: false,
        showToolbar: false,
      });
    }
    const { container } = render(React.createElement(Harness));
    const anchorOf = (node: GraphCanvasNodeData) => {
      const anchor = getGraphEditorNodeGeometry(node).inputs[2]!;
      return { x: node.x + anchor.x, y: node.y + anchor.y };
    };
    expect(edgeEnd(container)).toEqual(anchorOf(latest[1]!));

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Minimize Middle" }));
    });
    expect(latest[1]!.minimized).toBe(true);
    expect(container.querySelectorAll('[data-slot="workflow-builder-edge"]')).toHaveLength(1);
    expect(edgeEnd(container)).toEqual(anchorOf(latest[1]!));
    expect(edgeEnd(container).y).toBe(20 + (3 / 4) * graphEditorNodeMinimizedHeight);

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Expand Middle" }));
    });
    expect(latest[1]!.minimized).toBe(false);
    expect(edgeEnd(container)).toEqual(anchorOf(canvasNodes[1]!));
  });

  test("a canvas that cannot change nodes never collapses a node behind its geometry", () => {
    render(
      React.createElement(GraphCanvas, {
        nodes: canvasNodes,
        edges: canvasEdges,
        showMiniMap: false,
        showToolbar: false,
      }),
    );
    expect(screen.queryByRole("button", { name: "Minimize Middle" })).toBeNull();
  });
});
