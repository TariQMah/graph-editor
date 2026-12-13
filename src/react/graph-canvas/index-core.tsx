"use client";

import type * as React from "react";

import {
  clearGraphEditorSelection,
  describeGraphEditorConnectionRejection,
  findGraphEditorNodeInDirection,
  graphEditorConnectionRejectionFallbackText,
  getGraphEditorGroupBounds,
  getGraphEditorSelectionFromBounds,
  normalizeGraphEditorBounds,
  normalizeGraphEditorSelection,
  replaceGraphEditorSelection,
  updateGraphEditorSelection,
  validateGraphEditorConnection,
  type GraphEditorConnectionInput,
  type GraphEditorConnectionValidity,
  type GraphEditorDocument,
  type GraphEditorSelectionItem,
  type GraphEditorSelectionMode,
  type GraphEditorSelectionState,
  type GraphEditorSpatialIndex,
} from "../../core";
import {
  getGraphNodePortCenterOffset,
  getGraphNodeSize,
  type GraphNodeConnectionTargets,
  type GraphNodeData as WorkflowCanvasNodeData,
  type GraphNodeLayoutOptions,
  type GraphNodePort as WorkflowCanvasNodePort,
  type GraphNodeMenuItem,
  type GraphNodePortConnectionTarget,
} from "../nodes";
import type { GraphCanvasVirtualization } from "./render-plan";
import type { GraphCanvasWorkCounters } from "./work-counters";

type GraphCanvasPort<TypeScriptType = unknown> = WorkflowCanvasNodePort<TypeScriptType>;

type GraphCanvasNodeData<
  Inputs extends readonly GraphCanvasPort[] = GraphCanvasPort[],
  Outputs extends readonly GraphCanvasPort[] = GraphCanvasPort[],
> = WorkflowCanvasNodeData<Inputs, Outputs> & {
  x: number;
  y: number;
};

type GraphCanvasEdge = {
  id: string;
  sourceNodeId: string;
  sourcePortId: string;
  targetNodeId: string;
  targetPortId: string;
  color?: string;
  status?: "idle" | "running" | "success" | "error" | "warning" | string;
  metadata?: Record<string, unknown>;
};

type GraphCanvasGroup = {
  id: string;
  label: string;
  nodeIds: string[];
  minimized?: boolean;
};

type GraphCanvasSelection =
  | { type: "node"; id: string; node: GraphCanvasNodeData }
  | { type: "edge"; id: string; edge: GraphCanvasEdge }
  | { type: "group"; id: string }
  | null;

type GraphCanvasConnectionValidityInput = GraphEditorConnectionInput & {
  nodes: GraphCanvasNodeData[];
  edges: GraphCanvasEdge[];
  ignoreEdgeId?: string;
};

type GraphCanvasConnectionValidity = GraphEditorConnectionValidity;

type GraphCanvasViewport = {
  x: number;
  y: number;
  zoom: number;
};

type GraphCanvasConnection = GraphEditorConnectionInput;

type GraphCanvasDisconnectReason =
  | "edge-delete"
  | "edge-double-click"
  | "endpoint-detach"
  | "node-delete"
  | "rewire";

/** How the refused connection was attempted: a pointer drop or a port activation (keyboard/click). */
type GraphCanvasConnectionAttemptInput = "pointer" | "keyboard";

/**
 * A connection attempt that the authoritative checker (`isConnectionValid`) refused. The canvas
 * never re-validates: `validity` is exactly what the checker returned, including any host
 * `message`.
 */
type GraphCanvasConnectionRejection = {
  /** `create` for a new connection, `rewire` when an existing edge endpoint was moved. */
  operation: "create" | "rewire";
  input: GraphCanvasConnectionAttemptInput;
  connection: GraphCanvasConnection;
  /** The rewired edge, for `operation: "rewire"`. */
  edgeId?: string;
  validity: GraphCanvasConnectionValidity;
  /** The sentence the canvas shows and announces. */
  message: string;
};

