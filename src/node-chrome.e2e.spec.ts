import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

// Generic node chrome (#49): contextual actions, a keyboard-discoverable menu, focus that is
// distinct from selection, and connection-target states during connection gestures.

async function openFixture(page: Page) {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/?fixture=node-chrome");
  await expect(page.locator("[data-slot='workflow-builder-node']")).toHaveCount(3);
}

function canvasNode(page: Page, id: string) {
  return page.locator(`[data-slot='workflow-builder-node'][data-node-id='${id}']`);
}

function shell(page: Page, id: string) {
  return canvasNode(page, id).locator("[data-slot='workflow-node']");
}

function opacity(locator: Locator) {
  return locator.evaluate((element) => getComputedStyle(element).opacity);
}

function frame(page: Page, nodeId: string, direction: "input" | "output", portId: string) {
  return canvasNode(page, nodeId).locator(
    `[data-slot='workflow-node-port-frame'][data-port-direction='${direction}']:has([data-port-id='${portId}'])`,
  );
}

async function chromeState(page: Page) {
  return JSON.parse((await page.getByLabel("Chrome state").textContent()) ?? "{}") as {
    edges: number;
    menuActions: string[];
  };
}

async function expectNoSeriousAxeViolations(page: Page, include: string) {
  const results = await new AxeBuilder({ page }).include(include).analyze();
  expect(
    results.violations.filter(
      (violation) => violation.impact === "serious" || violation.impact === "critical",
    ),
  ).toEqual([]);
}

test.describe("desktop pointer", () => {
  test.skip(({ isMobile }) => isMobile, "Hover and pointer geometry are covered on desktop");

  test("secondary actions are contextual and the menu is keyboard discoverable", async ({
    page,
  }) => {
    await openFixture(page);
    const actions = canvasNode(page, "render").locator("[data-slot='graph-node-actions']");
    // Idle: the header shows the label only; the actions are transparent but present.
    await expect.poll(() => opacity(actions)).toBe("0");
    await expect(actions.getByRole("button")).toHaveCount(2);

    // Hover reveals them.
    await canvasNode(page, "render").getByRole("button", { name: "Render", exact: true }).hover();
    await expect.poll(() => opacity(actions)).toBe("1");
    await page.mouse.move(1150, 880);
    await expect.poll(() => opacity(actions)).toBe("0");

    // Tab reaches every action from the title and reveals the surface.
    const title = canvasNode(page, "render").getByRole("button", { name: "Render", exact: true });
    await title.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Minimize Render" })).toBeFocused();
    await expect.poll(() => opacity(actions)).toBe("1");
    await page.keyboard.press("Tab");
    const trigger = page.getByRole("button", { name: "Open Render menu" });
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-haspopup", "menu");

    await page.keyboard.press("Enter");
    const item = page.getByRole("menuitem", { name: "Inspect Render" });
    await expect(item).toBeVisible();
    // The trigger stays visible while its menu is open, although focus left the node.
    await expect.poll(() => opacity(actions)).toBe("1");
    await expect(item).toBeFocused();
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => (await chromeState(page)).menuActions)
      .toEqual(["inspect:render"]);
    await expect(trigger).toBeFocused();

    // Selection keeps the actions visible without hover or focus.
    await canvasNode(page, "failing").getByRole("button", { name: "Failing", exact: true }).click();
    await page.mouse.move(1150, 880);
    await expect(shell(page, "failing")).toHaveAttribute("data-selected", "true");
    const failingActions = canvasNode(page, "failing").locator("[data-slot='graph-node-actions']");
    await expect.poll(() => opacity(failingActions)).toBe("1");
    // The error status is persistent state, not a contextual action.
    await expect(
      canvasNode(page, "failing").locator("[data-slot='graph-node-status-dot']"),
    ).toHaveAttribute("data-tone", "error");
  });

  test("keyboard focus and graph selection are independently visible", async ({ page }) => {
    await openFixture(page);
    // Compare settled colors rather than frames of the border transition.
    await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; }" });
    await canvasNode(page, "source").getByRole("button", { name: "Source", exact: true }).click();
    await expect(shell(page, "source")).toHaveAttribute("data-selected", "true");

    // Move keyboard focus to another node without selecting it.
    const renderTitle = canvasNode(page, "render").getByRole("button", {
      name: "Render",
      exact: true,
    });
    await renderTitle.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(renderTitle).toBeFocused();

    const style = (id: string) =>
      shell(page, id).evaluate((element) => {
        const computed = getComputedStyle(element);
        return {
          border: computed.borderTopColor,
          outline: computed.outlineStyle,
          outlineOffset: computed.outlineOffset,
        };
      });
    const selectedOnly = await style("source");
    const focusedOnly = await style("render");
    const neither = await style("failing");
    expect(selectedOnly.outline).toBe("none");
    expect(focusedOnly.outline).toBe("solid");
    expect(focusedOnly.outlineOffset).toBe("2px");
    expect(selectedOnly.border).not.toBe(neither.border);
    expect(focusedOnly.border).toBe(neither.border);
    await expect(shell(page, "render")).not.toHaveAttribute("data-selected", "true");

    // Selecting by keyboard keeps focus: the node shows both states, the previous one neither.
    await page.keyboard.press("Enter");
    await expect(shell(page, "render")).toHaveAttribute("data-selected", "true");
    await expect(shell(page, "source")).not.toHaveAttribute("data-selected", "true");
    await expect
      .poll(() => style("render"))
      .toEqual({ ...selectedOnly, outline: "solid", outlineOffset: "2px" });
    await expect.poll(async () => (await style("source")).border).toBe(neither.border);
  });

  test("connection gestures emphasize compatible targets and keep rejections discoverable", async ({
    page,
  }) => {
    await openFixture(page);
    await expect(
      page.locator("[data-slot='workflow-builder'] [data-connection-target]"),
    ).toHaveCount(0);

    // Pointer: the targets are classified as soon as the drag starts.
    const from = (await page.getByRole("button", { name: "Start Source Text" }).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 120, { steps: 4 });
    await expect(frame(page, "source", "output", "text")).toHaveAttribute(
      "data-connection-target",
      "origin",
    );
    await expect(frame(page, "render", "input", "text")).toHaveAttribute(
      "data-connection-target",
      "compatible",
    );
    await expect(frame(page, "render", "input", "budget")).toHaveAttribute(
      "data-connection-target",
      "incompatible",
    );
    await expect(frame(page, "failing", "input", "image")).toHaveAttribute(
      "data-connection-target",
      "incompatible",
    );
    await expect(shell(page, "failing")).toHaveAttribute("data-connection-target", "incompatible");
    await expect(shell(page, "render")).toHaveAttribute("data-connection-target", "compatible");
    // Incompatible ports are dimmed at the dot; labels keep their contrast.
    const budgetDot = frame(page, "render", "input", "budget").locator(
      "[data-slot='workflow-node-port-dot']",
    );
    expect(Number(await opacity(budgetDot))).toBeLessThan(0.5);
    const textDot = frame(page, "render", "input", "text").locator(
      "[data-slot='workflow-node-port-dot']",
    );
    expect(Number(await opacity(textDot))).toBe(1);

    // Hovering a dimmed port still explains the rejection.
    const budget = (await page
      .getByRole("button", { name: "Connect to Render Budget" })
      .boundingBox())!;
    await page.mouse.move(budget.x + budget.width / 2, budget.y + budget.height / 2, { steps: 6 });
    await expect(page.locator("[data-slot='workflow-builder-connection-hint']")).toHaveText(
      "Cannot connect Source Text to Render Budget: the port types are incompatible.",
    );

    // Dropping on the compatible port connects, and the states clear.
    const text = (await page
      .getByRole("button", { name: "Connect to Render Text" })
      .boundingBox())!;
    await page.mouse.move(text.x + text.width / 2, text.y + text.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await chromeState(page)).edges).toBe(1);
    await page.mouse.move(1150, 880);
    await expect(
      page.locator("[data-slot='workflow-builder'] [data-connection-target]"),
    ).toHaveCount(0);

    // Keyboard: the same states, with the reason in each refusing port's description.
    await page.getByRole("button", { name: "Start Source Count" }).focus();
    await page.keyboard.press("Enter");
    const budgetPort = page.getByRole("button", { name: "Connect to Render Budget" });
    const textPort = page.getByRole("button", { name: "Connect to Render Text" });
    await expect(frame(page, "render", "input", "budget")).toHaveAttribute(
      "data-connection-target",
      "compatible",
    );
    await expect(budgetPort).toHaveAccessibleDescription(/compatible connection target/);
    await expect(textPort).toHaveAccessibleDescription(
      /Cannot connect Source Count to Render Text: the input already has a connection\./,
    );
    await expect(textPort).toBeEnabled();
    await expectNoSeriousAxeViolations(page, "[data-slot='workflow-builder']");

    await page.keyboard.press("Escape");
    await expect(
      page.locator("[data-slot='workflow-builder'] [data-connection-target]"),
    ).toHaveCount(0);
  });
});

