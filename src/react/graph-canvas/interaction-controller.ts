import type { GraphEditorSelectionState } from "../../core";
import type {
  DragState,
  GraphCanvasConnectionDrag,
  GraphCanvasConnectionValidity,
  GraphCanvasEdge,
  GraphCanvasNodeData,
  GraphCanvasPoint,
  GraphCanvasViewport,
  MarqueeState,
  PanState,
  PendingConnection,
} from "./index-core";

/**
 * Headless owner of `GraphCanvas`'s fast interaction state.
 *
 * Each domain is an independently versioned slice. A transition replaces only the slices it
 * changes and notifies only the listeners of those domains, so a pointer move during a pan,
 * marquee, or connection drag reaches the one view layer that draws it instead of rerendering the
 * whole canvas. The controller holds no graph semantics: selection normalization, connection
 * validity, and node geometry stay with the document helpers the canvas passes in.
 *
 * - `viewport`: the uncontrolled viewport. `getViewport()` resolves it against controlled props.
 * - `selection`: the uncontrolled selection. `getSelection()` resolves it against controlled props.
 * - `nodeDrag`: the active node or group drag; per-frame positions go to `onNodesChange`.
 * - `connection`: the pending (click) connection and the pointer connection or rewire drag.
 * - `surfaceGesture`: marquee and pan gestures that start on the empty surface.
 * - `pins`: focus, keyboard target, and hover, which keep items rendered while culling.
 */
export type GraphCanvasInteractionDomain =
  | "viewport"
  | "selection"
  | "nodeDrag"
  | "connection"
  | "surfaceGesture"
  | "pins";

export type GraphCanvasInteractionState = {
  viewport: GraphCanvasViewport;
  selection: GraphEditorSelectionState;
  nodeDrag: DragState;
  connection: {
    pending: PendingConnection | null;
    drag: GraphCanvasConnectionDrag | null;
  };
  surfaceGesture: {
    marquee: MarqueeState;
    pan: PanState;
  };
  pins: {
    focusedNodeId: string | null;
    keyboardTargetNodeId: string | null;
    hoveredEdgeId: string | null;
  };
};

export type GraphCanvasInteractionFrameScheduler = {
  request: (callback: () => void) => unknown;
  cancel: (handle: unknown) => void;
};

export type GraphCanvasInteractionControllerOptions = {
  /** Controlled viewport. When set, it wins over the internal viewport. */
  viewport?: GraphCanvasViewport;
  /** Controlled zoom, used when `viewport` is not controlled. */
  zoom?: number;
  minZoom?: number;
  maxZoom?: number;
  onViewportChange?: (viewport: GraphCanvasViewport) => void;
  onZoomChange?: (zoom: number) => void;
  /** Controlled selection. When set, it wins over the internal selection. */
  selection?: GraphEditorSelectionState;
  /** Document-aware normalization applied to every committed selection. */
  normalizeSelection?: (selection: GraphEditorSelectionState) => GraphEditorSelectionState;
  /** Receives every committed, normalized selection, controlled or not. */
  onSelectionCommit?: (selection: GraphEditorSelectionState) => void;
  onNodesChange?: (nodes: GraphCanvasNodeData[]) => void;
  onNodesChangeEnd?: (nodes: GraphCanvasNodeData[]) => void;
  /** Coalesces drag updates. Defaults to `requestAnimationFrame` when a window exists. */
  frameScheduler?: GraphCanvasInteractionFrameScheduler | null;
};

export type GraphCanvasInteractionControllerInit = {
  defaultViewport?: GraphCanvasViewport;
  defaultZoom?: number;
  defaultSelection?: GraphEditorSelectionState;
};

export type GraphCanvasConnectionDragCandidate = {
  targetNodeId?: string;
  targetPortId?: string;
  targetValid?: boolean;
  targetValidity?: GraphCanvasConnectionValidity;
};

export type GraphCanvasInteractionStats = {
  /** Listener notifications per domain since creation. */
  notifications: Record<GraphCanvasInteractionDomain, number>;
};

