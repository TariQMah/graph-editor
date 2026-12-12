// oxlint-disable no-await-in-loop -- gestures and scenarios run strictly in sequence
import * as React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";

import {
  GraphCanvas,
  createGraphCanvasWorkCounters,
  createGraphEditorSpatialIndex,
  diffGraphCanvasWorkCounters,
  graphCanvasWorkCounterNames,
  planGraphCanvasEdgeRender,
  planGraphCanvasNodeRender,
  resetGraphCanvasWorkCounters,
  resolveGraphCanvasVirtualization,
  type GraphCanvasEdge,
  type GraphCanvasNodeData,
  type GraphCanvasViewport,
  type GraphCanvasWorkCounters,
} from "@moritzbrantner/graph-editor";

import {
  createLargeGraphEdges,
  createLargeGraphNodes,
  largeGraphFixtureSizes,
  type LargeGraphFixtureSize,
} from "../../examples/workbench/src/large-graph-fixtures";

/**
 * Deterministic work ratchets for GraphCanvas. Each fixture size runs the same named scenario
 * sequence; the work each scenario adds is compared to the versioned baseline in
 * `__baselines__/graph-canvas-work.<size>.json`. Any change to the counts fails until the baseline is
 * regenerated (`bunx vitest run -u src/index-tests/canvas-work-counters.test.ts`) and the diff is reviewed: higher counts are regressions to
 * justify, lower counts lock in improvements. Structural ceilings below fail regardless of the
 * baseline.
 */

const surfaceSize = { width: 1200, height: 640 };
const minZoom = 0.1;

type Driver = {
  setViewport: (viewport: GraphCanvasViewport) => void;
  rerender: () => void;
};

function Harness({
  nodes: initialNodes,
  edges: initialEdges,
  counters,
  driver,
}: {
  nodes: GraphCanvasNodeData[];
  edges: GraphCanvasEdge[];
  counters: GraphCanvasWorkCounters;
  driver: { current: Driver | null };
}) {
  const [nodes, setNodes] = React.useState(initialNodes);
  const [edges, setEdges] = React.useState(initialEdges);
  const [viewport, setViewport] = React.useState<GraphCanvasViewport>({ x: 0, y: 0, zoom: 1 });
  const [selectedNodeIds, setSelectedNodeIds] = React.useState<string[]>([]);
  const [selectedEdgeIds, setSelectedEdgeIds] = React.useState<string[]>([]);
  const [, setTick] = React.useState(0);
  driver.current = { setViewport, rerender: () => setTick((tick) => tick + 1) };
  // Inline callbacks and objects on purpose: hosts commonly pass them, and an idle re-render must
  // still do no canvas work.
  return React.createElement(GraphCanvas, {
    nodes,
    edges,
    onNodesChange: setNodes,
    onEdgesChange: setEdges,
    viewport,
    onViewportChange: setViewport,
    selectedNodeIds,
    selectedEdgeIds,
    onSelectionStateChange: (selection) => {
      setSelectedNodeIds([...selection.nodeIds]);
      setSelectedEdgeIds([...selection.edgeIds]);
    },
    canvasSize: { ...surfaceSize },
    minZoom,
    showToolbar: false,
    showMiniMap: false,
    workCounters: counters,
  });
}

async function nextFrame() {
  await act(async () => {
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
  });
}

type ScenarioContext = {
  container: HTMLElement;
  driver: Driver;
  surface: () => HTMLElement;
  canvas: () => HTMLElement;
  node: (id: string) => HTMLElement;
};

