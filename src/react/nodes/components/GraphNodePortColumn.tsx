"use client";

import * as React from "react";

import {
  graphEditorNodePortColumnLabelHeight,
  graphEditorNodePortRowGap,
} from "../../../node-metrics";
import {
  type GraphNodeData,
  type GraphNodePort,
  type GraphNodePortConnectionTarget,
} from "../index-core";
import { GraphNodePortAnchor } from "./GraphNodePortAnchor";

/**
 * One column of compact port rows (#47). The header and row heights and the gap between rows come
 * from the shared node metrics, so rendered port centers equal `getGraphEditorNodePortCenterOffset`.
 */
export function GraphNodePortColumn({
  title,
  direction,
  node,
  ports,
  disabled,
  showHeader,
  renderPortContent,
  onClick,
  onPointerUp,
  onPointerDown,
  getAriaLabel,
  connectionTargets,
}: {
  title: string;
  direction: "input" | "output";
  node: GraphNodeData;
  ports: readonly GraphNodePort[];
  disabled: boolean;
  showHeader: boolean;
  renderPortContent?: (port: GraphNodePort, direction: "input" | "output") => React.ReactNode;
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
    <div className="flex min-h-0 min-w-0 flex-col">
      {showHeader ? (
        <div
          data-slot="graph-node-port-column-header"
          className={
            isInput
              ? "shrink-0 pb-2 pl-3 text-[11px] font-semibold uppercase leading-[13px] text-zinc-500"
              : "shrink-0 pb-2 pr-3 text-right text-[11px] font-semibold uppercase leading-[13px] text-zinc-500"
          }
          style={{ height: graphEditorNodePortColumnLabelHeight }}
        >
          {title}
        </div>
      ) : (
        <div style={{ display: "none" }}>{title}</div>
      )}
      {ports.length === 0 ? (
        <GraphNodePortAnchor direction={direction} node={node} disabled={disabled} />
      ) : (
        <div
          data-slot="graph-node-port-rows"
          className="flex min-h-0 flex-col"
          style={{ gap: graphEditorNodePortRowGap }}
        >
          {ports.map((port) => {
            const content = renderPortContent?.(port, direction);
            const anchor = (
              <GraphNodePortAnchor
                key={`${direction}-${port.id}`}
                direction={direction}
                node={node}
                port={port}
                disabled={disabled}
                onClick={onClick}
                onPointerUp={onPointerUp}
                onPointerDown={onPointerDown}
                getAriaLabel={getAriaLabel}
                connectionTarget={connectionTargets?.[port.id]}
              />
            );
            return content ? (
              <div
                key={`${direction}-${port.id}`}
                data-slot="graph-node-port-row"
                className="relative shrink-0"
              >
                {anchor}
                {/* Content covers the label and metadata but never the anchor gutter at the
                    outer edge, so the socket stays a connection target. */}
                <div
                  data-slot="graph-node-port-content"
                  data-graph-node-drag="none"
                  className={
                    isInput
                      ? "absolute inset-y-0 left-3 right-1 z-10 flex min-w-0 items-center bg-white select-text [&>*]:min-w-0 [&>*]:flex-1"
                      : "absolute inset-y-0 left-1 right-3 z-10 flex min-w-0 items-center bg-white select-text [&>*]:min-w-0 [&>*]:flex-1"
                  }
                >
                  {content}
                </div>
              </div>
            ) : (
              anchor
            );
          })}
        </div>
      )}
    </div>
  );
}
