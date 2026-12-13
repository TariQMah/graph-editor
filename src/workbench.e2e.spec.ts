import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const isMobileProject = (projectName: string) => projectName === "mobile-chrome";

async function expectNoHorizontalPageOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(1);
}

/** Narrow workbenches present the palette and inspector as drawers that start closed. */
async function openPaneOnMobile(page: Page, projectName: string, pane: "Palette" | "Inspector") {
  if (!isMobileProject(projectName)) {
    return;
  }
  await page.getByRole("button", { name: `Show ${pane}`, exact: true }).click();
  await expect(page.getByRole("region", { name: pane, exact: true })).toBeVisible();
}

test("switches example graphs and resets edited labels", async ({ page }, testInfo) => {
  await page.goto("/");

  await expect(page.getByLabel("Graph")).toHaveValue("lead-routing");
  await page.getByLabel("Graph").selectOption("data-pipeline");
  await expect(page.getByLabel("Graph")).toHaveValue("data-pipeline");
  await expect(page.getByRole("button", { name: "Events ingested", exact: true })).toBeVisible();
  await expect(page.getByText("7 nodes").first()).toBeVisible();

  await page.getByRole("button", { name: "Events ingested", exact: true }).click();
  await openPaneOnMobile(page, testInfo.project.name, "Inspector");
  await page.locator("#inspector-label").fill("Warehouse intake");
  await page.getByRole("button", { name: "Apply" }).click({ force: true });
  await expect(page.getByRole("button", { name: "Warehouse intake", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Reset" }).first().click();
  await expect(page.getByRole("button", { name: "Events ingested", exact: true })).toBeVisible();
});

test("creates nodes from the palette and edits custom node fields", async ({ page }, testInfo) => {
  await page.goto("/");

  await expect(page.getByText("6 nodes").first()).toBeVisible();

  if (isMobileProject(testInfo.project.name)) {
    await openPaneOnMobile(page, testInfo.project.name, "Palette");
    await page.getByPlaceholder("Search nodes").fill("Retry");
    await page.getByRole("button", { name: "Retry/backoff" }).click();
    // Adding from the drawer closes it so the new node is visible.
    await expect(page.getByRole("region", { name: "Palette", exact: true })).toBeHidden();
  } else {
    const surface = page.locator("[data-slot='workflow-builder-surface']");
    const surfaceBox = (await surface.boundingBox())!;
    await page.getByRole("button", { name: "Retry/backoff" }).dragTo(surface, {
      targetPosition: {
        x: Math.round(surfaceBox.width * 0.75),
        y: Math.round(surfaceBox.height * 0.75),
      },
    });
  }
  await expect(page.getByText("7 nodes").first()).toBeVisible();

  await page.getByRole("button", { name: "Lead created", exact: true }).click();
  if (isMobileProject(testInfo.project.name)) {
    await expectNoHorizontalPageOverflow(page);
  }
  await openPaneOnMobile(page, testInfo.project.name, "Inspector");
  await page.locator("#inspector-owner").fill("Lifecycle Ops");
  await page.locator("#inspector-setting").fill("source == crm");
  await page.getByRole("button", { name: "Apply" }).click({ force: true });
  await expect(page.locator("#inspector-owner")).toHaveValue("Lifecycle Ops");
});

test("supports duplicate, delete, undo, and redo commands", async ({ page }, testInfo) => {
  await page.goto("/");

  await page.getByRole("button", { name: "Lead created", exact: true }).click();
  if (isMobileProject(testInfo.project.name)) {
    await expectNoHorizontalPageOverflow(page);
  }
  await expect(page.locator("#inspector-label")).toHaveValue("Lead created");
  await page.getByRole("button", { name: "Duplicate" }).first().click();
  await expect(page.getByRole("button", { name: "Lead created", exact: true })).toHaveCount(2);

  await page.getByRole("button", { name: "Lead created", exact: true }).first().click();
  if (isMobileProject(testInfo.project.name)) {
    await expectNoHorizontalPageOverflow(page);
  }
  await page.getByRole("button", { name: "Delete" }).first().click();
  await expect(page.getByRole("button", { name: "Lead created", exact: true })).toHaveCount(1);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Lead created", exact: true })).toHaveCount(2);

  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.getByRole("button", { name: "Lead created", exact: true })).toHaveCount(1);
});

test("undoes and redoes a node drag as one operation", async ({ page }, testInfo) => {
  await page.goto("/");

  if (isMobileProject(testInfo.project.name)) {
    await page.getByRole("button", { name: "Lead created", exact: true }).click();
    await expectNoHorizontalPageOverflow(page);
    await page.getByRole("button", { name: "Duplicate" }).click();
    await expect(page.getByRole("button", { name: "Lead created", exact: true })).toHaveCount(2);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: "Lead created", exact: true })).toHaveCount(1);
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(page.getByRole("button", { name: "Lead created", exact: true })).toHaveCount(2);
    return;
  }

  const node = page.locator("[data-slot='workflow-builder-node'][data-node-id='lead-created']");
  const getNodePosition = () =>
    node.evaluate((element) => {
      const style = getComputedStyle(element);
      return `${style.left},${style.top}`;
    });
  const originalPosition = await getNodePosition();
  const box = await node.boundingBox();
  expect(box).not.toBeNull();

  await page.mouse.move(box!.x + 40, box!.y + 32);
  await page.mouse.down();
  await page.mouse.move(box!.x + 150, box!.y + 72, { steps: 8 });
  await page.mouse.up();

  const movedPosition = await getNodePosition();
  expect(movedPosition).not.toBe(originalPosition);
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => getNodePosition()).toBe(originalPosition);

  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(() => getNodePosition()).toBe(movedPosition);
});