/** Named representative scenarios, run in this order on one mounted canvas. */
const scenarios: Record<string, (context: ScenarioContext) => Promise<void> | void> = {
  // Quiescent: host re-renders with equal data must not re-plan, re-index, or re-measure.
  idle(context) {
    for (let step = 0; step < 3; step += 1) {
      act(() => context.driver.rerender());
    }
  },
  // Active: a pointer pan of 8 steps.
  pan(context) {
    const surface = context.surface();
    act(() => {
      fireEvent.pointerDown(surface, { button: 0, clientX: 600, clientY: 320, pointerId: 1 });
    });
    for (let step = 1; step <= 8; step += 1) {
      act(() => {
        fireEvent.pointerMove(surface, { clientX: 600 - step * 60, clientY: 320, pointerId: 1 });
      });
    }
    act(() => {
      fireEvent.pointerUp(surface, { clientX: 120, clientY: 320, pointerId: 1 });
    });
    act(() => context.driver.setViewport({ x: 0, y: 0, zoom: 1 }));
  },
  // Active: four ctrl+wheel zoom-out steps, then back to the origin.
  zoom(context) {
    const surface = context.surface();
    for (let step = 0; step < 4; step += 1) {
      act(() => {
        fireEvent.wheel(surface, { deltaY: 100, ctrlKey: true, clientX: 600, clientY: 320 });
      });
    }
    act(() => context.driver.setViewport({ x: 0, y: 0, zoom: 1 }));
  },
  // Active: directional keyboard navigation around a 2x2 block of nodes.
  navigate(context) {
    const node = context.node("n1");
    act(() => {
      fireEvent.pointerDown(node, { button: 0, clientX: 520, clientY: 20, pointerId: 1 });
    });
    act(() => {
      fireEvent.pointerUp(context.surface(), { clientX: 520, clientY: 20, pointerId: 1 });
    });
    for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
      act(() => {
        fireEvent.keyDown(context.canvas(), { key });
      });
    }
  },
  // Active: dragging one node six steps; each frame commits the moved nodes.
  async drag(context) {
    const node = context.node("n1");
    const surface = context.surface();
    act(() => {
      fireEvent.pointerDown(node, { button: 0, clientX: 520, clientY: 20, pointerId: 1 });
    });
    for (let step = 1; step <= 6; step += 1) {
      act(() => {
        fireEvent.pointerMove(surface, { clientX: 520 + step * 7, clientY: 20 + step * 11 });
      });
      await nextFrame();
    }
    act(() => {
      fireEvent.pointerUp(surface, { clientX: 562, clientY: 86, pointerId: 1 });
    });
    await nextFrame();
  },
  // Active: a shift-marquee over the top-left of the viewport.
  marquee(context) {
    const surface = context.surface();
    act(() => {
      fireEvent.pointerDown(surface, { button: 0, shiftKey: true, clientX: 250, clientY: 140 });
    });
    act(() => {
      fireEvent.pointerMove(surface, { clientX: 1100, clientY: 600 });
    });
    act(() => {
      fireEvent.pointerUp(surface, { clientX: 1100, clientY: 600 });
    });
  },
  // Bounded stress: minimum zoom shows the most of the document, then two host-driven pans.
  stress(context) {
    act(() => context.driver.setViewport({ x: 0, y: 0, zoom: minZoom }));
    act(() => context.driver.setViewport({ x: -600, y: 0, zoom: minZoom }));
    act(() => context.driver.setViewport({ x: -1200, y: -300, zoom: minZoom }));
  },
};

type ScenarioWork = Record<string, GraphCanvasWorkCounters>;

async function runScenarios(size: LargeGraphFixtureSize): Promise<ScenarioWork> {
  const { nodes, edges } = largeGraphFixtureSizes[size];
  const counters = createGraphCanvasWorkCounters();
  const driver: { current: Driver | null } = { current: null };
  const work: ScenarioWork = {};
  const fixture = render(
    React.createElement(Harness, {
      nodes: createLargeGraphNodes(nodes),
      edges: createLargeGraphEdges(nodes, edges),
      counters,
      driver,
    }),
  );
  work.mount = { ...counters };
  const context: ScenarioContext = {
    container: fixture.container,
    driver: {
      setViewport: (viewport) => driver.current!.setViewport(viewport),
      rerender: () => driver.current!.rerender(),
    },
    surface: () =>
      fixture.container.querySelector<HTMLElement>('[data-slot="workflow-builder-surface"]')!,
    canvas: () => fixture.container.querySelector<HTMLElement>('[data-slot="workflow-builder"]')!,
    node: (id) => fixture.container.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!,
  };
  for (const [name, run] of Object.entries(scenarios)) {
    const before = { ...counters };
    await run(context);
    work[name] = diffGraphCanvasWorkCounters(counters, before);
  }
  cleanup();
  return work;
}

function compact(counters: GraphCanvasWorkCounters) {
  return Object.fromEntries(
    graphCanvasWorkCounterNames.flatMap((name) => (counters[name] ? [[name, counters[name]]] : [])),
  );
}

let clientWidth: PropertyDescriptor | undefined;
let clientHeight: PropertyDescriptor | undefined;

beforeAll(() => {
  clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
  clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => surfaceSize.width,
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => surfaceSize.height,
  });
});