type GraphCanvasProps = Omit<React.ComponentProps<"div">, "onChange"> & {
  nodes: GraphCanvasNodeData[];
  edges: GraphCanvasEdge[];
  groups?: GraphCanvasGroup[];
  onNodesChange?: (nodes: GraphCanvasNodeData[]) => void;
  onNodesChangeEnd?: (nodes: GraphCanvasNodeData[]) => void;
  onEdgesChange?: (edges: GraphCanvasEdge[]) => void;
  selectedNodeId?: string | null;
  selectedEdgeId?: string | null;
  selectedGroupId?: string | null;
  selectedNodeIds?: readonly string[] | null;
  selectedEdgeIds?: readonly string[] | null;
  selectedGroupIds?: readonly string[] | null;
  hiddenNodeIds?: readonly string[];
  hiddenEdgeIds?: readonly string[];
  getNodeDragGroupIds?: (nodeId: string) => readonly string[];
  onNodePointerSelect?: (nodeId: string) => GraphCanvasSelection | undefined;
  onSelectionChange?: (selection: GraphCanvasSelection) => void;
  onSelectionStateChange?: (selection: GraphEditorSelectionState) => void;
  selectionMode?: "single" | "multi";
  readOnly?: boolean;
  defaultZoom?: number;
  zoom?: number;
  onZoomChange?: (zoom: number) => void;
  viewport?: GraphCanvasViewport;
  defaultViewport?: GraphCanvasViewport;
  onViewportChange?: (viewport: GraphCanvasViewport) => void;
  isConnectionValid?: (
    connection: GraphCanvasConnectionValidityInput,
  ) => GraphCanvasConnectionValidity;
  onConnectionStart?: (
    connection: Pick<GraphCanvasConnection, "sourceNodeId" | "sourcePortId">,
  ) => void;
  onConnectionCancel?: () => void;
  onConnectionComplete?: (connection: GraphCanvasConnection) => boolean | void;
  onConnectionDisconnect?: (edge: GraphCanvasEdge, reason: GraphCanvasDisconnectReason) => void;
  onConnectionCreate?: (connection: GraphCanvasConnection) => boolean | void;
  onConnectionRewire?: (edge: GraphCanvasEdge, connection: GraphCanvasConnection) => boolean | void;
  onConnectionDelete?: (edge: GraphCanvasEdge, reason: GraphCanvasDisconnectReason) => void;
  /**
   * Called when `isConnectionValid` refuses a pointer or keyboard connection attempt. The canvas
   * also shows the rejection in its polite status region (`workflow-builder-connection-status`).
   */
  onConnectionReject?: (rejection: GraphCanvasConnectionRejection) => void;
  /**
   * Replaces the shown and announced rejection sentence, for localization or domain wording.
   * Defaults to `describeGraphCanvasConnectionRejection`.
   */
  getConnectionRejectionMessage?: (
    rejection: Omit<GraphCanvasConnectionRejection, "message">,
  ) => string;
  /**
   * Renders the built-in rejection status region (default true). Pass false only when the host
   * already announces `onConnectionReject` in its own live region, to avoid double announcements.
   */
  showConnectionRejectionStatus?: boolean;
  minZoom?: number;
  maxZoom?: number;
  surfaceHeight?: number | string;
  canvasSize?: { width: number; height: number };
  showMiniMap?: boolean;
  showToolbar?: boolean;
  showPortColumnHeaders?: boolean;
  /**
   * Shows the category/kind chip in node headers (default true). When false, a node shows a chip
   * only for an explicit `eyebrow`, keeping descriptive metadata off the node face.
   */
  showNodeCategory?: boolean;
  /** Per-node width override for every geometry consumer; `undefined` keeps the default. */
  getNodeWidth?: (node: GraphCanvasNodeData) => number | undefined;
  /**
   * @deprecated Since #48 a minimized node is always one line with its port anchors on the left
   * and right edges (the former `inline` layout). Accepted and ignored.
   */
  minimizedNodeLayout?: "stacked" | "inline";
  enableMarqueeSelection?: boolean;
  enablePan?: boolean;
  enableWheelZoom?: boolean;
  toolbarLabel?: React.ReactNode;
  measurePorts?: "auto" | "dom" | "deterministic";
  /**
   * Viewport node culling. Automatic by default: only when the node count exceeds `threshold`
   * (default 500) are off-screen nodes left out of the DOM, keeping `overscan` screen pixels
   * (default 400) around the visible area. Focused, dragged, connection and keyboard-target
   * nodes always render. `false` always renders every node.
   */
  virtualization?: GraphCanvasVirtualization;
  /**
   * Diagnostics: a counter object (`createGraphCanvasWorkCounters()`) that the canvas increments
   * with deterministic work counts (plans, candidates, index maintenance, DOM port measurements,
   * whole-document passes) while it renders and handles interactions. Never affects behavior.
   */
  workCounters?: GraphCanvasWorkCounters;
  /**
   * Domain content rendered inside expanded nodes between the header and the ports. GraphCanvas
   * keeps owning selection, dragging, connections and geometry; the body never starts a drag.
   */
  renderNodeBody?: (context: GraphCanvasNodeBodyContext) => React.ReactNode;
  /** Height of `renderNodeBody` content per node; required for deterministic geometry. */
  getNodeBodyHeight?: (node: GraphCanvasNodeData) => number;
  /**
   * Compact domain content shown inline in a minimized node's header, next to its label. It fits
   * the fixed minimized geometry and, like the body, never starts a node drag.
   */
  renderMinimizedNodeContent?: (context: GraphCanvasNodeBodyContext) => React.ReactNode;
  /** Per-node action menu items (the node's single action surface). */
  getNodeMenuItems?: (node: GraphCanvasNodeData) => GraphNodeMenuItem[];
  /** Label of the node action menu (default "Actions"). */
  nodeMenuLabel?: React.ReactNode;
  /**
   * Extra secondary controls in each node's one action surface, before its minimize control and
   * menu. They show while the node is hovered, focused or selected, and stay in the tab order.
   */
  renderNodeActions?: (context: GraphCanvasNodeBodyContext) => React.ReactNode;
  /**
   * Replaces a node's header title, for example with an inline rename field while renaming.
   * Return undefined for the default title. The title area never starts drags.
   */
  renderNodeTitle?: (context: GraphCanvasNodeBodyContext) => React.ReactNode | undefined;
  /**
   * Compact single-line content on an expanded node's port row, such as an inline name editor
   * (at most `graphEditorNodePortRowHeight` tall). It covers the row's label and metadata but not
   * the anchor at the outer edge. The row keeps its fixed height and the content never starts
   * drags.
   */
  renderPortContent?: (
    context: GraphCanvasNodeBodyContext & {
      port: GraphCanvasPort;
      direction: "input" | "output";
      /** The port's state in the connection gesture in progress, if it takes part (#49). */
      connectionTarget?: GraphNodePortConnectionTarget;
    },
  ) => React.ReactNode;
};

export type GraphCanvasNodeBodyContext = {
  node: GraphCanvasNodeData;
  selected: boolean;
  readOnly: boolean;
  /** Body height reserved by the geometry model. */
  height: number;
};

