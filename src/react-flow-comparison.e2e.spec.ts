// oxlint-disable no-await-in-loop -- gestures run strictly in sequence, pane by pane
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";

import type { ComparisonModel } from "../examples/workbench/src/react-flow-comparison/comparison-fixture";

/**
 * GraphCanvas against a pinned React Flow reference (#56), side by side on the comparison page.
 * Each step performs the same physical gesture in both panes and asserts each pane's published
 * model against that library's own expected outcome; neither library is the oracle of the other.
 * A step whose two expectations differ is a divergence and carries a classification. The
 * divergence list must match `docs/react-flow-comparison.md`. Wall-clock timings are attached as
 * informational evidence only.
 */

const paneNames = ["GraphCanvas", "React Flow"] as const;
type PaneName = (typeof paneNames)[number];
type Point = { x: number; y: number };
type Classification = "graph-editor defect" | "intentional product choice";

type Pane = {
  name: PaneName;
  region: Locator;
  /** The transformed layer whose top-left corner is the graph origin. */
  layer: Locator;
  header: (nodeId: string) => Locator;
  edge: (edgeId: string) => Locator;
  /** Where a pointer grabs the target end of a (selected) edge to rewire it. */
  rewireTargetPoint: (edgeId: string) => Promise<Point>;
  /** Gesture feedback that must be gone once a gesture ends (marquee, connection preview). */
  feedback: Locator;
  port: (label: string) => Locator;
  /** Focuses the pane without changing its model. */
  focus: () => Promise<void>;
};

function getPanes(page: Page): Record<PaneName, Pane> {
  const graphCanvas = page.getByRole("region", { name: "GraphCanvas" });
  const reactFlow = page.getByRole("region", { name: "React Flow" });
  return {
    GraphCanvas: {
      name: "GraphCanvas",
      region: graphCanvas,
      layer: graphCanvas.locator("[data-slot='workflow-builder-viewport']"),
      header: (nodeId) =>
        graphCanvas.locator(
          `[data-slot='workflow-builder-node'][data-node-id='${nodeId}'] [data-slot='workflow-node-header']`,
        ),
      edge: (edgeId) =>
        graphCanvas.locator(
          `[data-slot='workflow-builder-edge-hit'][aria-label='Connection ${edgeId}']`,
        ),
      rewireTargetPoint: (edgeId) =>
        uncoveredPoint(graphCanvas.getByLabel(`Rewire target for connection ${edgeId}`)),
      feedback: graphCanvas.locator(
        "[data-slot='workflow-builder-marquee'], [data-slot='workflow-builder-connection-preview']",
      ),
      port: (label) => graphCanvas.getByLabel(label, { exact: true }),
      focus: () => graphCanvas.locator("[data-slot='workflow-builder']").focus(),
    },
    "React Flow": {
      name: "React Flow",
      region: reactFlow,
      layer: reactFlow.locator(".react-flow__viewport"),
      header: (nodeId) =>
        reactFlow.locator(`.react-flow__node[data-id='${nodeId}'] [data-comparison-node-header]`),
      edge: (edgeId) => reactFlow.locator(`[data-testid='rf__edge-${edgeId}'] path`).first(),
      rewireTargetPoint: (edgeId) =>
        uncoveredPoint(
          reactFlow.locator(`[data-testid='rf__edge-${edgeId}'] .react-flow__edgeupdater-target`),
        ),
      feedback: reactFlow.locator(".react-flow__selection, .react-flow__connection"),
      port: (label) => reactFlow.getByLabel(label, { exact: true }),
      focus: () => reactFlow.locator(".react-flow__node[data-id='source']").focus(),
    },
  };
}

async function readModel(pane: Pane): Promise<ComparisonModel> {
  const text = await pane.region.getByLabel(`${pane.name} model`).textContent();
  return JSON.parse(text ?? "{}") as ComparisonModel;
}

async function center(locator: Locator): Promise<Point> {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

/**
 * A point inside `locator` where it is the hit target. Edge-end handles sit on the edge end, half
 * under the target node and its port, so their centre is often covered.
 */
async function uncoveredPoint(locator: Locator): Promise<Point> {
  await locator.scrollIntoViewIfNeeded();
  const point = await locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    for (let dy = 0; dy <= box.height / 2; dy += 2) {
      for (let dx = 0; dx <= box.width / 2; dx += 2) {
        for (const [x, y] of [
          [box.x + box.width / 2 - dx, box.y + box.height / 2 + dy],
          [box.x + box.width / 2 - dx, box.y + box.height / 2 - dy],
        ]) {
          const hit = document.elementFromPoint(x, y);
          if (hit && element.contains(hit)) {
            return { x, y };
          }
        }
      }
    }
    return null;
  });
  expect(point, "an uncovered point on the handle").not.toBeNull();
  return point!;
}