export type GraphCanvasInteractionController = ReturnType<
  typeof createGraphCanvasInteractionController
>;

const graphCanvasInteractionDomains: readonly GraphCanvasInteractionDomain[] = [
  "viewport",
  "selection",
  "nodeDrag",
  "connection",
  "surfaceGesture",
  "pins",
];

const emptySelection: GraphEditorSelectionState = { nodeIds: [], edgeIds: [] };
const graphCanvasConnectionDragThreshold = 4;

function defaultFrameScheduler(): GraphCanvasInteractionFrameScheduler | null {
  if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
    return null;
  }
  return {
    request: (callback) => window.requestAnimationFrame(callback),
    cancel: (handle) => window.cancelAnimationFrame(handle as number),
  };
}

export function createGraphCanvasInteractionController(
  init: GraphCanvasInteractionControllerInit = {},
  initialOptions: GraphCanvasInteractionControllerOptions = {},
) {
  const defaultZoom = init.defaultZoom ?? 1;
  let options = initialOptions;
  let state: GraphCanvasInteractionState = {
    viewport: init.defaultViewport ?? { x: 0, y: 0, zoom: defaultZoom },
    selection: init.defaultSelection ?? emptySelection,
    nodeDrag: null,
    connection: { pending: null, drag: null },
    surfaceGesture: { marquee: null, pan: null },
    pins: { focusedNodeId: null, keyboardTargetNodeId: null, hoveredEdgeId: null },
  };
  const listeners = new Map<GraphCanvasInteractionDomain, Set<() => void>>(
    graphCanvasInteractionDomains.map((domain) => [domain, new Set()]),
  );
  const notifications = Object.fromEntries(
    graphCanvasInteractionDomains.map((domain) => [domain, 0]),
  ) as Record<GraphCanvasInteractionDomain, number>;
  let resolvedViewport: {
    internal: GraphCanvasViewport;
    controlled: GraphCanvasViewport | undefined;
    zoom: number | undefined;
    value: GraphCanvasViewport;
  } | null = null;
  let pendingDragNodes: GraphCanvasNodeData[] | null = null;
  let dragFrame: { handle: unknown; scheduler: GraphCanvasInteractionFrameScheduler } | null = null;

  const getScheduler = () =>
    options.frameScheduler === undefined ? defaultFrameScheduler() : options.frameScheduler;

  /** Replaces changed slices and notifies only their domains. */
  const update = (patch: Partial<GraphCanvasInteractionState>) => {
    const changed: GraphCanvasInteractionDomain[] = [];
    for (const domain of graphCanvasInteractionDomains) {
      if (domain in patch && patch[domain] !== state[domain]) {
        changed.push(domain);
      }
    }
    if (changed.length === 0) {
      return;
    }
    state = { ...state, ...patch };
    for (const domain of changed) {
      notifications[domain] += 1;
      for (const listener of listeners.get(domain)!) {
        listener();
      }
    }
  };

  const clampZoom = (zoom: number) =>
    Math.min(Math.max(zoom, options.minZoom ?? 0.5), options.maxZoom ?? 1.75);

  const cancelDragFrame = () => {
    if (dragFrame) {
      dragFrame.scheduler.cancel(dragFrame.handle);
      dragFrame = null;
    }
  };

  const controller = {
    getState: () => state,
    subscribe(
      domains: GraphCanvasInteractionDomain | readonly GraphCanvasInteractionDomain[],
      listener: () => void,
    ) {
      const subscribed = typeof domains === "string" ? [domains] : domains;
      for (const domain of subscribed) {
        listeners.get(domain)!.add(listener);
      }
      return () => {
        for (const domain of subscribed) {
          listeners.get(domain)!.delete(listener);
        }
      };
    },
    /** Latest props; assigning never notifies, so it is safe during render. */
    setOptions(nextOptions: GraphCanvasInteractionControllerOptions) {
      options = nextOptions;
    },
    getStats: (): GraphCanvasInteractionStats => ({ notifications: { ...notifications } }),

    // Viewport ---------------------------------------------------------------------------------

    /** Controlled viewport, else the internal one with a controlled zoom applied. Stable identity. */
    getViewport(): GraphCanvasViewport {
      const internal = state.viewport;
      if (
        resolvedViewport &&
        resolvedViewport.internal === internal &&
        resolvedViewport.controlled === options.viewport &&
        resolvedViewport.zoom === options.zoom
      ) {
        return resolvedViewport.value;
      }
      const value =
        options.viewport ??
        (options.zoom === undefined || options.zoom === internal.zoom
          ? internal
          : { ...internal, zoom: options.zoom });
      resolvedViewport = { internal, controlled: options.viewport, zoom: options.zoom, value };
      return value;
    },
    /** The one viewport transition: clamps zoom, stores it, and reports it. */
    commitViewport(nextViewport: GraphCanvasViewport) {
      const safeViewport = { ...nextViewport, zoom: clampZoom(nextViewport.zoom) };
      const current = state.viewport;
      if (
        current.x !== safeViewport.x ||
        current.y !== safeViewport.y ||
        current.zoom !== safeViewport.zoom
      ) {
        update({ viewport: safeViewport });
      }
      options.onZoomChange?.(safeViewport.zoom);
      options.onViewportChange?.(safeViewport);
      return safeViewport;
    },
    setZoom(zoom: number) {
      return controller.commitViewport({ ...controller.getViewport(), zoom: clampZoom(zoom) });
    },
    /** Zooms by `factor` keeping `point` (surface pixels) fixed on screen. */
    zoomAt(point: GraphCanvasPoint, factor: number) {
      const viewport = controller.getViewport();
      const nextZoom = clampZoom(viewport.zoom * factor);
      const canvasPoint = {
        x: (point.x - viewport.x) / viewport.zoom,
        y: (point.y - viewport.y) / viewport.zoom,
      };
      return controller.commitViewport({
        x: Math.round(point.x - canvasPoint.x * nextZoom),
        y: Math.round(point.y - canvasPoint.y * nextZoom),
        zoom: nextZoom,
      });
    },

    // Surface gestures -------------------------------------------------------------------------

    beginPan(pointer: GraphCanvasPoint) {
      update({
        surfaceGesture: {
          marquee: null,
          pan: { startX: pointer.x, startY: pointer.y, viewport: controller.getViewport() },
        },
      });
    },
    /** Moves an active pan; returns false when no pan is active. */
    updatePan(pointer: GraphCanvasPoint) {
      const pan = state.surfaceGesture.pan;
      if (!pan) {
        return false;
      }
      controller.commitViewport({
        ...pan.viewport,
        x: Math.round(pan.viewport.x + pointer.x - pan.startX),
        y: Math.round(pan.viewport.y + pointer.y - pan.startY),
      });
      return true;
    },
    beginMarquee(marquee: NonNullable<MarqueeState>) {
      update({ surfaceGesture: { marquee, pan: null } });
    },
    /** Moves an active marquee; returns false when no marquee is active. */
    updateMarquee(pointerPoint: GraphCanvasPoint) {
      const { marquee } = state.surfaceGesture;
      if (!marquee) {
        return false;
      }
      if (marquee.pointerPoint.x !== pointerPoint.x || marquee.pointerPoint.y !== pointerPoint.y) {
        update({
          surfaceGesture: { ...state.surfaceGesture, marquee: { ...marquee, pointerPoint } },
        });
      }
      return true;
    },
    /** Ends any surface gesture and returns the marquee that was active, if any. */
    endSurfaceGesture(): MarqueeState {
      const { marquee, pan } = state.surfaceGesture;
      if (marquee || pan) {
        update({ surfaceGesture: { marquee: null, pan: null } });
      }
      return marquee;
    },

    // Selection --------------------------------------------------------------------------------

    getSelection: (): GraphEditorSelectionState => options.selection ?? state.selection,
    /**
     * The one selection transition for controlled and uncontrolled canvases: normalizes against
     * the document, stores it, and reports it.
     */
    commitSelection(selection: GraphEditorSelectionState) {
      const normalized = options.normalizeSelection?.(selection) ?? selection;
      update({ selection: normalized });
      options.onSelectionCommit?.(normalized);
      return normalized;
    },

    // Node drag --------------------------------------------------------------------------------

    beginNodeDrag(drag: NonNullable<DragState>) {
      update({ nodeDrag: drag });
    },
    /** Reports dragged positions, coalesced to one `onNodesChange` per frame unless `immediate`. */
    scheduleNodesChange(nextNodes: GraphCanvasNodeData[], immediate = false) {
      const scheduler = getScheduler();
      if (immediate || !scheduler) {
        pendingDragNodes = immediate ? null : nextNodes;
        cancelDragFrame();
        options.onNodesChange?.(nextNodes);
        return;
      }
      pendingDragNodes = nextNodes;
      if (dragFrame) {
        return;
      }
      dragFrame = {
        scheduler,
        handle: scheduler.request(() => {
          dragFrame = null;
          const pending = pendingDragNodes;
          pendingDragNodes = null;
          if (pending) {
            options.onNodesChange?.(pending);
          }
        }),
      };
    },
    /** Ends an active drag, reporting the latest dragged nodes (or `fallbackNodes`). */
    endNodeDrag(fallbackNodes: GraphCanvasNodeData[]) {
      if (!state.nodeDrag) {
        return false;
      }
      const nextNodes = pendingDragNodes ?? fallbackNodes;
      pendingDragNodes = null;
      options.onNodesChangeEnd?.(nextNodes);
      update({ nodeDrag: null });
      return true;
    },

    // Connections ------------------------------------------------------------------------------

    setPendingConnection(pending: PendingConnection | null) {
      update({ connection: { pending, drag: null } });
    },
    beginConnectionDrag(drag: GraphCanvasConnectionDrag, pending: PendingConnection | null = null) {
      update({ connection: { pending, drag } });
    },
    /**
     * Moves an active connection drag. A new connection that crosses the drag threshold reports
     * `onStarted` exactly once. Returns false when no drag is active.
     */
    updateConnectionDrag(
      pointerPoint: GraphCanvasPoint,
      candidate: GraphCanvasConnectionDragCandidate,
      onStarted?: (connection: PendingConnection) => void,
    ) {
      const drag = state.connection.drag;
      if (!drag) {
        return false;
      }
      if (drag.type === "new" && !drag.started) {
        const distance = Math.hypot(
          pointerPoint.x - drag.startPoint.x,
          pointerPoint.y - drag.startPoint.y,
        );
        const started = distance >= graphCanvasConnectionDragThreshold;
        update({
          connection: {
            ...state.connection,
            drag: { ...drag, ...candidate, pointerPoint, started },
          },
        });
        if (started) {
          onStarted?.({ sourceNodeId: drag.sourceNodeId, sourcePortId: drag.sourcePortId });
        }
        return true;
      }
      update({
        connection: { ...state.connection, drag: { ...drag, ...candidate, pointerPoint } },
      });
      return true;
    },
    clearConnection() {
      const { pending, drag } = state.connection;
      if (pending || drag) {
        update({ connection: { pending: null, drag: null } });
      }
    },

    // Pins -------------------------------------------------------------------------------------

    setFocusedNode(nodeId: string | null) {
      if (state.pins.focusedNodeId !== nodeId) {
        update({ pins: { ...state.pins, focusedNodeId: nodeId } });
      }
    },
    setKeyboardTarget(nodeId: string | null) {
      if (state.pins.keyboardTargetNodeId !== nodeId) {
        update({ pins: { ...state.pins, keyboardTargetNodeId: nodeId } });
      }
    },
    setHoveredEdge(edgeId: string) {
      if (state.pins.hoveredEdgeId !== edgeId) {
        update({ pins: { ...state.pins, hoveredEdgeId: edgeId } });
      }
    },
    /** Clears the hover only when `edgeId` still owns it. */
    clearHoveredEdge(edgeId: string) {
      if (state.pins.hoveredEdgeId === edgeId) {
        update({ pins: { ...state.pins, hoveredEdgeId: null } });
      }
    },

    /** Escape: drops every transient gesture and the keyboard target. */
    cancelGestures() {
      update({
        connection:
          state.connection.pending || state.connection.drag
            ? { pending: null, drag: null }
            : state.connection,
        surfaceGesture:
          state.surfaceGesture.marquee || state.surfaceGesture.pan
            ? { marquee: null, pan: null }
            : state.surfaceGesture,
        pins:
          state.pins.keyboardTargetNodeId === null
            ? state.pins
            : { ...state.pins, keyboardTargetNodeId: null },
      });
    },

    /** Drops a scheduled drag frame; call when the owning canvas unmounts. */
    dispose() {
      pendingDragNodes = null;
      cancelDragFrame();
    },
  };

  return controller;
}