afterAll(() => {
  if (clientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
  if (clientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", clientHeight);
});

afterEach(() => cleanup());

describe("GraphCanvas work counters", () => {
  test("create, reset, and diff counters", () => {
    const counters = createGraphCanvasWorkCounters();
    expect(Object.keys(counters)).toEqual([...graphCanvasWorkCounterNames]);
    expect(Object.values(counters).every((value) => value === 0)).toBe(true);
    counters.nodeScans = 3;
    const before = { ...counters };
    counters.nodeScans = 5;
    expect(diffGraphCanvasWorkCounters(counters, before).nodeScans).toBe(2);
    resetGraphCanvasWorkCounters(counters);
    expect(counters.nodeScans).toBe(0);
  });

  test("id lookups resolve pinned nodes and edges like the document pass", () => {
    const nodes = createLargeGraphNodes(600);
    const edges = createLargeGraphEdges(600);
    const nodeIndex = createGraphEditorSpatialIndex(
      { nodes, edges: [] },
      { getNodeBounds: (node) => ({ x: node.x, y: node.y, width: 248, height: 124 }) },
    );
    const nodeInput = {
      nodes,
      hiddenNodeIds: new Set(["n599"]),
      index: nodeIndex,
      visibleBounds: { x: 0, y: 0, ...surfaceSize },
      zoom: 1,
      virtualization: resolveGraphCanvasVirtualization(undefined),
      pinnedNodeIds: ["n598", "n598", "n599", "missing", "n0"],
    };
    const scanned = planGraphCanvasNodeRender(nodeInput);
    const looked = planGraphCanvasNodeRender({
      ...nodeInput,
      nodeIds: new Map(nodes.map((node) => [node.id, node])),
    });
    expect(looked.stats).toEqual(scanned.stats);
    expect(looked.stats.pinnedOutsideViewport).toBe(1);
    expect([...looked.renderedNodeIds!].sort()).toEqual([...scanned.renderedNodeIds!].sort());

    const edgeIndex = createGraphEditorSpatialIndex(
      { nodes: [], edges: [] },
      { getNodeBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }) },
    );
    const edgeInput = {
      edges,
      index: edgeIndex,
      queryBounds: { x: 0, y: 0, width: 10, height: 10 },
      pinnedEdgeIds: ["e7", "e7", "missing"],
    };
    const edgeScan = planGraphCanvasEdgeRender(edgeInput);
    const edgeLookup = planGraphCanvasEdgeRender({
      ...edgeInput,
      edgeIds: new Set(edges.map((edge) => edge.id)),
    });
    expect(edgeLookup.stats).toEqual(edgeScan.stats);
    expect([...edgeLookup.renderedEdgeIds!]).toEqual(["e7"]);
  });

  for (const size of Object.keys(largeGraphFixtureSizes) as LargeGraphFixtureSize[]) {
    const { nodes, edges } = largeGraphFixtureSizes[size];
    test(`${size} (${nodes} nodes / ${edges} edges) matches its baseline and ceilings`, async () => {
      const work = await runScenarios(size);
      const baseline = {
        nodes,
        edges,
        scenarios: Object.fromEntries(
          Object.entries(work).map(([name, counters]) => [name, compact(counters)]),
        ),
      };
      await expect(`${JSON.stringify(baseline, null, 2)}\n`).toMatchFileSnapshot(
        `./__baselines__/graph-canvas-work.${size}.json`,
      );
      const culled = nodes > 500;

      // Quiescent: an idle host re-render does no canvas work at all.
      expect(compact(work.idle!)).toEqual({});

      for (const name of ["pan", "zoom", "navigate", "drag", "marquee", "stress"]) {
        // No interaction rebuilds an index; geometry moves update it incrementally.
        expect(work[name]!.nodeIndexBuilds, name).toBe(0);
        expect(work[name]!.edgeIndexBuilds, name).toBe(0);
        // GraphCanvas never measures ports in the DOM unless asked to.
        expect(work[name]!.portMeasurements, name).toBe(0);
      }
      // Panning and zooming never touch node geometry.
      expect(work.pan!.nodeIndexUpdates + work.zoom!.nodeIndexUpdates).toBe(0);

      const perPlan = (scenario: GraphCanvasWorkCounters, key: keyof GraphCanvasWorkCounters) =>
        scenario[key] / Math.max(scenario.nodePlans, 1);
      if (culled) {
        // At zoom 1 the rendered and tested nodes are bounded by the viewport, not the document.
        expect(perPlan(work.pan!, "nodesRendered")).toBeLessThan(120);
        expect(perPlan(work.pan!, "nodeCandidates")).toBeLessThan(200);
        expect(work.pan!.edgeGeometry / Math.max(work.pan!.edgePlans, 1)).toBeLessThan(300);
        // Bounded stress: minimum zoom stays well below rendering the whole document.
        expect(perPlan(work.stress!, "nodesRendered")).toBeLessThan(1_800);
      } else {
        // Without culling the viewport never re-plans, and every plan renders every node.
        expect(work.pan!.nodePlans).toBe(0);
        expect(perPlan(work.zoom!, "nodesRendered")).toBe(nodes);
      }
      // Index-backed interactions visit a neighbourhood, not the document.
      expect(work.drag!.snapQueries).toBeGreaterThan(0);
      expect(work.drag!.snapCandidates / work.drag!.snapQueries).toBeLessThan(32);
      expect(work.navigate!.navigationQueries).toBe(4);
      expect(work.navigate!.navigationCandidates / 4).toBeLessThan(64);
      expect(work.marquee!.marqueeQueries).toBe(1);
      expect(work.marquee!.marqueeCandidates).toBeLessThan(100);
    }, 120_000);
  }
});