/** A point on a node's header (its drag surface), below the title and its controls. */
async function headerPoint(pane: Pane, nodeId: string): Promise<Point> {
  const header = pane.header(nodeId);
  await header.scrollIntoViewIfNeeded();
  const box = (await header.boundingBox())!;
  return { x: box.x + box.width * 0.6, y: box.y + box.height - 8 };
}

/** Screen point of a graph coordinate, from the pane's transformed layer and current zoom. */
async function graphPoint(pane: Pane, x: number, y: number): Promise<Point> {
  const { zoom } = (await readModel(pane)).viewport;
  const box = (await pane.layer.boundingBox())!;
  return { x: box.x + x * zoom, y: box.y + y * zoom };
}

/** Screen midpoint of an edge path, from its own geometry. */
/**
 * A screen point on an edge path, nearest its middle, where the edge itself is the hit target
 * (curves pass behind nodes, so the exact midpoint can be covered).
 */
async function edgeMidpoint(locator: Locator): Promise<Point> {
  const point = await locator.evaluate((element) => {
    const path = element as SVGPathElement;
    const edge = path.parentElement!;
    const length = path.getTotalLength();
    for (const fraction of [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75]) {
      const local = path.getPointAtLength(length * fraction);
      const screen = new DOMPoint(local.x, local.y).matrixTransform(path.getScreenCTM()!);
      const hit = document.elementFromPoint(screen.x, screen.y);
      if (hit && edge.contains(hit)) {
        return { x: screen.x, y: screen.y };
      }
    }
    return null;
  });
  expect(point, "an uncovered point on the edge").not.toBeNull();
  return point!;
}

const offset = (point: Point, dx: number, dy: number) => ({ x: point.x + dx, y: point.y + dy });

async function mouseDrag(page: Page, from: Point, to: Point, steps = 8) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

async function withKey(page: Page, key: string, action: () => Promise<void>) {
  await page.keyboard.down(key);
  await action();
  await page.keyboard.up(key);
}

/** Waits for two frames, as a finger moves at display rate rather than in one burst. */
async function nextFrames(page: Page) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

async function touch(
  session: CDPSession,
  type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
  points: Point[] = [],
) {
  await session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
}

/** Starts a touch at `from` and moves it to `to` in frame-paced steps, without lifting it. */
async function touchMove(page: Page, session: CDPSession, from: Point, to: Point, steps = 6) {
  await touch(session, "touchStart", [from]);
  for (let step = 1; step <= steps; step += 1) {
    await touch(session, "touchMove", [
      {
        x: from.x + ((to.x - from.x) * step) / steps,
        y: from.y + ((to.y - from.y) * step) / steps,
      },
    ]);
    await nextFrames(page);
  }
}

async function touchDrag(page: Page, session: CDPSession, from: Point, to: Point) {
  await touchMove(page, session, from, to);
  await touch(session, "touchEnd");
  await nextFrames(page);
}

async function tap(page: Page, session: CDPSession, point: Point) {
  await touch(session, "touchStart", [point]);
  await touch(session, "touchEnd");
  await nextFrames(page);
}

async function open(page: Page, query = "") {
  await page.goto(`/?fixture=react-flow-comparison${query}`);
  const panes = getPanes(page);
  for (const pane of Object.values(panes)) {
    await expect(pane.region.getByLabel(`${pane.name} model`)).toHaveText(/"nodes"/);
    await expect(pane.header("sink")).toBeVisible();
  }
  return panes;
}

type Step = {
  id: string;
  title: string;
  gesture: (pane: Pane, panes: Record<PaneName, Pane>) => Promise<void>;
  observe: (pane: Pane, before: ComparisonModel) => Promise<unknown>;
  expected: Record<PaneName, unknown>;
  /** Required exactly when the two expectations differ. */
  divergence?: { classification: Classification; issue?: number };
  /** Gesture feedback a pane is expected to leave behind (a cleanup finding). */
  leavesFeedback?: PaneName[];
  /** The gesture deliberately involves the other pane (keyboard scope). */
  involvesOtherPane?: boolean;
};

type StepReport = {
  id: string;
  title: string;
  observed: Record<PaneName, unknown>;
  milliseconds: Record<PaneName, number>;
  divergence?: Step["divergence"];
};