export type GraphCanvasNodeProps = Omit<React.ComponentProps<"div">, "onSelect"> & {
  node: GraphCanvasNodeData;
  selected?: boolean;
  hidden?: boolean;
  /** Stacking order among rendered nodes; each node is its own stacking context. */
  layer?: number;
  readOnly?: boolean;
  pendingConnection?: PendingConnection | null;
  inputsConnectable?: boolean;
  showPortColumnHeaders?: boolean;
  showNodeCategory?: boolean;
  getNodeWidth?: GraphCanvasProps["getNodeWidth"];
  minimizedNodeLayout?: GraphCanvasProps["minimizedNodeLayout"];
  renderNodeBody?: GraphCanvasProps["renderNodeBody"];
  getNodeBodyHeight?: GraphCanvasProps["getNodeBodyHeight"];
  renderMinimizedNodeContent?: GraphCanvasProps["renderMinimizedNodeContent"];
  renderPortContent?: GraphCanvasProps["renderPortContent"];
  getNodeMenuItems?: GraphCanvasProps["getNodeMenuItems"];
  nodeMenuLabel?: GraphCanvasProps["nodeMenuLabel"];
  renderNodeTitle?: GraphCanvasProps["renderNodeTitle"];
  renderNodeActions?: GraphCanvasProps["renderNodeActions"];
  /** Connection-gesture states of the node's ports (see `getGraphCanvasConnectionTargets`). */
  connectionTargets?: GraphNodeConnectionTargets;
  onNodeSelect?: (node: GraphCanvasNodeData) => void;
  onNodeMinimizedChange?: (nodeId: string, minimized: boolean) => void;
  onStartConnection?: (nodeId: string, portId: string) => void;
  onCompleteConnection?: (nodeId: string, portId: string) => void;
  onInputPointerUp?: (
    event: React.PointerEvent<HTMLButtonElement>,
    nodeId: string,
    portId: string,
  ) => void;
  onOutputPointerDown?: (
    event: React.PointerEvent<HTMLButtonElement>,
    nodeId: string,
    portId: string,
  ) => void;
  onOutputPointerUp?: (
    event: React.PointerEvent<HTMLButtonElement>,
    nodeId: string,
    portId: string,
  ) => void;
  onNodePointerDown?: (
    event: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>,
    node: GraphCanvasNodeData,
  ) => void;
};

export type GraphCanvasToolbarProps = React.ComponentProps<"div"> & {
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  readOnly?: boolean;
  selectedLabel?: string;
  toolbarLabel?: React.ReactNode;
  onZoomChange?: (zoom: number) => void;
  onFitView?: () => void;
  onDeleteSelection?: () => void;
};

export type GraphCanvasMiniMapProps = React.ComponentProps<"div"> & {
  nodes: GraphCanvasNodeData[];
  edges?: GraphCanvasEdge[];
  selectedNodeId?: string | null;
  showPortColumnHeaders?: boolean;
  getNodeWidth?: GraphCanvasProps["getNodeWidth"];
  /** @deprecated Ignored; minimized nodes are always one line (#48). */
  minimizedNodeLayout?: GraphCanvasProps["minimizedNodeLayout"];
  /**
   * The canvas's complete node layout options (body heights included). When given, they replace
   * `showPortColumnHeaders` and `getNodeWidth`, so the minimap bounds use the canvas's geometry.
   */
  layoutOptions?: GraphNodeLayoutOptions;
};

type PendingConnection = {
  sourceNodeId: string;
  sourcePortId: string;
};

type GraphCanvasConnectionDrag =
  | {
      type: "new";
      sourceNodeId: string;
      sourcePortId: string;
      startPoint: GraphCanvasPoint;
      pointerPoint: GraphCanvasPoint;
      started: boolean;
      targetNodeId?: string;
      targetPortId?: string;
      targetValid?: boolean;
      targetValidity?: GraphCanvasConnectionValidity;
    }
  | {
      type: "rewire-source";
      edge: GraphCanvasEdge;
      startPoint: GraphCanvasPoint;
      pointerPoint: GraphCanvasPoint;
      targetNodeId?: string;
      targetPortId?: string;
      targetValid?: boolean;
      targetValidity?: GraphCanvasConnectionValidity;
    }
  | {
      type: "rewire-target";
      edge: GraphCanvasEdge;
      startPoint: GraphCanvasPoint;
      pointerPoint: GraphCanvasPoint;
      targetNodeId?: string;
      targetPortId?: string;
      targetValid?: boolean;
      targetValidity?: GraphCanvasConnectionValidity;
    };

type GraphCanvasPortDirection = "input" | "output";

type GraphCanvasPoint = {
  x: number;
  y: number;
};

type GraphCanvasKeyboardDirection = "up" | "right" | "down" | "left";

type GraphCanvasPortPointMap = Record<string, GraphCanvasPoint>;

type DragState = {
  nodeId: string;
  nodeIds: string[];
  startX: number;
  startY: number;
  originalX: number;
  originalY: number;
  originalPositions: Record<string, GraphCanvasPoint>;
} | null;

type MarqueeState = {
  startPoint: GraphCanvasPoint;
  pointerPoint: GraphCanvasPoint;
  selectionBefore: GraphEditorSelectionState;
  mode: GraphEditorSelectionMode;
} | null;

type PanState = {
  startX: number;
  startY: number;
  viewport: GraphCanvasViewport;
} | null;

const graphCanvasSnapDistance = 28;
const graphCanvasConnectionDragThreshold = 4;

function getGraphCanvasConnectionValidity({
  nodes,
  edges,
  sourceNodeId,
  sourcePortId,
  targetNodeId,
  targetPortId,
  ignoreEdgeId,
}: GraphCanvasConnectionValidityInput): GraphCanvasConnectionValidity {
  return validateGraphEditorConnection(
    { nodes, edges } as unknown as GraphEditorDocument,
    {
      sourceNodeId,
      sourcePortId,
      targetNodeId,
      targetPortId,
    },
    {
      ...(ignoreEdgeId === undefined ? {} : { ignoreEdgeId }),
      arePortsCompatible(sourcePort, targetPort) {
        const sourceType = getGraphCanvasPortTypeSource(sourcePort);
        const targetType = getGraphCanvasPortTypeSource(targetPort);
        return !sourceType || !targetType || sourceType === targetType;
      },
    },
  );
}

/**
 * The default rejection sentence: "Cannot connect <source node> <output> to <target node> <input>:
 * <reason>." The reason comes from `describeGraphEditorConnectionRejection`, so a host `message`
 * on the validity is shown verbatim. Labels fall back to ids when an endpoint no longer exists.
 */
