"use client";

import { cn } from "@moritzbrantner/ui";
import * as React from "react";

import type { GraphEditorNodePortAnchor } from "../../../node-metrics";
import {
  getGraphNodePortColor,
  getGraphNodePortConnectionDescription,
  getGraphNodePortConnectionDotClassName,
  graphNodePortSummaryLabel,
  type GraphNodeData,
  type GraphNodePort,
  type GraphNodePortConnectionTarget,
} from "../index-core";

/** Width in pixels of the node shell's border; absolute children are placed inside it. */
const graphNodeBorderWidth = 1;

/**
 * One side's edge anchors of a one-line node (compact or minimized, #48). Each dot is centred at
 * its modelled anchor (`getGraphEditorNodeGeometry`), so the rendered dot, edges, snapping and
 * hit testing share one position. It must render inside the node shell's padding box.
 */
export function GraphNodeMinimizedPortStack({
  direction,
  node,
  ports,
  anchors,
  disabled,
  onClick,
  onPointerUp,
  onPointerDown,
  getAriaLabel,
  connectionTargets,
}: {
  direction: "input" | "output";
  node: GraphNodeData;
  ports: readonly GraphNodePort[];
  /** The modelled anchors of `ports`, in the same order. */
  anchors: readonly GraphEditorNodePortAnchor[];
  disabled: boolean;
  onClick?: (port: GraphNodePort, node: GraphNodeData) => void;
  onPointerUp?: (
    port: GraphNodePort,
    node: GraphNodeData,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => void;
  onPointerDown?: (
    port: GraphNodePort,
    node: GraphNodeData,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => void;
  getAriaLabel?: (port: GraphNodePort, node: GraphNodeData) => string;
  /** Connection-gesture states of `ports` by port id (#49). */
  connectionTargets?: Readonly<Record<string, GraphNodePortConnectionTarget>>;
}) {
  const isInput = direction === "input";

  return (
    <>
      {ports.map((port, index) => {
        const connectionTarget = connectionTargets?.[port.id];
        const connectionDescription = getGraphNodePortConnectionDescription(connectionTarget);
        return (
          <button
            key={`${direction}-${port.id}`}
            type="button"
            data-slot="workflow-node-port"
            data-port-direction={direction}
            data-port-id={port.id}
            data-connection-target={connectionTarget?.state}
            disabled={disabled || !(onClick || onPointerUp || onPointerDown)}
            aria-label={getAriaLabel?.(port, node) ?? `${node.label} ${port.label}`}
            className={cn(
              "pointer-events-auto absolute z-10 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-white outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-60",
              isInput ? "-left-1.5" : "-right-1.5",
              getGraphNodePortConnectionDotClassName(connectionTarget?.state),
            )}
            style={{
              backgroundColor: getGraphNodePortColor(port),
              top: (anchors[index]?.y ?? 0) - graphNodeBorderWidth,
            }}
            title={[`${port.label} ${graphNodePortSummaryLabel(port)}`, connectionDescription]
              .filter(Boolean)
              .join(": ")}
            onClick={(event) => {
              event.stopPropagation();
              onClick?.(port, node);
            }}
            onPointerDown={(event) => {
              event.stopPropagation();
              onPointerDown?.(port, node, event);
            }}
            onPointerUp={(event) => {
              event.stopPropagation();
              onPointerUp?.(port, node, event);
            }}
          >
            <span data-slot="workflow-node-port-dot" className="block h-full w-full rounded-full" />
          </button>
        );
      })}
    </>
  );
}