async function runStep(page: Page, step: Step, report: StepReport[], pointer: "mouse" | "touch") {
  const panes = getPanes(page);
  const observed = {} as Record<PaneName, unknown>;
  const milliseconds = {} as Record<PaneName, number>;
  await test.step(step.title, async () => {
    for (const name of paneNames) {
      const pane = panes[name];
      const other = panes[name === "GraphCanvas" ? "React Flow" : "GraphCanvas"];
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
      const before = await readModel(pane);
      const otherBefore = await readModel(other);
      const started = Date.now();
      await step.gesture(pane, panes);
      await nextFrames(page);
      milliseconds[name] = Date.now() - started;
      observed[name] = await step.observe(pane, before);
      expect.soft(observed[name], `${step.id}: ${name} outcome`).toEqual(step.expected[name]);

      // Cleanup: no feedback left behind, no gesture still attached to the pointer, and the
      // other pane untouched.
      const leaves = step.leavesFeedback?.includes(name) ?? false;
      await expect
        .soft(pane.feedback, `${step.id}: ${name} gesture feedback after the gesture`)
        .toHaveCount(leaves ? 1 : 0);
      if (pointer === "mouse") {
        const after = await readModel(pane);
        const rest = await center(pane.region.getByRole("heading"));
        await page.mouse.move(rest.x, rest.y, { steps: 4 });
        expect
          .soft(await readModel(pane), `${step.id}: ${name} pointer moves after the gesture`)
          .toEqual(after);
      }
      if (!step.involvesOtherPane) {
        expect
          .soft(await readModel(other), `${step.id}: ${name} gesture leaves ${other.name} alone`)
          .toEqual(otherBefore);
      }
    }
  });
  const diverges = !isDeepStrictEqual(step.expected.GraphCanvas, step.expected["React Flow"]);
  expect(Boolean(step.divergence), `${step.id}: classified exactly when it diverges`).toBe(
    diverges,
  );
  report.push({
    id: step.id,
    title: step.title,
    observed,
    milliseconds,
    divergence: step.divergence,
  });
}

const selectionOf = async (pane: Pane) => (await readModel(pane)).selection;
const nodeOf = (nodeId: string) => async (pane: Pane) => (await readModel(pane)).nodes[nodeId];
const edgesOf = async (pane: Pane) => (await readModel(pane)).edges;
const fixtureEdges = ["source.out->transform.in", "transform.out->sink.in"];
const noSelection = { nodes: [], edges: [], groups: [] };

