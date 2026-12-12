import { expect, test, type Locator, type Page } from "@playwright/test";

// Pan/zoom, marquee, connection, and keyboard flows through the headless interaction controller
// (#39). Node drag, touch connections, and keyboard nudging stay covered in workbench.e2e.spec.ts.

const isMobileProject = (projectName: string) => projectName === "mobile-chrome";

function viewportTransform(page: Page) {
  return page
    .locator("[data-slot='workflow-builder-viewport']")
    .evaluate((element) => (element as HTMLElement).style.transform);
}

/** A point on the canvas whose hit target is the empty surface or viewport, not a node or edge. */
async function emptySurfacePoint(surface: Locator) {
  const point = await surface.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    for (let y = rect.top + 24; y < rect.bottom - 24; y += 16) {
      for (let x = rect.left + 24; x < rect.right - 24; x += 16) {
        const hit = document.elementFromPoint(x, y);
        const slot = hit?.getAttribute("data-slot");
        if (slot === "workflow-builder-surface" || slot === "workflow-builder-viewport") {
          return { x, y };
        }
      }
    }
    return null;
  });
  expect(point).not.toBeNull();
  return point!;
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(isMobileProject(testInfo.project.name), "Pointer and wheel gestures run on desktop");
  await page.goto("/");
});

test("pans by dragging the empty canvas and zooms with ctrl+wheel", async ({ page }) => {
  const surface = page.locator("[data-slot='workflow-builder-surface']");
  const zoomLabel = page.getByText(/^\d+%$/);
  const startTransform = await viewportTransform(page);
  const start = await emptySurfacePoint(surface);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 80, start.y + 40, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => viewportTransform(page)).not.toBe(startTransform);
  const pannedTransform = await viewportTransform(page);
  expect(pannedTransform).toMatch(/scale\(/);

  const zoomBefore = await zoomLabel.textContent();
  const zoomAt = await emptySurfacePoint(surface);
  await page.mouse.move(zoomAt.x, zoomAt.y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  await expect(zoomLabel).not.toHaveText(zoomBefore ?? "");
  await expect.poll(() => viewportTransform(page)).not.toBe(pannedTransform);

  // Toolbar zoom goes through the same viewport transition.
  const zoomAfterWheel = await zoomLabel.textContent();
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(zoomLabel).not.toHaveText(zoomAfterWheel ?? "");
});

test("marquee selects nodes and clears on escape", async ({ page }) => {
  const surface = page.locator("[data-slot='workflow-builder-surface']");
  const canvas = page.locator("[data-slot='workflow-builder']");
  const start = await emptySurfacePoint(surface);
  const box = (await surface.boundingBox())!;

  await page.keyboard.down("Shift");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 24, box.y + box.height - 24, { steps: 10 });
  await expect(page.locator("[data-slot='workflow-builder-marquee']")).toBeVisible();
  await page.mouse.up();
  await page.keyboard.up("Shift");

  await expect(page.locator("[data-slot='workflow-builder-marquee']")).toHaveCount(0);
  const selected = page.locator("[data-slot='workflow-builder-node'][data-selected='true']");
  await expect.poll(() => selected.count()).toBeGreaterThan(0);

  await canvas.focus();
  await page.keyboard.press("Escape");
  await expect(selected).toHaveCount(0);
});

test("connection drag previews, cancels on release over empty canvas, and connects on a port", async ({
  page,
}) => {
  await page.goto("/?fixture=canvas-connection-validation");
  const edgeCount = page.getByLabel("Edge count");
  await expect(edgeCount).toHaveText("1");

  const source = (await page.getByRole("button", { name: "B Out" }).boundingBox())!;
  const target = (await page.getByRole("button", { name: "C In" }).boundingBox())!;
  const surface = page.locator("[data-slot='workflow-builder-surface']");
  const preview = page.locator("[data-slot='workflow-builder-connection-preview']");

  // Release over empty canvas: the preview follows the pointer, then the drag cancels.
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  const empty = await emptySurfacePoint(surface);
  await page.mouse.move(empty.x, empty.y, { steps: 6 });
  await expect(preview).toHaveCount(1);
  const midPath = await preview.getAttribute("d");
  await page.mouse.move(empty.x + 10, empty.y + 10, { steps: 2 });
  await expect.poll(() => preview.getAttribute("d")).not.toBe(midPath);
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expect(edgeCount).toHaveText("1");

  // Release on a compatible input: the connection is created.
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(edgeCount).toHaveText("2");
  await expect(preview).toHaveCount(0);
});

test("keyboard navigation and escape keep working after a pan", async ({ page }) => {
  const canvas = page.locator("[data-slot='workflow-builder']");
  const surface = page.locator("[data-slot='workflow-builder-surface']");
  const start = await emptySurfacePoint(surface);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 30, start.y + 20, { steps: 4 });
  await page.mouse.up();

  await page.getByRole("button", { name: "Lead created", exact: true }).click();
  const lead = page.locator("[data-slot='workflow-builder-node'][data-node-id='lead-created']");
  await expect(lead).toHaveAttribute("data-selected", "true");
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await expect(lead).not.toHaveAttribute("data-selected", "true");
  await expect(
    page.locator("[data-slot='workflow-builder-node'][data-selected='true']"),
  ).toHaveCount(1);

  await canvas.focus();
  await page.keyboard.press("Escape");
  await expect(
    page.locator("[data-slot='workflow-builder-node'][data-selected='true']"),
  ).toHaveCount(0);
});
