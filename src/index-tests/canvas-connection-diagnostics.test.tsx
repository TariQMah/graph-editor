import * as React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  GraphCanvas,
  GraphWorkbench,
  describeGraphCanvasConnectionRejection,
  describeGraphEditorConnectionRejection,
  graphEditorConnectionRejectionReasonText,
  type GraphCanvasConnectionRejection,
  type GraphCanvasEdge,
  type GraphCanvasNodeData,
  type GraphEditorConnectionInvalidReason,
  type GraphEditorDocument,
} from "@moritzbrantner/graph-editor";

afterEach(() => {
  cleanup();
});

function node(
  id: string,
  x: number,
  ports: { inputKind?: string; inputType?: string; outputKind?: string; outputType?: string } = {},
): GraphCanvasNodeData {
  return {
    id,
    label: id.toUpperCase(),
    x,
    y: 0,
    inputs: [
      {
        id: "in",
        label: "In",
        ...(ports.inputKind ? { kind: ports.inputKind } : {}),
        ...(ports.inputType ? { type: ports.inputType } : {}),
      },
    ],
    outputs: [
      {
        id: "out",
        label: "Out",
        ...(ports.outputKind ? { kind: ports.outputKind } : {}),
        ...(ports.outputType ? { type: ports.outputType } : {}),
      },
    ],
  };
}

function edge(sourceNodeId: string, targetNodeId: string): GraphCanvasEdge {
  return {
    id: `${sourceNodeId}-${targetNodeId}`,
    sourceNodeId,
    sourcePortId: "out",
    targetNodeId,
    targetPortId: "in",
  };
}

function port(container: HTMLElement, nodeId: string, direction: "input" | "output") {
  return container.querySelector<HTMLButtonElement>(
    `[data-node-id='${nodeId}'] [data-slot='workflow-node-port'][data-port-direction='${direction}']`,
  )!;
}

function rejectionOf(container: HTMLElement) {
  return container.querySelector<HTMLElement>(
    "[data-slot='workflow-builder-connection-rejection']",
  );
}

/** Activates an output, then an input, like Enter on each port button. */
function connectByKeyboard(container: HTMLElement, sourceNodeId: string, targetNodeId: string) {
  fireEvent.click(port(container, sourceNodeId, "output"));
  fireEvent.click(port(container, targetNodeId, "input"));
}

/** Drags from an output and drops on an input. */
function connectByPointer(container: HTMLElement, sourceNodeId: string, targetNodeId: string) {
  const surface = container.querySelector<HTMLElement>("[data-slot='workflow-builder-surface']")!;
  fireEvent.pointerDown(port(container, sourceNodeId, "output"), {
    clientX: 240,
    clientY: 60,
    button: 0,
    pointerId: 1,
  });
  fireEvent.pointerMove(surface, { clientX: 320, clientY: 60, pointerId: 1 });
  fireEvent.pointerUp(port(container, targetNodeId, "input"), {
    clientX: 400,
    clientY: 60,
    pointerId: 1,
  });
  fireEvent.pointerUp(surface, { clientX: 400, clientY: 60, pointerId: 1 });
}

describe("describeGraphEditorConnectionRejection", () => {
  test("gives every built-in reason its own explanation", () => {
    const reasons = Object.keys(
      graphEditorConnectionRejectionReasonText,
    ) as GraphEditorConnectionInvalidReason[];
    const texts = reasons.map((reason) =>
      describeGraphEditorConnectionRejection({ valid: false, reason }),
    );

    expect(reasons.sort()).toEqual([
      "cycle",
      "duplicate",
      "input-occupied",
      "kind-mismatch",
      "missing-node",
      "missing-port",
      "self-connection",
      "type-mismatch",
    ]);
    expect(new Set(texts).size).toBe(reasons.length);
    expect(texts.every((text) => typeof text === "string" && text.length > 0)).toBe(true);
  });

  test("passes a host message through verbatim and ignores valid connections", () => {
    expect(
      describeGraphEditorConnectionRejection({
        valid: false,
        reason: "type-mismatch",
        message: "  Expected an image, received a number.  ",
      }),
    ).toBe("Expected an image, received a number");
    expect(describeGraphEditorConnectionRejection({ valid: false })).toBe(
      "the connection is not allowed",
    );
    expect(describeGraphEditorConnectionRejection({ valid: true })).toBeNull();
    expect(
      describeGraphEditorConnectionRejection(
        { valid: false, reason: "cycle" },
        { cycle: "würde einen Zyklus bilden" },
      ),
    ).toBe("würde einen Zyklus bilden");
  });

  test("names both endpoints, falling back to ids for missing ones", () => {
    expect(
      describeGraphCanvasConnectionRejection({
        nodes: [node("a", 0)],
        connection: {
          sourceNodeId: "a",
          sourcePortId: "out",
          targetNodeId: "gone",
          targetPortId: "in",
        },
        validity: { valid: false, reason: "missing-node" },
      }),
    ).toBe("Cannot connect A Out to gone in: a node no longer exists.");
  });
});