/** Desktop pointer and keyboard journey, in chapters that each start from the fixture. */
function desktopChapters(page: Page): Array<{ name: string; steps: Step[] }> {
  return [
    {
      name: "selection",
      steps: [
        {
          id: "click-select",
          title: "click selects a node",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "transform");
            await page.mouse.click(point.x, point.y);
          },
          observe: selectionOf,
          expected: {
            GraphCanvas: { ...noSelection, nodes: ["transform"] },
            "React Flow": { ...noSelection, nodes: ["transform"] },
          },
        },
        {
          id: "modifier-click-add",
          title: "ctrl/cmd-click adds a node to the selection",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "audit");
            await withKey(page, "ControlOrMeta", () => page.mouse.click(point.x, point.y));
          },
          observe: selectionOf,
          expected: {
            GraphCanvas: { ...noSelection, nodes: ["transform"] },
            "React Flow": { ...noSelection, nodes: ["audit", "transform"] },
          },
          divergence: { classification: "graph-editor defect", issue: 176 },
        },
        {
          id: "shift-click",
          title: "shift-click",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "sink");
            await withKey(page, "Shift", () => page.mouse.click(point.x, point.y));
          },
          observe: selectionOf,
          expected: {
            GraphCanvas: { ...noSelection, nodes: ["sink", "transform"] },
            "React Flow": { ...noSelection, nodes: ["audit", "transform"] },
          },
          divergence: { classification: "intentional product choice" },
        },
        {
          id: "empty-click-clears",
          title: "click on the empty canvas clears the selection",
          gesture: async (pane) => {
            const point = await graphPoint(pane, 280, 250);
            await page.mouse.click(point.x, point.y);
          },
          observe: selectionOf,
          expected: {
            GraphCanvas: { ...noSelection, nodes: ["sink", "transform"] },
            "React Flow": noSelection,
          },
          divergence: { classification: "graph-editor defect", issue: 177 },
        },
      ],
    },
    {
      name: "marquee",
      steps: [
        {
          id: "marquee-partial",
          title: "a marquee that covers Sink and only part of Audit",
          gesture: async (pane) => {
            const from = await graphPoint(pane, 20, 250);
            const to = await graphPoint(pane, 545, 440);
            await withKey(page, "Shift", () => mouseDrag(page, from, to, 10));
          },
          observe: selectionOf,
          expected: {
            GraphCanvas: {
              nodes: ["audit", "sink"],
              edges: ["transform.out->sink.in"],
              groups: [],
            },
            "React Flow": {
              nodes: ["sink"],
              edges: ["transform.out->sink.in"],
              groups: [],
            },
          },
          divergence: { classification: "intentional product choice" },
        },
        {
          id: "marquee",
          title: "shift-drag around both bottom nodes marquee-selects them",
          gesture: async (pane) => {
            const from = await graphPoint(pane, 20, 250);
            const to = await graphPoint(pane, 545, 470);
            await withKey(page, "Shift", () => mouseDrag(page, from, to, 10));
          },
          observe: selectionOf,
          expected: {
            GraphCanvas: {
              nodes: ["audit", "sink"],
              edges: ["transform.out->sink.in"],
              groups: [],
            },
            "React Flow": {
              nodes: ["audit", "sink"],
              edges: ["transform.out->sink.in"],
              groups: [],
            },
          },
        },
        {
          id: "drag-selection",
          title: "dragging a node of a multi-selection moves the selection",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "sink");
            await mouseDrag(page, point, offset(point, 20, 10));
          },
          observe: async (pane) => {
            const model = await readModel(pane);
            return { sink: model.nodes.sink, audit: model.nodes.audit, selection: model.selection };
          },
          expected: {
            GraphCanvas: {
              sink: { x: 340, y: 290 },
              audit: { x: 40, y: 280 },
              selection: { ...noSelection, nodes: ["sink"] },
            },
            "React Flow": {
              sink: { x: 340, y: 290 },
              audit: { x: 60, y: 290 },
              selection: {
                nodes: ["audit", "sink"],
                edges: ["transform.out->sink.in"],
                groups: [],
              },
            },
          },
          divergence: { classification: "graph-editor defect", issue: 176 },
        },
        {
          id: "escape-clears",
          title: "escape after a gesture clears the selection",
          gesture: async (pane) => {
            const from = await graphPoint(pane, 20, 250);
            const to = await graphPoint(pane, 545, 470);
            await withKey(page, "Shift", () => mouseDrag(page, from, to, 10));
            await page.keyboard.press("Escape");
          },
          observe: selectionOf,
          expected: {
            GraphCanvas: noSelection,
            "React Flow": {
              nodes: ["audit", "sink"],
              edges: ["transform.out->sink.in"],
              groups: [],
            },
          },
          divergence: { classification: "intentional product choice" },
        },
      ],
    },
    {
      name: "drag",
      steps: [
        {
          id: "drag-node",
          title: "dragging a node header moves the node",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "sink");
            await mouseDrag(page, point, offset(point, 40, 20));
          },
          observe: nodeOf("sink"),
          expected: { GraphCanvas: { x: 360, y: 300 }, "React Flow": { x: 360, y: 300 } },
        },
        {
          id: "drag-snap",
          title: "a node dropped 10/8 graph units off a compatible port's adjacent position",
          // Sink's input aligns with Source's output when Sink sits at (240, 56): Source's right
          // edge, same port row. The drop aims 10 right and 8 below that.
          gesture: async (pane) => {
            const { nodes, viewport } = await readModel(pane);
            const point = await headerPoint(pane, "sink");
            await mouseDrag(
              page,
              point,
              offset(
                point,
                (250 - nodes.sink.x) * viewport.zoom,
                (64 - nodes.sink.y) * viewport.zoom,
              ),
            );
          },
          observe: nodeOf("sink"),
          expected: { GraphCanvas: { x: 240, y: 56 }, "React Flow": { x: 250, y: 64 } },
          divergence: { classification: "intentional product choice" },
        },
        {
          id: "drag-group",
          title: "dragging a group moves its members and selects the group",
          gesture: async (pane) => {
            const point = await graphPoint(pane, 280, 44);
            await mouseDrag(page, point, offset(point, 30, 10));
          },
          observe: async (pane) => {
            const model = await readModel(pane);
            return {
              source: model.nodes.source,
              transform: model.nodes.transform,
              selection: model.selection,
            };
          },
          expected: {
            GraphCanvas: {
              source: { x: 70, y: 66 },
              transform: { x: 350, y: 66 },
              selection: { ...noSelection, groups: ["pipeline"] },
            },
            "React Flow": {
              source: { x: 70, y: 66 },
              transform: { x: 350, y: 66 },
              selection: { ...noSelection, groups: ["pipeline"] },
            },
          },
        },
        {
          id: "undo",
          title: "ctrl/cmd+Z after a drag",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "audit");
            await mouseDrag(page, point, offset(point, 0, 30));
            await page.keyboard.press("ControlOrMeta+z");
          },
          observe: nodeOf("audit"),
          // Neither canvas primitive owns history: GraphWorkbench (graph-editor) and the host
          // application (React Flow) do.
          expected: { GraphCanvas: { x: 40, y: 310 }, "React Flow": { x: 40, y: 310 } },
        },
      ],
    },
    {
      name: "viewport",
      steps: [
        {
          id: "pan",
          title: "dragging the empty canvas pans",
          gesture: async (pane) => {
            const point = await graphPoint(pane, 280, 250);
            await mouseDrag(page, point, offset(point, 60, 30));
          },
          observe: async (pane) => (await readModel(pane)).viewport,
          expected: {
            GraphCanvas: { x: 60, y: 30, zoom: 1 },
            "React Flow": { x: 60, y: 30, zoom: 1 },
          },
        },
        {
          id: "modifier-wheel-zoom",
          title: "ctrl+wheel zooms in around the pointer",
          gesture: async (pane) => {
            const point = await graphPoint(pane, 280, 250);
            await page.mouse.move(point.x, point.y);
            await withKey(page, "Control", () => page.mouse.wheel(0, -100));
          },
          // The graph point under the pointer stays under it; the step size is informational.
          observe: async (pane) => {
            const { viewport } = await readModel(pane);
            return {
              zoomedIn: viewport.zoom > 1,
              anchor: {
                x: Math.round(60 + 280 - (viewport.x + 280 * viewport.zoom)) + 0,
                y: Math.round(30 + 250 - (viewport.y + 250 * viewport.zoom)) + 0,
              },
            };
          },
          expected: {
            GraphCanvas: { zoomedIn: true, anchor: { x: 0, y: 0 } },
            "React Flow": { zoomedIn: true, anchor: { x: 0, y: 0 } },
          },
        },
        {
          id: "plain-wheel",
          title: "a plain wheel over the canvas",
          gesture: async (pane) => {
            const point = await graphPoint(pane, 280, 250);
            await page.mouse.move(point.x, point.y);
            await page.mouse.wheel(0, 100);
          },
          observe: async (pane, before) => {
            const { viewport } = await readModel(pane);
            return viewport.zoom < before.viewport.zoom ? "zooms out" : "keeps the viewport";
          },
          expected: { GraphCanvas: "keeps the viewport", "React Flow": "zooms out" },
          divergence: { classification: "intentional product choice" },
        },
      ],
    },
    {
      name: "connections",
      steps: [
        {
          id: "connect",
          title: "dragging from an output to an input connects them",
          gesture: async (pane) => {
            await mouseDrag(
              page,
              await center(pane.port("Start Source Out")),
              await center(pane.port("Connect to Audit In")),
              10,
            );
          },
          observe: edgesOf,
          expected: {
            GraphCanvas: ["source.out->audit.in", ...fixtureEdges],
            "React Flow": ["source.out->audit.in", ...fixtureEdges],
          },
        },
        {
          id: "rewire",
          title: "dragging a selected edge's target end to another input rewires it",
          gesture: async (pane) => {
            const middle = await edgeMidpoint(pane.edge("e2"));
            await page.mouse.click(middle.x, middle.y);
            await mouseDrag(
              page,
              await pane.rewireTargetPoint("e2"),
              await center(pane.port("Connect to Audit Alt")),
              10,
            );
          },
          observe: edgesOf,
          expected: {
            GraphCanvas: [
              "source.out->audit.in",
              "source.out->transform.in",
              "transform.out->audit.alt",
            ],
            "React Flow": [
              "source.out->audit.in",
              "source.out->transform.in",
              "transform.out->audit.alt",
            ],
          },
        },
        {
          id: "rewire-to-empty",
          title: "dropping a rewired edge end on the empty canvas",
          gesture: async (pane) => {
            const middle = await edgeMidpoint(pane.edge("e1"));
            await page.mouse.click(middle.x, middle.y);
            await mouseDrag(
              page,
              await pane.rewireTargetPoint("e1"),
              await graphPoint(pane, 280, 250),
              10,
            );
          },
          observe: edgesOf,
          expected: {
            GraphCanvas: ["source.out->audit.in", "transform.out->audit.alt"],
            "React Flow": [
              "source.out->audit.in",
              "source.out->transform.in",
              "transform.out->audit.alt",
            ],
          },
          divergence: { classification: "intentional product choice" },
        },
        {
          id: "escape-cancels-connection",
          title: "escape during a connection drag cancels it",
          gesture: async (pane) => {
            const from = await center(pane.port("Start Transform Out"));
            const to = await center(pane.port("Connect to Audit In"));
            await page.mouse.move(from.x, from.y);
            await page.mouse.down();
            await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
            await page.keyboard.press("Escape");
            await page.mouse.move(to.x, to.y, { steps: 5 });
            await page.mouse.up();
          },
          observe: async (pane) => (await edgesOf(pane)).includes("transform.out->audit.in"),
          expected: { GraphCanvas: false, "React Flow": true },
          divergence: { classification: "intentional product choice" },
        },
      ],
    },
    {
      name: "keyboard",
      steps: [
        {
          id: "backspace-key",
          title: "Backspace removes the selected edge",
          gesture: async (pane) => {
            const middle = await edgeMidpoint(pane.edge("e2"));
            await page.mouse.click(middle.x, middle.y);
            await page.keyboard.press("Backspace");
          },
          observe: edgesOf,
          expected: {
            GraphCanvas: ["source.out->transform.in"],
            "React Flow": ["source.out->transform.in"],
          },
        },
        {
          // Runs after Backspace: React Flow's delete key listens on the whole document, so an
          // edge it keeps selected here would be deleted by a later Backspace in GraphCanvas.
          id: "delete-key",
          title: "Delete removes the selected edge",
          gesture: async (pane) => {
            const middle = await edgeMidpoint(pane.edge("e1"));
            await page.mouse.click(middle.x, middle.y);
            await page.keyboard.press("Delete");
          },
          observe: edgesOf,
          expected: {
            GraphCanvas: [],
            "React Flow": ["source.out->transform.in"],
          },
          divergence: { classification: "intentional product choice" },
        },
        {
          id: "shortcut-scope",
          title: "Backspace while another canvas has focus",
          involvesOtherPane: true,
          gesture: async (pane, panes) => {
            const point = await headerPoint(pane, "sink");
            await page.mouse.click(point.x, point.y);
            await panes[pane.name === "GraphCanvas" ? "React Flow" : "GraphCanvas"].focus();
            await page.keyboard.press("Backspace");
          },
          observe: async (pane) => ((await readModel(pane)).nodes.sink ? "kept" : "deleted"),
          expected: { GraphCanvas: "kept", "React Flow": "deleted" },
          divergence: { classification: "intentional product choice" },
        },
      ],
    },
    {
      name: "focus",
      steps: [
        {
          id: "tab-focus",
          title: "Tab into the canvas",
          gesture: async (pane) => {
            await pane.region.getByRole("heading").click();
            await page.keyboard.press("Tab");
          },
          observe: () =>
            page.evaluate(() => {
              const active = document.activeElement as HTMLElement | null;
              return active?.dataset?.slot === "workflow-builder"
                ? "canvas"
                : active?.classList?.contains("react-flow__node")
                  ? `node ${active.dataset.id}`
                  : active?.classList?.contains("react-flow__edge")
                    ? `edge ${active.getAttribute("data-id") ?? active.getAttribute("aria-label")}`
                    : (active?.tagName ?? "none");
            }),
          expected: { GraphCanvas: "canvas", "React Flow": "edge e1" },
          divergence: { classification: "intentional product choice" },
        },
        {
          id: "arrow-key",
          title: "an arrow key with a selected node",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "sink");
            await page.mouse.click(point.x, point.y);
            await page.keyboard.press("ArrowLeft");
          },
          observe: async (pane) => {
            const model = await readModel(pane);
            return { selected: model.selection.nodes, sink: model.nodes.sink };
          },
          expected: {
            GraphCanvas: { selected: ["audit"], sink: { x: 320, y: 280 } },
            "React Flow": { selected: ["sink"], sink: { x: 315, y: 280 } },
          },
          divergence: { classification: "intentional product choice" },
        },
        {
          id: "shift-arrow-key",
          title: "shift+arrow with a selected node",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "audit");
            await page.mouse.click(point.x, point.y);
            await page.keyboard.press("Shift+ArrowDown");
          },
          observe: nodeOf("audit"),
          expected: { GraphCanvas: { x: 40, y: 290 }, "React Flow": { x: 40, y: 300 } },
          divergence: { classification: "intentional product choice" },
        },
      ],
    },
    {
      name: "cancellation",
      steps: [
        {
          id: "leave-during-drag",
          title: "a node drag that leaves the canvas and comes back",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "sink");
            const outside = await center(pane.region.getByRole("heading"));
            await page.mouse.move(point.x, point.y);
            await page.mouse.down();
            await page.mouse.move(point.x + 40, point.y, { steps: 4 });
            await page.mouse.move(outside.x, outside.y, { steps: 4 });
            await page.mouse.move(point.x + 80, point.y, { steps: 4 });
            await page.mouse.up();
          },
          observe: nodeOf("sink"),
          // GraphCanvas ends the drag where the pointer crosses into the heading; the way back is lost.
          expected: { GraphCanvas: { x: 231, y: 7 }, "React Flow": { x: 400, y: 280 } },
          divergence: { classification: "graph-editor defect", issue: 178 },
        },
        {
          id: "escape-during-drag",
          title: "escape during a node drag",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "audit");
            await page.mouse.move(point.x, point.y);
            await page.mouse.down();
            await page.mouse.move(point.x + 40, point.y + 10, { steps: 4 });
            await page.keyboard.press("Escape");
            await page.mouse.move(point.x + 80, point.y + 10, { steps: 4 });
            await page.mouse.up();
          },
          observe: nodeOf("audit"),
          // Neither cancels a node drag on Escape; GraphCanvas's Escape drops connection and surface
          // gestures only.
          expected: { GraphCanvas: { x: 120, y: 290 }, "React Flow": { x: 120, y: 290 } },
        },
        {
          id: "escape-during-marquee",
          title: "escape during a marquee",
          gesture: async (pane) => {
            const from = await graphPoint(pane, 20, 250);
            const to = await graphPoint(pane, 545, 450);
            await page.keyboard.down("Shift");
            await page.mouse.move(from.x, from.y);
            await page.mouse.down();
            await page.mouse.move(to.x, to.y, { steps: 6 });
            await page.keyboard.up("Shift");
            await page.keyboard.press("Escape");
            await page.mouse.up();
          },
          observe: selectionOf,
          expected: { GraphCanvas: noSelection, "React Flow": noSelection },
        },
      ],
    },
  ];
}

