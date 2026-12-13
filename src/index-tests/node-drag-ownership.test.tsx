// oxlint-disable no-await-in-loop -- pointer gestures are dispatched in order.
import {
  GraphCanvas,
  GraphNodeDragHandle,
  getGraphNodeDragOwnership,
  graphNodeDragAttribute,
  isGraphNodeContentTarget,
  isGraphNodeDragTarget,
  type GraphCanvasNodeData,
  type GraphEditorSelectionState,
} from "@moritzbrantner/graph-editor";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, test } from "vitest";

const fixtureRoots: HTMLElement[] = [];

afterEach(() => {
  cleanup();
  fixtureRoots.splice(0).forEach((root) => root.remove());
});

const ports = {
  inputs: [{ id: "in", label: "In" }],
  outputs: [{ id: "out", label: "Out" }],
};

function fixture(html: string) {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  fixtureRoots.push(root);
  return (selector: string) => root.querySelector(selector)!;
}

describe("node drag ownership contract", () => {
  test("the nearest marker wins and interactive elements never drag implicitly", () => {
    const q = fixture(`
      <div data-graph-node-drag="handle" id="shell">
        <span id="header-text">Title</span>
        <svg id="icon"><path id="icon-path" /></svg>
        <button id="plain-button">Menu</button>
        <button id="grip-button" data-graph-node-drag="handle"><span id="grip-label">A</span></button>
        <div role="slider" id="slider"></div>
        <div contenteditable="true" id="editable"><b id="editable-bold">x</b></div>
        <div contenteditable="false" id="not-editable">fixed</div>
        <label id="label"><span id="label-text">Name</span></label>
        <div data-graph-node-drag="none" id="body">
          <p id="body-text">Selectable</p>
          <input id="body-input" />
          <div data-graph-node-drag="handle" id="body-grip">
            <span id="grip-text">::</span>
            <input type="checkbox" id="grip-checkbox" />
          </div>
        </div>
      </div>
      <span id="outside">outside</span>
    `);

    expect(getGraphNodeDragOwnership(q("#shell"))).toBe("handle");
    expect(getGraphNodeDragOwnership(q("#header-text"))).toBe("handle");
    expect(getGraphNodeDragOwnership(q("#icon-path"))).toBe("handle");
    expect(getGraphNodeDragOwnership(q("#plain-button"))).toBe("none");
    expect(getGraphNodeDragOwnership(q("#grip-label"))).toBe("handle");
    expect(getGraphNodeDragOwnership(q("#slider"))).toBe("none");
    expect(getGraphNodeDragOwnership(q("#editable-bold"))).toBe("none");
    expect(getGraphNodeDragOwnership(q("#not-editable"))).toBe("handle");
    expect(getGraphNodeDragOwnership(q("#label-text"))).toBe("none");
    expect(getGraphNodeDragOwnership(q("#body-text"))).toBe("none");
    expect(getGraphNodeDragOwnership(q("#body-input"))).toBe("none");
    expect(getGraphNodeDragOwnership(q("#grip-text"))).toBe("handle");
    expect(getGraphNodeDragOwnership(q("#grip-checkbox"))).toBe("none");
    expect(getGraphNodeDragOwnership(q("#outside"))).toBe("none");
    expect(getGraphNodeDragOwnership(null)).toBe("none");
    expect(isGraphNodeDragTarget(q("#header-text"))).toBe(true);

    // Body content owns its keys; generic node chrome does not.
    expect(isGraphNodeContentTarget(q("#body-input"))).toBe(true);
    expect(isGraphNodeContentTarget(q("#grip-checkbox"))).toBe(true);
    expect(isGraphNodeContentTarget(q("#plain-button"))).toBe(false);
  });

  test("GraphNodeDragHandle declares a touch-ready drag surface", () => {
    render(React.createElement(GraphNodeDragHandle, { "aria-hidden": true }, "::"));
    const handle = document.querySelector<HTMLElement>("[data-slot='graph-node-drag-handle']")!;
    expect(handle.getAttribute(graphNodeDragAttribute)).toBe("handle");
    expect(handle.className).toContain("touch-none");
    expect(handle.className).toContain("select-none");
  });
});

