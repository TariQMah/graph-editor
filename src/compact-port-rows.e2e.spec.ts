// oxlint-disable no-await-in-loop -- port rows are measured one after another.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  getGraphEditorNodePortCenterOffset,
  getGraphEditorNodeSize,
  graphEditorNodePortRowHeight,
} from "./node-metrics";

// Compact port rows (#47): rendered rows, anchors and hit targets agree with the deterministic
// geometry model at representative zooms, on desktop pointers and on touch.

const isMobileProject = (projectName: string) => projectName === "mobile-chrome";

const asPorts = (ids: string[]) => ids.map((id) => ({ id, label: id }));
const promptNode = {
  inputs: asPorts(["prompt", "negative", "seed", "style"]),
  outputs: asPorts(["text", "tokens"]),
};

function node(page: Page, id: string) {
  return page.locator(`[data-slot='workflow-builder-node'][data-node-id='${id}']`);
}

function port(page: Page, nodeId: string, direction: "input" | "output", portId: string) {
  return node(page, nodeId).locator(
    `[data-slot='workflow-node-port'][data-port-direction='${direction}'][data-port-id='${portId}']`,
  );
}

async function box(locator: Locator) {
  const result = await locator.boundingBox();
  if (!result) throw new Error("Element must be rendered");
  return result;
}

async function openFixture(page: Page, zoom: number) {
  await page.goto(`/?fixture=compact-ports&zoom=${zoom}`);
  await expect(page.getByLabel("Edge count")).toHaveText("0");
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

for (const zoom of [0.6, 1, 1.5]) {
  test(`rendered rows and anchors match the geometry model at zoom ${zoom}`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openFixture(page, zoom);
    const nodeBox = await box(node(page, "prompt"));
    const size = getGraphEditorNodeSize(promptNode);
    expect(nodeBox.width / zoom).toBeCloseTo(size.width, 0);
    expect(nodeBox.height / zoom).toBeCloseTo(size.height, 0);

    for (const direction of ["input", "output"] as const) {
      const ports = direction === "input" ? promptNode.inputs : promptNode.outputs;
      for (const [index, { id }] of ports.entries()) {
        const button = port(page, "prompt", direction, id);
        const dot = await box(button.locator("[data-slot='workflow-node-port-dot']"));
        const frame = await box(
          node(page, "prompt")
            .locator(`[data-slot='workflow-node-port-frame'][data-port-direction='${direction}']`)
            .nth(index),
        );
        const centerY = (dot.y + dot.height / 2 - nodeBox.y) / zoom;
        const centerX = (dot.x + dot.width / 2 - nodeBox.x) / zoom;
        const expectedY = getGraphEditorNodePortCenterOffset(promptNode, index, {}, direction);

        // Tolerances cover subpixel scaling only.
        expect(Math.abs(centerY - expectedY)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(frame.height / zoom - graphEditorNodePortRowHeight)).toBeLessThanOrEqual(
          0.25,
        );
        // The anchor sits on the node's outer edge (inside its 1px border).
        expect(Math.abs(centerX - (direction === "input" ? 0 : size.width))).toBeLessThanOrEqual(
          1.5,
        );
      }
    }
  });
}

test("long labels and types truncate without moving anchors", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openFixture(page, 1);
  const nodeBox = await box(node(page, "prompt"));
  const negative = port(page, "prompt", "input", "negative");
  const label = negative.locator("[data-slot='workflow-node-port-label']");
  const frames = node(page, "prompt").locator(
    "[data-slot='workflow-node-port-frame'][data-port-direction='input']",
  );

  expect(await label.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(negative).toHaveAttribute(
    "title",
    "Negative prompt with an unusually long descriptive label (string)",
  );
  const styleType = frames.nth(3).locator("[data-slot='workflow-node-port-type']");
  expect(await styleType.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
    true,
  );

  const rows = await frames.evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      const label = element.querySelector("[data-slot='workflow-node-port-label']")!;
      const meta = element.querySelector("[data-slot='workflow-node-port-meta']");
      return {
        top: rect.top,
        height: rect.height,
        width: rect.width,
        labelRight: label.getBoundingClientRect().right,
        metaLeft: meta?.getBoundingClientRect().left ?? rect.right,
      };
    }),
  );
  for (const [index, row] of rows.entries()) {
    // Every row keeps its slot, height and column width whatever its text, and the label never
    // runs under the metadata.
    expect(
      Math.abs(
        row.top -
          nodeBox.y +
          row.height / 2 -
          getGraphEditorNodePortCenterOffset(promptNode, index, {}, "input"),
      ),
    ).toBeLessThanOrEqual(0.5);
    expect(Math.abs(row.height - graphEditorNodePortRowHeight)).toBeLessThanOrEqual(0.25);
    expect(row.width).toBeCloseTo(rows[0]!.width, 0);
    expect(row.labelRight).toBeLessThanOrEqual(row.metaLeft + 0.5);
  }

  // Required and type information stay available as compact metadata and as a description.
  const prompt = port(page, "prompt", "input", "prompt");
  await expect(
    node(page, "prompt").locator("[data-slot='workflow-node-port-required']"),
  ).toHaveCount(1);
  await expect(prompt).toHaveAccessibleDescription("string, required");
  await expect(prompt).toHaveAccessibleName("Connect to Prompt builder Prompt");
});

