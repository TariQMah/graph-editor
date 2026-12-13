"use client";

import * as React from "react";

import { cn } from "@moritzbrantner/ui";

import {
  clearGraphEditorSelection,
  getGraphEditorGroupBounds,
  getGraphEditorSelectionFromSpatialIndex,
  normalizeGraphEditorBounds,
  queryGraphEditorNodesNearBounds,
  normalizeGraphEditorSelection,
  replaceGraphEditorSelection,
  updateGraphEditorSelection,
  type GraphEditorSelectionItem,
  type GraphEditorSelectionMode,
  type GraphEditorSelectionState,
} from "../../../core";
import {
  describeGraphCanvasConnectionRejection,
  getGraphCanvasConnectionTargets,
  getGraphCanvasConnectionValidity,
  getGraphCanvasEdgeStatusColor,
  getGraphCanvasKeyboardDirection,
  getGraphCanvasKeyboardNudgeDelta,
  getGraphCanvasPointerPoint,
  getGraphCanvasPortElementFromPoint,
  getGraphCanvasSnappedNodePosition,
  getGraphCanvasSnapQueryBounds,
  getNextGraphCanvasNodeSelection,
  graphCanvasSnapDistance,
  getWorkflowBounds,
  getWorkflowEdgeEndpointPoint,
  getWorkflowEdgeLine,
  getWorkflowPointer,
  graphCanvasPortPointMapsAreEqual,
  graphNodeSizeFallback,
  isGraphCanvasEditableTarget,
  isGraphCanvasInteractiveTarget,
  measureGraphCanvasPortPoints,
  nudgeGraphCanvasNodes,
  orderedGraphCanvasNodeIds,
  type GraphCanvasConnection,
  type GraphCanvasConnectionAttemptInput,
  type GraphCanvasConnectionDrag,
  type GraphCanvasConnectionGesture,
  type GraphCanvasConnectionRejection,
  type GraphCanvasDisconnectReason,
  type GraphCanvasEdge,
  type GraphCanvasGroup,
  type GraphCanvasNodeData,
  type GraphCanvasPoint,
  type GraphCanvasKeyboardDirection,
  type GraphCanvasPortDirection,
  type GraphCanvasPortPointMap,
  type GraphCanvasProps,
  type GraphCanvasSelection,
  type MarqueeState,
} from "../index-core";
import {
  getGraphNodeSize,
  isGraphNodeContentTarget,
  isGraphNodeDragTarget,
  type GraphNodeConnectionTargets,
} from "../../nodes";
import {
  boundsIntersect,
  createGraphCanvasEdgeIndexTracker,
  createGraphCanvasNodeIndexTracker,
  getGraphCanvasEdgeCurveBounds,
  getGraphCanvasVisibleGraphBounds,
  planGraphCanvasEdgeRender,
  planGraphCanvasNodeRender,
  resolveGraphCanvasVirtualization,
  shouldGraphCanvasCullNodes,
} from "../render-plan";
import {
  createGraphCanvasInteractionController,
  getGraphCanvasConnectionDragStructure,
  getGraphCanvasInteractionPinnedEdgeIds,
  getGraphCanvasInteractionPinnedNodeIds,
  graphCanvasConnectionDragStructuresEqual,
} from "../interaction-controller";
import { GraphCanvasEdgeHandle } from "./GraphCanvasEdgeHandle";
import {
  GraphCanvasConnectionPreview,
  GraphCanvasConnectionRejectionHint,
  GraphCanvasMarqueeOverlay,
  GraphCanvasViewportLayer,
  useGraphCanvasInteractionSelector,
} from "./GraphCanvasInteractionLayers";
import { GraphCanvasMiniMap } from "./GraphCanvasMiniMap";
import { GraphCanvasNode } from "./GraphCanvasNode";
import { GraphCanvasToolbar } from "./GraphCanvasToolbar";

const noGroupBounds: ReturnType<typeof getGraphEditorGroupBounds> = [];
const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? React.useEffect : React.useLayoutEffect;

type GraphCanvasKeyboardCancelProps = {
  isCancelKeyboardEvent?: (event: React.KeyboardEvent<HTMLDivElement>) => boolean;
  /**
   * Internal: replaces the built-in bare-arrow key matching for directional node navigation, so a
   * host with configurable hotkeys reuses this canvas's spatial index instead of scanning nodes.
   */
  getKeyboardNavigationDirection?: (
    event: React.KeyboardEvent<HTMLDivElement>,
  ) => GraphCanvasKeyboardDirection | null;
};