/** Touch journey (mobile-chrome), on a zoomed-out fixture so both panes fit the phone width. */
function touchChapters(page: Page, session: CDPSession): Array<{ name: string; steps: Step[] }> {
  return [
    {
      name: "touch",
      steps: [
        {
          id: "touch-tap-select",
          title: "a tap selects a node",
          gesture: async (pane) => tap(page, session, await headerPoint(pane, "sink")),
          observe: selectionOf,
          expected: {
            GraphCanvas: { ...noSelection, nodes: ["sink"] },
            "React Flow": { ...noSelection, nodes: ["sink"] },
          },
        },
        {
          id: "touch-drag-node",
          title: "a touch drag on a node header moves the node",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "sink");
            await touchDrag(page, session, point, offset(point, 30, 18));
          },
          observe: nodeOf("sink"),
          expected: { GraphCanvas: { x: 370, y: 310 }, "React Flow": { x: 370, y: 310 } },
        },
        {
          id: "touch-pan",
          title: "a touch drag on the empty canvas pans",
          gesture: async (pane) => {
            const point = await graphPoint(pane, 280, 250);
            await touchDrag(page, session, point, offset(point, 30, 18));
          },
          observe: async (pane) => (await readModel(pane)).viewport,
          expected: {
            GraphCanvas: { x: 0, y: 0, zoom: 0.6 },
            "React Flow": { x: 30, y: 18, zoom: 0.6 },
          },
          divergence: { classification: "graph-editor defect", issue: 179 },
        },
        {
          id: "touch-cancel-drag",
          title: "a cancelled touch during a node drag",
          gesture: async (pane) => {
            const point = await headerPoint(pane, "audit");
            await touchMove(page, session, point, offset(point, 24, 12));
            await touch(session, "touchCancel");
            await nextFrames(page);
          },
          observe: nodeOf("audit"),
          expected: { GraphCanvas: { x: 80, y: 300 }, "React Flow": { x: 80, y: 300 } },
        },
        {
          id: "touch-after-cancel",
          title: "a tap after the cancelled touch selects normally",
          gesture: async (pane) => tap(page, session, await headerPoint(pane, "transform")),
          observe: async (pane) => {
            const model = await readModel(pane);
            return { selection: model.selection, audit: model.nodes.audit };
          },
          expected: {
            GraphCanvas: {
              selection: { ...noSelection, nodes: ["transform"] },
              audit: { x: 80, y: 300 },
            },
            "React Flow": {
              selection: { ...noSelection, nodes: ["transform"] },
              audit: { x: 80, y: 300 },
            },
          },
        },
        {
          id: "touch-connect",
          title: "a touch drag from an output to an input connects them",
          gesture: async (pane) =>
            touchDrag(
              page,
              session,
              await center(pane.port("Start Source Out")),
              await center(pane.port("Connect to Audit In")),
            ),
          observe: edgesOf,
          expected: {
            GraphCanvas: ["source.out->audit.in", ...fixtureEdges],
            "React Flow": ["source.out->audit.in", ...fixtureEdges],
          },
        },
        {
          id: "touch-cancel-connection",
          title: "a cancelled touch during a connection drag",
          gesture: async (pane) => {
            const from = await center(pane.port("Start Transform Out"));
            await touchMove(page, session, from, offset(from, -60, 60));
            await touch(session, "touchCancel");
            await nextFrames(page);
          },
          observe: edgesOf,
          expected: {
            GraphCanvas: ["source.out->audit.in", ...fixtureEdges],
            "React Flow": ["source.out->audit.in", ...fixtureEdges],
          },
          // Neither clears its connection preview on pointercancel: a GraphCanvas defect (#178)
          // that the reference shares, so it is a finding, not a divergence.
          leavesFeedback: ["GraphCanvas", "React Flow"],
        },
      ],
    },
  ];
}

