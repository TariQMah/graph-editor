import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import {
  getGraphEditorNodeGeometry,
  graphEditorNodeMinimizedHeight,
  type GraphEditorNodeBodyMetricsInput,
} from "./node-metrics";

// Compact and minimized node contracts (#48): rendered shells, port dots and edge endpoints agree
// with the one deterministic geometry model, and minimize/restore never moves an edge off its
// anchor or drops a connection.

type Frame = {
  nodes: Record<string, { x: number; y: number; width: number; height: number }>;
  dots: Record<string, { x: number; y: number }>;
  edges: Record<
    string,
    { d: string; source: { x: number; y: number }; target: { x: number; y: number } }
  >;
};

const fixtureNodes = {
  source: {
    outputs: [
      { id: "text", label: "text" },
      { id: "count", label: "count" },
    ],
  },
  transform: {
    description: "Normalizes the text and counts tokens before rendering.",
    inputs: [
      { id: "text", label: "text" },
      { id: "count", label: "count" },
      { id: "seed", label: "seed" },
    ],
    outputs: [
      { id: "text", label: "text" },
      { id: "tokens", label: "tokens" },
    ],
  },
  join: {
    variant: "compact" as const,
    inputs: [
      { id: "left", label: "left" },
      { id: "right", label: "right" },
    ],
    outputs: [{ id: "joined", label: "joined" }],
  },
};
const layoutOptions = {
  nodeBodyHeight: (node: { id?: string }) => (node.id === "transform" ? 56 : 0),
};
const edgeEnds = {
  e1: ["source:output:text", "transform:input:text"],
  e2: ["source:output:count", "transform:input:seed"],
  e3: ["transform:output:text", "join:input:left"],
  e4: ["transform:output:tokens", "join:input:right"],
} as const;

async function openFixture(page: Page, zoom: number) {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto(`/?fixture=node-presentations&zoom=${zoom}`);
  await expect(page.locator("[data-slot='workflow-builder-edge']")).toHaveCount(4);
}

async function state(page: Page) {
  return JSON.parse((await page.getByLabel("Presentation state").textContent()) ?? "{}") as {
    edges: string[];
    nodes: Array<{ id: string; x: number; y: number; minimized?: boolean }>;
  };
}

/**
 * Reads node boxes, port dot centers and edge endpoints in graph space. With `clickLabel`, clicks
 * that button first and reads in the next animation frame, before it paints, so a stale edge
 * frame would be caught.
 */
async function readFrame(page: Page, zoom: number, clickLabel?: string): Promise<Frame> {
  return page.evaluate(
    async ({ zoom, clickLabel }) => {
      if (clickLabel) {
        document.querySelector<HTMLButtonElement>(`button[aria-label="${clickLabel}"]`)!.click();
      }
      // React commits the click's update in a microtask; an animation frame callback runs after
      // it and before that frame paints, so this reads exactly the first frame users see.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const surface = document.querySelector<HTMLElement>("[data-slot='workflow-builder-edges']")!;
      const origin = surface.getBoundingClientRect();
      const toGraph = (x: number, y: number) => ({
        x: (x - origin.left) / zoom,
        y: (y - origin.top) / zoom,
      });
      const frame: Frame = { nodes: {}, dots: {}, edges: {} };
      for (const node of document.querySelectorAll<HTMLElement>(
        "[data-slot='workflow-builder-node']",
      )) {
        const shell = node
          .querySelector<HTMLElement>("[data-slot='workflow-node']")!
          .getBoundingClientRect();
        frame.nodes[node.dataset.nodeId!] = {
          ...toGraph(shell.left, shell.top),
          width: shell.width / zoom,
          height: shell.height / zoom,
        };
        for (const port of node.querySelectorAll<HTMLElement>("[data-slot='workflow-node-port']")) {
          const dot = port
            .querySelector("[data-slot='workflow-node-port-dot']")!
            .getBoundingClientRect();
          frame.dots[
            `${node.dataset.nodeId}:${port.dataset.portDirection}:${port.dataset.portId}`
          ] = toGraph(dot.left + dot.width / 2, dot.top + dot.height / 2);
        }
      }
      for (const hit of document.querySelectorAll<SVGPathElement>(
        "[data-slot='workflow-builder-edge-hit']",
      )) {
        const id = hit.getAttribute("aria-label")!.replace("Connection ", "");
        const d = hit.getAttribute("d")!;
        const parts = d.split(/[ ,]+/).map(Number);
        frame.edges[id] = {
          d,
          source: { x: parts[1]!, y: parts[2]! },
          target: { x: parts[8]!, y: parts[9]! },
        };
      }
      return frame;
    },
    { zoom, clickLabel },
  );
}