function describeGraphCanvasConnectionRejection({
  nodes,
  connection,
  validity,
}: {
  nodes: ReadonlyMap<string, GraphCanvasNodeData> | readonly GraphCanvasNodeData[];
  connection: GraphCanvasConnection;
  validity: GraphCanvasConnectionValidity;
}) {
  const getNode = (nodeId: string) =>
    "get" in nodes
      ? (nodes as ReadonlyMap<string, GraphCanvasNodeData>).get(nodeId)
      : (nodes as readonly GraphCanvasNodeData[]).find((node) => node.id === nodeId);
  const describeEndpoint = (
    nodeId: string,
    portId: string,
    direction: GraphCanvasPortDirection,
  ) => {
    const node = getNode(nodeId);
    const port = (direction === "output" ? node?.outputs : node?.inputs)?.find(
      (candidate) => candidate.id === portId,
    );
    return `${node?.label ?? nodeId} ${port?.label ?? portId}`;
  };
  const reason =
    describeGraphEditorConnectionRejection({ ...validity, valid: false }) ??
    graphEditorConnectionRejectionFallbackText;
  return `Cannot connect ${describeEndpoint(
    connection.sourceNodeId,
    connection.sourcePortId,
    "output",
  )} to ${describeEndpoint(connection.targetNodeId, connection.targetPortId, "input")}: ${reason}.`;
}

/**
 * The connection gesture in progress: a new connection from an output (pointer drag or keyboard
 * activation), or a drag of one endpoint of an existing edge.
 */
type GraphCanvasConnectionGesture =
  | { type: "new"; sourceNodeId: string; sourcePortId: string }
  | { type: "rewire-source" | "rewire-target"; edge: GraphCanvasEdge };

/**
 * Classifies every candidate port of a connection gesture with the authoritative checker
 * (`isConnectionValid`) (#49). Inputs are the candidates of a new connection or a target rewire,
 * outputs those of a source rewire; the fixed end of the gesture is the `origin`. Nothing is
 * inferred from port colors or types: a port is `compatible` exactly when the checker accepts the
 * connection a drop on it would make, and an `incompatible` port carries the rejection sentence
 * from `describeRejection` (default `describeGraphCanvasConnectionRejection`).
 *
 * `candidateNodes` (default `nodes`) limits the classified nodes, for example to rendered ones.
 * Nodes without a participating port have no entry.
 */
function getGraphCanvasConnectionTargets({
  nodes,
  edges,
  gesture,
  candidateNodes = nodes,
  isConnectionValid = getGraphCanvasConnectionValidity,
  describeRejection,
}: {
  nodes: GraphCanvasNodeData[];
  edges: GraphCanvasEdge[];
  gesture: GraphCanvasConnectionGesture;
  candidateNodes?: readonly GraphCanvasNodeData[];
  isConnectionValid?: (input: GraphCanvasConnectionValidityInput) => GraphCanvasConnectionValidity;
  describeRejection?: (
    connection: GraphCanvasConnection,
    validity: GraphCanvasConnectionValidity,
  ) => string;
}): ReadonlyMap<string, GraphNodeConnectionTargets> {
  const targets = new Map<string, GraphNodeConnectionTargets>();
  const candidateDirection: GraphCanvasPortDirection =
    gesture.type === "rewire-source" ? "output" : "input";
  const ignoreEdgeId = gesture.type === "new" ? undefined : gesture.edge.id;
  const origin =
    gesture.type === "new"
      ? { nodeId: gesture.sourceNodeId, portId: gesture.sourcePortId, direction: "output" as const }
      : gesture.type === "rewire-target"
        ? {
            nodeId: gesture.edge.sourceNodeId,
            portId: gesture.edge.sourcePortId,
            direction: "output" as const,
          }
        : {
            nodeId: gesture.edge.targetNodeId,
            portId: gesture.edge.targetPortId,
            direction: "input" as const,
          };
  const getConnection = (nodeId: string, portId: string): GraphCanvasConnection =>
    candidateDirection === "input"
      ? {
          sourceNodeId: origin.nodeId,
          sourcePortId: origin.portId,
          targetNodeId: nodeId,
          targetPortId: portId,
        }
      : {
          sourceNodeId: nodeId,
          sourcePortId: portId,
          targetNodeId: origin.nodeId,
          targetPortId: origin.portId,
        };
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const describe =
    describeRejection ??
    ((connection: GraphCanvasConnection, validity: GraphCanvasConnectionValidity) =>
      describeGraphCanvasConnectionRejection({ nodes: nodeById, connection, validity }));

  for (const node of candidateNodes) {
    const ports = (candidateDirection === "input" ? node.inputs : node.outputs) ?? [];
    const portTargets: Record<string, GraphNodePortConnectionTarget> = {};
    for (const port of ports) {
      const connection = getConnection(node.id, port.id);
      const validity = isConnectionValid({ nodes, edges, ...connection, ignoreEdgeId });
      portTargets[port.id] = validity.valid
        ? { state: "compatible" }
        : { state: "incompatible", message: describe(connection, validity) };
    }
    const nodeTargets: GraphNodeConnectionTargets =
      ports.length > 0 ? { [candidateDirection]: portTargets } : {};
    if (node.id === origin.nodeId) {
      nodeTargets[origin.direction] = {
        ...nodeTargets[origin.direction],
        [origin.portId]: { state: "origin" },
      };
    }
    if (nodeTargets.input || nodeTargets.output) {
      targets.set(node.id, nodeTargets);
    }
  }
  return targets;
}

function getGraphCanvasEdgeStatusColor(status: GraphCanvasEdge["status"]) {
  if (status === "error") {
    return "var(--destructive)";
  }
  if (status === "success") {
    return "#10b981";
  }
  if (status === "running") {
    return "#3b82f6";
  }
  return undefined;
}

