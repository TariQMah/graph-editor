import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Connection rejection diagnostics (#41): the verdict of the connection checker is shown near a
// pointer drag, announced through the canvas status region, and identical for keyboard attempts.

const isMobileProject = (projectName: string) => projectName === "mobile-chrome";

function status(page: Page) {
  return page.locator("[data-slot='workflow-builder-connection-status']");
}

/** The canvas live region, found through the accessibility tree rather than its slot. */
function canvasStatus(page: Page) {
  return page.locator("[data-slot='workflow-builder']").getByRole("status");
}

function rejection(page: Page) {
  return page.locator("[data-slot='workflow-builder-connection-rejection']");
}

/** Activates an output and then an input with Enter only, as a keyboard user would. */
async function connectByKeyboard(page: Page, sourceName: string, targetName: string) {
  await page.getByRole("button", { name: `Start ${sourceName}`, exact: true }).focus();
  await page.keyboard.press("Enter");
  const target = page.getByRole("button", { name: `Connect to ${targetName}`, exact: true });
  await expect(target).toBeEnabled();
  await target.focus();
  await page.keyboard.press("Enter");
}

test.beforeEach(async ({ page }) => {
  await page.goto("/?fixture=canvas-connection-validation");
  await expect(page.getByLabel("Edge count")).toHaveText("1");
});

test("a refused pointer drop previews and announces the checker's reason", async ({
  page,
}, testInfo) => {
  test.skip(isMobileProject(testInfo.project.name), "Pointer dragging is covered on desktop");
  const edgeCount = page.getByLabel("Edge count");
  const hint = page.locator("[data-slot='workflow-builder-connection-hint']");
  const source = (await page.getByRole("button", { name: "Start B Out" }).boundingBox())!;
  const target = (await page.getByRole("button", { name: "Connect to A In" }).boundingBox())!;

  await expect(status(page)).toHaveAttribute("role", "status");
  await expect(status(page)).toHaveAttribute("aria-live", "polite");
  await expect(status(page)).toBeEmpty();

  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
  // Hovering the refusing port previews the same verdict next to the pointer.
  await expect(hint).toHaveText("Cannot connect B Out to A In: it would create a cycle.");
  await expect(hint).toHaveAttribute("data-reason", "cycle");
  await expect(hint).toHaveAttribute("aria-hidden", "true");
  await page.mouse.up();

  await expect(hint).toHaveCount(0);
  await expect(edgeCount).toHaveText("1");
  await expect(canvasStatus(page)).toHaveText(
    "Cannot connect B Out to A In: it would create a cycle.",
  );
  await expect(rejection(page)).toHaveAttribute("data-reason", "cycle");
  await expect(rejection(page)).toHaveAttribute("data-input", "pointer");
  await expect(rejection(page)).toBeInViewport();

  // A compatible drop succeeds and clears the stale rejection.
  const output = (await page.getByRole("button", { name: "Start B Out" }).boundingBox())!;
  const input = (await page.getByRole("button", { name: "Connect to C In" }).boundingBox())!;
  await page.mouse.move(output.x + output.width / 2, output.y + output.height / 2);
  await page.mouse.down();
  await page.mouse.move(input.x + input.width / 2, input.y + input.height / 2, { steps: 8 });
  await expect(hint).toHaveCount(0);
  await page.mouse.up();
  await expect(edgeCount).toHaveText("2");
  await expect(status(page)).toBeEmpty();
});

test("keyboard attempts receive the same distinguishable reasons", async ({ page }) => {
  const edgeCount = page.getByLabel("Edge count");

  await connectByKeyboard(page, "C Out", "B In");
  await expect(canvasStatus(page)).toHaveText(
    "Cannot connect C Out to B In: the input already has a connection.",
  );
  await expect(rejection(page)).toHaveAttribute("data-reason", "input-occupied");
  await expect(rejection(page)).toHaveAttribute("data-input", "keyboard");
  // Focus stays on the refusing port, so the user can pick another target.
  await expect(page.getByRole("button", { name: "Connect to B In", exact: true })).toBeFocused();

  await connectByKeyboard(page, "B Out", "D In");
  await expect(canvasStatus(page)).toHaveText(
    "Cannot connect B Out to D In: the port types are incompatible.",
  );
  await expect(rejection(page)).toHaveAttribute("data-reason", "type-mismatch");

  await connectByKeyboard(page, "A Out", "B In");
  await expect(rejection(page)).toHaveAttribute("data-reason", "duplicate");

  await connectByKeyboard(page, "B Out", "A In");
  await expect(rejection(page)).toHaveAttribute("data-reason", "cycle");

  await page.keyboard.press("Escape");
  await expect(status(page)).toBeEmpty();
  await expect(edgeCount).toHaveText("1");
});

test("rejection feedback and port names pass axe", async ({ page }) => {
  await connectByKeyboard(page, "C Out", "B In");
  await expect(rejection(page)).toBeVisible();
  // Leave a connection pending so every input port is enabled while axe runs.
  await page.getByRole("button", { name: "Start B Out", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Connect to C In", exact: true })).toBeEnabled();

  const results = await new AxeBuilder({ page })
    .include("[data-slot='workflow-builder']")
    .analyze();
  const seriousViolations = results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  expect(seriousViolations).toEqual([]);

  // #59: port buttons' accessible names contain their visible text (WCAG 2.5.3).
  const nameResults = await new AxeBuilder({ page })
    .include("[data-slot='workflow-builder']")
    .withRules(["label-content-name-mismatch"])
    .analyze();
  expect(nameResults.violations).toEqual([]);
  const checkedPorts = nameResults.passes
    .flatMap((rule) => rule.nodes)
    .filter((node) => node.html.includes('data-slot="workflow-node-port"'));
  expect(checkedPorts.length).toBeGreaterThan(0);
});