test("appends from the context pad and exports JSON", async ({ page }, testInfo) => {
  await page.goto("/");

  await page.getByRole("button", { name: "Lead created", exact: true }).click();
  if (isMobileProject(testInfo.project.name)) {
    await expectNoHorizontalPageOverflow(page);
  }
  await page.getByRole("button", { name: "Append node" }).click();
  await expect(page.getByText("7 nodes").first()).toBeVisible();
  await expect(
    page.locator("[data-slot='workflow-node-select'][aria-label='Retry/backoff']"),
  ).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  expect((await download).suggestedFilename()).toBe("graph-editor-document.json");
});

test("filters the palette and toggles the minimap", async ({ page }, testInfo) => {
  await page.goto("/");

  await expect(page.getByLabel("Workflow minimap")).toBeVisible();
  await page.getByRole("button", { name: "Hide minimap" }).click();
  await expect(page.getByLabel("Workflow minimap")).toBeHidden();
  await page.getByRole("button", { name: "Show minimap" }).click();
  await expect(page.getByLabel("Workflow minimap")).toBeVisible();

  await openPaneOnMobile(page, testInfo.project.name, "Palette");
  await page.getByPlaceholder("Search nodes").fill("Retry");
  await expect(page.getByRole("button", { name: "Retry/backoff" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Event trigger" })).toBeHidden();
});

test("direct canvas rejects cycle-forming connections through core validation", async ({
  page,
}, testInfo) => {
  test.skip(
    isMobileProject(testInfo.project.name),
    "Pointer connection dragging is covered on desktop",
  );
  await page.goto("/?fixture=canvas-connection-validation");

  const edgeCount = page.getByLabel("Edge count");
  await expect(edgeCount).toHaveText("1");

  const dragConnection = async (sourceName: string, targetName: string) => {
    const source = page.getByRole("button", { name: sourceName });
    const target = page.getByRole("button", { name: targetName });
    const sourceBox = await source.boundingBox();
    const targetBox = await target.boundingBox();
    expect(sourceBox).not.toBeNull();
    expect(targetBox).not.toBeNull();

    await page.mouse.move(
      sourceBox!.x + sourceBox!.width / 2,
      sourceBox!.y + sourceBox!.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      targetBox!.x + targetBox!.width / 2,
      targetBox!.y + targetBox!.height / 2,
      { steps: 8 },
    );
    await page.mouse.up();
  };

  await dragConnection("B Out", "C In");
  await expect(edgeCount).toHaveText("2");

  await dragConnection("C Out", "A In");
  await expect(edgeCount).toHaveText("2");
});

test("connects output and input ports with a touch drag", async ({ page, context }, testInfo) => {
  test.skip(!isMobileProject(testInfo.project.name), "Requires a touchscreen context");
  // The validation fixture uses fixed graph positions; show all three nodes while retaining touch input.
  await page.setViewportSize({ width: 1200, height: 720 });
  await page.goto("/?fixture=canvas-connection-validation");

  const edgeCount = page.getByLabel("Edge count");
  await expect(edgeCount).toHaveText("1");
  const output = page.getByRole("button", { name: "Start B Out" });
  const input = page.getByRole("button", { name: "Connect to C In" });
  await expect(input).toBeDisabled();
  await output.tap();
  await expect(input).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(input).toBeDisabled();

  const source = await output.boundingBox();
  const target = await input.boundingBox();
  if (!source || !target) {
    throw new Error("Both ports must be visible to use the touchscreen");
  }
  const from = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
  const to = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
  const touch = await context.newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [to] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(edgeCount).toHaveText("2");
  await testInfo.attach("touch connection", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});

test("supports keyboard duplicate and group commands", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "Lead created", exact: true }).click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+D" : "Control+D");
  await expect(page.getByRole("button", { name: "Lead created", exact: true })).toHaveCount(2);

  await page.getByRole("button", { name: "Lead created", exact: true }).first().click();
  await page.getByRole("button", { name: "Group selection" }).first().click();
  await expect(
    page.locator("[data-slot='workflow-builder-group'][data-selected='true']"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Ungroup selection" }).first()).toBeEnabled();
  await page.getByRole("button", { name: "Ungroup selection" }).first().click();
});

test("imports JSON and honors read-only mode", async ({ page }, testInfo) => {
  await page.goto("/");

  await page.locator("input[type='file']").setInputFiles({
    name: "imported-graph.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        nodes: [{ id: "imported", label: "Imported node", x: 0, y: 0 }],
        edges: [],
      }),
    ),
  });
  await expect(page.getByRole("button", { name: "Imported node", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Read only" }).click();
  await page.getByRole("button", { name: "Imported node", exact: true }).click();
  await expect(page.getByRole("button", { name: "Delete" }).first()).toBeDisabled();
  await openPaneOnMobile(page, testInfo.project.name, "Palette");
  await expect(page.getByRole("button", { name: "Retry/backoff" })).toBeDisabled();
});

test("shows and dismisses invalid import errors", async ({ page }) => {
  await page.goto("/");

  await page.locator("input[type='file']").setInputFiles({
    name: "broken-graph.json",
    mimeType: "application/json",
    buffer: Buffer.from("{"),
  });

  await expect(page.getByRole("alert")).toContainText("Import failed");
  await expect(page.getByRole("button", { name: "Lead created", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Dismiss error" }).click();
  await expect(page.getByRole("alert")).toBeHidden();
});

test("supports keyboard node navigation and nudging", async ({ page }, testInfo) => {
  test.skip(isMobileProject(testInfo.project.name), "Keyboard node movement is covered on desktop");
  await page.goto("/");

  const canvas = page.locator("[data-slot='workflow-builder']");
  const leadNode = page.locator("[data-slot='workflow-builder-node'][data-node-id='lead-created']");
  const rightAlignedNode = page.locator(
    "[data-slot='workflow-builder-node'][data-node-id='enterprise']",
  );
  const getNodePosition = (node: typeof leadNode) =>
    node.evaluate((element) => {
      const style = getComputedStyle(element);
      return `${style.left},${style.top}`;
    });

  await page.getByRole("button", { name: "Lead created", exact: true }).click();
  const originalLeadPosition = await getNodePosition(leadNode);
  await canvas.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => getNodePosition(leadNode)).not.toBe(originalLeadPosition);

  await page.getByRole("button", { name: "Lead created", exact: true }).click();
  await expect(leadNode).toHaveAttribute("data-selected", "true");
  await canvas.focus();
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-slot")))
    .toBe("workflow-builder");
  await page.keyboard.press("ArrowRight");
  await expect(rightAlignedNode).toHaveAttribute("data-selected", "true");

  const originalRightAlignedPosition = await getNodePosition(rightAlignedNode);
  await page.getByRole("button", { name: "Read only" }).click();
  await canvas.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => getNodePosition(rightAlignedNode)).toBe(originalRightAlignedPosition);
});

test("has no serious accessibility violations in the workbench", async ({ page }) => {
  await page.goto("/");

  const results = await new AxeBuilder({ page }).include("[data-slot='graph-workbench']").analyze();
  const seriousViolations = results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );

  expect(seriousViolations).toEqual([]);
});

test("composes an interactive node body without breaking drag, select, connect or minimize", async ({
  page,
}, testInfo) => {
  test.skip(isMobileProject(testInfo.project.name), "Pointer geometry is covered on desktop");
  await page.goto("/?fixture=composed-node-body");
  const state = async () =>
    JSON.parse((await page.getByLabel("Composed state").textContent()) ?? "{}") as {
      edges: number;
      values: Record<string, string>;
      nodes: Array<{ id: string; x: number; y: number; minimized?: boolean }>;
    };
  const threshold = async () => (await state()).nodes.find((node) => node.id === "threshold")!;

  // Editing inside the body neither drags the node nor runs graph shortcuts.
  const input = page.getByLabel("Threshold value");
  const inputBox = (await input.boundingBox())!;
  await page.mouse.move(inputBox.x + 10, inputBox.y + inputBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(inputBox.x + 120, inputBox.y + 80, { steps: 6 });
  await page.mouse.up();
  expect(await threshold()).toMatchObject({ x: 400, y: 96 });
  await input.fill("0.75");
  await input.press("Delete");
  await input.press("Shift+ArrowRight");
  expect((await state()).values.threshold).toBe("0.75");
  expect(await threshold()).toMatchObject({ x: 400, y: 96 });

  // The ports sit below the body and still connect.
  const source = page.getByRole("button", { name: "Start Source Out" });
  const target = page.getByRole("button", { name: "Connect to Threshold In" });
  const inputPortBox = (await target.boundingBox())!;
  expect(inputPortBox.y).toBeGreaterThan(inputBox.y + inputBox.height);
  const sourceBox = (await source.boundingBox())!;
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    inputPortBox.x + inputPortBox.width / 2,
    inputPortBox.y + inputPortBox.height / 2,
    {
      steps: 8,
    },
  );
  await page.mouse.up();
  await expect.poll(async () => (await state()).edges).toBe(1);

  // Dragging by the header still moves the node.
  const header = page.locator('[data-node-id="threshold"] [data-slot="workflow-node-select"]');
  const headerBox = (await header.boundingBox())!;
  await page.mouse.move(headerBox.x + 20, headerBox.y + headerBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(headerBox.x + 100, headerBox.y + headerBox.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await threshold()).x).toBeGreaterThan(400);

  // Minimizing hides the body.
  await page.locator('[data-node-id="threshold"] [data-slot="workflow-node-minimize"]').click();
  await expect.poll(async () => (await threshold()).minimized).toBe(true);
  await expect(page.getByLabel("Threshold value")).toHaveCount(0);

  // Minimized nodes keep compact inline content in the header, still editable without dragging.
  const inline = page.getByLabel("Threshold inline value");
  await expect(inline).toBeVisible();
  const before = await threshold();
  await inline.fill("0.9");
  await inline.press("Delete");
  expect((await state()).values.threshold).toBe("0.9");
  expect(await threshold()).toMatchObject({ x: before.x, y: before.y });
});

test("collapses and restores docked panes without leaving the canvas", async ({
  page,
}, testInfo) => {
  test.skip(isMobileProject(testInfo.project.name), "Narrow containers use drawers");
  await page.goto("/");

  const palette = page.getByRole("region", { name: "Palette", exact: true });
  const canvas = page.locator("[data-slot='workflow-builder-surface']");
  await expect(palette).toBeVisible();
  const dockedWidth = (await canvas.boundingBox())!.width;

  await page.getByRole("button", { name: "Hide palette", exact: true }).click();
  await expect(palette).toBeHidden();
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(dockedWidth);

  await page.getByRole("button", { name: "Show Palette", exact: true }).click();
  await expect(palette).toBeVisible();

  const splitter = page.getByRole("separator", { name: /Palette/ });
  const before = (await palette.boundingBox())!.width;
  await splitter.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await palette.boundingBox())!.width).toBeGreaterThan(before);
});

test("auto layout keeps pinned nodes and arranging a selection leaves other nodes in place", async ({
  page,
}, testInfo) => {
  test.skip(
    isMobileProject(testInfo.project.name),
    "Multi-selection geometry is covered on desktop",
  );
  await page.goto("/");
  await page.getByLabel("Graph").selectOption("pinned-group-layout");

  const graphNode = (id: string) =>
    page.locator(`[data-slot='workflow-builder-node'][data-node-id='${id}']`);
  const positionOf = (id: string) =>
    graphNode(id).evaluate((element) => {
      const style = getComputedStyle(element);
      return `${style.left},${style.top}`;
    });
  const positionsOf = async (ids: readonly string[]) =>
    Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await positionOf(id)])));

  const pinnedBefore = await positionOf("orders-feed");
  const validateBefore = await positionOf("validate-order");
  await page.getByRole("button", { name: "Auto layout", exact: true }).click();
  await expect.poll(() => positionOf("validate-order")).not.toBe(validateBefore);
  expect(await positionOf("orders-feed")).toBe(pinnedBefore);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => positionOf("validate-order")).toBe(validateBefore);

  // Clicking a grouped node selects its group; the layout command then arranges only its members.
  const arranged = ["geo-lookup", "fraud-score", "merge-signals"];
  const untouched = ["orders-feed", "validate-order", "route-order"];
  const enrichment = page.locator(
    "[data-slot='workflow-builder-group'][data-group-id='enrichment']",
  );
  await page.getByRole("button", { name: "Geo lookup", exact: true }).click();
  await expect(enrichment).toHaveAttribute("data-selected", "true");

  const untouchedBefore = await positionsOf(untouched);
  const arrangedBefore = await positionsOf(arranged);
  await page.getByRole("button", { name: "Arrange selection", exact: true }).click();
  await expect.poll(() => positionsOf(arranged)).not.toEqual(arrangedBefore);
  expect(await positionsOf(untouched)).toEqual(untouchedBefore);
  // The arranged group stays selected so it can be adjusted or arranged again.
  await expect(enrichment).toHaveAttribute("data-selected", "true");
});