function getWorkflowEdgeLine(
  nodeById: ReadonlyMap<string, GraphCanvasNodeData>,
  edge: GraphCanvasEdge,
  portPoints: GraphCanvasPortPointMap = {},
  layoutOptions: GraphNodeLayoutOptions = {},
) {
  const sourceNode = nodeById.get(edge.sourceNodeId);
  const targetNode = nodeById.get(edge.targetNodeId);
  const source = sourceNode
    ? getGraphNodePortPoint(sourceNode, "output", edge.sourcePortId, portPoints, layoutOptions)
    : { x: 0, y: 0 };
  const target = targetNode
    ? getGraphNodePortPoint(targetNode, "input", edge.targetPortId, portPoints, layoutOptions)
    : { x: 0, y: 0 };
  const handle = Math.max(48, Math.abs(target.x - source.x) / 2);

  return {
    path: `M ${source.x} ${source.y} C ${source.x + handle} ${source.y}, ${target.x - handle} ${target.y}, ${target.x} ${target.y}`,
  };
}

function getGraphCanvasConnectionPreviewLine(source: GraphCanvasPoint, target: GraphCanvasPoint) {
  const handle = Math.max(48, Math.abs(target.x - source.x) / 2);

  return {
    path: `M ${source.x} ${source.y} C ${source.x + handle} ${source.y}, ${target.x - handle} ${target.y}, ${target.x} ${target.y}`,
  };
}

function getWorkflowConnectionDragLine(
  nodeById: ReadonlyMap<string, GraphCanvasNodeData>,
  drag: GraphCanvasConnectionDrag,
  portPoints: GraphCanvasPortPointMap = {},
  layoutOptions: GraphNodeLayoutOptions = {},
) {
  if (drag.type === "rewire-source") {
    const targetNode = nodeById.get(drag.edge.targetNodeId);
    const target = targetNode
      ? getGraphNodePortPoint(
          targetNode,
          "input",
          drag.edge.targetPortId,
          portPoints,
          layoutOptions,
        )
      : drag.pointerPoint;

    return getGraphCanvasConnectionPreviewLine(drag.pointerPoint, target);
  }

  const sourceNode = nodeById.get(drag.type === "new" ? drag.sourceNodeId : drag.edge.sourceNodeId);
  const sourcePortId = drag.type === "new" ? drag.sourcePortId : drag.edge.sourcePortId;
  const source = sourceNode
    ? getGraphNodePortPoint(sourceNode, "output", sourcePortId, portPoints, layoutOptions)
    : drag.pointerPoint;

  return getGraphCanvasConnectionPreviewLine(source, drag.pointerPoint);
}

function getWorkflowEdgeEndpointPoint(
  nodeById: ReadonlyMap<string, GraphCanvasNodeData>,
  edge: GraphCanvasEdge,
  endpoint: "source" | "target",
  portPoints: GraphCanvasPortPointMap = {},
  layoutOptions: GraphNodeLayoutOptions = {},
) {
  const node = nodeById.get(endpoint === "source" ? edge.sourceNodeId : edge.targetNodeId);

  if (!node) {
    return { x: 0, y: 0 };
  }

  return getGraphNodePortPoint(
    node,
    endpoint === "source" ? "output" : "input",
    endpoint === "source" ? edge.sourcePortId : edge.targetPortId,
    portPoints,
    layoutOptions,
  );
}

function getGraphNodePortPoint(
  node: GraphCanvasNodeData,
  direction: GraphCanvasPortDirection,
  portId: string,
  portPoints: GraphCanvasPortPointMap = {},
  layoutOptions: GraphNodeLayoutOptions = {},
): GraphCanvasPoint {
  const measuredPoint = portPoints[getGraphCanvasPortPointKey(node.id, direction, portId)];

  if (measuredPoint) {
    return measuredPoint;
  }

  // Every presentation (default, compact, minimized) anchors each port through the one geometry
  // model, so edges follow the rendered dots through minimize and restore (#48).
  const size = getGraphNodeSize(node, layoutOptions);
  const x = node.x + (direction === "input" ? 0 : size.width);
  const ports = direction === "input" ? (node.inputs ?? []) : (node.outputs ?? []);
  const portIndex = ports.findIndex((port) => port.id === portId);

  if (portIndex === -1) {
    return {
      x,
      y: node.y + size.height / 2,
    };
  }

  return {
    x,
    y: node.y + getGraphNodePortCenterOffset(node, portIndex, layoutOptions, direction),
  };
}

function getWorkflowBounds(
  nodes: GraphCanvasNodeData[],
  layoutOptions: GraphNodeLayoutOptions = {},
) {
  const xs = nodes.map((node) => node.x);
  const ys = nodes.map((node) => node.y);
  const minX = Math.min(...xs, 0);
  const minY = Math.min(...ys, 0);
  const sizes = nodes.map((node) => getGraphNodeSize(node, layoutOptions));
  const maxX = Math.max(
    ...xs.map((x, index) => x + sizes[index]!.width),
    graphNodeSizeFallback().width,
  );
  const maxY = Math.max(
    ...ys.map((y, index) => y + sizes[index]!.height),
    graphNodeSizeFallback().height,
  );

  return {
    x: minX,
    y: minY,
    width: Math.max(maxX - minX, 1),
    height: Math.max(maxY - minY, 1),
  };
}

function getGraphCanvasKeyboardDirection(key: string): GraphCanvasKeyboardDirection | null {
  if (key === "ArrowUp") {
    return "up";
  }
  if (key === "ArrowRight") {
    return "right";
  }
  if (key === "ArrowDown") {
    return "down";
  }
  if (key === "ArrowLeft") {
    return "left";
  }

  return null;
}

function getGraphCanvasKeyboardNudgeDelta(
  direction: GraphCanvasKeyboardDirection,
  distance: number,
): GraphCanvasPoint {
  if (direction === "up") {
    return { x: 0, y: -distance };
  }
  if (direction === "right") {
    return { x: distance, y: 0 };
  }
  if (direction === "down") {
    return { x: 0, y: distance };
  }

  return { x: -distance, y: 0 };
}