for (const zoom of [0.6, 1, 1.5]) {
  test(`pointer connections use the whole row and the outer socket at zoom ${zoom}`, async ({
    page,
  }, testInfo) => {
    test.skip(isMobileProject(testInfo.project.name), "Pointer dragging is covered on desktop");
    await page.setViewportSize({ width: 1200, height: 800 });
    await openFixture(page, zoom);
    const edgeCount = page.getByLabel("Edge count");
    const sourceDot = await box(
      port(page, "prompt", "output", "text").locator("[data-slot='workflow-node-port-dot']"),
    );
    const from = { x: sourceDot.x + sourceDot.width / 2, y: sourceDot.y + sourceDot.height / 2 };

    // Drop on the inner end of the row, far from the anchor dot.
    const textFrame = await box(
      node(page, "render").locator("[data-slot='workflow-node-port-frame']").first(),
    );
    await drag(page, from, {
      x: textFrame.x + textFrame.width - 3,
      y: textFrame.y + textFrame.height / 2,
    });
    await expect(edgeCount).toHaveText("1");

    // Drop just outside the node edge, beside the anchor dot.
    const tokensSource = await box(
      port(page, "prompt", "output", "tokens").locator("[data-slot='workflow-node-port-dot']"),
    );
    const tokensDot = await box(
      port(page, "render", "input", "tokens").locator("[data-slot='workflow-node-port-dot']"),
    );
    await drag(
      page,
      { x: tokensSource.x + tokensSource.width / 2, y: tokensSource.y + tokensSource.height / 2 },
      { x: tokensDot.x - 4 * zoom, y: tokensDot.y + tokensDot.height / 2 },
    );
    await expect(edgeCount).toHaveText("2");
    if (zoom === 1) {
      await testInfo.attach("compact port rows", {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    }
  });
}

test("touch drags connect compact port rows", async ({ page, context }, testInfo) => {
  test.skip(!isMobileProject(testInfo.project.name), "Requires a touchscreen context");
  // Fixed graph positions: widen the viewport so both nodes are visible, keeping touch input.
  await page.setViewportSize({ width: 1200, height: 800 });
  await openFixture(page, 1);
  const edgeCount = page.getByLabel("Edge count");
  const source = await box(port(page, "prompt", "output", "tokens"));
  const target = await box(port(page, "render", "input", "tokens"));
  const touch = await context.newCDPSession(page);
  const from = { x: source.x + source.width - 6, y: source.y + source.height / 2 };
  const to = { x: target.x + target.width / 2, y: target.y + target.height / 2 };

  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [to] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(edgeCount).toHaveText("1");
  await testInfo.attach("touch compact port connection", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});

test("compact port rows pass axe with visible labels in their names", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openFixture(page, 1);
  // A pending connection enables every input port while axe runs.
  await page.getByRole("button", { name: "Start Prompt builder Text", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Connect to Render Text", exact: true }),
  ).toBeEnabled();

  const results = await new AxeBuilder({ page })
    .include("[data-slot='workflow-builder']")
    .analyze();
  expect(
    results.violations.filter(
      (violation) => violation.impact === "serious" || violation.impact === "critical",
    ),
  ).toEqual([]);
  const nameResults = await new AxeBuilder({ page })
    .include("[data-slot='workflow-builder']")
    .withRules(["label-content-name-mismatch"])
    .analyze();
  expect(nameResults.violations).toEqual([]);
  expect(
    nameResults.passes
      .flatMap((rule) => rule.nodes)
      .filter((result) => result.html.includes('data-slot="workflow-node-port"')).length,
  ).toBeGreaterThan(0);

  // Keyboard completion still works on the compact rows.
  await page.getByRole("button", { name: "Connect to Render Text", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Edge count")).toHaveText("1");
});
