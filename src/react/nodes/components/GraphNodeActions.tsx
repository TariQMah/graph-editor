"use client";

import { cn } from "@moritzbrantner/ui";
import * as React from "react";

export type GraphNodeActionsProps = React.ComponentProps<"div">;

/**
 * A node's one surface for secondary actions (#49): `GraphNode` renders consumer `actions`, the
 * minimize control and the action menu here. It is contextual: visible while the node is hovered,
 * keyboard-focused or selected, or while one of its menus is open. Otherwise it is transparent but
 * keeps its place and tab stops, so Tab still reaches every action and reveals it.
 *
 * It must render inside a `GraphNode` shell (the `group/graph-node` element).
 */
export function GraphNodeActions({ className, children, ...props }: GraphNodeActionsProps) {
  return (
    <div
      data-slot="graph-node-actions"
      className={cn(
        "flex shrink-0 items-center gap-1 opacity-0 transition-opacity",
        "group-hover/graph-node:opacity-100 group-focus-within/graph-node:opacity-100",
        "group-data-[selected=true]/graph-node:opacity-100 has-[[data-state=open]]:opacity-100",
        // Touch screens have no hover, so the actions stay visible there.
        "pointer-coarse:opacity-100",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