function getGraphCanvasNodeCenter(
  node: GraphCanvasNodeData,
  layoutOptions: GraphNodeLayoutOptions = {},
): GraphCanvasPoint {
  const size = getGraphNodeSize(node, layoutOptions);
  return {
    x: node.x + size.width / 2,
    y: node.y + size.height / 2,
  };
}

/**
 * Directional keyboard navigation. With a spatial `index` over the same nodes and node sizes, the
 * candidate search is a bounded index query (`findGraphEditorNodeInDirection`) with the same
 * deterministic outcome as the whole-document reference scan used without one.
 */
function getNextGraphCanvasNodeSelection(
  nodes: GraphCanvasNodeData[],
  currentNodeId: string | null,
  direction: GraphCanvasKeyboardDirection,
  layoutOptions: GraphNodeLayoutOptions,
  hiddenNodeIdSet: ReadonlySet<string>,
  index?: Pick<
    GraphEditorSpatialIndex,
    "query" | "getNodeBounds" | "getIndexedBounds" | "getStats"
  > | null,
  nodeById?: ReadonlyMap<string, GraphCanvasNodeData>,
  work?: GraphCanvasWorkCounters,
): GraphCanvasNodeData | null {
  if (work) work.navigationQueries += 1;
  if (!index) {
    if (work) work.nodeScans += 1;
    return getNextGraphCanvasNodeSelectionByScan(
      nodes,
      currentNodeId,
      direction,
      layoutOptions,
      hiddenNodeIdSet,
    );
  }
  const lookup = nodeById ?? new Map(nodes.map((node) => [node.id, node] as const));
  const currentNode =
    currentNodeId && !hiddenNodeIdSet.has(currentNodeId) ? lookup.get(currentNodeId) : undefined;
  if (!currentNode) {
    if (work) work.nodeScans += 1;
    return getFirstGraphCanvasNode(nodes, hiddenNodeIdSet);
  }
  const visitsBefore = work ? index.getStats().candidateVisits : 0;
  const nextNodeId = findGraphEditorNodeInDirection(index, currentNode.id, direction, {
    excludeNodeIds: hiddenNodeIdSet,
  });
  if (work) work.navigationCandidates += index.getStats().candidateVisits - visitsBefore;
  return nextNodeId ? (lookup.get(nextNodeId) ?? null) : null;
}

/** Top-most, then left-most, then first-by-id visible node; the reference scan's fallback. */
function getFirstGraphCanvasNode(
  nodes: readonly GraphCanvasNodeData[],
  hiddenNodeIdSet: ReadonlySet<string>,
) {
  let first: GraphCanvasNodeData | null = null;
  for (const node of nodes) {
    if (hiddenNodeIdSet.has(node.id)) {
      continue;
    }
    if (!first || (node.y - first.y || node.x - first.x || node.id.localeCompare(first.id)) < 0) {
      first = node;
    }
  }
  return first;
}

/** Whole-document reference implementation of directional keyboard navigation. */
function getNextGraphCanvasNodeSelectionByScan(
  nodes: GraphCanvasNodeData[],
  currentNodeId: string | null,
  direction: GraphCanvasKeyboardDirection,
  layoutOptions: GraphNodeLayoutOptions,
  hiddenNodeIdSet: ReadonlySet<string>,
) {
  const visibleNodes = nodes
    .filter((node) => !hiddenNodeIdSet.has(node.id))
    .sort(
      (first, second) =>
        first.y - second.y || first.x - second.x || first.id.localeCompare(second.id),
    );

  if (visibleNodes.length === 0) {
    return null;
  }

  const currentNode =
    (currentNodeId ? visibleNodes.find((node) => node.id === currentNodeId) : null) ?? null;

  if (!currentNode) {
    return visibleNodes[0]!;
  }

  const currentCenter = getGraphCanvasNodeCenter(currentNode, layoutOptions);
  const candidates = visibleNodes.flatMap((node) => {
    if (node.id === currentNode.id) {
      return [];
    }

    const center = getGraphCanvasNodeCenter(node, layoutOptions);
    const primaryDistance =
      direction === "right"
        ? center.x - currentCenter.x
        : direction === "left"
          ? currentCenter.x - center.x
          : direction === "down"
            ? center.y - currentCenter.y
            : currentCenter.y - center.y;

    if (primaryDistance <= 0) {
      return [];
    }

    const perpendicularDistance =
      direction === "right" || direction === "left"
        ? Math.abs(center.y - currentCenter.y)
        : Math.abs(center.x - currentCenter.x);

    return [{ node, perpendicularDistance, primaryDistance }];
  });

  return (
    candidates.sort(
      (first, second) =>
        first.perpendicularDistance - second.perpendicularDistance ||
        first.primaryDistance - second.primaryDistance ||
        first.node.id.localeCompare(second.node.id),
    )[0]?.node ?? null
  );
}

function nudgeGraphCanvasNodes(
  nodes: GraphCanvasNodeData[],
  selectedNodeIds: readonly string[],
  delta: GraphCanvasPoint,
  hiddenNodeIdSet: ReadonlySet<string>,
): GraphCanvasNodeData[] {
  const selectedNodeIdSet = new Set(selectedNodeIds);

  if (selectedNodeIdSet.size === 0) {
    return nodes;
  }

  let moved = false;
  const nextNodes = nodes.map((node) => {
    if (!selectedNodeIdSet.has(node.id) || hiddenNodeIdSet.has(node.id)) {
      return node;
    }

    moved = true;
    return {
      ...node,
      x: node.x + delta.x,
      y: node.y + delta.y,
    };
  });

  return moved ? nextNodes : nodes;
}

/**
 * Graph-space bounds the dragged node would occupy at `position`. Every node that can produce a
 * port snap within `graphCanvasSnapDistance` intersects these bounds expanded by that distance,
 * because port centers lie within node bounds.
 */