export function GraphCanvas({
  nodes,
  edges,
  groups = [],
  onNodesChange,
  onNodesChangeEnd,
  onEdgesChange,
  selectedNodeId,
  selectedEdgeId,
  selectedGroupId,
  selectedNodeIds,
  selectedEdgeIds,
  selectedGroupIds,
  hiddenNodeIds,
  hiddenEdgeIds,
  getNodeDragGroupIds,
  onNodePointerSelect,
  onSelectionChange,
  onSelectionStateChange,
  selectionMode = "multi",
  readOnly = false,
  defaultZoom = 1,
  zoom,
  onZoomChange,
  viewport,
  defaultViewport,
  onViewportChange,
  isConnectionValid = getGraphCanvasConnectionValidity,
  onConnectionStart,
  onConnectionCancel,
  onConnectionComplete,
  onConnectionDisconnect,
  onConnectionCreate,
  onConnectionRewire,
  onConnectionDelete,
  onConnectionReject,
  getConnectionRejectionMessage,
  showConnectionRejectionStatus = true,
  isCancelKeyboardEvent,
  getKeyboardNavigationDirection,
  minZoom = 0.5,
  maxZoom = 1.75,
  surfaceHeight = "32rem",
  canvasSize,
  showMiniMap = true,
  showToolbar = true,
  showPortColumnHeaders = true,
  showNodeCategory = true,
  getNodeWidth,
  // Deprecated and ignored: minimized nodes are always one line (#48). Kept out of `props`.
  minimizedNodeLayout: _minimizedNodeLayout,
  enableMarqueeSelection = true,
  enablePan = true,
  enableWheelZoom = true,
  toolbarLabel = "Workflow",
  measurePorts = "auto",
  virtualization,
  workCounters,
  renderNodeBody,
  getNodeBodyHeight,
  renderMinimizedNodeContent,
  renderPortContent,
  getNodeMenuItems,
  nodeMenuLabel,
  renderNodeTitle,
  renderNodeActions,
  className,
  ...props
}: GraphCanvasProps & GraphCanvasKeyboardCancelProps) {
  // Fast interaction state (viewport, selection, drags, connections, surface gestures, pins) lives
  // in one headless controller. This component subscribes only to the domains it renders; the
  // viewport transform, marquee, and connection preview subscribe on their own.
  const [interaction] = React.useState(() =>
    createGraphCanvasInteractionController({
      defaultViewport,
      defaultZoom,
      defaultSelection: clearGraphEditorSelection(),
    }),
  );
  const [portPoints, setPortPoints] = React.useState<GraphCanvasPortPointMap>({});
  // Before the surface is measured, the window size bounds the first render so a large document
  // never mounts every node just to cull them in the next commit.
  const [surfaceArea, setSurfaceArea] = React.useState(() => ({
    scrollLeft: 0,
    scrollTop: 0,
    width: typeof window === "undefined" ? 0 : window.innerWidth,
    height: typeof window === "undefined" ? 0 : window.innerHeight,
  }));
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const surfaceRef = React.useRef<HTMLDivElement>(null);
  const suppressNextPortClickRef = React.useRef(false);
  // The last refused connection attempt, shown in the status region until the next attempt. The
  // id rekeys the message so a repeated identical rejection is announced again.
  const [connectionRejection, setConnectionRejection] = React.useState<{
    id: number;
    rejection: GraphCanvasConnectionRejection;
  } | null>(null);
  const connectionRejectionIdRef = React.useRef(0);
  const clearConnectionRejection = React.useCallback(() => setConnectionRejection(null), []);
  // Diagnostics sink; read through a ref so passing one never re-runs memos.
  const workRef = React.useRef(workCounters);
  workRef.current = workCounters;
  const selectionDocument = React.useMemo(() => ({ nodes, edges, groups }), [edges, groups, nodes]);
  const externalSelectionProvided =
    selectedNodeIds !== undefined ||
    selectedEdgeIds !== undefined ||
    selectedGroupIds !== undefined ||
    selectedNodeId !== undefined ||
    selectedEdgeId !== undefined ||
    selectedGroupId !== undefined;
  const controlledSelection = React.useMemo<GraphEditorSelectionState | undefined>(
    () =>
      externalSelectionProvided
        ? {
            nodeIds: selectedNodeIds
              ? [...selectedNodeIds]
              : selectedNodeId
                ? [selectedNodeId]
                : [],
            edgeIds: selectedEdgeIds
              ? [...selectedEdgeIds]
              : selectedEdgeId
                ? [selectedEdgeId]
                : [],
            groupIds: selectedGroupIds
              ? [...selectedGroupIds]
              : selectedGroupId
                ? [selectedGroupId]
                : [],
            primary:
              selectedNodeIds?.at(-1) || selectedNodeId
                ? ({
                    type: "node",
                    id: selectedNodeIds?.at(-1) ?? selectedNodeId!,
                  } as const)
                : selectedEdgeIds?.at(-1) || selectedEdgeId
                  ? ({
                      type: "edge",
                      id: selectedEdgeIds?.at(-1) ?? selectedEdgeId!,
                    } as const)
                  : selectedGroupIds?.at(-1) || selectedGroupId
                    ? ({
                        type: "group",
                        id: selectedGroupIds?.at(-1) ?? selectedGroupId!,
                      } as const)
                    : undefined,
          }
        : undefined,
    [
      externalSelectionProvided,
      selectedEdgeId,
      selectedEdgeIds,
      selectedGroupId,
      selectedGroupIds,
      selectedNodeId,
      selectedNodeIds,
    ],
  );
  // Latest props for event-time reads. Assigning options never notifies subscribers.
  interaction.setOptions({
    viewport,
    zoom,
    minZoom,
    maxZoom,
    onViewportChange,
    onZoomChange,
    selection: controlledSelection,
    normalizeSelection: (selection) => normalizeGraphEditorSelection(selectionDocument, selection),
    onSelectionCommit: (selection) => {
      onSelectionStateChange?.(selection);
      onSelectionChange?.(getCanvasSelection(selection));
    },
    onNodesChange,
    onNodesChangeEnd,
  });
  const currentSelection = useGraphCanvasInteractionSelector(interaction, "selection", (current) =>
    current.getSelection(),
  );
  const currentZoom = useGraphCanvasInteractionSelector(
    interaction,
    "viewport",
    (current) => current.getViewport().zoom,
  );
  const dragState = useGraphCanvasInteractionSelector(
    interaction,
    "nodeDrag",
    (current) => current.getState().nodeDrag,
  );
  const { focusedNodeId, keyboardTargetNodeId, hoveredEdgeId } = useGraphCanvasInteractionSelector(
    interaction,
    "pins",
    (current) => current.getState().pins,
  );
  const pendingConnection = useGraphCanvasInteractionSelector(
    interaction,
    "connection",
    (current) => current.getState().connection.pending,
  );
  // Only the structural part of a connection drag; the pointer position redraws the preview alone.
  const connectionDrag = useGraphCanvasInteractionSelector(
    interaction,
    "connection",
    (current) => getGraphCanvasConnectionDragStructure(current.getState().connection.drag),
    graphCanvasConnectionDragStructuresEqual,
  );
  const currentSelectedNodeIds = currentSelection.nodeIds;
  const currentSelectedEdgeIds = currentSelection.edgeIds;
  const currentSelectedGroupIds = currentSelection.groupIds ?? [];
  const currentSelectedNodeId =
    currentSelection.primary?.type === "node"
      ? currentSelection.primary.id
      : (currentSelectedNodeIds.at(-1) ?? null);
  const currentSelectedEdgeId =
    currentSelection.primary?.type === "edge"
      ? currentSelection.primary.id
      : (currentSelectedEdgeIds.at(-1) ?? null);
  const currentSelectedGroupId =
    currentSelection.primary?.type === "group"
      ? currentSelection.primary.id
      : (currentSelectedGroupIds.at(-1) ?? null);
  const hiddenNodeIdSet = React.useMemo(() => new Set(hiddenNodeIds ?? []), [hiddenNodeIds]);
  const hiddenEdgeIdSet = React.useMemo(() => new Set(hiddenEdgeIds ?? []), [hiddenEdgeIds]);
  const { visibleEdges, visibleEdgeIds } = React.useMemo(() => {
    if (workRef.current) workRef.current.edgeScans += 1;
    const visible: GraphCanvasEdge[] = [];
    const ids = new Set<string>();
    for (const edge of edges) {
      if (!hiddenEdgeIdSet.has(edge.id)) {
        visible.push(edge);
        ids.add(edge.id);
      }
    }
    return { visibleEdges: visible, visibleEdgeIds: ids };
  }, [edges, hiddenEdgeIdSet]);
  const nodeById = React.useMemo(() => {
    if (workRef.current) workRef.current.nodeScans += 1;
    return new Map(nodes.map((node) => [node.id, node] as const));
  }, [nodes]);
  const layoutOptions = React.useMemo(
    () => ({
      showPortColumnHeaders,
      ...(renderNodeBody && getNodeBodyHeight
        ? { nodeBodyHeight: getNodeBodyHeight as (node: unknown) => number }
        : {}),
      ...(getNodeWidth ? { nodeWidth: getNodeWidth as (node: unknown) => number | undefined } : {}),
    }),
    [getNodeBodyHeight, getNodeWidth, renderNodeBody, showPortColumnHeaders],
  );
  const selectedNode = currentSelectedNodeId ? nodeById.get(currentSelectedNodeId) : undefined;
  const selectedEdge = React.useMemo(
    () => edges.find((edge) => edge.id === currentSelectedEdgeId),
    [currentSelectedEdgeId, edges],
  );
  const nodeBounds = React.useMemo(() => {
    if (workRef.current) workRef.current.nodeScans += 1;
    return new Map(
      nodes.map((node) => {
        const size = getGraphNodeSize(node, layoutOptions);
        return [node.id, { x: node.x, y: node.y, width: size.width, height: size.height }];
      }),
    );
  }, [layoutOptions, nodes]);
  const groupBounds = React.useMemo(() => {
    if (groups.length === 0) {
      return noGroupBounds;
    }
    if (workRef.current) workRef.current.nodeScans += 1;
    return getGraphEditorGroupBounds(
      selectionDocument,
      (node) => {
        const bounds = nodeBounds.get(node.id);
        return bounds ?? { x: node.x, y: node.y, ...graphNodeSizeFallback() };
      },
      { hiddenNodeIds },
    );
  }, [groups.length, hiddenNodeIds, nodeBounds, selectionDocument]);
  const requestedVirtualization = resolveGraphCanvasVirtualization(virtualization);
  const resolvedVirtualization = React.useMemo(
    () => requestedVirtualization,
    // Only the resolved values matter, not the identity of an inline options object.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [
      requestedVirtualization.enabled,
      requestedVirtualization.threshold,
      requestedVirtualization.overscan,
    ],
  );
  const cullingEligible = shouldGraphCanvasCullNodes(nodes.length, resolvedVirtualization);
  const nodeBoundsRef = React.useRef(nodeBounds);
  nodeBoundsRef.current = nodeBounds;
  // One retained index over every node (hidden ones included) serves render culling, drag
  // snapping, marquee selection, and keyboard navigation; each consumer filters hidden nodes.
  const nodeIndexTracker = React.useMemo(
    () =>
      createGraphCanvasNodeIndexTracker(
        (node) =>
          nodeBoundsRef.current.get(node.id) ?? {
            x: node.x,
            y: node.y,
            ...getGraphNodeSize(node, layoutOptions),
          },
      ),
    [layoutOptions],
  );
  const nodeIndex = React.useMemo(
    () => nodeIndexTracker.sync(nodes, workRef.current),
    [nodeIndexTracker, nodes],
  );
  // Panning only rerenders the canvas when culling depends on the viewport position.
  const cullingViewport = useGraphCanvasInteractionSelector(interaction, "viewport", (current) =>
    cullingEligible ? current.getViewport() : null,
  );
  const visibleGraphBounds = React.useMemo(
    () =>
      cullingViewport
        ? getGraphCanvasVisibleGraphBounds({ viewport: cullingViewport, ...surfaceArea })
        : null,
    [cullingViewport, surfaceArea],
  );
  const pinnedNodeIds = React.useMemo(
    () =>
      getGraphCanvasInteractionPinnedNodeIds({
        nodeDrag: dragState,
        focusedNodeId,
        keyboardTargetNodeId,
        pending: pendingConnection,
        drag: connectionDrag,
      }),
    [connectionDrag, dragState, focusedNodeId, keyboardTargetNodeId, pendingConnection],
  );
  const renderPlan = React.useMemo(() => {
    const plan = planGraphCanvasNodeRender({
      nodes,
      hiddenNodeIds: hiddenNodeIdSet,
      index: nodeIndex,
      visibleBounds: visibleGraphBounds,
      zoom: currentZoom,
      virtualization: resolvedVirtualization,
      pinnedNodeIds,
      nodeIds: nodeById,
    });
    const work = workRef.current;
    if (work) {
      work.nodePlans += 1;
      work.nodeCandidates += plan.stats.nodesConsidered;
      work.nodesRendered += plan.stats.nodesRendered;
    }
    return plan;
  }, [
    currentZoom,
    hiddenNodeIdSet,
    nodeById,
    nodeIndex,
    nodes,
    pinnedNodeIds,
    resolvedVirtualization,
    visibleGraphBounds,
  ]);
  const renderedNodeIds = renderPlan.renderedNodeIds;
  const nodeLayerIndex = React.useMemo(() => {
    if (workRef.current) workRef.current.nodeScans += 1;
    return new Map(nodes.map((node, index) => [node.id, index + 1]));
  }, [nodes]);
  const renderedNodes = React.useMemo(() => {
    if (!renderedNodeIds) {
      return nodes;
    }
    if (workRef.current) workRef.current.nodeScans += 1;
    return nodes.filter((node) => renderedNodeIds.has(node.id));
  }, [nodes, renderedNodeIds]);
  const renderedGroupBounds = React.useMemo(() => {
    const queryBounds = renderPlan.queryBounds;
    return queryBounds
      ? groupBounds.filter((group) => boundsIntersect(group.bounds, queryBounds))
      : groupBounds;
  }, [groupBounds, renderPlan.queryBounds]);

  const nodeByIdRef = React.useRef(nodeById);
  nodeByIdRef.current = nodeById;
  // Edge relevance comes from computed port geometry of the authoritative node positions, never
  // from DOM measurements, so culled nodes and unmeasured surfaces give the same answer.
  const edgeIndexTracker = React.useMemo(
    () =>
      cullingEligible
        ? createGraphCanvasEdgeIndexTracker((edge) =>
            getGraphCanvasEdgeCurveBounds(
              getWorkflowEdgeEndpointPoint(
                nodeByIdRef.current,
                edge,
                "source",
                undefined,
                layoutOptions,
              ),
              getWorkflowEdgeEndpointPoint(
                nodeByIdRef.current,
                edge,
                "target",
                undefined,
                layoutOptions,
              ),
            ),
          )
        : null,
    [cullingEligible, layoutOptions],
  );
  const edgeIndex = React.useMemo(
    () => edgeIndexTracker?.sync(visibleEdges, nodes, workRef.current) ?? null,
    [edgeIndexTracker, nodes, visibleEdges],
  );
  const pinnedEdgeIds = React.useMemo(
    () =>
      getGraphCanvasInteractionPinnedEdgeIds(currentSelectedEdgeIds, hoveredEdgeId, connectionDrag),
    [connectionDrag, currentSelectedEdgeIds, hoveredEdgeId],
  );
  const edgeRenderPlan = React.useMemo(() => {
    const plan = planGraphCanvasEdgeRender({
      edges: visibleEdges,
      index: edgeIndex,
      queryBounds: renderPlan.queryBounds,
      pinnedEdgeIds,
      edgeIds: visibleEdgeIds,
    });
    const work = workRef.current;
    if (work) {
      work.edgePlans += 1;
      work.edgeCandidates += plan.stats.edgesConsidered;
    }
    return plan;
  }, [edgeIndex, pinnedEdgeIds, renderPlan.queryBounds, visibleEdgeIds, visibleEdges]);
  const renderedEdgeIds = edgeRenderPlan.renderedEdgeIds;
  const renderedEdges = React.useMemo(() => {
    if (!renderedEdgeIds) {
      return visibleEdges;
    }
    if (workRef.current) workRef.current.edgeScans += 1;
    return visibleEdges.filter((edge) => renderedEdgeIds.has(edge.id));
  }, [renderedEdgeIds, visibleEdges]);
  const edgeGeometry = React.useMemo(() => {
    if (workRef.current) workRef.current.edgeGeometry += renderedEdges.length;
    return new Map(
      renderedEdges.map((edge) => [
        edge.id,
        {
          line: getWorkflowEdgeLine(nodeById, edge, portPoints, layoutOptions),
          sourcePoint: getWorkflowEdgeEndpointPoint(
            nodeById,
            edge,
            "source",
            portPoints,
            layoutOptions,
          ),
          targetPoint: getWorkflowEdgeEndpointPoint(
            nodeById,
            edge,
            "target",
            portPoints,
            layoutOptions,
          ),
        },
      ]),
    );
  }, [layoutOptions, nodeById, portPoints, renderedEdges]);
  useIsomorphicLayoutEffect(() => {
    if (!cullingEligible) {
      return;
    }
    const surface = surfaceRef.current;
    if (!surface) {
      return;
    }
    const measure = () => {
      setSurfaceArea((current) =>
        current.width === surface.clientWidth &&
        current.height === surface.clientHeight &&
        current.scrollLeft === surface.scrollLeft &&
        current.scrollTop === surface.scrollTop
          ? current
          : {
              scrollLeft: surface.scrollLeft,
              scrollTop: surface.scrollTop,
              width: surface.clientWidth,
              height: surface.clientHeight,
            },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(surface);
    return () => observer.disconnect();
  }, [cullingEligible]);

  React.useEffect(() => () => interaction.dispose(), [interaction]);

  const commitZoom = (nextZoom: number) => {
    interaction.setZoom(nextZoom);
  };

  const getCanvasSelection = React.useCallback(
    (selection: GraphEditorSelectionState): GraphCanvasSelection => {
      const primary =
        selection.primary ??
        (selection.nodeIds.at(-1)
          ? ({ type: "node", id: selection.nodeIds.at(-1)! } as const)
          : selection.edgeIds.at(-1)
            ? ({ type: "edge", id: selection.edgeIds.at(-1)! } as const)
            : selection.groupIds?.at(-1)
              ? ({ type: "group", id: selection.groupIds.at(-1)! } as const)
              : null);
      if (!primary) {
        return null;
      }
      if (primary.type === "node") {
        const node = nodeById.get(primary.id);
        return node ? { type: "node", id: primary.id, node } : null;
      }
      if (primary.type === "edge") {
        const edge = edges.find((candidate) => candidate.id === primary.id);
        return edge ? { type: "edge", id: primary.id, edge } : null;
      }
      return { type: "group", id: primary.id };
    },
    [edges, nodeById],
  );

  // Controlled and uncontrolled selections share the controller's single commit path.
  const commitSelectionState = interaction.commitSelection;

  const getSelectionModeFromEvent = (
    event: Pick<React.PointerEvent | React.MouseEvent, "ctrlKey" | "metaKey" | "shiftKey">,
  ): GraphEditorSelectionMode =>
    selectionMode === "multi" && (event.ctrlKey || event.metaKey)
      ? "toggle"
      : selectionMode === "multi" && event.shiftKey
        ? "extend"
        : "replace";

  const selectItem = React.useCallback(
    (
      item: GraphEditorSelectionItem,
      mode: GraphEditorSelectionMode = "replace",
      selection = currentSelection,
    ) => {
      commitSelectionState(updateGraphEditorSelection(selectionDocument, selection, item, mode));
    },
    [commitSelectionState, currentSelection, selectionDocument],
  );

  const selectNode = React.useCallback(
    (node: GraphCanvasNodeData, mode: GraphEditorSelectionMode = "replace") => {
      selectItem({ type: "node", id: node.id }, mode);
    },
    [selectItem],
  );

  const selectEdge = React.useCallback(
    (edge: GraphCanvasEdge, mode: GraphEditorSelectionMode = "replace") => {
      selectItem({ type: "edge", id: edge.id }, mode);
    },
    [selectItem],
  );

  const selectNodeFromPointer = React.useCallback(
    (node: GraphCanvasNodeData, event?: React.PointerEvent | React.MouseEvent) => {
      const pointerSelection = onNodePointerSelect?.(node.id);
      if (pointerSelection !== undefined) {
        const item =
          pointerSelection?.type === "node"
            ? ({ type: "node", id: pointerSelection.id } as const)
            : pointerSelection?.type === "edge"
              ? ({ type: "edge", id: pointerSelection.id } as const)
              : pointerSelection?.type === "group"
                ? ({ type: "group", id: pointerSelection.id } as const)
                : null;
        commitSelectionState(replaceGraphEditorSelection(selectionDocument, item));
        return;
      }

      selectNode(node, event ? getSelectionModeFromEvent(event) : "replace");
    },
    [commitSelectionState, onNodePointerSelect, selectNode, selectionDocument],
  );

  const removeEdge = (edge: GraphCanvasEdge, reason: GraphCanvasDisconnectReason) => {
    if (onConnectionDelete) {
      onConnectionDelete(edge, reason);
    } else {
      onEdgesChange?.(edges.filter((currentEdge) => currentEdge.id !== edge.id));
    }
    onConnectionDisconnect?.(edge, reason);
    if (currentSelectedEdgeId === edge.id) {
      commitSelectionState(clearGraphEditorSelection());
    }
  };

  const getConnectionValidity = React.useCallback(
    (connection: GraphCanvasConnection, ignoreEdgeId?: string) =>
      isConnectionValid({
        nodes,
        edges,
        ...connection,
        ignoreEdgeId,
      }),
    [edges, isConnectionValid, nodes],
  );

  // The checker's verdict is surfaced as-is; the canvas never re-validates or reinterprets it.
  const formatConnectionRejection = React.useCallback(
    (rejection: Omit<GraphCanvasConnectionRejection, "message">) =>
      getConnectionRejectionMessage?.(rejection) ??
      describeGraphCanvasConnectionRejection({
        nodes: nodeById,
        connection: rejection.connection,
        validity: rejection.validity,
      }),
    [getConnectionRejectionMessage, nodeById],
  );

  const reportConnectionRejection = React.useCallback(
    (rejection: Omit<GraphCanvasConnectionRejection, "message">) => {
      const nextRejection = { ...rejection, message: formatConnectionRejection(rejection) };
      connectionRejectionIdRef.current += 1;
      setConnectionRejection({ id: connectionRejectionIdRef.current, rejection: nextRejection });
      onConnectionReject?.(nextRejection);
    },
    [formatConnectionRejection, onConnectionReject],
  );

  // The hover preview of the same verdict, worded exactly like the rejection a drop would report.
  const describeConnectionDragRejection = React.useCallback(
    (drag: GraphCanvasConnectionDrag) => {
      const validity = drag.targetValidity;
      if (!drag.targetNodeId || !drag.targetPortId || !validity || validity.valid) {
        return null;
      }
      return formatConnectionRejection({
        operation: drag.type === "new" ? "create" : "rewire",
        input: "pointer",
        connection: getGraphCanvasDragConnection(drag, drag.targetNodeId, drag.targetPortId),
        ...(drag.type === "new" ? {} : { edgeId: drag.edge.id }),
        validity,
      });
    },
    [formatConnectionRejection],
  );

  // Connection-target states for the rendered nodes while a gesture is in progress (#49). They
  // come from the same checker and sentences as a drop, and are recomputed per gesture, not per
  // pointer move, so the per-node objects stay stable for memoized nodes.
  const gestureType = connectionDrag?.type ?? (pendingConnection ? "new" : undefined);
  const gestureSourceNodeId =
    connectionDrag?.type === "new" ? connectionDrag.sourceNodeId : pendingConnection?.sourceNodeId;
  const gestureSourcePortId =
    connectionDrag?.type === "new" ? connectionDrag.sourcePortId : pendingConnection?.sourcePortId;
  const gestureEdge = connectionDrag && connectionDrag.type !== "new" ? connectionDrag.edge : null;
  const gestureInput: GraphCanvasConnectionAttemptInput = connectionDrag ? "pointer" : "keyboard";
  const connectionTargets = React.useMemo(() => {
    const gesture: GraphCanvasConnectionGesture | null =
      readOnly || !gestureType
        ? null
        : gestureType === "new"
          ? gestureSourceNodeId !== undefined && gestureSourcePortId !== undefined
            ? { type: "new", sourceNodeId: gestureSourceNodeId, sourcePortId: gestureSourcePortId }
            : null
          : gestureEdge
            ? { type: gestureType, edge: gestureEdge }
            : null;
    if (!gesture) {
      return graphCanvasNoConnectionTargets;
    }
    return getGraphCanvasConnectionTargets({
      nodes,
      edges,
      gesture,
      candidateNodes: renderedNodes,
      isConnectionValid,
      describeRejection: (connection, validity) =>
        formatConnectionRejection({
          operation: gesture.type === "new" ? "create" : "rewire",
          input: gestureInput,
          connection,
          ...(gesture.type === "new" ? {} : { edgeId: gesture.edge.id }),
          validity,
        }),
    });
  }, [
    edges,
    formatConnectionRejection,
    gestureEdge,
    gestureInput,
    gestureSourceNodeId,
    gestureSourcePortId,
    gestureType,
    isConnectionValid,
    nodes,
    readOnly,
    renderedNodes,
  ]);

  const addConnection = React.useCallback(
    (connection: GraphCanvasConnection, input: GraphCanvasConnectionAttemptInput) => {
      const validity = getConnectionValidity(connection);

      if (!validity.valid) {
        reportConnectionRejection({ operation: "create", input, connection, validity });
        return false;
      }
      clearConnectionRejection();

      const handled =
        onConnectionCreate?.(connection) === true || onConnectionComplete?.(connection) === true;
      if (!handled) {
        onEdgesChange?.([
          ...edges,
          {
            id: `edge-${connection.sourceNodeId}-${connection.sourcePortId}-${connection.targetNodeId}-${connection.targetPortId}`,
            ...connection,
          },
        ]);
      }
      return true;
    },
    [
      clearConnectionRejection,
      edges,
      getConnectionValidity,
      onConnectionComplete,
      onConnectionCreate,
      onEdgesChange,
      reportConnectionRejection,
    ],
  );

  const rewireConnection = React.useCallback(
    (
      edge: GraphCanvasEdge,
      connection: GraphCanvasConnection,
      input: GraphCanvasConnectionAttemptInput,
    ) => {
      const validity = getConnectionValidity(connection, edge.id);

      if (!validity.valid) {
        reportConnectionRejection({
          operation: "rewire",
          input,
          connection,
          edgeId: edge.id,
          validity,
        });
        return false;
      }
      clearConnectionRejection();

      const nextEdge = { ...edge, ...connection };
      const handled = onConnectionRewire?.(edge, connection) === true;
      if (!handled) {
        onEdgesChange?.(
          edges.map((currentEdge) => (currentEdge.id === edge.id ? nextEdge : currentEdge)),
        );
      }
      onConnectionDisconnect?.(edge, "rewire");
      commitSelectionState({
        nodeIds: [],
        edgeIds: [edge.id],
        primary: { type: "edge", id: edge.id },
      });
      return true;
    },
    [
      clearConnectionRejection,
      commitSelectionState,
      edges,
      getConnectionValidity,
      onConnectionDisconnect,
      onConnectionRewire,
      onEdgesChange,
      reportConnectionRejection,
    ],
  );

  const deleteSelection = () => {
    if (readOnly) {
      return;
    }

    if (selectedNode) {
      const incidentEdges = edges.filter(
        (edge) => edge.sourceNodeId === selectedNode.id || edge.targetNodeId === selectedNode.id,
      );
      onNodesChange?.(nodes.filter((node) => node.id !== selectedNode.id));
      onEdgesChange?.(
        edges.filter(
          (edge) => edge.sourceNodeId !== selectedNode.id && edge.targetNodeId !== selectedNode.id,
        ),
      );
      incidentEdges.forEach((edge) => onConnectionDisconnect?.(edge, "node-delete"));
      commitSelectionState(clearGraphEditorSelection());
      return;
    }

    if (selectedEdge) {
      removeEdge(selectedEdge, "edge-delete");
      return;
    }

    if (currentSelectedNodeIds.length > 0 || currentSelectedEdgeIds.length > 0) {
      const nodeIds = new Set(currentSelectedNodeIds);
      const edgeIds = new Set(currentSelectedEdgeIds);
      onNodesChange?.(nodes.filter((node) => !nodeIds.has(node.id)));
      onEdgesChange?.(
        edges.filter(
          (edge) =>
            !edgeIds.has(edge.id) &&
            !nodeIds.has(edge.sourceNodeId) &&
            !nodeIds.has(edge.targetNodeId),
        ),
      );
      commitSelectionState(clearGraphEditorSelection());
    }
  };

  const finishNodeDrag = () => {
    interaction.endNodeDrag(nodes);
  };

  const getConnectionDragCandidate = (
    event: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>,
    drag: GraphCanvasConnectionDrag,
  ) => {
    const direction = drag.type === "rewire-source" ? "output" : "input";
    const portElement = getGraphCanvasPortElementFromPoint(event.clientX, event.clientY, direction);
    const nodeElement = portElement?.closest<HTMLElement>("[data-slot='workflow-builder-node']");
    const nodeId = nodeElement?.dataset.nodeId;
    const portId = portElement?.dataset.portId;

    if (!nodeId || !portId) {
      // Off a port the preview is neutral again, so a stale verdict never lingers.
      return { targetValid: undefined, targetValidity: undefined };
    }

    const validity = getConnectionValidity(
      getGraphCanvasDragConnection(drag, nodeId, portId),
      drag.type === "new" ? undefined : drag.edge.id,
    );

    return {
      targetNodeId: nodeId,
      targetPortId: portId,
      targetValid: validity.valid,
      targetValidity: validity,
    };
  };

  const handlePointerMove = (
    event: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>,
  ) => {
    if (readOnly) {
      return;
    }
    // Event-time reads: surface gestures and connection drags are not rendered by this component,
    // so their latest state comes from the controller rather than from the last render.
    const { surfaceGesture, connection, nodeDrag: dragState } = interaction.getState();
    const eventZoom = interaction.getViewport().zoom;

    if (surfaceGesture.marquee) {
      interaction.updateMarquee(getGraphCanvasPointerPoint(event, viewportRef.current, eventZoom));
      return;
    }

    if (surfaceGesture.pan) {
      interaction.updatePan(getWorkflowPointer(event));
      return;
    }

    if (connection.drag) {
      const pointerPoint = getGraphCanvasPointerPoint(event, viewportRef.current, eventZoom);
      interaction.updateConnectionDrag(
        pointerPoint,
        getConnectionDragCandidate(event, connection.drag),
        onConnectionStart,
      );
      return;
    }

    if (!dragState) {
      return;
    }
    const pointer = getWorkflowPointer(event);
    const draggedNode = nodeById.get(dragState.nodeId);

    if (!draggedNode) {
      return;
    }

    const rawPosition = {
      x: Math.round(dragState.originalX + (pointer.x - dragState.startX) / eventZoom),
      y: Math.round(dragState.originalY + (pointer.y - dragState.startY) / eventZoom),
    };
    const work = workRef.current;
    const snapVisitsBefore = work ? nodeIndex.getStats().candidateVisits : 0;
    const snapCandidateIds = queryGraphEditorNodesNearBounds(
      nodeIndex,
      getGraphCanvasSnapQueryBounds(draggedNode, rawPosition, layoutOptions),
      { distance: graphCanvasSnapDistance, excludeNodeIds: dragState.nodeIds },
    );
    if (work) {
      work.snapQueries += 1;
      work.snapCandidates += nodeIndex.getStats().candidateVisits - snapVisitsBefore;
      // Moving the dragged nodes produces the next node array.
      work.nodeScans += 1;
    }
    const snapCandidates = snapCandidateIds.flatMap((nodeId) => {
      const candidate = nodeById.get(nodeId);
      return candidate ? [candidate] : [];
    });
    const nextPosition = getGraphCanvasSnappedNodePosition(
      draggedNode,
      snapCandidates,
      rawPosition,
      layoutOptions,
    );
    const delta = {
      x: nextPosition.x - dragState.originalX,
      y: nextPosition.y - dragState.originalY,
    };
    const shouldCommitImmediately =
      nextPosition.x !== rawPosition.x || nextPosition.y !== rawPosition.y;
    const nextNodes = nodes.map((node) => {
      const originalPosition = dragState.originalPositions[node.id];
      return originalPosition
        ? { ...node, x: originalPosition.x + delta.x, y: originalPosition.y + delta.y }
        : node;
    });
    interaction.scheduleNodesChange(nextNodes, shouldCommitImmediately);
  };

  const handleNodePointerDown = React.useCallback(
    (
      event: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>,
      node: GraphCanvasNodeData,
    ) => {
      interaction.setKeyboardTarget(null);
      // Selection follows any press on the node; only a declared drag surface starts a drag
      // (#46), so body controls focus, toggle and select text without moving the node.
      selectNodeFromPointer(node, event);
      if (
        readOnly ||
        (event.button !== 0 && event.button !== undefined) ||
        !isGraphNodeDragTarget(event.target)
      ) {
        return;
      }
      const pointer = getWorkflowPointer(event);
      const selectedNodeDragIds =
        currentSelectedNodeIds.includes(node.id) && currentSelectedNodeIds.length > 1
          ? currentSelectedNodeIds
          : null;
      const selectedGroupNodeIds = currentSelectedGroupIds.flatMap((groupId) => {
        const group = groups.find((candidate) => candidate.id === groupId);
        return group?.nodeIds ?? [];
      });
      if (workRef.current) workRef.current.nodeScans += 1;
      const dragNodeIds = orderedGraphCanvasNodeIds(
        nodes,
        getNodeDragGroupIds?.(node.id) ??
          selectedNodeDragIds ??
          (selectedGroupNodeIds.includes(node.id) ? selectedGroupNodeIds : [node.id]),
      );
      const originalPositions = Object.fromEntries(
        dragNodeIds.flatMap((nodeId) => {
          const dragNode = nodeById.get(nodeId);
          return dragNode ? [[nodeId, { x: dragNode.x, y: dragNode.y }]] : [];
        }),
      ) as Record<string, GraphCanvasPoint>;
      interaction.beginNodeDrag({
        nodeId: node.id,
        nodeIds: dragNodeIds,
        startX: pointer.x,
        startY: pointer.y,
        originalX: firstNodePosition(node).x,
        originalY: firstNodePosition(node).y,
        originalPositions,
      });
    },
    [
      currentSelectedGroupIds,
      currentSelectedNodeIds,
      getNodeDragGroupIds,
      groups,
      interaction,
      nodeById,
      nodes,
      readOnly,
      selectNodeFromPointer,
    ],
  );

  /** Selects what an ended marquee covers, through the retained spatial index. */
  const commitMarqueeSelection = (marqueeState: NonNullable<MarqueeState>) => {
    const bounds = normalizeGraphEditorBounds({
      x: marqueeState.startPoint.x,
      y: marqueeState.startPoint.y,
      width: marqueeState.pointerPoint.x - marqueeState.startPoint.x,
      height: marqueeState.pointerPoint.y - marqueeState.startPoint.y,
    });
    const work = workRef.current;
    const marqueeVisitsBefore = work ? nodeIndex.getStats().candidateVisits : 0;
    const nextSelection = getGraphEditorSelectionFromSpatialIndex(
      selectionDocument,
      bounds,
      nodeIndex,
      {
        mode: marqueeState.mode,
        selection: marqueeState.selectionBefore,
        excludeNodeIds: hiddenNodeIdSet,
        items: getGraphCanvasMarqueeEdgeAndGroupItems(visibleEdges, groupBounds, (edge) => {
          const geometry = edgeGeometry.get(edge.id);
          return geometry
            ? [geometry.sourcePoint, geometry.targetPoint]
            : [
                getWorkflowEdgeEndpointPoint(nodeById, edge, "source", portPoints, layoutOptions),
                getWorkflowEdgeEndpointPoint(nodeById, edge, "target", portPoints, layoutOptions),
              ];
        }),
      },
    );
    if (work) {
      work.marqueeQueries += 1;
      work.marqueeCandidates += nodeIndex.getStats().candidateVisits - marqueeVisitsBefore;
      // Edge selectables are tested directly, one pass over the visible edges.
      work.edgeScans += 1;
    }
    commitSelectionState(nextSelection);
  };

  const handleSurfacePointerDown = (
    event: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>,
  ) => {
    if (
      readOnly ||
      (event.button !== 0 && event.button !== undefined) ||
      isGraphCanvasInteractiveTarget(event.target)
    ) {
      return;
    }

    const useMarquee =
      enableMarqueeSelection && (!enablePan || event.shiftKey || event.ctrlKey || event.metaKey);

    if (useMarquee) {
      const canvasPoint = getGraphCanvasPointerPoint(
        event,
        viewportRef.current,
        interaction.getViewport().zoom,
      );
      interaction.beginMarquee({
        startPoint: canvasPoint,
        pointerPoint: canvasPoint,
        selectionBefore: interaction.getSelection(),
        mode: getSelectionModeFromEvent(event),
      });
      return;
    }

    if (enablePan) {
      interaction.beginPan(getWorkflowPointer(event));
    }
  };

  const finishSurfaceGesture = () => {
    const marquee = interaction.endSurfaceGesture();
    if (marquee) {
      commitMarqueeSelection(marquee);
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!enableWheelZoom || (event.ctrlKey === false && event.metaKey === false)) {
      return;
    }

    event.preventDefault();
    const surfaceRect = event.currentTarget.getBoundingClientRect();
    interaction.zoomAt(
      { x: event.clientX - surfaceRect.left, y: event.clientY - surfaceRect.top },
      event.deltaY > 0 ? 0.9 : 1.1,
    );
  };

  const completeConnection = React.useCallback(
    (targetNodeId: string, targetPortId: string) => {
      // Event-time read: a pointer drop that just completed already cleared the pending source, so
      // the click that follows it is not a second (keyboard) attempt.
      const pending = interaction.getState().connection.pending;
      if (!pending || readOnly) {
        return;
      }

      const connected = addConnection(
        {
          sourceNodeId: pending.sourceNodeId,
          sourcePortId: pending.sourcePortId,
          targetNodeId,
          targetPortId,
        },
        "keyboard",
      );

      // A refused attempt keeps the source pending, so inputs stay enabled, focus stays on the
      // refusing port, and the user can pick another target or press Escape.
      if (connected) {
        interaction.setPendingConnection(null);
      }
    },
    [addConnection, interaction, readOnly],
  );

  // Reads the drag at event time, so its identity (passed to every node) survives pointer moves.
  const completeConnectionDragOnPort = React.useCallback(
    (direction: GraphCanvasPortDirection, nodeId: string, portId: string) => {
      const connectionDrag = interaction.getState().connection.drag;
      if (!connectionDrag || readOnly) {
        return false;
      }

      if (connectionDrag.type === "new" && direction === "input") {
        const completed = addConnection(
          {
            sourceNodeId: connectionDrag.sourceNodeId,
            sourcePortId: connectionDrag.sourcePortId,
            targetNodeId: nodeId,
            targetPortId: portId,
          },
          "pointer",
        );
        interaction.clearConnection();
        // Only the click the browser dispatches at the end of this same pointer gesture is
        // swallowed: it fires in the current task, so the flag is gone before any later keyboard
        // activation or click on a port (#174).
        suppressNextPortClickRef.current = true;
        window.setTimeout(() => {
          suppressNextPortClickRef.current = false;
        }, 0);
        return completed;
      }

      if (connectionDrag.type === "rewire-target" && direction === "input") {
        const completed = rewireConnection(
          connectionDrag.edge,
          {
            sourceNodeId: connectionDrag.edge.sourceNodeId,
            sourcePortId: connectionDrag.edge.sourcePortId,
            targetNodeId: nodeId,
            targetPortId: portId,
          },
          "pointer",
        );
        interaction.clearConnection();
        return completed;
      }

      if (connectionDrag.type === "rewire-source" && direction === "output") {
        const completed = rewireConnection(
          connectionDrag.edge,
          {
            sourceNodeId: nodeId,
            sourcePortId: portId,
            targetNodeId: connectionDrag.edge.targetNodeId,
            targetPortId: connectionDrag.edge.targetPortId,
          },
          "pointer",
        );
        interaction.clearConnection();
        return completed;
      }

      return false;
    },
    [addConnection, interaction, readOnly, rewireConnection],
  );

  const cancelOrDetachConnectionDrag = () => {
    const connectionDrag = interaction.getState().connection.drag;
    if (!connectionDrag || readOnly) {
      interaction.clearConnection();
      return;
    }

    if (connectionDrag.type === "new") {
      if (connectionDrag.started) {
        onConnectionCancel?.();
      }
      interaction.clearConnection();
      return;
    }

    removeEdge(connectionDrag.edge, "endpoint-detach");
    interaction.clearConnection();
  };

  const completeConnectionDragFromPointer = (
    event: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>,
  ) => {
    const connectionDrag = interaction.getState().connection.drag;
    if (!connectionDrag || readOnly) {
      return;
    }

    const direction = connectionDrag.type === "rewire-source" ? "output" : "input";
    const portElement = getGraphCanvasPortElementFromPoint(event.clientX, event.clientY, direction);
    const nodeElement = portElement?.closest<HTMLElement>("[data-slot='workflow-builder-node']");
    const nodeId = nodeElement?.dataset.nodeId;
    const portId = portElement?.dataset.portId;

    if (nodeId && portId && completeConnectionDragOnPort(direction, nodeId, portId)) {
      return;
    }

    cancelOrDetachConnectionDrag();
  };

  const changeNodeMinimized = React.useCallback(
    (nodeId: string, minimized: boolean) => {
      onNodesChange?.(nodes.map((node) => (node.id === nodeId ? { ...node, minimized } : node)));
    },
    [nodes, onNodesChange],
  );

  const fitView = () => {
    if (!canvasSize || nodes.length === 0) {
      interaction.commitViewport({ x: 0, y: 0, zoom: 1 });
      return;
    }

    const bounds = getWorkflowBounds(nodes, layoutOptions);
    const padding = 48;
    const nextZoom = Math.min(
      maxZoom,
      Math.max(
        minZoom,
        Math.min(
          canvasSize.width / Math.max(bounds.width + padding * 2, 1),
          canvasSize.height / Math.max(bounds.height + padding * 2, 1),
        ),
      ),
    );

    interaction.commitViewport({
      x: Math.round(padding - bounds.x * nextZoom),
      y: Math.round(padding - bounds.y * nextZoom),
      zoom: nextZoom,
    });
  };

  /** Selects the nearest node in `direction` through the retained spatial index. */
  const navigateKeyboardSelection = (direction: GraphCanvasKeyboardDirection) => {
    const nextNode = getNextGraphCanvasNodeSelection(
      nodes,
      currentSelectedNodeId,
      direction,
      layoutOptions,
      hiddenNodeIdSet,
      nodeIndex,
      nodeById,
      workRef.current,
    );
    if (!nextNode) {
      return false;
    }
    interaction.setKeyboardTarget(nextNode.id);
    commitSelectionState({
      nodeIds: [nextNode.id],
      edgeIds: [],
      primary: { type: "node", id: nextNode.id },
    });
    return true;
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Consumer content inside a node (body, title, port or minimized content) owns its keys, like
    // an editable field: Delete or Shift+Arrow on a body button never deletes or moves the node.
    if (isGraphCanvasEditableTarget(event.target) || isGraphNodeContentTarget(event.target)) {
      return;
    }

    const shouldCancel = isCancelKeyboardEvent
      ? isCancelKeyboardEvent(event)
      : event.key === "Escape";
    if (shouldCancel) {
      event.preventDefault();
      const { pending, drag } = interaction.getState().connection;
      if (pending || drag?.type === "new") {
        onConnectionCancel?.();
      }
      interaction.cancelGestures();
      clearConnectionRejection();
      commitSelectionState(clearGraphEditorSelection());
      return;
    }

    const configuredNavigationDirection = getKeyboardNavigationDirection?.(event) ?? null;
    if (configuredNavigationDirection) {
      event.preventDefault();
      navigateKeyboardSelection(configuredNavigationDirection);
      return;
    }

    const keyboardDirection = getGraphCanvasKeyboardDirection(event.key);

    if (keyboardDirection) {
      if (event.shiftKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();

        if (readOnly) {
          return;
        }

        const distance = event.altKey ? 1 : 10;
        const delta = getGraphCanvasKeyboardNudgeDelta(keyboardDirection, distance);
        const nextNodes = nudgeGraphCanvasNodes(
          nodes,
          currentSelectedNodeIds,
          delta,
          hiddenNodeIdSet,
        );

        if (nextNodes !== nodes) {
          onNodesChange?.(nextNodes);
          onNodesChangeEnd?.(nextNodes);
        }
        return;
      }

      if (
        !getKeyboardNavigationDirection &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey
      ) {
        if (navigateKeyboardSelection(keyboardDirection)) {
          event.preventDefault();
        }
        return;
      }
    }

    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      deleteSelection();
    }
  };

  const handleStartConnection = React.useCallback(
    (sourceNodeId: string, sourcePortId: string) => {
      if (suppressNextPortClickRef.current) {
        suppressNextPortClickRef.current = false;
        return;
      }
      const nextConnection = { sourceNodeId, sourcePortId };
      if (
        pendingConnection?.sourceNodeId === sourceNodeId &&
        pendingConnection.sourcePortId === sourcePortId
      ) {
        return;
      }
      clearConnectionRejection();
      interaction.setPendingConnection(nextConnection);
      onConnectionStart?.(nextConnection);
    },
    [clearConnectionRejection, interaction, onConnectionStart, pendingConnection],
  );

  const handleInputPointerUp = React.useCallback(
    (_event: React.PointerEvent<HTMLButtonElement>, nodeId: string, portId: string) => {
      completeConnectionDragOnPort("input", nodeId, portId);
    },
    [completeConnectionDragOnPort],
  );

  const handleOutputPointerDown = React.useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, nodeId: string, portId: string) => {
      if (readOnly || (event.button !== 0 && event.button !== undefined)) {
        return;
      }
      // Touch and pen implicitly capture the pointer on the output. Release it so the input
      // under the pointer receives the drop just like it does for a mouse.
      const target = event.target;
      if (target instanceof Element && target.hasPointerCapture?.(event.pointerId)) {
        target.releasePointerCapture(event.pointerId);
      }
      const pointerPoint = getGraphCanvasPointerPoint(
        event,
        viewportRef.current,
        interaction.getViewport().zoom,
      );
      const nextConnection = { sourceNodeId: nodeId, sourcePortId: portId };
      onConnectionStart?.(nextConnection);
      clearConnectionRejection();
      interaction.beginConnectionDrag(
        {
          type: "new",
          sourceNodeId: nodeId,
          sourcePortId: portId,
          startPoint: pointerPoint,
          pointerPoint,
          started: true,
        },
        nextConnection,
      );
    },
    [clearConnectionRejection, interaction, onConnectionStart, readOnly],
  );

  const handleOutputPointerUp = React.useCallback(
    (_event: React.PointerEvent<HTMLButtonElement>, nodeId: string, portId: string) => {
      completeConnectionDragOnPort("output", nodeId, portId);
    },
    [completeConnectionDragOnPort],
  );

  React.useEffect(() => {
    if (measurePorts !== "dom") {
      setPortPoints((currentPortPoints) =>
        Object.keys(currentPortPoints).length === 0 ? currentPortPoints : {},
      );
      return;
    }

    const viewport = viewportRef.current;

    if (!viewport) {
      return;
    }

    const measuredPortPoints = measureGraphCanvasPortPoints(viewport, currentZoom, workRef.current);

    if (Object.keys(measuredPortPoints).length === 0) {
      setPortPoints((currentPortPoints) =>
        Object.keys(currentPortPoints).length === 0 ? currentPortPoints : {},
      );
      return;
    }

    setPortPoints((currentPortPoints) =>
      graphCanvasPortPointMapsAreEqual(currentPortPoints, measuredPortPoints)
        ? currentPortPoints
        : measuredPortPoints,
    );
  }, [connectionDrag, currentZoom, edges, measurePorts, nodes, pendingConnection, renderedNodeIds]);

  return (
    <div
      data-slot="workflow-builder"
      data-read-only={readOnly ? "true" : undefined}
      className={cn("space-y-3", className)}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      {...props}
    >
      {showToolbar ? (
        <GraphCanvasToolbar
          zoom={currentZoom}
          minZoom={minZoom}
          maxZoom={maxZoom}
          readOnly={readOnly}
          selectedLabel={currentSelectedGroupId ?? selectedNode?.label ?? selectedEdge?.id}
          toolbarLabel={toolbarLabel}
          onZoomChange={commitZoom}
          onFitView={fitView}
          onDeleteSelection={deleteSelection}
        />
      ) : null}
      <div
        ref={surfaceRef}
        data-slot="workflow-builder-surface"
        data-virtualized={renderPlan.culling ? "true" : undefined}
        data-nodes-rendered={renderPlan.culling ? renderPlan.stats.nodesRendered : undefined}
        data-nodes-considered={renderPlan.culling ? renderPlan.stats.nodesConsidered : undefined}
        data-edges-rendered={
          edgeRenderPlan.culling ? edgeRenderPlan.stats.edgesRendered : undefined
        }
        data-edges-considered={
          edgeRenderPlan.culling ? edgeRenderPlan.stats.edgesConsidered : undefined
        }
        tabIndex={0}
        className="relative overflow-auto rounded-md border bg-muted/20"
        style={{ height: typeof surfaceHeight === "number" ? `${surfaceHeight}px` : surfaceHeight }}
        onPointerDown={handleSurfacePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => {
          completeConnectionDragFromPointer(event);
          finishNodeDrag();
          finishSurfaceGesture();
        }}
        onPointerLeave={() => {
          finishNodeDrag();
          finishSurfaceGesture();
        }}
        // A touch the browser takes over (scroll, pinch) ends the gesture like a release.
        onPointerCancel={() => {
          finishNodeDrag();
          finishSurfaceGesture();
        }}
        onWheel={handleWheel}
        onScroll={
          cullingEligible
            ? (event) => {
                const surface = event.currentTarget;
                setSurfaceArea((current) =>
                  current.scrollLeft === surface.scrollLeft &&
                  current.scrollTop === surface.scrollTop
                    ? current
                    : { ...current, scrollLeft: surface.scrollLeft, scrollTop: surface.scrollTop },
                );
              }
            : undefined
        }
        onMouseDown={handleSurfacePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={(event) => {
          completeConnectionDragFromPointer(event);
          finishNodeDrag();
          finishSurfaceGesture();
        }}
        onMouseLeave={() => {
          finishNodeDrag();
          finishSurfaceGesture();
        }}
      >
        {/* Mounted up front, so assistive technology announces each rejection as it is inserted.
            It sticks to the visible top-left corner and takes no layout space. */}
        {showConnectionRejectionStatus ? (
          <div
            data-slot="workflow-builder-connection-status"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="pointer-events-none sticky top-3 left-3 z-20 h-0 w-0 overflow-visible"
          >
            {connectionRejection ? (
              <p
                key={connectionRejection.id}
                data-slot="workflow-builder-connection-rejection"
                data-reason={connectionRejection.rejection.validity.reason ?? "rejected"}
                data-operation={connectionRejection.rejection.operation}
                data-input={connectionRejection.rejection.input}
                className="absolute top-0 left-0 m-0 w-max max-w-[min(36rem,80vw)] rounded-md border border-l-4 border-destructive bg-background px-3 py-1.5 text-xs text-foreground shadow-sm"
              >
                {connectionRejection.rejection.message}
              </p>
            ) : null}
          </div>
        ) : null}
        <GraphCanvasViewportLayer
          ref={viewportRef}
          controller={interaction}
          canvasSize={canvasSize}
          data-slot="workflow-builder-viewport"
          onFocus={(event) => {
            const nodeId = (event.target as HTMLElement).closest<HTMLElement>(
              "[data-slot='workflow-builder-node']",
            )?.dataset.nodeId;
            interaction.setFocusedNode(nodeId ?? null);
          }}
          onBlur={(event) => {
            const next = event.relatedTarget as HTMLElement | null;
            if (!next || !event.currentTarget.contains(next)) {
              interaction.setFocusedNode(null);
            }
          }}
          className="relative min-h-[52rem] min-w-[72rem] origin-top-left"
        >
          {renderedGroupBounds.map((group) => {
            const sourceGroup = groups.find((candidate) => candidate.id === group.groupId);
            const selected = currentSelectedGroupIds.includes(group.groupId);
            return (
              <div
                key={group.groupId}
                data-slot="workflow-builder-group"
                data-group-id={group.groupId}
                data-selected={selected ? "true" : undefined}
                role="button"
                tabIndex={0}
                aria-label={sourceGroup?.label ?? group.groupId}
                className={cn(
                  "absolute rounded-md border border-dashed bg-background/30 text-xs text-muted-foreground",
                  selected && "border-primary bg-primary/5 text-primary",
                )}
                style={{
                  left: group.bounds.x,
                  top: group.bounds.y,
                  width: group.bounds.width,
                  height: group.bounds.height,
                }}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  selectItem(
                    { type: "group", id: group.groupId },
                    getSelectionModeFromEvent(event),
                  );
                  if (readOnly || (event.button !== 0 && event.button !== undefined)) {
                    return;
                  }
                  const firstNode = group.nodeIds.flatMap((nodeId) => {
                    const node = nodeById.get(nodeId);
                    return node ? [node] : [];
                  })[0];
                  if (!firstNode) {
                    return;
                  }
                  const pointer = getWorkflowPointer(event);
                  const originalPositions = Object.fromEntries(
                    group.nodeIds.flatMap((nodeId) => {
                      const dragNode = nodeById.get(nodeId);
                      return dragNode ? [[nodeId, { x: dragNode.x, y: dragNode.y }]] : [];
                    }),
                  ) as Record<string, GraphCanvasPoint>;
                  interaction.beginNodeDrag({
                    nodeId: firstNode.id,
                    nodeIds: orderedGraphCanvasNodeIds(nodes, group.nodeIds),
                    startX: pointer.x,
                    startY: pointer.y,
                    originalX: firstNode.x,
                    originalY: firstNode.y,
                    originalPositions,
                  });
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    selectItem({ type: "group", id: group.groupId });
                  }
                }}
              >
                <span className="absolute -top-5 left-2 max-w-full truncate rounded bg-background px-1.5 py-0.5">
                  {sourceGroup?.label ?? group.groupId}
                </span>
              </div>
            );
          })}
          <svg
            data-slot="workflow-builder-edges"
            aria-label="Workflow connections"
            className="pointer-events-none absolute inset-0 size-full overflow-visible"
          >
            {renderedEdges.map((edge) => {
              const geometry = edgeGeometry.get(edge.id);
              const line =
                geometry?.line ?? getWorkflowEdgeLine(nodeById, edge, portPoints, layoutOptions);
              const selected = edge.id === currentSelectedEdgeId;
              const showEndpointHandles = !readOnly && (selected || edge.id === hoveredEdgeId);
              const edgeStroke = getGraphCanvasEdgeStatusColor(edge.status) ?? edge.color;
              const sourcePoint =
                geometry?.sourcePoint ??
                getWorkflowEdgeEndpointPoint(nodeById, edge, "source", portPoints, layoutOptions);
              const targetPoint =
                geometry?.targetPoint ??
                getWorkflowEdgeEndpointPoint(nodeById, edge, "target", portPoints, layoutOptions);
              return (
                <g
                  key={edge.id}
                  onPointerEnter={() => interaction.setHoveredEdge(edge.id)}
                  onPointerLeave={() => interaction.clearHoveredEdge(edge.id)}
                >
                  <path
                    data-slot="workflow-builder-edge-hit"
                    role="button"
                    tabIndex={0}
                    aria-label={`Connection ${edge.id}`}
                    d={line.path}
                    className="pointer-events-auto cursor-pointer fill-none stroke-transparent"
                    strokeWidth={16}
                    onClick={(event) => selectEdge(edge, getSelectionModeFromEvent(event))}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      if (!readOnly) {
                        removeEdge(edge, "edge-double-click");
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        selectEdge(edge);
                      }
                    }}
                  />
                  <path
                    data-slot="workflow-builder-edge"
                    data-status={edge.status}
                    data-selected={selected ? "true" : undefined}
                    d={line.path}
                    className={cn(
                      "fill-none stroke-border",
                      selected && "stroke-primary",
                      edge.status === "error" && "stroke-destructive",
                      edge.status === "success" && "stroke-emerald-500",
                      edge.status === "running" && "stroke-blue-500",
                    )}
                    strokeWidth={selected ? 3 : 2}
                    stroke={edgeStroke}
                    // Inline, so a consumer color beats the default and selected stroke classes.
                    style={edgeStroke ? { stroke: edgeStroke } : undefined}
                  />
                  {showEndpointHandles ? (
                    <>
                      <GraphCanvasEdgeHandle
                        label={`Rewire source for connection ${edge.id}`}
                        point={sourcePoint}
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          selectEdge(edge);
                          const pointerPoint = getGraphCanvasPointerPoint(
                            event,
                            viewportRef.current,
                            currentZoom,
                          );
                          clearConnectionRejection();
                          interaction.beginConnectionDrag({
                            type: "rewire-source",
                            edge,
                            startPoint: pointerPoint,
                            pointerPoint,
                          });
                        }}
                      />
                      <GraphCanvasEdgeHandle
                        label={`Rewire target for connection ${edge.id}`}
                        point={targetPoint}
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          selectEdge(edge);
                          const pointerPoint = getGraphCanvasPointerPoint(
                            event,
                            viewportRef.current,
                            currentZoom,
                          );
                          clearConnectionRejection();
                          interaction.beginConnectionDrag({
                            type: "rewire-target",
                            edge,
                            startPoint: pointerPoint,
                            pointerPoint,
                          });
                        }}
                      />
                    </>
                  ) : null}
                </g>
              );
            })}
            <GraphCanvasConnectionPreview
              controller={interaction}
              nodeById={nodeById}
              portPoints={portPoints}
              layoutOptions={layoutOptions}
            />
          </svg>
          {renderedNodes.map((node) => (
            <GraphCanvasNode
              key={node.id}
              node={node}
              selected={currentSelectedNodeIds.includes(node.id)}
              hidden={hiddenNodeIdSet.has(node.id)}
              layer={getGraphCanvasNodeLayer(nodeLayerIndex, node.id, currentSelectedNodeId)}
              readOnly={readOnly}
              pendingConnection={pendingConnection}
              inputsConnectable={
                connectionDrag?.type === "new" || connectionDrag?.type === "rewire-target"
              }
              showPortColumnHeaders={showPortColumnHeaders}
              showNodeCategory={showNodeCategory}
              getNodeWidth={getNodeWidth}
              renderNodeBody={renderNodeBody}
              getNodeBodyHeight={getNodeBodyHeight}
              renderMinimizedNodeContent={renderMinimizedNodeContent}
              renderPortContent={renderPortContent}
              getNodeMenuItems={getNodeMenuItems}
              nodeMenuLabel={nodeMenuLabel}
              renderNodeTitle={renderNodeTitle}
              renderNodeActions={renderNodeActions}
              connectionTargets={connectionTargets.get(node.id)}
              onNodeSelect={selectNodeFromPointer}
              onNodeMinimizedChange={onNodesChange ? changeNodeMinimized : undefined}
              onStartConnection={handleStartConnection}
              onCompleteConnection={completeConnection}
              onInputPointerUp={handleInputPointerUp}
              onOutputPointerDown={handleOutputPointerDown}
              onOutputPointerUp={handleOutputPointerUp}
              onNodePointerDown={handleNodePointerDown}
            />
          ))}
          <GraphCanvasMarqueeOverlay controller={interaction} zIndex={nodeLayerIndex.size + 2} />
          <GraphCanvasConnectionRejectionHint
            controller={interaction}
            describe={describeConnectionDragRejection}
            zIndex={nodeLayerIndex.size + 3}
          />
        </GraphCanvasViewportLayer>
        {renderPlan.culling ? (
          <div
            role="status"
            aria-live="polite"
            data-slot="workflow-builder-render-status"
            className="pointer-events-none absolute bottom-3 left-3 rounded bg-background/80 px-2 py-0.5 text-xs text-muted-foreground"
          >
            {`Showing ${renderPlan.stats.nodesRendered.toLocaleString("en-US")} of ${renderPlan.stats.totalNodes.toLocaleString("en-US")} nodes`}
          </div>
        ) : null}
        {showMiniMap ? (
          <GraphCanvasMiniMap
            nodes={nodes}
            edges={visibleEdges}
            selectedNodeId={currentSelectedNodeId}
            showPortColumnHeaders={showPortColumnHeaders}
            getNodeWidth={getNodeWidth}
            layoutOptions={layoutOptions}
            className="absolute right-3 bottom-3"
          />
        ) : null}
      </div>
    </div>
  );
}

