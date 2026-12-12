import * as React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  GraphCanvas,
  GraphWorkbench,
  type GraphCanvasEdge,
  type GraphCanvasNodeData,
  type GraphCanvasViewport,
  type GraphEditorDocument,
} from "@moritzbrantner/graph-editor";

// Render counters for the regions that must not rerender on fast pointer updates. Each mock
// renders the real component, so behavior is unchanged.
const renders = vi.hoisted(() => ({
  toolbar: 0,
  minimap: 0,
  node: 0,
  palette: 0,
  inspector: 0,
}));

vi.mock("../react/graph-canvas/components/GraphCanvasToolbar", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../react/graph-canvas/components/GraphCanvasToolbar")>();
  return {
    ...actual,
    GraphCanvasToolbar: (props: React.ComponentProps<typeof actual.GraphCanvasToolbar>) => {
      renders.toolbar += 1;
      return <actual.GraphCanvasToolbar {...props} />;
    },
  };
});
vi.mock("../react/graph-canvas/components/GraphCanvasMiniMap", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../react/graph-canvas/components/GraphCanvasMiniMap")>();
  return {
    ...actual,
    GraphCanvasMiniMap: (props: React.ComponentProps<typeof actual.GraphCanvasMiniMap>) => {
      renders.minimap += 1;
      return <actual.GraphCanvasMiniMap {...props} />;
    },
  };
});
vi.mock("../react/graph-canvas/components/GraphCanvasNode", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../react/graph-canvas/components/GraphCanvasNode")>();
  const Node = actual.GraphCanvasNode;
  return {
    ...actual,
    GraphCanvasNode: React.memo(function CountedGraphCanvasNode(
      props: React.ComponentProps<typeof Node>,
    ) {
      renders.node += 1;
      return <Node {...props} />;
    }),
  };
});
vi.mock("../react/workbench/components/GraphWorkbenchPalette", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../react/workbench/components/GraphWorkbenchPalette")>();
  return {
    ...actual,
    GraphWorkbenchPalette: (props: React.ComponentProps<typeof actual.GraphWorkbenchPalette>) => {
      renders.palette += 1;
      return <actual.GraphWorkbenchPalette {...props} />;
    },
  };
});
vi.mock("../react/workbench/components/GraphWorkbenchInspector", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../react/workbench/components/GraphWorkbenchInspector")>();
  return {
    ...actual,
    GraphWorkbenchInspector: (
      props: React.ComponentProps<typeof actual.GraphWorkbenchInspector>,
    ) => {
      renders.inspector += 1;
      return <actual.GraphWorkbenchInspector {...props} />;
    },
  };
});

const nodes: GraphCanvasNodeData[] = [
  {
    id: "source",
    label: "Source",
    x: 0,
    y: 0,
    outputs: [{ id: "out", label: "Out" }],
  },
  {
    id: "target",
    label: "Target",
    x: 400,
    y: 0,
    inputs: [{ id: "in", label: "In" }],
  },
  { id: "idle", label: "Idle", x: 0, y: 400 },
];
const edges: GraphCanvasEdge[] = [];

function snapshot() {
  return { ...renders };
}

function surfaceOf(container: HTMLElement) {
  return container.querySelector<HTMLElement>("[data-slot='workflow-builder-surface']")!;
}

function viewportOf(container: HTMLElement) {
  return container.querySelector<HTMLElement>("[data-slot='workflow-builder-viewport']")!;
}

function moveSteps(target: HTMLElement, from: { x: number; y: number }, steps: number) {
  for (let step = 1; step <= steps; step += 1) {
    fireEvent.pointerMove(target, {
      clientX: from.x + step * 12,
      clientY: from.y + step * 6,
      pointerId: 1,
    });
  }
}

afterEach(() => {
  cleanup();
});

