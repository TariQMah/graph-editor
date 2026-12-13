import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import {
  getGraphEditorNodeBodyHeight,
  getGraphEditorNodePortCenterOffset,
  getGraphEditorNodeSize,
} from "@moritzbrantner/graph-editor/layout";
import {
  GraphCanvas,
  GraphNode,
  type GraphCanvasNodeData,
  type GraphEditorSelectionState,
} from "@moritzbrantner/graph-editor";

afterEach(() => cleanup());

const ports = {
  inputs: [{ id: "in", label: "In" }],
  outputs: [{ id: "out", label: "Out" }],
};

describe("node composition seam", () => {
  test("composed body height enters the single geometry model", () => {
    const node = { id: "a", ...ports };
    const bodyHeight = () => 40;
    expect(getGraphEditorNodeBodyHeight(node, { nodeBodyHeight: bodyHeight })).toBe(40);
    expect(getGraphEditorNodeSize(node, { nodeBodyHeight: bodyHeight }).height).toBe(
      getGraphEditorNodeSize(node).height + 40,
    );
    expect(getGraphEditorNodePortCenterOffset(node, 0, { nodeBodyHeight: bodyHeight })).toBe(
      getGraphEditorNodePortCenterOffset(node, 0) + 40,
    );
    // Minimized and compact nodes have no body; invalid heights count as none.
    expect(
      getGraphEditorNodeBodyHeight({ ...node, minimized: true }, { nodeBodyHeight: bodyHeight }),
    ).toBe(0);
    expect(
      getGraphEditorNodeBodyHeight({ ...node, variant: "compact" }, { nodeBodyHeight: bodyHeight }),
    ).toBe(0);
    expect(getGraphEditorNodeBodyHeight(node, { nodeBodyHeight: () => Number.NaN })).toBe(0);
  });

  test("GraphNode renders a body between header and ports without changing the default", () => {
    const { container, rerender } = render(
      React.createElement(GraphNode, { node: { id: "a", label: "A", ...ports } }),
    );
    expect(container.querySelector('[data-slot="graph-node-body"]')).toBeNull();

    rerender(
      React.createElement(GraphNode, {
        node: { id: "a", label: "A", ...ports },
        body: React.createElement("span", null, "Composed content"),
        nodeBodyHeight: () => 36,
      }),
    );
    const body = container.querySelector<HTMLElement>('[data-slot="graph-node-body"]')!;
    expect(body.textContent).toBe("Composed content");
    expect(body.style.height).toBe("36px");
    const order = [...container.querySelectorAll("[data-slot]")].map((element) =>
      element.getAttribute("data-slot"),
    );
    expect(order.indexOf("workflow-node-header")).toBeLessThan(order.indexOf("graph-node-body"));
    expect(order.indexOf("graph-node-body")).toBeLessThan(order.indexOf("workflow-node-ports"));
  });

  test("an interactive composed body edits without dragging the node or triggering shortcuts", async () => {
    let latestNodes: GraphCanvasNodeData[] = [];
    let latestSelection: GraphEditorSelectionState = { nodeIds: [], edgeIds: [] };
    const typed: string[] = [];

    function Harness() {
      const [nodes, setNodes] = React.useState<GraphCanvasNodeData[]>([
        { id: "a", label: "A", x: 0, y: 0, ...ports },
      ]);
      const [selection, setSelection] = React.useState<GraphEditorSelectionState>({
        nodeIds: ["a"],
        edgeIds: [],
      });
      latestNodes = nodes;
      latestSelection = selection;
      return React.createElement(GraphCanvas, {
        nodes,
        edges: [],
        selectedNodeIds: selection.nodeIds,
        selectedEdgeIds: selection.edgeIds,
        showToolbar: false,
        showMiniMap: false,
        getNodeBodyHeight: () => 40,
        renderNodeBody: ({ node, height }) =>
          React.createElement("input", {
            "aria-label": `${node.label} value`,
            "data-height": height,
            defaultValue: "x",
            onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
              typed.push(event.currentTarget.value),
          }),
        onNodesChange(nextNodes) {
          latestNodes = nextNodes;
          setNodes(nextNodes);
        },
        onSelectionStateChange(next) {
          latestSelection = next;
          setSelection(next);
        },
      });
    }

    const fixture = render(React.createElement(Harness));
    const input = screen.getByLabelText("A value") as HTMLInputElement;
    expect(input.getAttribute("data-height")).toBe("40");

    await act(async () => {
      fireEvent.pointerDown(input, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
      fireEvent.pointerMove(fixture.container, { clientX: 120, clientY: 90, pointerId: 1 });
      fireEvent.pointerUp(fixture.container, { clientX: 120, clientY: 90, pointerId: 1 });
    });
    expect(latestNodes[0]).toMatchObject({ x: 0, y: 0 });

    await act(async () => {
      fireEvent.change(input, { target: { value: "edited" } });
      fireEvent.keyDown(input, { key: "Delete" });
      fireEvent.keyDown(input, { key: "ArrowRight", shiftKey: true });
    });
    expect(typed).toEqual(["edited"]);
    expect(latestNodes).toHaveLength(1);
    expect(latestNodes[0]).toMatchObject({ x: 0, y: 0 });
    expect(latestSelection.nodeIds).toEqual(["a"]);
  });

  test("minimized nodes show inline header content that never drags the node", async () => {
    let latestNodes: GraphCanvasNodeData[] = [];
    function Harness() {
      const [nodes, setNodes] = React.useState<GraphCanvasNodeData[]>([
        { id: "a", label: "A", x: 0, y: 0, minimized: true, ...ports },
        { id: "b", label: "B", x: 400, y: 0, ...ports },
      ]);
      latestNodes = nodes;
      return React.createElement(GraphCanvas, {
        nodes,
        edges: [],
        showToolbar: false,
        showMiniMap: false,
        renderMinimizedNodeContent: ({ node }) =>
          React.createElement("input", { "aria-label": `${node.label} inline`, defaultValue: "1" }),
        onNodesChange(nextNodes) {
          latestNodes = nextNodes;
          setNodes(nextNodes);
        },
      });
    }
    const fixture = render(React.createElement(Harness));
    expect(screen.queryByLabelText("B inline")).toBeNull();
    const input = screen.getByLabelText("A inline");
    expect(input.closest('[data-slot="workflow-node-header"]')).not.toBeNull();
    await act(async () => {
      fireEvent.pointerDown(input, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
      fireEvent.pointerMove(fixture.container, { clientX: 140, clientY: 90, pointerId: 1 });
      fireEvent.pointerUp(fixture.container, { clientX: 140, clientY: 90, pointerId: 1 });
    });
    expect(latestNodes[0]).toMatchObject({ x: 0, y: 0, minimized: true });
  });

  test("port cards host inline content that never drags the node", async () => {
    let latestNodes: GraphCanvasNodeData[] = [];
    function Harness() {
      const [nodes, setNodes] = React.useState<GraphCanvasNodeData[]>([
        { id: "a", label: "A", x: 0, y: 0, ...ports },
      ]);
      latestNodes = nodes;
      return React.createElement(GraphCanvas, {
        nodes,
        edges: [],
        showToolbar: false,
        showMiniMap: false,
        renderPortContent: ({ port, direction }) =>
          direction === "input"
            ? React.createElement("input", {
                "aria-label": `${port.label} name`,
                defaultValue: port.label,
              })
            : null,
        onNodesChange(nextNodes) {
          latestNodes = nextNodes;
          setNodes(nextNodes);
        },
      });
    }
    const fixture = render(React.createElement(Harness));
    const input = screen.getByLabelText("In name");
    expect(input.closest('[data-slot="graph-node-port-row"]')).not.toBeNull();
    expect(screen.queryByLabelText("Out name")).toBeNull();
    // The port button keeps its accessible name and stays a sibling of the content.
    expect(input.closest("button")).toBeNull();
    await act(async () => {
      fireEvent.pointerDown(input, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
      fireEvent.pointerMove(fixture.container, { clientX: 140, clientY: 90, pointerId: 1 });
      fireEvent.pointerUp(fixture.container, { clientX: 140, clientY: 90, pointerId: 1 });
    });
    expect(latestNodes[0]).toMatchObject({ x: 0, y: 0 });
  });

  test("a composed title and node menu items replace host overlays", async () => {
    let latestNodes: GraphCanvasNodeData[] = [];
    const selected: string[] = [];
    function Harness() {
      const [nodes, setNodes] = React.useState<GraphCanvasNodeData[]>([
        { id: "a", label: "A", x: 0, y: 0, ...ports },
        { id: "b", label: "B", x: 400, y: 0, ...ports },
      ]);
      latestNodes = nodes;
      return React.createElement(GraphCanvas, {
        nodes,
        edges: [],
        showToolbar: false,
        showMiniMap: false,
        renderNodeTitle: ({ node }) =>
          node.id === "a"
            ? React.createElement("input", { "aria-label": "Rename A", defaultValue: "A" })
            : undefined,
        getNodeMenuItems: (node) => [
          {
            id: "rename",
            label: `Rename ${node.label}`,
            onSelect: (target) => selected.push(target.id),
          },
        ],
        onNodesChange(nextNodes) {
          latestNodes = nextNodes;
          setNodes(nextNodes);
        },
      });
    }
    const fixture = render(React.createElement(Harness));
    const input = screen.getByLabelText("Rename A");
    expect(input.closest('[data-slot="graph-node-title"]')).not.toBeNull();
    // Node B keeps the default select button.
    expect(fixture.container.querySelectorAll('[data-slot="workflow-node-select"]')).toHaveLength(
      1,
    );
    await act(async () => {
      fireEvent.pointerDown(input, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
      fireEvent.pointerMove(fixture.container, { clientX: 140, clientY: 90, pointerId: 1 });
      fireEvent.pointerUp(fixture.container, { clientX: 140, clientY: 90, pointerId: 1 });
    });
    expect(latestNodes[0]).toMatchObject({ x: 0, y: 0 });

    const trigger = screen.getByLabelText("Open B menu");
    expect(trigger).not.toHaveProperty("disabled", true);
    await act(async () => {
      fireEvent.keyDown(trigger, { key: "Enter" });
    });
    await act(async () => {
      fireEvent.click(await screen.findByText("Rename B"));
    });
    expect(selected).toEqual(["b"]);
  });

  test("idle nodes draw no status indicator; a meaningful status does", () => {
    const { container, rerender } = render(
      React.createElement(GraphNode, { node: { id: "a", label: "A", status: "idle", ...ports } }),
    );
    expect(container.querySelector('[data-slot="graph-node-status-dot"]')).toBeNull();
    rerender(
      React.createElement(GraphNode, { node: { id: "a", label: "A", status: "error", ...ports } }),
    );
    expect(
      container.querySelector('[data-slot="graph-node-status-dot"]')?.getAttribute("data-tone"),
    ).toBe("error");
  });

  test("showCategory=false keeps the category chip off the node face unless an eyebrow is set", () => {
    const node = { id: "a", label: "A", kind: "math.double", category: "Math", ...ports };
    const { container, rerender } = render(React.createElement(GraphNode, { node }));
    expect(container.querySelector('[data-slot="graph-node-category"]')?.textContent).toBe("Math");
    rerender(React.createElement(GraphNode, { node, showCategory: false }));
    expect(container.querySelector('[data-slot="graph-node-category"]')).toBeNull();
    rerender(
      React.createElement(GraphNode, {
        node: { ...node, eyebrow: "Running" },
        showCategory: false,
      }),
    );
    expect(container.querySelector('[data-slot="graph-node-category"]')?.textContent).toBe(
      "Running",
    );
  });

  test("node width and the one-line minimized layout enter the single geometry model", () => {
    const node = { id: "a", label: "A", ...ports };
    const nodeWidth = () => 420;
    expect(getGraphEditorNodeSize(node, { nodeWidth }).width).toBe(420);
    expect(getGraphEditorNodeSize({ ...node, minimized: true }, { nodeWidth }).width).toBe(420);
    expect(getGraphEditorNodeSize(node, { nodeWidth: () => undefined })).toEqual(
      getGraphEditorNodeSize(node),
    );

    const minimized = { ...node, minimized: true };
    expect(getGraphEditorNodeSize(minimized, { minimizedLayout: "inline" }).height).toBe(36);
    expect(getGraphEditorNodePortCenterOffset(minimized, 0, { minimizedLayout: "inline" })).toBe(
      18,
    );
    // Each side spreads its own dots: two inputs at 12/24, one output centred at 18.
    const uneven = {
      ...minimized,
      inputs: [...ports.inputs, { id: "in2", label: "In 2" }],
    };
    const inline = { minimizedLayout: "inline" as const };
    expect(getGraphEditorNodePortCenterOffset(uneven, 0, inline, "input")).toBe(12);
    expect(getGraphEditorNodePortCenterOffset(uneven, 1, inline, "input")).toBe(24);
    expect(getGraphEditorNodePortCenterOffset(uneven, 0, inline, "output")).toBe(18);
    // The deprecated `stacked` layout no longer exists: minimized is always one line (#48).
    expect(getGraphEditorNodeSize(minimized)).toEqual(
      getGraphEditorNodeSize(minimized, { minimizedLayout: "stacked" }),
    );
    expect(getGraphEditorNodeSize(minimized).height).toBe(36);
  });

  test("GraphNode renders a minimized node as one line with edge port dots", () => {
    const { container } = render(
      React.createElement(GraphNode, {
        node: { id: "a", label: "A", minimized: true, ...ports },
        nodeWidth: () => 300,
      }),
    );
    const root = container.querySelector<HTMLElement>('[data-slot="workflow-node"]')!;
    expect(root.dataset.minimizedLayout).toBe("inline");
    expect(root.dataset.presentation).toBe("minimized");
    expect(root.style.width).toBe("300px");
    expect(root.style.height).toBe("36px");
    const portsLayer = container.querySelector<HTMLElement>(
      '[data-slot="workflow-node-minimized-ports"]',
    )!;
    expect(portsLayer.textContent).not.toContain("in");
    const dot = container.querySelector<HTMLElement>(
      '[data-slot="workflow-node-port"][data-port-direction="input"]',
    )!;
    // Centred at the modelled 18px anchor, placed inside the 1px border.
    expect(dot.style.top).toBe("17px");
  });
});