describe("GraphCanvas connection rejection feedback", () => {
  const scenarios: Array<{
    reason: GraphEditorConnectionInvalidReason;
    nodes: GraphCanvasNodeData[];
    edges: GraphCanvasEdge[];
    source: string;
    target: string;
    text: string;
  }> = [
    {
      reason: "cycle",
      nodes: [node("a", 0), node("b", 400)],
      edges: [edge("a", "b")],
      source: "b",
      target: "a",
      text: "Cannot connect B Out to A In: it would create a cycle.",
    },
    {
      reason: "input-occupied",
      nodes: [node("a", 0), node("b", 400), node("c", 0)],
      edges: [edge("a", "b")],
      source: "c",
      target: "b",
      text: "Cannot connect C Out to B In: the input already has a connection.",
    },
    {
      reason: "duplicate",
      nodes: [node("a", 0), node("b", 400)],
      edges: [edge("a", "b")],
      source: "a",
      target: "b",
      text: "Cannot connect A Out to B In: these ports are already connected.",
    },
    {
      reason: "type-mismatch",
      nodes: [node("a", 0, { outputType: "text" }), node("b", 400, { inputType: "number" })],
      edges: [],
      source: "a",
      target: "b",
      text: "Cannot connect A Out to B In: the port types are incompatible.",
    },
    {
      reason: "kind-mismatch",
      nodes: [node("a", 0, { outputKind: "control" }), node("b", 400, { inputKind: "data" })],
      edges: [],
      source: "a",
      target: "b",
      text: "Cannot connect A Out to B In: the port kinds do not match.",
    },
    {
      reason: "self-connection",
      nodes: [node("a", 0)],
      edges: [],
      source: "a",
      target: "a",
      text: "Cannot connect A Out to A In: a node cannot connect to itself.",
    },
  ];

  test.each(scenarios)(
    "keyboard and pointer attempts report $reason identically",
    ({ reason, nodes, edges, source, target, text }) => {
      const rejections: GraphCanvasConnectionRejection[] = [];
      const onEdgesChange = vi.fn();
      const { container } = render(
        <GraphCanvas
          nodes={nodes}
          edges={edges}
          onEdgesChange={onEdgesChange}
          onConnectionReject={(rejection) => rejections.push(rejection)}
        />,
      );
      const status = container.querySelector("[data-slot='workflow-builder-connection-status']");
      expect(status?.getAttribute("role")).toBe("status");
      expect(status?.getAttribute("aria-live")).toBe("polite");
      expect(rejectionOf(container)).toBeNull();

      connectByKeyboard(container, source, target);
      const keyboardMessage = rejectionOf(container);
      expect(keyboardMessage?.textContent).toBe(text);
      expect(keyboardMessage?.dataset.reason).toBe(reason);
      expect(keyboardMessage?.dataset.input).toBe("keyboard");
      // The source stays pending, so the refusing input stays enabled and focusable.
      expect(port(container, target, "input").disabled).toBe(false);

      connectByPointer(container, source, target);
      const pointerMessage = rejectionOf(container);
      expect(pointerMessage?.textContent).toBe(text);
      expect(pointerMessage?.dataset.reason).toBe(reason);
      expect(pointerMessage?.dataset.input).toBe("pointer");

      expect(onEdgesChange).not.toHaveBeenCalled();
      expect(rejections.map(({ input, operation }) => [input, operation])).toEqual([
        ["keyboard", "create"],
        ["pointer", "create"],
      ]);
      const [keyboard, pointer] = rejections;
      expect(keyboard!.validity).toEqual(pointer!.validity);
      expect(keyboard!.validity.reason).toBe(reason);
      expect(keyboard!.message).toBe(text);
      expect(pointer!.connection).toEqual(keyboard!.connection);
    },
  );

  test("surfaces a host checker's message without interpreting it", () => {
    const onConnectionReject = vi.fn();
    const { container } = render(
      <GraphCanvas
        nodes={[node("a", 0), node("b", 400)]}
        edges={[]}
        isConnectionValid={() => ({
          valid: false,
          reason: "type-mismatch",
          message: "Expected an image, received a number.",
        })}
        onConnectionReject={onConnectionReject}
      />,
    );

    connectByKeyboard(container, "a", "b");

    expect(rejectionOf(container)?.textContent).toBe(
      "Cannot connect A Out to B In: Expected an image, received a number.",
    );
    expect(onConnectionReject).toHaveBeenCalledWith(
      expect.objectContaining({
        validity: {
          valid: false,
          reason: "type-mismatch",
          message: "Expected an image, received a number.",
        },
      }),
    );
  });

  test("a custom formatter words the shown and announced sentence", () => {
    const { container } = render(
      <GraphCanvas
        nodes={[node("a", 0), node("b", 400)]}
        edges={[edge("a", "b")]}
        getConnectionRejectionMessage={({ validity, input }) => `${input}: ${validity.reason}`}
      />,
    );

    connectByKeyboard(container, "b", "a");
    expect(rejectionOf(container)?.textContent).toBe("keyboard: cycle");
  });

  test("a repeated rejection is reinserted so it is announced again", () => {
    const { container } = render(
      <GraphCanvas nodes={[node("a", 0), node("b", 400)]} edges={[edge("a", "b")]} />,
    );

    connectByKeyboard(container, "b", "a");
    const first = rejectionOf(container);
    connectByKeyboard(container, "b", "a");
    const second = rejectionOf(container);

    expect(second?.textContent).toBe(first?.textContent);
    expect(second).not.toBe(first);
    expect(first?.isConnected).toBe(false);
  });

  test("the next attempt, Escape, or a successful connection clears the rejection", () => {
    function Host() {
      const [edges, setEdges] = React.useState<GraphCanvasEdge[]>([edge("a", "b")]);
      return (
        <GraphCanvas
          nodes={[node("a", 0), node("b", 400), node("c", 0)]}
          edges={edges}
          onEdgesChange={setEdges}
        />
      );
    }
    const { container } = render(<Host />);
    const canvas = container.querySelector<HTMLElement>("[data-slot='workflow-builder']")!;

    connectByKeyboard(container, "b", "a");
    expect(rejectionOf(container)).not.toBeNull();
    fireEvent.click(port(container, "c", "output"));
    expect(rejectionOf(container)).toBeNull();

    fireEvent.click(port(container, "b", "input"));
    expect(rejectionOf(container)?.dataset.reason).toBe("input-occupied");
    act(() => {
      fireEvent.keyDown(canvas, { key: "Escape" });
    });
    expect(rejectionOf(container)).toBeNull();

    connectByKeyboard(container, "b", "a");
    expect(rejectionOf(container)).not.toBeNull();
    connectByKeyboard(container, "b", "c");
    expect(rejectionOf(container)).toBeNull();
  });

  test("a refused rewire reports the edge and keeps it attached", () => {
    const onConnectionDisconnect = vi.fn();
    const onConnectionReject = vi.fn();
    const { container } = render(
      <GraphCanvas
        nodes={[node("a", 0), node("b", 400), node("c", 800)]}
        edges={[edge("a", "b"), edge("b", "c")]}
        selectedEdgeId="a-b"
        onConnectionDisconnect={onConnectionDisconnect}
        onConnectionReject={onConnectionReject}
      />,
    );
    const surface = container.querySelector<HTMLElement>("[data-slot='workflow-builder-surface']")!;
    const handle = container.querySelector<SVGElement>(
      "[aria-label='Rewire target for connection a-b']",
    )!;

    fireEvent.pointerDown(handle, { clientX: 400, clientY: 60, button: 0, pointerId: 1 });
    // c already has b's connection on its input.
    fireEvent.pointerUp(port(container, "c", "input"), { clientX: 800, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 800, clientY: 60, pointerId: 1 });

    expect(onConnectionReject).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "rewire",
        input: "pointer",
        edgeId: "a-b",
        validity: { valid: false, reason: "input-occupied" },
      }),
    );
    expect(rejectionOf(container)?.dataset.operation).toBe("rewire");
    expect(onConnectionDisconnect).not.toHaveBeenCalled();
  });

  test("hosts with their own announcer can turn the status region off", () => {
    const onConnectionReject = vi.fn();
    const { container } = render(
      <GraphCanvas
        nodes={[node("a", 0), node("b", 400)]}
        edges={[edge("a", "b")]}
        showConnectionRejectionStatus={false}
        onConnectionReject={onConnectionReject}
      />,
    );

    connectByKeyboard(container, "b", "a");

    expect(onConnectionReject).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-slot='workflow-builder-connection-status']")).toBeNull();
  });
});