describe("GraphCanvas node drag ownership", () => {
  function renderCanvas(props: Partial<React.ComponentProps<typeof GraphCanvas>> = {}) {
    const state = {
      nodes: [] as GraphCanvasNodeData[],
      selection: { nodeIds: [], edgeIds: [] } as GraphEditorSelectionState,
      toggled: 0,
      clicked: 0,
    };

    function Harness() {
      const [nodes, setNodes] = React.useState<GraphCanvasNodeData[]>([
        { id: "a", label: "A", x: 0, y: 0, ...ports },
        { id: "b", label: "B", x: 400, y: 0, ...ports },
      ]);
      const [selection, setSelection] = React.useState<GraphEditorSelectionState>({
        nodeIds: [],
        edgeIds: [],
      });
      state.nodes = nodes;
      state.selection = selection;
      return React.createElement(GraphCanvas, {
        nodes,
        edges: [],
        selectedNodeIds: selection.nodeIds,
        selectedEdgeIds: selection.edgeIds,
        showToolbar: false,
        showMiniMap: false,
        getNodeBodyHeight: () => 72,
        renderNodeBody: ({ node }) =>
          React.createElement(
            "div",
            null,
            React.createElement("p", null, `${node.label} notes`),
            React.createElement("input", {
              type: "checkbox",
              "aria-label": `${node.label} enabled`,
              onChange: () => {
                state.toggled += 1;
              },
            }),
            React.createElement(
              "select",
              { "aria-label": `${node.label} mode`, defaultValue: "a" },
              React.createElement("option", { value: "a" }, "a"),
              React.createElement("option", { value: "b" }, "b"),
            ),
            React.createElement(
              "button",
              {
                type: "button",
                onClick: () => {
                  state.clicked += 1;
                },
              },
              `${node.label} run`,
            ),
            React.createElement(GraphNodeDragHandle, { "aria-label": `${node.label} grip` }, "::"),
          ),
        onNodesChange(nextNodes) {
          state.nodes = nextNodes;
          setNodes(nextNodes);
        },
        onSelectionStateChange(next) {
          state.selection = next;
          setSelection(next);
        },
        ...props,
      });
    }

    const result = render(React.createElement(Harness));
    const surface = result.container.querySelector<HTMLElement>(
      "[data-slot='workflow-builder-surface']",
    )!;
    const press = async (target: Element, pointerType = "mouse") => {
      await act(async () => {
        fireEvent.pointerDown(target, {
          clientX: 10,
          clientY: 10,
          button: 0,
          pointerId: 1,
          pointerType,
        });
        fireEvent.pointerMove(surface, { clientX: 130, clientY: 70, pointerId: 1, pointerType });
        // Dragged positions are reported once per frame.
        await new Promise((resolve) => setTimeout(resolve, 40));
        fireEvent.pointerUp(surface, { clientX: 130, clientY: 70, pointerId: 1, pointerType });
      });
    };
    return { ...result, state, surface, press };
  }

  test("pressing and dragging body controls and text never moves the node", async () => {
    const { state, press } = renderCanvas();

    for (const target of [
      screen.getByText("A notes"),
      screen.getByLabelText("A enabled"),
      screen.getByLabelText("A mode"),
      screen.getByRole("button", { name: "A run" }),
      screen.getByLabelText("A mode").querySelector("option[value='b']")!,
    ]) {
      await press(target);
      expect(state.nodes[0]).toMatchObject({ x: 0, y: 0 });
    }

    // The controls themselves behave normally.
    fireEvent.click(screen.getByLabelText("A enabled"));
    fireEvent.click(screen.getByRole("button", { name: "A run" }));
    fireEvent.change(screen.getByLabelText("A mode"), { target: { value: "b" } });
    expect(state.toggled).toBe(1);
    expect(state.clicked).toBe(1);
    expect((screen.getByLabelText("A mode") as HTMLSelectElement).value).toBe("b");
    expect(state.nodes[0]).toMatchObject({ x: 0, y: 0 });
  });

  test("selection follows a body press while only the drag surface starts a drag", async () => {
    const { state, press } = renderCanvas();

    await press(screen.getByLabelText("B enabled"));
    expect(state.selection.nodeIds).toEqual(["b"]);
    expect(state.nodes[1]).toMatchObject({ x: 400, y: 0 });

    // The default title button is a declared drag surface.
    await press(screen.getByRole("button", { name: "A" }));
    expect(state.selection.nodeIds).toEqual(["a"]);
    expect(state.nodes[0]).toMatchObject({ x: 120, y: 60 });
  });

  test("a declared grip inside the body and the header drag with mouse and touch", async () => {
    const { state, press, container } = renderCanvas();

    await press(screen.getByLabelText("A grip"));
    expect(state.nodes[0]).toMatchObject({ x: 120, y: 60 });

    const headerB = container.querySelector(
      "[data-node-id='b'] [data-slot='workflow-node-header']",
    )!;
    await press(headerB, "touch");
    expect(state.nodes[1]).toMatchObject({ x: 520, y: 60 });
  });

  test("drag surfaces take touch drags; body content keeps native touch and text selection", () => {
    const { container } = renderCanvas();
    const header = container.querySelector<HTMLElement>(
      "[data-node-id='a'] [data-slot='workflow-node-header']",
    )!;
    const portArea = container.querySelector<HTMLElement>(
      "[data-node-id='a'] [data-slot='workflow-node-ports']",
    )!;
    const body = container.querySelector<HTMLElement>(
      "[data-node-id='a'] [data-slot='graph-node-body']",
    )!;
    expect(header.className).toContain("touch-none");
    expect(header.className).toContain("select-none");
    expect(portArea.className).toContain("touch-none");
    expect(body.getAttribute(graphNodeDragAttribute)).toBe("none");
    expect(body.className).not.toContain("touch-none");
    expect(body.className).not.toContain("select-none");
  });

  test("read-only canvases keep native touch panning over nodes", () => {
    const { container } = renderCanvas({ readOnly: true });
    const header = container.querySelector<HTMLElement>(
      "[data-node-id='a'] [data-slot='workflow-node-header']",
    )!;
    expect(header.className).not.toContain("touch-none");
  });

  test("graph shortcuts ignore keys on body controls but keep working on node chrome", async () => {
    const { state } = renderCanvas();
    const run = screen.getByRole("button", { name: "A run" });
    await act(async () => {
      fireEvent.pointerDown(run, { button: 0, pointerId: 1 });
      fireEvent.pointerUp(run, { button: 0, pointerId: 1 });
    });
    expect(state.selection.nodeIds).toEqual(["a"]);

    await act(async () => {
      fireEvent.keyDown(run, { key: "ArrowRight", shiftKey: true });
      fireEvent.keyDown(run, { key: "Delete" });
      fireEvent.keyDown(screen.getByLabelText("A enabled"), { key: "ArrowDown", shiftKey: true });
      fireEvent.keyDown(run, { key: "Escape" });
    });
    expect(state.nodes).toHaveLength(2);
    expect(state.nodes[0]).toMatchObject({ x: 0, y: 0 });
    expect(state.selection.nodeIds).toEqual(["a"]);

    // Keyboard movement from the node's own select button still nudges the node.
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("button", { name: "A" }), {
        key: "ArrowRight",
        shiftKey: true,
      });
    });
    expect(state.nodes[0]).toMatchObject({ x: 10, y: 0 });
  });
});
