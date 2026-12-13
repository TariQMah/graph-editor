"use client";

import * as React from "react";

import { cn } from "@moritzbrantner/ui";

import { graphNodeDragAttribute } from "../drag-ownership";

export type GraphNodeDragHandleProps = React.ComponentProps<"div">;

/**
 * Declares a node drag surface inside consumer content, such as a grip in a composed body or
 * title (#46). Pressing it with a mouse, pen or touch moves the node through the canvas's one drag
 * gesture; interactive elements inside it still never drag. It suppresses text selection and
 * browser touch panning so touch drags reach the canvas.
 */
export function GraphNodeDragHandle({ className, ...props }: GraphNodeDragHandleProps) {
  return (
    <div
      {...{ [graphNodeDragAttribute]: "handle" }}
      data-slot="graph-node-drag-handle"
      className={cn("cursor-grab touch-none select-none active:cursor-grabbing", className)}
      {...props}
    />
  );
}