describe("GraphCanvas interaction update domains", () => {
  test("panning an uncontrolled canvas rerenders only the viewport layer", () => {
    const onViewportChange = vi.fn();
    const { container } = render(
      <GraphCanvas nodes={nodes} edges={edges} onViewportChange={onViewportChange} />,
    );
    const surface = surfaceOf(container);
    const before = snapshot();

    fireEvent.pointerDown(surface, { clientX: 100, clientY: 100, button: 0, pointerId: 1 });
    moveSteps(surface, { x: 100, y: 100 }, 8);
    fireEvent.pointerUp(surface, { clientX: 196, clientY: 148, pointerId: 1 });

    expect(onViewportChange).toHaveBeenCalledTimes(8);
    expect(viewportOf(container).style.transform).toBe("translate(96px, 48px) scale(1)");
    expect(snapshot()).toEqual(before);
  });

  test("marquee pointer moves rerender only the marquee overlay", () => {
    const onSelectionStateChange = vi.fn();
    const { container } = render(
      <GraphCanvas nodes={nodes} edges={edges} onSelectionStateChange={onSelectionStateChange} />,
    );
    const surface = surfaceOf(container);
    const before = snapshot();

    fireEvent.pointerDown(surface, {
      clientX: 2,
      clientY: 2,
      button: 0,
      shiftKey: true,
      pointerId: 1,
    });
    moveSteps(surface, { x: 2, y: 2 }, 10);
    const marquee = container.querySelector<HTMLElement>("[data-slot='workflow-builder-marquee']");
    expect(marquee?.style.width).toBe("120px");
    expect(snapshot()).toEqual(before);

    fireEvent.pointerUp(surface, { clientX: 122, clientY: 62, pointerId: 1 });
    expect(container.querySelector("[data-slot='workflow-builder-marquee']")).toBeNull();
    expect(onSelectionStateChange).toHaveBeenCalledTimes(1);
    expect(onSelectionStateChange.mock.calls[0]![0].nodeIds).toEqual(["source"]);
  });

  test("connection drag pointer moves redraw only the preview path", () => {
    const onConnectionCancel = vi.fn();
    const { container } = render(
      <GraphCanvas nodes={nodes} edges={edges} onConnectionCancel={onConnectionCancel} />,
    );
    const surface = surfaceOf(container);
    const output = container.querySelector<HTMLElement>(
      "[data-slot='workflow-node-port'][data-port-direction='output']",
    )!;

    fireEvent.pointerDown(output, { clientX: 240, clientY: 60, button: 0, pointerId: 1 });
    const preview = () =>
      container
        .querySelector("[data-slot='workflow-builder-connection-preview']")
        ?.getAttribute("d");
    const firstPath = preview();
    expect(firstPath).toBeTruthy();
    const before = snapshot();

    moveSteps(surface, { x: 240, y: 60 }, 10);
    expect(preview()).not.toBe(firstPath);
    expect(snapshot()).toEqual(before);

    fireEvent.pointerUp(surface, { clientX: 360, clientY: 120, pointerId: 1 });
    expect(preview()).toBeUndefined();
    expect(onConnectionCancel).toHaveBeenCalledTimes(1);
  });

  test("a controlled viewport follows the host through the same transition", () => {
    const commits: GraphCanvasViewport[] = [];
    function Host() {
      const [viewport, setViewport] = React.useState<GraphCanvasViewport>({
        x: 10,
        y: 10,
        zoom: 1,
      });
      return (
        <GraphCanvas
          nodes={nodes}
          edges={edges}
          viewport={viewport}
          onViewportChange={(next) => {
            commits.push(next);
            // The host clamps x; the canvas must render the host's value, not its own.
            setViewport({ ...next, x: Math.min(next.x, 50) });
          }}
        />
      );
    }
    const { container } = render(<Host />);
    const surface = surfaceOf(container);

    fireEvent.pointerDown(surface, { clientX: 100, clientY: 100, button: 0, pointerId: 1 });
    moveSteps(surface, { x: 100, y: 100 }, 8);
    fireEvent.pointerUp(surface, { clientX: 196, clientY: 148, pointerId: 1 });

    expect(commits.at(-1)).toEqual({ x: 106, y: 58, zoom: 1 });
    expect(viewportOf(container).style.transform).toBe("translate(50px, 58px) scale(1)");

    fireEvent.click(container.querySelector("button[aria-label='Zoom in']")!);
    expect(viewportOf(container).style.transform).toMatch(/scale\(1\.1/);
  });
});

type WorkbenchNodeData = Record<string, never>;

const workbenchTemplates = [{ id: "t", label: "Template", categoryPath: ["Basic"] }];

const workbenchDocument: GraphEditorDocument<WorkbenchNodeData> = {
  nodes: [
    { id: "a", label: "Alpha", x: 0, y: 0, outputs: [{ id: "out", label: "Out" }] },
    { id: "b", label: "Beta", x: 400, y: 0, inputs: [{ id: "in", label: "In" }] },
  ],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
};

describe("GraphWorkbench region boundaries", () => {
  test("canvas pan and node drag frames do not rerender the palette or inspector", async () => {
    function App() {
      const [document, setDocument] = React.useState(workbenchDocument);
      return (
        <GraphWorkbench
          document={document}
          onDocumentChange={setDocument}
          nodeTemplates={workbenchTemplates}
        />
      );
    }
    const { container } = render(<App />);
    const surface = surfaceOf(container);
    const transform = () => viewportOf(container).style.transform;

    const beforePan = snapshot();
    fireEvent.pointerDown(surface, { clientX: 300, clientY: 300, button: 0, pointerId: 1 });
    moveSteps(surface, { x: 300, y: 300 }, 6);
    fireEvent.pointerUp(surface, { clientX: 372, clientY: 336, pointerId: 1 });
    expect(transform()).toBe("translate(72px, 36px) scale(1)");
    const afterPan = snapshot();
    expect(afterPan.palette).toBe(beforePan.palette);
    expect(afterPan.inspector).toBe(beforePan.inspector);

    const node = container.querySelector<HTMLElement>(
      "[data-slot='workflow-builder-node'][data-node-id='a']",
    )!;
    fireEvent.pointerDown(node, { clientX: 100, clientY: 20, button: 0, pointerId: 1 });
    const afterSelect = snapshot();
    moveSteps(surface, { x: 100, y: 20 }, 6);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    fireEvent.pointerUp(surface, { clientX: 172, clientY: 56, pointerId: 1 });
    expect(node.style.left).not.toBe("0px");
    // The palette shows templates only; dragging a node never rerenders it.
    expect(snapshot().palette).toBe(afterSelect.palette);
  });
});
