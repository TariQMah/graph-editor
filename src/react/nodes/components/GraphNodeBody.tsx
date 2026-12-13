"use client";

import * as React from "react";

import { cn } from "@moritzbrantner/ui";

import { graphNodeDragAttribute } from "../drag-ownership";

export type GraphNodeBodyProps = React.ComponentProps<"div"> & {
  /** Height reserved by the node geometry model; the body never grows past it. */
  height: number;
};

/**
 * Composition slot for domain content between a node's header and its ports. It is not a drag
 * surface (#46): pointer interaction inside it never starts a node drag unless a descendant
 * declares one with `GraphNodeDragHandle`, and graph shortcuts ignore its content, so form
 * controls and text selection behave normally without stopping event propagation.
 */
export function GraphNodeBody({
  height,
  className,
  style,
  children,
  ...props
}: GraphNodeBodyProps) {
  return (
    <div
      {...{ [graphNodeDragAttribute]: "none" }}
      data-slot="graph-node-body"
      className={cn("shrink-0 overflow-hidden border-b px-3 py-2 text-xs", className)}
      style={{ height, ...style }}
      {...props}
    >
      {children}
    </div>
  );
}