test("the node state gallery covers every representative state", async ({ page, isMobile }) => {
  await openFixture(page);
  const gallery = page.getByRole("region", { name: "Node states" });
  const state = (id: string) =>
    gallery.locator(`[data-node-state='${id}'] [data-slot='workflow-node']`);

  await expect(state("idle").locator("[data-slot='graph-node-status-dot']")).toHaveCount(0);
  await expect(state("selected")).toHaveAttribute("data-selected", "true");
  await expect(state("error").locator("[data-slot='graph-node-status-dot']")).toHaveAttribute(
    "data-tone",
    "error",
  );
  for (const port of await state("read-only").locator("[data-slot='workflow-node-port']").all()) {
    await expect(port).toBeDisabled();
  }
  await expect(state("connecting-origin")).toHaveAttribute("data-connection-target", "origin");
  await expect(state("connecting-compatible")).toHaveAttribute(
    "data-connection-target",
    "compatible",
  );
  await expect(state("connecting-incompatible")).toHaveAttribute(
    "data-connection-target",
    "incompatible",
  );

  const idleActions = state("idle").locator("[data-slot='graph-node-actions']");
  if (isMobile) {
    // Touch screens have no hover, so the actions stay visible.
    await expect.poll(() => opacity(idleActions)).toBe("1");
  } else {
    await expect.poll(() => opacity(idleActions)).toBe("0");
    await state("idle").hover();
    await expect.poll(() => opacity(idleActions)).toBe("1");
    // Keyboard focus is the offset outline, also on a standalone node.
    await state("idle").getByRole("button", { name: "Idle", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Minimize Idle" })).toBeFocused();
    await expect
      .poll(() => state("idle").evaluate((element) => getComputedStyle(element).outlineStyle))
      .toBe("solid");
  }

  await expectNoSeriousAxeViolations(page, "main");
});
