"use client";

import * as React from "react";

import { cn } from "@moritzbrantner/ui";

import { normalizeGraphEditorBounds } from "../../../core";
import {
  getWorkflowConnectionDragLine,
  type GraphCanvasConnectionDrag,
  type GraphCanvasNodeData,
  type GraphCanvasPortPointMap,
} from "../index-core";
import type {
  GraphCanvasInteractionController,
  GraphCanvasInteractionDomain,
} from "../interaction-controller";

/**
 * Subscribes to `domains` of an interaction controller and rerenders only when `select` returns a
 * value that `isEqual` rejects. Reading through a selector keeps unrelated fast updates, such as a
 * marquee pointer move, from rerendering a component that only needs, say, the zoom.
 */
export function useGraphCanvasInteractionSelector<T>(
  controller: GraphCanvasInteractionController,
  domains: GraphCanvasInteractionDomain | readonly GraphCanvasInteractionDomain[],
  select: (controller: GraphCanvasInteractionController) => T,
  isEqual: (left: T, right: T) => boolean = Object.is,
): T {
  const domainKey = typeof domains === "string" ? domains : domains.join(",");
  const subscribe = React.useCallback(
    (listener: () => void) =>
      controller.subscribe(domainKey.split(",") as GraphCanvasInteractionDomain[], listener),
    [controller, domainKey],
  );
  const [cache] = React.useState(() => ({ current: null as { value: T } | null }));
  const getSnapshot = () => {
    const next = select(controller);
    if (cache.current && isEqual(cache.current.value, next)) {
      return cache.current.value;
    }
    cache.current = { value: next };
    return next;
  };
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const selectViewport = (controller: GraphCanvasInteractionController) => controller.getViewport();

/**
 * The transformed viewport element. It owns the pan/zoom subscription, so panning an uncontrolled
 * canvas rerenders this element alone; its children are created by `GraphCanvas` and keep their
 * identity across pans. A controlled viewport rerenders `GraphCanvas`, which rerenders this layer.
 */
export function GraphCanvasViewportLayer({
  controller,
  canvasSize,
  ...props
}: Omit<React.ComponentProps<"div">, "style"> & {
  controller: GraphCanvasInteractionController;
  canvasSize?: { width: number; height: number };
}) {
  const viewport = useGraphCanvasInteractionSelector(controller, "viewport", selectViewport);
  return (
    <div
      {...props}
      style={{
        transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        minWidth: canvasSize?.width,
        minHeight: canvasSize?.height,
        width: `${100 / viewport.zoom}%`,
      }}
    />
  );
}

const selectMarquee = (controller: GraphCanvasInteractionController) =>
  controller.getState().surfaceGesture.marquee;

/** Draws the active marquee; marquee pointer moves rerender only this element. */
export function GraphCanvasMarqueeOverlay({
  controller,
  zIndex,
}: {
  controller: GraphCanvasInteractionController;
  zIndex: number;
}) {
  const marquee = useGraphCanvasInteractionSelector(controller, "surfaceGesture", selectMarquee);
  if (!marquee) {
    return null;
  }
  const bounds = normalizeGraphEditorBounds({
    x: marquee.startPoint.x,
    y: marquee.startPoint.y,
    width: marquee.pointerPoint.x - marquee.startPoint.x,
    height: marquee.pointerPoint.y - marquee.startPoint.y,
  });
  return (
    <div
      data-slot="workflow-builder-marquee"
      className="pointer-events-none absolute rounded-sm border border-primary bg-primary/10"
      style={{
        left: bounds.x,
        top: bounds.y,
        width: bounds.width,
        height: bounds.height,
        zIndex,
      }}
    />
  );
}

const selectConnectionDrag = (controller: GraphCanvasInteractionController) =>
  controller.getState().connection.drag;

/** Draws the connection or rewire preview; pointer moves rerender only this path. */
export function GraphCanvasConnectionPreview({
  controller,
  nodeById,
  portPoints,
  layoutOptions,
}: {
  controller: GraphCanvasInteractionController;
  nodeById: ReadonlyMap<string, GraphCanvasNodeData>;
  portPoints: GraphCanvasPortPointMap;
  layoutOptions: Parameters<typeof getWorkflowConnectionDragLine>[3];
}) {
  const drag = useGraphCanvasInteractionSelector(controller, "connection", selectConnectionDrag);
  if (!drag) {
    return null;
  }
  return (
    <path
      data-slot="workflow-builder-connection-preview"
      d={getWorkflowConnectionDragLine(nodeById, drag, portPoints, layoutOptions).path}
      className={cn(
        "fill-none stroke-muted-foreground",
        drag.targetValid === true && "stroke-primary",
        drag.targetValid === false && "stroke-destructive",
      )}
      strokeDasharray={drag.targetValid ? undefined : "6 5"}
      strokeWidth={3}
    />
  );
}

/**
 * Shows, next to the pointer, why the hovered port refuses the dragged connection. It is the
 * visual preview of the verdict the drop would report; the drop itself is announced through the
 * canvas status region, so this hint stays out of the accessibility tree.
 */
export function GraphCanvasConnectionRejectionHint({
  controller,
  describe,
  zIndex,
}: {
  controller: GraphCanvasInteractionController;
  describe: (drag: GraphCanvasConnectionDrag) => string | null;
  zIndex: number;
}) {
  const drag = useGraphCanvasInteractionSelector(controller, "connection", selectConnectionDrag);
  if (!drag || drag.targetValid !== false || !drag.targetValidity) {
    return null;
  }
  const message = describe(drag);
  if (!message) {
    return null;
  }
  return (
    <div
      data-slot="workflow-builder-connection-hint"
      data-reason={drag.targetValidity.reason ?? "rejected"}
      aria-hidden="true"
      className="pointer-events-none absolute w-max max-w-80 rounded-md border border-l-4 border-destructive bg-background px-2 py-1 text-xs text-foreground shadow-sm"
      style={{ left: drag.pointerPoint.x + 14, top: drag.pointerPoint.y + 18, zIndex }}
    >
      {message}
    </div>
  );
}