describe("GraphWorkbench connection rejection feedback", () => {
  test("reports the verdict of connectionValidationOptions, including host details", () => {
    const document: GraphEditorDocument = {
      nodes: [
        {
          id: "a",
          label: "Alpha",
          x: 0,
          y: 0,
          outputs: [{ id: "out", label: "Out", type: "image" }],
        },
        {
          id: "b",
          label: "Beta",
          x: 400,
          y: 0,
          inputs: [{ id: "in", label: "In", type: "number" }],
        },
      ],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    };
    const onConnectionReject = vi.fn();
    const { container } = render(
      <GraphWorkbench
        document={document}
        nodeTemplates={[]}
        connectionValidationOptions={{
          arePortsCompatible: (source, target) =>
            source.type === target.type
              ? true
              : {
                  valid: false,
                  reason: "type-mismatch",
                  message: `Expected ${String(target.type)}, received ${String(source.type)}`,
                },
        }}
        onConnectionReject={onConnectionReject}
      />,
    );

    connectByKeyboard(container, "a", "b");

    expect(rejectionOf(container)?.textContent).toBe(
      "Cannot connect Alpha Out to Beta In: Expected number, received image.",
    );
    expect(onConnectionReject).toHaveBeenCalledWith(
      expect.objectContaining({
        input: "keyboard",
        validity: {
          valid: false,
          reason: "type-mismatch",
          message: "Expected number, received image",
        },
      }),
    );
  });
});
