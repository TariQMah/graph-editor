import {
  GraphNode,
  getGraphEditorNodePortCenterOffset,
  getGraphEditorNodeSize,
  graphEditorNodePortRowGap,
  graphEditorNodePortRowHeight,
  type GraphNodeData,
  type GraphNodePort,
} from "@moritzbrantner/graph-editor";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";

// Compact deterministic port rows (#47).

afterEach(cleanup);

function ports(count: number, prefix = "port"): GraphNodePort[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index}`,
    label: `${prefix} ${index}`,
  }));
}

describe("compact port row geometry", () => {
  test("rows are 30px with a 2px gap, and port centers follow them exactly", () => {
    expect(graphEditorNodePortRowHeight).toBe(30);
    expect(graphEditorNodePortRowGap).toBe(2);

    const node = { inputs: ports(4), outputs: ports(2) };
    // Header 72, half the 24px column padding, 21px column header, then 32px row pitch.
    expect(
      [0, 1, 2, 3].map((index) => getGraphEditorNodePortCenterOffset(node, index, {}, "input")),
    ).toEqual([120, 152, 184, 216]);
    expect(
      [0, 1].map((index) => getGraphEditorNodePortCenterOffset(node, index, {}, "output")),
    ).toEqual([120, 152]);
    expect(
      getGraphEditorNodePortCenterOffset(node, 2, { showPortColumnHeaders: false }, "input"),
    ).toBe(163);
    expect(getGraphEditorNodePortCenterOffset(node, 1, { nodeBodyHeight: () => 40 }, "input")).toBe(
      192,
    );
  });

  test("node height is header, padding, column header and the rows of the larger column", () => {
    expect(getGraphEditorNodeSize({ inputs: ports(4), outputs: ports(2) })).toEqual({
      width: 310,
      height: 72 + 24 + 21 + 4 * 30 + 3 * 2,
    });
    expect(getGraphEditorNodeSize({ inputs: ports(4) }, { showPortColumnHeaders: false })).toEqual({
      width: 310,
      height: 72 + 24 + 4 * 30 + 3 * 2,
    });
    // The last row's center sits half a row plus the bottom padding above the node's bottom edge.
    const node = { inputs: ports(5), outputs: ports(1) };
    expect(
      getGraphEditorNodeSize(node).height -
        getGraphEditorNodePortCenterOffset(node, 4, {}, "input"),
    ).toBe(graphEditorNodePortRowHeight / 2 + 12);
  });

  test("typical multi-port nodes are materially shorter than the 64px card rows", () => {
    // Before #47: 64px rows with 8px gaps.
    const cardHeight = (rows: number) => 72 + 24 + 21 + rows * 64 + (rows - 1) * 8;
    for (const rows of [2, 3, 4, 6]) {
      const { height } = getGraphEditorNodeSize({ inputs: ports(rows), outputs: ports(1) });
      expect(height).toBeLessThan(cardHeight(rows) * 0.75);
    }
  });
});

describe("compact port rows", () => {
  const node: GraphNodeData = {
    id: "prompt",
    label: "Prompt builder",
    inputs: [
      { id: "prompt", label: "Prompt", type: "string", required: true },
      { id: "seed", label: "Seed", type: "number", badge: "opt", description: "Random seed" },
      { id: "plain", label: "Plain" },
    ],
    outputs: [{ id: "text", label: "Text", type: "string" }],
  };

  test("render one fixed-height row per port with label, compact metadata and an edge anchor", () => {
    const { container } = render(<GraphNode node={node} />);
    const frames = container.querySelectorAll<HTMLElement>(
      "[data-slot='workflow-node-port-frame']",
    );

    expect(frames).toHaveLength(4);
    for (const frame of frames) {
      expect(frame.style.height).toBe(`${graphEditorNodePortRowHeight}px`);
      expect(frame.querySelectorAll("[data-slot='workflow-node-port-dot']")).toHaveLength(1);
    }
    const rows = container.querySelector<HTMLElement>("[data-slot='graph-node-port-rows']")!;
    expect(rows.style.gap).toBe(`${graphEditorNodePortRowGap}px`);

    const prompt = frames[0]!;
    expect(prompt.dataset.required).toBe("true");
    expect(prompt.querySelector("[data-slot='workflow-node-port-type']")?.textContent).toBe(
      "string",
    );
    expect(prompt.querySelector("[data-slot='workflow-node-port-required']")).not.toBeNull();
    // Type and badge share one line instead of stacked chips.
    expect(frames[1]!.querySelector("[data-slot='workflow-node-port-type']")?.textContent).toBe(
      "number · opt",
    );
    expect(frames[2]!.querySelector("[data-slot='workflow-node-port-meta']")).toBeNull();
    expect(prompt.querySelector("[data-slot='workflow-node-port-label']")?.className).toContain(
      "truncate",
    );
  });

  test("port buttons are named by their visible label and described by their metadata", () => {
    render(<GraphNode node={node} onInputClick={() => undefined} />);
    const prompt = screen.getByRole("button", { name: "Prompt builder Prompt" });
    const seed = screen.getByRole("button", { name: "Prompt builder Seed" });

    expect(prompt.textContent).toBe("Prompt");
    expect(prompt).toHaveProperty("title", "Prompt (string, required)");
    const description = (button: HTMLElement) =>
      document.getElementById(button.getAttribute("aria-describedby")!)?.textContent;
    expect(description(prompt)).toBe("string, required");
    expect(description(seed)).toBe("number, opt, Random seed");
    expect(
      screen.getByRole("button", { name: "Prompt builder Plain" }).hasAttribute("aria-describedby"),
    ).toBe(false);
    // The metadata is not read twice.
    expect(
      prompt.parentElement
        ?.querySelector("[data-slot='workflow-node-port-meta']")
        ?.getAttribute("aria-hidden"),
    ).toBe("true");
  });

  test("semantic port actions reach the handlers for both directions", () => {
    const onInputClick = vi.fn();
    const onOutputClick = vi.fn();
    const onOutputPointerDown = vi.fn();
    const onInputPointerUp = vi.fn();
    render(
      <GraphNode
        node={node}
        onInputClick={onInputClick}
        onOutputClick={onOutputClick}
        onOutputPointerDown={onOutputPointerDown}
        onInputPointerUp={onInputPointerUp}
        getInputAriaLabel={(port) => `Connect to ${port.label}`}
        getOutputAriaLabel={(port) => `Start ${port.label}`}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Start Text" }));
    expect(onOutputClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: "text" }),
      expect.objectContaining({ id: "prompt" }),
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: "Start Text" }));
    expect(onOutputPointerDown).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Connect to Seed" }));
    expect(onInputClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: "seed" }),
      expect.objectContaining({ id: "prompt" }),
    );
    fireEvent.pointerUp(screen.getByRole("button", { name: "Connect to Seed" }));
    expect(onInputPointerUp).toHaveBeenCalledTimes(1);

    // Keyboard activation goes through the same native button.
    const prompt = screen.getByRole("button", { name: "Connect to Prompt" });
    prompt.focus();
    expect(document.activeElement).toBe(prompt);
  });

  test("disabled ports stay in the row but cannot be activated", () => {
    const onInputClick = vi.fn();
    render(<GraphNode node={node} inputDisabled onInputClick={onInputClick} />);
    const prompt = screen.getByRole("button", { name: "Prompt builder Prompt" });

    expect(prompt).toHaveProperty("disabled", true);
    fireEvent.click(prompt);
    expect(onInputClick).not.toHaveBeenCalled();
  });

  test("an empty column keeps one row-height placeholder", () => {
    const { container } = render(
      <GraphNode node={{ id: "sink", label: "Sink", inputs: [], outputs: [] }} />,
    );
    const placeholders = container.querySelectorAll<HTMLElement>(
      "[data-slot='workflow-node-port']:not([data-port-id])",
    );

    expect(placeholders.length).toBeGreaterThan(0);
    for (const placeholder of placeholders) {
      expect(placeholder.style.height).toBe(`${graphEditorNodePortRowHeight}px`);
    }
  });

  test("port content overlays the row without covering the anchor or nesting in the button", () => {
    const { container } = render(
      <GraphNode
        node={node}
        renderPortContent={(port, direction) =>
          direction === "input" && port.id === "prompt" ? (
            <input aria-label={`${port.label} name`} defaultValue={port.label} />
          ) : null
        }
      />,
    );
    const content = container.querySelector<HTMLElement>("[data-slot='graph-node-port-content']")!;

    expect(screen.getByRole("textbox", { name: "Prompt name" })).toBeTruthy();
    expect(content.closest("button")).toBeNull();
    expect(content.dataset.graphNodeDrag).toBe("none");
    // The content starts after the anchor gutter, so the socket stays a connection target.
    expect(content.className).toContain("left-3");
    expect(
      content.parentElement?.querySelector<HTMLElement>("[data-slot='workflow-node-port-frame']")
        ?.style.height,
    ).toBe(`${graphEditorNodePortRowHeight}px`);
  });
});
