"use client";

import * as React from "react";

import type { GraphEditorNodeGeometry } from "../../../node-metrics";
import type { GraphNodeConnectionTargets, GraphNodeData, GraphNodePort } from "../index-core";
import { GraphNodeMinimizedPortStack } from "./GraphNodeMinimizedPortStack";

/**
 * The edge anchors of a one-line node (compact or minimized, #48): a layer over the whole node
 * with every input dot on the left edge and every output dot on the right edge, at the anchors of
 * `geometry`. Render it inside the node shell.
 */
export function GraphNodeMinimizedPorts({
  node,
  geometry,
  slot = "workflow-node-minimized-ports",
  inputDisabled,
  outputDisabled,
  onInputClick,
  onOutputClick,
  onInputPointerUp,
  onOutputPointerDown,
  onOutputPointerUp,
  getInputAriaLabel,
  getOutputAriaLabel,
  connectionTargets,
}: {
  node: GraphNodeData;
  geometry: GraphEditorNodeGeometry;
  slot?: string;
  inputDisabled: boolean;
  outputDisabled: boolean;
  onInputClick?: (port: GraphNodePort, node: GraphNodeData) => void;
  onOutputClick?: (port: GraphNodePort, node: GraphNodeData) => void;
  onInputPointerUp?: (
    port: GraphNodePort,
    node: GraphNodeData,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => void;
  onOutputPointerDown?: (
    port: GraphNodePort,
    node: GraphNodeData,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => void;
  onOutputPointerUp?: (
    port: GraphNodePort,
    node: GraphNodeData,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => void;
  getInputAriaLabel?: (port: GraphNodePort, node: GraphNodeData) => string;
  getOutputAriaLabel?: (port: GraphNodePort, node: GraphNodeData) => string;
  connectionTargets?: GraphNodeConnectionTargets;
}) {
  return (
    <div
      data-slot={slot}
      data-presentation={geometry.presentation}
      className="pointer-events-none absolute inset-0 z-30"
    >
      <GraphNodeMinimizedPortStack
        direction="input"
        node={node}
        ports={node.inputs ?? []}
        anchors={geometry.inputs}
        disabled={inputDisabled}
        onClick={onInputClick}
        onPointerUp={onInputPointerUp}
        getAriaLabel={getInputAriaLabel}
        connectionTargets={connectionTargets?.input}
      />
      <GraphNodeMinimizedPortStack
        direction="output"
        node={node}
        ports={node.outputs ?? []}
        anchors={geometry.outputs}
        disabled={outputDisabled}
        onClick={onOutputClick}
        onPointerDown={onOutputPointerDown}
        onPointerUp={onOutputPointerUp}
        getAriaLabel={getOutputAriaLabel}
        connectionTargets={connectionTargets?.output}
      />
    </div>
  );
}
