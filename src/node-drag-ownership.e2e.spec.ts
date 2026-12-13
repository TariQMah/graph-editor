// oxlint-disable no-await-in-loop -- pointer gestures are dispatched in order.
import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";

// Node drag ownership (#46): only declared drag surfaces (the header, the port area and
// `GraphNodeDragHandle`) move a node. Plain body controls in the composed fixture use no
// event-propagation workarounds.

const isMobileProject = (projectName: string) => projectName === "mobile-chrome";

type ComposedState = {
  controls: { enabled: boolean; mode: string; resets: number };
  nodes: Array<{ id: string; x: number; y: number }>;
};

async function composedState(page: Page) {
  return JSON.parse(
    (await page.getByLabel("Composed state").textContent()) ?? "{}",
  ) as ComposedState;
}

async function threshold(page: Page) {
  const node = (await composedState(page)).nodes.find((candidate) => candidate.id === "threshold");
  return { x: node!.x, y: node!.y };
}

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

async function mouseDrag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
  await page.mouse.up();
}

async function touchDrag(
  touch: CDPSession,
  from: { x: number; y: number },
  dx: number,
  dy: number,
) {
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let step = 1; step <= 8; step += 1) {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x + (dx * step) / 8, y: from.y + (dy * step) / 8 }],
    });
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

const thresholdNode = (page: Page) =>
  page.locator("[data-slot='workflow-builder-node'][data-node-id='threshold']");

test("body controls edit, toggle and select text without moving the node; surfaces drag", async ({
  page,
}, testInfo) => {
  test.skip(isMobileProject(testInfo.project.name), "Mouse geometry runs on desktop");
  await page.goto("/?fixture=composed-node-body");
  const start = await threshold(page);

  // Text selection inside the body selects text instead of dragging.
  const note = page.getByTestId("threshold-note");
  const noteBox = (await note.boundingBox())!;
  await mouseDrag(page, { x: noteBox.x + 2, y: noteBox.y + noteBox.height / 2 }, 120, 0);
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toContain("Fires");
  expect(await threshold(page)).toEqual(start);

  // Pressing and dragging off a checkbox, a button or the select never moves the node.
  for (const control of [
    page.getByLabel("Threshold enabled"),
    page.getByRole("button", { name: "Reset" }),
    page.getByLabel("Threshold value"),
  ]) {
    await mouseDrag(page, await center(control), 140, 70);
    expect(await threshold(page)).toEqual(start);
  }

  // The controls work normally; focus and selection follow the press, no drag starts.
  const enabled = page.getByLabel("Threshold enabled");
  await enabled.click();
  await expect(enabled).not.toBeChecked();
  await expect(enabled).toBeFocused();
  await expect(thresholdNode(page)).toHaveAttribute("data-selected", "true");
  await page.getByLabel("Threshold mode").selectOption("below");
  await page.getByRole("button", { name: "Reset" }).click();
  await page.getByRole("button", { name: "Reset" }).press("Delete");
  await page.getByRole("button", { name: "Reset" }).press("Shift+ArrowRight");
  expect((await composedState(page)).controls).toEqual({
    enabled: false,
    mode: "below",
    resets: 1,
  });
  expect(await threshold(page)).toEqual(start);
  await expect(thresholdNode(page)).toHaveCount(1);

  // The declared grip in the body drags the node.
  await mouseDrag(page, await center(page.getByLabel("Move Threshold")), 60, 40);
  await expect.poll(() => threshold(page)).not.toEqual(start);
  const afterGrip = await threshold(page);
  expect(afterGrip.x).toBeGreaterThan(start.x);

  // So does the header, including its non-button padding.
  const header = thresholdNode(page).locator("[data-slot='workflow-node-header']");
  const headerBox = (await header.boundingBox())!;
  await mouseDrag(page, { x: headerBox.x + 6, y: headerBox.y + headerBox.height - 4 }, 50, 30);
  await expect.poll(async () => (await threshold(page)).x).toBeGreaterThan(afterGrip.x);
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
});

test("touch drags move the node from the header and grip but not from body content", async ({
  page,
  context,
}, testInfo) => {
  test.skip(!isMobileProject(testInfo.project.name), "Requires a touchscreen context");
  // Fixed graph positions: widen the viewport so both nodes are visible, keeping touch input.
  await page.setViewportSize({ width: 1200, height: 720 });
  await page.goto("/?fixture=composed-node-body");
  const touch = await context.newCDPSession(page);
  const start = await threshold(page);

  // Tapping a body control toggles it without moving the node.
  await page.getByLabel("Threshold enabled").tap();
  await expect(page.getByLabel("Threshold enabled")).not.toBeChecked();
  expect(await threshold(page)).toEqual(start);

  // A touch drag over body text or a control never moves the node.
  await touchDrag(touch, await center(page.getByTestId("threshold-note")), 80, 40);
  await touchDrag(touch, await center(page.getByRole("button", { name: "Reset" })), 80, 40);
  expect(await threshold(page)).toEqual(start);
  expect((await composedState(page)).controls.resets).toBe(0);

  // The header (title button) and the declared grip take touch drags.
  const title = thresholdNode(page).locator("[data-slot='workflow-node-select']");
  await touchDrag(touch, await center(title), 80, 40);
  await expect.poll(async () => (await threshold(page)).x).toBeGreaterThan(start.x);
  const afterHeader = await threshold(page);

  await touchDrag(touch, await center(page.getByLabel("Move Threshold")), 60, 30);
  await expect.poll(async () => (await threshold(page)).x).toBeGreaterThan(afterHeader.x);
  await testInfo.attach("touch node drag", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});