function getGraphCanvasSnapQueryBounds(
  node: GraphCanvasNodeData,
  position: GraphCanvasPoint,
  layoutOptions: GraphNodeLayoutOptions = {},
) {
  const size = getGraphNodeSize(node, layoutOptions);
  return { x: position.x, y: position.y, width: size.width, height: size.height };
}

/**
 * Snaps a dragged node to matching ports of `nodes`. GraphCanvas passes only spatial-index
 * candidates near the drag position (see `getGraphCanvasSnapQueryBounds`); passing every other
 * node is the reference scan with the same result.
 */
function getGraphCanvasSnappedNodePosition(
  node: GraphCanvasNodeData,
  nodes: GraphCanvasNodeData[],
  position: GraphCanvasPoint,
  layoutOptions: GraphNodeLayoutOptions = {},
): GraphCanvasPoint {
  let closestSnap: (GraphCanvasPoint & { distance: number }) | null = null;
  const nodeSize = getGraphNodeSize(node, layoutOptions);

  for (const otherNode of nodes) {
    if (otherNode.id === node.id) {
      continue;
    }

    const otherSize = getGraphNodeSize(otherNode, layoutOptions);

    for (const inputMatch of getGraphCanvasPortMatches(node.inputs, otherNode.outputs)) {
      const snap = {
        x: otherNode.x + otherSize.width,
        y:
          otherNode.y +
          getGraphNodePortCenterOffset(otherNode, inputMatch.otherIndex, layoutOptions, "output") -
          getGraphNodePortCenterOffset(node, inputMatch.nodeIndex, layoutOptions, "input"),
      };
      const distance = getWorkflowPointDistance(position, snap);

      if (
        distance <= graphCanvasSnapDistance &&
        (!closestSnap || distance < closestSnap.distance)
      ) {
        closestSnap = { ...snap, distance };
      }
    }

    for (const outputMatch of getGraphCanvasPortMatches(node.outputs, otherNode.inputs)) {
      const snap = {
        x: otherNode.x - nodeSize.width,
        y:
          otherNode.y +
          getGraphNodePortCenterOffset(otherNode, outputMatch.otherIndex, layoutOptions, "input") -
          getGraphNodePortCenterOffset(node, outputMatch.nodeIndex, layoutOptions, "output"),
      };
      const distance = getWorkflowPointDistance(position, snap);

      if (
        distance <= graphCanvasSnapDistance &&
        (!closestSnap || distance < closestSnap.distance)
      ) {
        closestSnap = { ...snap, distance };
      }
    }
  }

  return closestSnap ? { x: closestSnap.x, y: closestSnap.y } : position;
}

function orderedGraphCanvasNodeIds(
  nodes: readonly GraphCanvasNodeData[],
  nodeIds: readonly string[],
) {
  const requestedIds = new Set(nodeIds);
  return nodes.flatMap((node) => (requestedIds.has(node.id) ? [node.id] : []));
}

function getGraphCanvasPortMatches(
  nodePorts: readonly GraphCanvasPort[] | undefined,
  otherPorts: readonly GraphCanvasPort[] | undefined,
) {
  const matches: { nodeIndex: number; otherIndex: number }[] = [];

  nodePorts?.forEach((nodePort, nodeIndex) => {
    otherPorts?.forEach((otherPort, otherIndex) => {
      if (graphCanvasPortsMatch(nodePort, otherPort)) {
        matches.push({ nodeIndex, otherIndex });
      }
    });
  });

  return matches;
}

function graphCanvasPortsMatch(firstPort: GraphCanvasPort, secondPort: GraphCanvasPort) {
  return getGraphCanvasPortMatchKey(firstPort) === getGraphCanvasPortMatchKey(secondPort);
}

function getGraphCanvasPortMatchKey(port: GraphCanvasPort) {
  const typeSource = getGraphCanvasPortTypeSource(port);

  if (typeSource) {
    return `type:${typeSource}`;
  }

  return (port.kind ?? port.id ?? port.label).trim().toLowerCase();
}

function getGraphCanvasPortTypeSource(port: { type?: unknown }) {
  if (!port.type) {
    return undefined;
  }
  if (typeof port.type === "string") {
    return port.type.trim();
  }
  if (typeof port.type !== "object") {
    return undefined;
  }

  const candidate = port.type as { source?: unknown; kind?: unknown };
  const source = candidate.source ?? candidate.kind;
  return typeof source === "string" ? source.trim() : undefined;
}

function getWorkflowPointDistance(firstPoint: GraphCanvasPoint, secondPoint: GraphCanvasPoint) {
  return Math.hypot(firstPoint.x - secondPoint.x, firstPoint.y - secondPoint.y);
}

function measureGraphCanvasPortPoints(
  viewport: HTMLElement,
  zoom: number,
  work?: GraphCanvasWorkCounters,
): GraphCanvasPortPointMap {
  if (work) work.portMeasurementPasses += 1;
  const viewportRect = viewport.getBoundingClientRect();

  if (viewportRect.width === 0 || viewportRect.height === 0 || zoom <= 0) {
    return {};
  }

  const portPoints: GraphCanvasPortPointMap = {};
  const portElements = viewport.querySelectorAll<HTMLElement>(
    "[data-slot='workflow-node-port'][data-port-id]",
  );
  if (work) work.portMeasurements += portElements.length;

  portElements.forEach((portElement) => {
    const nodeElement = portElement.closest<HTMLElement>("[data-slot='workflow-builder-node']");
    const dotElement = portElement.querySelector<HTMLElement>(
      "[data-slot='workflow-node-port-dot']",
    );
    const nodeId = nodeElement?.dataset.nodeId;
    const portId = portElement.dataset.portId;
    const direction = portElement.dataset.portDirection as GraphCanvasPortDirection | undefined;

    if (!nodeId || !portId || !dotElement || !isGraphCanvasPortDirection(direction)) {
      return;
    }

    const dotRect = dotElement.getBoundingClientRect();

    if (dotRect.width === 0 || dotRect.height === 0) {
      return;
    }

    portPoints[getGraphCanvasPortPointKey(nodeId, direction, portId)] = {
      x: (dotRect.left + dotRect.width / 2 - viewportRect.left) / zoom,
      y: (dotRect.top + dotRect.height / 2 - viewportRect.top) / zoom,
    };
  });

  return portPoints;
}