/** Shared empty connection-target map, so idle renders pass every node the same `undefined`. */
const graphCanvasNoConnectionTargets: ReadonlyMap<string, GraphNodeConnectionTargets> = new Map();

/** Edge and group selectables for marquee selection; nodes come from the spatial index. */
function getGraphCanvasMarqueeEdgeAndGroupItems(
  visibleEdges: readonly GraphCanvasEdge[],
  groupBounds: ReturnType<typeof getGraphEditorGroupBounds>,
  getEndpoints: (edge: GraphCanvasEdge) => [GraphCanvasPoint, GraphCanvasPoint],
) {
  const edgeItems = visibleEdges.map((edge) => {
    const [sourcePoint, targetPoint] = getEndpoints(edge);
    const minX = Math.min(sourcePoint.x, targetPoint.x);
    const minY = Math.min(sourcePoint.y, targetPoint.y);
    const maxX = Math.max(sourcePoint.x, targetPoint.x);
    const maxY = Math.max(sourcePoint.y, targetPoint.y);
    return {
      type: "edge" as const,
      id: edge.id,
      bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
    };
  });
  return [
    ...edgeItems,
    ...groupBounds.map((group) => ({
      type: "group" as const,
      id: group.groupId,
      bounds: group.bounds,
    })),
  ];
}