function expectEdgesOnDots(frame: Frame, ids: readonly (keyof typeof edgeEnds)[]) {
  for (const id of ids) {
    const edge = frame.edges[id]!;
    const [sourceKey, targetKey] = edgeEnds[id];
    for (const [point, key] of [
      [edge.source, sourceKey],
      [edge.target, targetKey],
    ] as const) {
      const dot = frame.dots[key]!;
      // The dot is centred on the edge inside the node's 1px border; subpixel scaling aside,
      // the edge ends exactly on it.
      expect(Math.abs(point.x - dot.x), `${id} ${key} x`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(point.y - dot.y), `${id} ${key} y`).toBeLessThanOrEqual(0.5);
    }
  }
}

function expectShellsMatchModel(frame: Frame, minimized: Record<string, boolean>) {
  for (const [id, node] of Object.entries(fixtureNodes)) {
    const input: GraphEditorNodeBodyMetricsInput = { ...node, id, minimized: minimized[id] };
    const geometry = getGraphEditorNodeGeometry(input, layoutOptions);
    expect(Math.abs(frame.nodes[id]!.width - geometry.width), `${id} width`).toBeLessThanOrEqual(
      0.5,
    );
    expect(Math.abs(frame.nodes[id]!.height - geometry.height), `${id} height`).toBeLessThanOrEqual(
      0.5,
    );
  }
}

for (const zoom of [1, 1.5]) {
  test(`minimize and restore keep every edge on its anchor at zoom ${zoom}`, async ({ page }) => {
    await openFixture(page, zoom);
    const ids = Object.keys(edgeEnds) as (keyof typeof edgeEnds)[];
    const initial = await readFrame(page, zoom);
    expectShellsMatchModel(initial, {});
    expectEdgesOnDots(initial, ids);

    // Minimize: in the first frame after the click, edges already end on the one-line node's dots.
    const minimized = await readFrame(page, zoom, "Minimize Transform");
    expect((await state(page)).nodes.find((node) => node.id === "transform")?.minimized).toBe(true);
    expect(Object.keys(minimized.edges).sort()).toEqual(ids);
    expect(minimized.nodes.transform!.height).toBeCloseTo(graphEditorNodeMinimizedHeight, 0);
    expectShellsMatchModel(minimized, { transform: true });
    expectEdgesOnDots(minimized, ids);
    // The node keeps its position, so edges on the other nodes do not move at all.
    expect(minimized.nodes.transform!.x).toBeCloseTo(initial.nodes.transform!.x, 1);
    expect(minimized.nodes.transform!.y).toBeCloseTo(initial.nodes.transform!.y, 1);
    expect(minimized.dots["source:output:text"]).toEqual(initial.dots["source:output:text"]);
    expect(minimized.dots["join:input:left"]).toEqual(initial.dots["join:input:left"]);

    // Restore: back to the identical expanded geometry, with every connection.
    const restored = await readFrame(page, zoom, "Expand Transform");
    expect((await state(page)).edges).toEqual(ids);
    expectShellsMatchModel(restored, { transform: false });
    for (const id of ids) {
      expect(restored.edges[id]!.d).toBe(initial.edges[id]!.d);
    }
    expectEdgesOnDots(restored, ids);
  });
}

test("minimized and compact anchors stay connectable and accessible", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile-chrome", "Pointer geometry is covered on desktop");
  await openFixture(page, 1);
  await page.getByRole("button", { name: "Minimize Transform" }).click();
  await expect(
    page.locator("[data-node-id='transform'] [data-slot='workflow-node']"),
  ).toHaveAttribute("data-presentation", "minimized");

  // Every port of the compact node is its own anchor and keyboard target.
  await expect(page.locator("[data-node-id='join'] [data-slot='workflow-node-port']")).toHaveCount(
    3,
  );
  // Drag a new connection onto the minimized node's second input dot.
  const from = (await page.getByRole("button", { name: "Start Source Count" }).boundingBox())!;
  const target = page.getByRole("button", { name: "Connect to Transform Count" });
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  const to = (await target.boundingBox())!;
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).edges.length).toBe(5);

  // Keyboard activation right after a completed drag still starts a connection (#174).
  await page.getByRole("button", { name: "Start Transform Tokens" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Connect to Join Left" })).toBeEnabled();
  await page.keyboard.press("Escape");

  const results = await new AxeBuilder({ page })
    .include("[data-slot='workflow-builder']")
    .analyze();
  expect(
    results.violations.filter(
      (violation) => violation.impact === "serious" || violation.impact === "critical",
    ),
  ).toEqual([]);
});