/** Node ids that interaction state keeps rendered while the canvas culls. */
export function getGraphCanvasInteractionPinnedNodeIds({
  nodeDrag,
  focusedNodeId,
  keyboardTargetNodeId,
  pending,
  drag,
}: {
  nodeDrag: DragState;
  focusedNodeId: string | null;
  keyboardTargetNodeId: string | null;
  pending: PendingConnection | null;
  drag: GraphCanvasConnectionDragStructure | null;
}) {
  const ids: string[] = [];
  if (focusedNodeId) ids.push(focusedNodeId);
  if (keyboardTargetNodeId) ids.push(keyboardTargetNodeId);
  if (nodeDrag) ids.push(...nodeDrag.nodeIds);
  if (pending) ids.push(pending.sourceNodeId);
  if (drag) {
    if (drag.type === "new") {
      ids.push(drag.sourceNodeId);
    } else {
      ids.push(drag.edge.sourceNodeId, drag.edge.targetNodeId);
    }
    if (drag.targetNodeId) ids.push(drag.targetNodeId);
  }
  return ids;
}

/** Edge ids that selection and interaction state keep rendered while the canvas culls. */
export function getGraphCanvasInteractionPinnedEdgeIds(
  selectedEdgeIds: readonly string[],
  hoveredEdgeId: string | null,
  drag: GraphCanvasConnectionDragStructure | null,
) {
  const ids = [...selectedEdgeIds];
  if (hoveredEdgeId) ids.push(hoveredEdgeId);
  if (drag && drag.type !== "new") ids.push(drag.edge.id);
  return ids;
}