/** The connection a drag would make if dropped on `nodeId`/`portId`. */
function getGraphCanvasDragConnection(
  drag: GraphCanvasConnectionDrag,
  nodeId: string,
  portId: string,
): GraphCanvasConnection {
  if (drag.type === "new") {
    return {
      sourceNodeId: drag.sourceNodeId,
      sourcePortId: drag.sourcePortId,
      targetNodeId: nodeId,
      targetPortId: portId,
    };
  }
  if (drag.type === "rewire-target") {
    return {
      sourceNodeId: drag.edge.sourceNodeId,
      sourcePortId: drag.edge.sourcePortId,
      targetNodeId: nodeId,
      targetPortId: portId,
    };
  }
  return {
    sourceNodeId: nodeId,
    sourcePortId: portId,
    targetNodeId: drag.edge.targetNodeId,
    targetPortId: drag.edge.targetPortId,
  };
}

/** Document order, with the primary selected node raised above every other node. */
function getGraphCanvasNodeLayer(
  layerIndex: ReadonlyMap<string, number>,
  nodeId: string,
  primaryNodeId: string | null | undefined,
) {
  return nodeId === primaryNodeId ? layerIndex.size + 1 : (layerIndex.get(nodeId) ?? 0);
}

function firstNodePosition(node: GraphCanvasNodeData) {
  return { x: node.x, y: node.y };
}