function graphCanvasPortPointMapsAreEqual(
  first: GraphCanvasPortPointMap,
  second: GraphCanvasPortPointMap,
) {
  const firstKeys = Object.keys(first);
  const secondKeys = Object.keys(second);

  return (
    firstKeys.length === secondKeys.length &&
    firstKeys.every((key) => first[key]?.x === second[key]?.x && first[key]?.y === second[key]?.y)
  );
}

function getGraphCanvasPortPointKey(
  nodeId: string,
  direction: GraphCanvasPortDirection,
  portId: string,
) {
  return getGraphCanvasPortKey(nodeId, direction, portId);
}

function getGraphCanvasPortKey(
  nodeId: string,
  direction: GraphCanvasPortDirection,
  portId: string,
) {
  return `${nodeId}:${direction}:${portId}`;
}

function isGraphCanvasPortDirection(
  direction: string | undefined,
): direction is GraphCanvasPortDirection {
  return direction === "input" || direction === "output";
}

function isGraphCanvasEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const editable = target.closest("input, textarea, select, [contenteditable='true']");
  return editable instanceof HTMLElement;
}

function isGraphCanvasInteractiveTarget(target: EventTarget) {
  return (
    // `Element`, not `HTMLElement`: edge hit paths and rewire handles are SVG elements.
    target instanceof Element &&
    Boolean(
      target.closest(
        [
          "[data-slot='workflow-builder-node']",
          "[data-slot='workflow-builder-edge-hit']",
          "[data-slot='workflow-builder-edge-handle']",
          "[data-slot='workflow-builder-group']",
          "[data-slot='workflow-node-port']",
          "[data-slot='workflow-node-minimize']",
          "[data-slot='workflow-node-menu-trigger']",
        ].join(", "),
      ),
    )
  );
}

function getWorkflowPointer(event: React.PointerEvent<Element> | React.MouseEvent<Element>) {
  const nativeEvent = event.nativeEvent as (PointerEvent | MouseEvent) & {
    pageX?: number;
    pageY?: number;
    x?: number;
    y?: number;
  };
  const x = [nativeEvent.clientX, nativeEvent.pageX, nativeEvent.x, event.clientX].find(
    (value) => typeof value === "number" && Number.isFinite(value),
  );
  const y = [nativeEvent.clientY, nativeEvent.pageY, nativeEvent.y, event.clientY].find(
    (value) => typeof value === "number" && Number.isFinite(value),
  );

  return {
    x: x ?? 0,
    y: y ?? 0,
  };
}

function getGraphCanvasPointerPoint(
  event: React.PointerEvent<Element> | React.MouseEvent<Element>,
  viewport: HTMLElement | null,
  zoom: number,
) {
  const pointer = getWorkflowPointer(event);
  const viewportRect = viewport?.getBoundingClientRect();

  if (!viewportRect || zoom <= 0) {
    return pointer;
  }

  return {
    x: (pointer.x - viewportRect.left) / zoom,
    y: (pointer.y - viewportRect.top) / zoom,
  };
}

function getGraphCanvasPortElementFromPoint(
  clientX: number,
  clientY: number,
  direction: GraphCanvasPortDirection,
) {
  const elementFromPoint = document.elementFromPoint?.(clientX, clientY);
  const portElement = elementFromPoint?.closest<HTMLElement>(
    `[data-slot='workflow-node-port'][data-port-direction='${direction}'][data-port-id]`,
  );

  return portElement ?? null;
}

function clampWorkflowValue(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function graphNodeSizeFallback() {
  return {
    width: 248,
    height: 124,
  };
}

export {
  describeGraphCanvasConnectionRejection,
  getGraphCanvasConnectionTargets,
  getGraphCanvasConnectionValidity,
  getGraphCanvasEdgeStatusColor,
  getWorkflowEdgeLine,
  getWorkflowConnectionDragLine,
  getWorkflowEdgeEndpointPoint,
  getWorkflowBounds,
  getNextGraphCanvasNodeSelection,
  getNextGraphCanvasNodeSelectionByScan,
  getGraphCanvasKeyboardDirection,
  getGraphCanvasKeyboardNudgeDelta,
  nudgeGraphCanvasNodes,
  getGraphCanvasSnappedNodePosition,
  getGraphCanvasSnapQueryBounds,
  graphCanvasSnapDistance,
  orderedGraphCanvasNodeIds,
  getGraphCanvasPortTypeSource,
  measureGraphCanvasPortPoints,
  graphCanvasPortPointMapsAreEqual,
  isGraphCanvasEditableTarget,
  isGraphCanvasInteractiveTarget,
  getWorkflowPointer,
  getWorkflowPointDistance,
  getGraphCanvasPointerPoint,
  getGraphCanvasPortElementFromPoint,
  clampWorkflowValue,
  graphNodeSizeFallback,
};
export type {
  DragState,
  GraphCanvasConnection,
  GraphCanvasConnectionAttemptInput,
  GraphCanvasConnectionDrag,
  GraphCanvasConnectionGesture,
  GraphCanvasConnectionRejection,
  GraphCanvasConnectionValidity,
  GraphCanvasConnectionValidityInput,
  GraphCanvasDisconnectReason,
  GraphCanvasEdge,
  GraphCanvasGroup,
  GraphCanvasKeyboardDirection,
  GraphCanvasNodeData,
  GraphCanvasPoint,
  GraphCanvasPort,
  GraphCanvasPortDirection,
  GraphCanvasPortPointMap,
  GraphCanvasProps,
  GraphCanvasSelection,
  GraphCanvasViewport,
  MarqueeState,
  PanState,
  PendingConnection,
};