/**
 * The part of a connection drag that changes what the canvas renders (pins, connectable inputs,
 * port measurement). Pointer position and target validity only change the preview path.
 */
export type GraphCanvasConnectionDragStructure =
  | {
      type: "new";
      sourceNodeId: string;
      sourcePortId: string;
      started: boolean;
      targetNodeId?: string;
    }
  | {
      type: "rewire-source" | "rewire-target";
      edge: GraphCanvasEdge;
      targetNodeId?: string;
    };

export function getGraphCanvasConnectionDragStructure(
  drag: GraphCanvasConnectionDrag | null,
): GraphCanvasConnectionDragStructure | null {
  if (!drag) {
    return null;
  }
  return drag.type === "new"
    ? {
        type: "new",
        sourceNodeId: drag.sourceNodeId,
        sourcePortId: drag.sourcePortId,
        started: drag.started,
        targetNodeId: drag.targetNodeId,
      }
    : { type: drag.type, edge: drag.edge, targetNodeId: drag.targetNodeId };
}

export function graphCanvasConnectionDragStructuresEqual(
  left: GraphCanvasConnectionDragStructure | null,
  right: GraphCanvasConnectionDragStructure | null,
) {
  if (left === right) return true;
  if (!left || !right || left.type !== right.type || left.targetNodeId !== right.targetNodeId) {
    return false;
  }
  if (left.type === "new" && right.type === "new") {
    return (
      left.sourceNodeId === right.sourceNodeId &&
      left.sourcePortId === right.sourcePortId &&
      left.started === right.started
    );
  }
  return left.type !== "new" && right.type !== "new" && left.edge === right.edge;
}