function documentedDivergences() {
  const doc = readFileSync(new URL("../docs/react-flow-comparison.md", import.meta.url), "utf8");
  const section = doc.split("## Divergences")[1]?.split("\n## ")[0] ?? "";
  return [...section.matchAll(/^\|\s*`([a-z-]+)`\s*\|\s*([^|]+?)\s*\|/gm)].map(
    ([, id, classification]) => ({
      id,
      classification: classification.trim(),
    }),
  );
}

test("one gesture journey, side by side, with classified divergences", async ({
  page,
}, testInfo) => {
  const isTouch = testInfo.project.name === "mobile-chrome";
  test.setTimeout(120_000);
  const report: StepReport[] = [];
  const session = isTouch ? await page.context().newCDPSession(page) : null;
  const chapters = session ? touchChapters(page, session) : desktopChapters(page);
  const counters = { before: {} as Record<string, number>, after: {} as Record<string, number> };

  for (const chapter of chapters) {
    await open(page, isTouch ? "&zoom=0.6" : "");
    counters.before = await page.evaluate(() => ({
      ...window.reactFlowComparison!.graphCanvasWorkCounters,
    }));
    for (const step of chapter.steps) {
      await runStep(page, step, report, isTouch ? "touch" : "mouse");
    }
  }
  counters.after = await page.evaluate(() => ({
    ...window.reactFlowComparison!.graphCanvasWorkCounters,
  }));

  const versions = await page.evaluate(() => window.reactFlowComparison!.versions);
  const packageJson = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as Record<string, Record<string, string> | string>;
  const devDependencies = packageJson.devDependencies as Record<string, string>;
  // Exact pin, development-only: never a runtime or peer dependency of the published package.
  expect(devDependencies["@xyflow/react"]).toBe(versions.reactFlow);
  expect(Object.keys(packageJson.dependencies as Record<string, string>)).not.toContain(
    "@xyflow/react",
  );
  expect(Object.keys(packageJson.peerDependencies as Record<string, string>)).not.toContain(
    "@xyflow/react",
  );

  const divergences = report.flatMap((step) =>
    step.divergence ? [{ id: step.id, classification: step.divergence.classification }] : [],
  );
  const documented = documentedDivergences().filter((entry) =>
    report.some((step) => step.id === entry.id),
  );
  expect(divergences, "divergences match docs/react-flow-comparison.md").toEqual(documented);

  await testInfo.attach("react-flow-comparison.json", {
    contentType: "application/json",
    body: JSON.stringify({ versions, steps: report, graphCanvasWorkCounters: counters }, null, 2),
  });
  testInfo.annotations.push(
    {
      type: "versions",
      description: `graph-editor ${versions.graphEditor}, @xyflow/react ${versions.reactFlow}`,
    },
    {
      type: "divergences",
      description: divergences.map((entry) => `${entry.id} (${entry.classification})`).join(", "),
    },
    {
      type: "informational wall-clock",
      description: report
        .map(
          (step) =>
            `${step.id}: GraphCanvas ${step.milliseconds.GraphCanvas} ms, React Flow ${step.milliseconds["React Flow"]} ms`,
        )
        .join("; "),
    },
  );
});

