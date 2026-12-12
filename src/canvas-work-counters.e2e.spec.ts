// oxlint-disable no-await-in-loop -- gestures and scenarios run strictly in sequence
import { expect, test, type Page } from "@playwright/test";

import type { GraphCanvasWorkCounters } from "./react/graph-canvas/work-counters";

/**
 * Browser work ratchets on the large-graph fixture (5,000 nodes / 15,000 edges). Blocking checks
 * use deterministic work counters with fixed ceilings, never wall-clock time. The fixture runs in
 * React StrictMode, which doubles render-phase counts, so ceilings are per-operation ratios or
 * zero. Wall-clock durations are attached as informational annotations only.
 */

const isMobileProject = (projectName: string) => projectName === "mobile-chrome";
const stressFixture = "/?fixture=large-graph&edges=15000";

async function readCounters(page: Page) {
  return page.evaluate(() => ({ ...window.graphCanvasWorkCounters! }));
}

function diff(after: GraphCanvasWorkCounters, before: GraphCanvasWorkCounters) {
  return Object.fromEntries(
    Object.entries(after).map(([name, value]) => [
      name,
      value - before[name as keyof GraphCanvasWorkCounters],
    ]),
  ) as GraphCanvasWorkCounters;
}

/** Waits until the canvas stops doing work, then returns the settled counters. */
async function settle(page: Page) {
  let previous = await readCounters(page);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await page.waitForTimeout(250);
    const current = await readCounters(page);
    if (JSON.stringify(current) === JSON.stringify(previous)) {
      return current;
    }
    previous = current;
  }
  throw new Error("GraphCanvas kept doing work while idle");
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator('[data-slot="workflow-builder-surface"]')).toHaveAttribute(
    "data-virtualized",
    "true",
  );
  return settle(page);
}

/** An empty point between the first grid cells, measured from rendered geometry. */
async function emptyGap(page: Page) {
  const first = (await page.locator('[data-node-id="n1"]').boundingBox())!;
  const right = (await page.locator('[data-node-id="n2"]').boundingBox())!;
  const below = (await page.locator('[data-node-id="n101"]').boundingBox())!;
  return { x: (first.x + first.width + right.x) / 2, y: (first.y + first.height + below.y) / 2 };
}

test("idle: a settled canvas does no work, with computed or DOM-measured ports", async ({
  page,
}) => {
  for (const url of [stressFixture, `${stressFixture}&measurePorts=dom`]) {
    const settled = await open(page, url);
    await page.waitForTimeout(1_000);
    const idle = diff(await readCounters(page), settled);
    expect(Object.values(idle).every((value) => value === 0)).toBe(true);
  }
});

test("active: panning plans from the viewport and never rebuilds an index", async ({
  page,
}, testInfo) => {
  test.skip(isMobileProject(testInfo.project.name), "Pointer gestures are covered on desktop");
  await open(page, stressFixture);
  const gap = await emptyGap(page);
  const before = await readCounters(page);
  const started = Date.now();
  await page.mouse.move(gap.x, gap.y);
  await page.mouse.down();
  for (let step = 1; step <= 10; step += 1) {
    await page.mouse.move(gap.x - step * 40, gap.y - step * 12);
  }
  await page.mouse.up();
  const work = diff(await settle(page), before);
  testInfo.annotations.push({
    type: "informational wall-clock",
    description: `10-step pan took ${Date.now() - started} ms`,
  });

  expect(work.nodePlans).toBeGreaterThan(0);
  expect(work.nodeIndexBuilds + work.nodeIndexUpdates).toBe(0);
  expect(work.edgeIndexBuilds + work.edgeIndexUpdates).toBe(0);
  expect(work.nodesRendered / work.nodePlans).toBeLessThan(200);
  expect(work.nodeCandidates / work.nodePlans).toBeLessThan(300);
  expect(work.edgeGeometry / work.edgePlans).toBeLessThan(600);
  // One pass per plan to order the rendered nodes; nothing else scans the document.
  expect(work.nodeScans).toBeLessThanOrEqual(work.nodePlans);
  expect(work.edgeScans).toBeLessThanOrEqual(work.edgePlans);
});

test("active: dragging and keyboard navigation query a neighbourhood", async ({
  page,
}, testInfo) => {
  test.skip(isMobileProject(testInfo.project.name), "Pointer gestures are covered on desktop");
  await open(page, stressFixture);
  const node = (await page.locator('[data-node-id="n0"]').boundingBox())!;
  await page.mouse.click(node.x + 40, node.y + 12);
  await expect(page.locator('[data-node-id="n0"]')).toHaveAttribute("data-selected", "true");

  let before = await settle(page);
  for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
    await page.keyboard.press(key);
  }
  const navigation = diff(await settle(page), before);
  expect(navigation.navigationQueries).toBe(4);
  expect(navigation.navigationCandidates / navigation.navigationQueries).toBeLessThan(64);
  expect(navigation.nodeIndexBuilds + navigation.edgeIndexBuilds).toBe(0);

  before = await readCounters(page);
  await page.mouse.move(node.x + 40, node.y + 12);
  await page.mouse.down();
  for (let step = 1; step <= 6; step += 1) {
    await page.mouse.move(node.x + 40 + step * 9, node.y + 12 + step * 13);
  }
  await page.mouse.up();
  const drag = diff(await settle(page), before);
  expect(drag.snapQueries).toBeGreaterThan(0);
  expect(drag.snapCandidates / drag.snapQueries).toBeLessThan(32);
  expect(drag.nodeIndexBuilds + drag.edgeIndexBuilds).toBe(0);
  expect(drag.nodeIndexUpdates).toBeGreaterThan(0);
});

test("DOM port measurement is bounded by the rendered nodes", async ({ page }, testInfo) => {
  const settled = await open(page, `${stressFixture}&measurePorts=dom`);
  const rendered = await page.locator('[data-slot="workflow-builder-node"]').count();
  expect(rendered).toBeLessThan(200);
  expect(settled.portMeasurementPasses).toBeGreaterThan(0);
  // Each pass measures the ports of rendered nodes (fewer than 200 nodes, two ports each), never
  // the document's 10,000 ports.
  expect(settled.portMeasurements / settled.portMeasurementPasses).toBeLessThan(400);
  testInfo.annotations.push({
    type: "work",
    description: `${settled.portMeasurementPasses} passes measured ${settled.portMeasurements} ports`,
  });
});

test("bounded stress: minimum zoom keeps rendering below the document size", async ({
  page,
}, testInfo) => {
  const started = Date.now();
  const settled = await open(page, `${stressFixture}&zoom=0.1`);
  testInfo.annotations.push({
    type: "informational wall-clock",
    description: `mount at zoom 0.1 settled after ${Date.now() - started} ms`,
  });
  const nodes = await page.locator('[data-slot="workflow-builder-node"]').count();
  const edges = await page.locator('[data-slot="workflow-builder-edge"]').count();
  expect(nodes).toBeLessThan(1_800);
  expect(edges).toBeLessThan(6_000);
  expect(settled.nodeIndexBuilds).toBe(1);
  expect(settled.edgeIndexBuilds).toBe(1);
  expect(settled.nodesRendered / settled.nodePlans).toBeLessThan(1_800);
  expect(settled.edgeGeometry / Math.max(settled.edgePlans, 1)).toBeLessThan(6_000);
});