test("scale: both panes render and drag a 1,000-node grid (informational timings)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile-chrome", "Scale timings run on desktop");
  test.setTimeout(120_000);
  const started = Date.now();
  await page.goto("/?fixture=react-flow-comparison&nodes=1000&zoom=0.5");
  const panes = getPanes(page);
  const timings: Record<string, number | string> = {};
  for (const pane of Object.values(panes)) {
    await expect(pane.header("n0")).toBeVisible();
  }
  // Both panes mount in the same React commit, so this is one page-level number.
  timings["both panes rendered (ms, from navigation)"] = Date.now() - started;
  for (const pane of Object.values(panes)) {
    const rendered = await pane.region
      .locator("[data-slot='workflow-builder-node'], .react-flow__node")
      .count();
    timings[`${pane.name} rendered nodes`] = rendered;
    const point = await headerPoint(pane, "n0");
    const countersBefore = await page.evaluate(() => ({
      ...window.reactFlowComparison!.graphCanvasWorkCounters,
    }));
    const dragStarted = Date.now();
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    for (let step = 1; step <= 10; step += 1) {
      await page.mouse.move(point.x + step * 4, point.y + step * 3);
    }
    await page.mouse.up();
    timings[`${pane.name} 10-step drag (ms)`] = Date.now() - dragStarted;
    if (pane.name === "GraphCanvas") {
      const work = await page.evaluate(
        (before) =>
          Object.entries(window.reactFlowComparison!.graphCanvasWorkCounters)
            .map(([name, value]) => [name, value - before[name as keyof typeof before]] as const)
            .filter(([, value]) => value > 0)
            .map(([name, value]) => `${name} ${value}`)
            .join(", "),
        countersBefore,
      );
      timings["GraphCanvas drag work counters"] = work;
    }
    // Hit-test correctness at scale: the pressed node, and only it, moved by the pointer delta.
    await expect
      .poll(async () => {
        const model = await readModel(pane);
        return { n0: model.nodes.n0, n1: model.nodes.n1 };
      })
      .toEqual({ n0: { x: 80, y: 60 }, n1: { x: 480, y: 0 } });
  }
  timings["JS heap (MB, both panes)"] = await page.evaluate(() => {
    const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    return memory ? Math.round(memory.usedJSHeapSize / 1_048_576) : "unavailable";
  });
  testInfo.annotations.push({
    type: "informational wall-clock",
    description: Object.entries(timings)
      .map(([name, value]) => `${name}: ${value}`)
      .join("; "),
  });
});
