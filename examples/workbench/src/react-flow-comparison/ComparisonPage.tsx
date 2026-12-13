import {
  GraphCanvas,
  createGraphCanvasWorkCounters,
  getGraphNodePortCenterOffset,
  getGraphNodeSize,
  type GraphCanvasEdge,
  type GraphCanvasGroup,
  type GraphCanvasNodeData,
  type GraphCanvasViewport,
  type GraphCanvasWorkCounters,
} from "@moritzbrantner/graph-editor";
import {
  Handle,
  Position,
  ReactFlow,
  addEdge,
  reconnectEdge,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
  type Viewport,
} from "@xyflow/react";
import * as React from "react";

import "@xyflow/react/dist/style.css";

import { createLargeGraphEdges, createLargeGraphNodes } from "../large-graph-fixtures";
import {
  comparisonEdges,
  comparisonGroupPadding,
  comparisonGroups,
  comparisonInitialViewport,
  comparisonLayoutOptions,
  comparisonNodeWidth,
  comparisonNodes,
  createComparisonModel,
  type ComparisonModel,
} from "./comparison-fixture";

declare global {
  interface Window {
    /** Diagnostics of the React Flow comparison page, read by its browser journey. */
    reactFlowComparison?: {
      versions: typeof GRAPH_EDITOR_COMPARISON_VERSIONS;
      graphCanvasWorkCounters: GraphCanvasWorkCounters;
    };
  }
}

type ComparisonGraph = {
  nodes: GraphCanvasNodeData[];
  edges: GraphCanvasEdge[];
  groups: GraphCanvasGroup[];
};

/**
 * Development-only comparison page (#56): one shared fixture rendered by `GraphCanvas` and by a
 * pinned React Flow reference, each publishing the same implementation-neutral model. React Flow
 * is a dev dependency of the examples, never of the published package. `?nodes=` replaces the
 * fixture with the large-graph grid for informational scale timings; `?zoom=` sets the initial zoom
 * of both panes.
 */
export default function ComparisonPage() {
  const params = new URLSearchParams(window.location.search);
  const scaleNodes = Number(params.get("nodes") ?? 0);
  const [graph] = React.useState<ComparisonGraph>(() =>
    scaleNodes > 0
      ? {
          nodes: createLargeGraphNodes(scaleNodes),
          edges: createLargeGraphEdges(scaleNodes),
          groups: [],
        }
      : { nodes: comparisonNodes, edges: comparisonEdges, groups: comparisonGroups },
  );
  const zoom = Number(params.get("zoom") ?? 1);
  const [initialViewport] = React.useState<GraphCanvasViewport>(() => ({
    ...comparisonInitialViewport,
    zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : comparisonInitialViewport.zoom,
  }));
  // Idempotent, because StrictMode runs state initializers twice.
  const [workCounters] = React.useState(
    () =>
      (window.reactFlowComparison ??= {
        versions: GRAPH_EDITOR_COMPARISON_VERSIONS,
        graphCanvasWorkCounters: createGraphCanvasWorkCounters(),
      }).graphCanvasWorkCounters,
  );

  return (
    <main className="min-h-screen bg-background p-4 text-foreground">
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-base font-semibold">GraphCanvas and React Flow</h1>
        <p className="text-xs text-muted-foreground" data-testid="comparison-versions">
          graph-editor {GRAPH_EDITOR_COMPARISON_VERSIONS.graphEditor} (source) · @xyflow/react{" "}
          {GRAPH_EDITOR_COMPARISON_VERSIONS.reactFlow} (development reference)
        </p>
      </header>
      <div className="grid gap-4 lg:grid-cols-2">
        <GraphCanvasPane
          graph={graph}
          initialViewport={initialViewport}
          workCounters={workCounters}
        />
        <ReactFlowPane graph={graph} initialViewport={initialViewport} />
      </div>
    </main>
  );
}

function ComparisonPane({
  label,
  model,
  children,
}: {
  label: string;
  model: ComparisonModel;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-2">
      <h2 className="text-sm font-medium">{label}</h2>
      {children}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Model</summary>
        <output aria-label={`${label} model`} className="block whitespace-pre-wrap font-mono">
          {JSON.stringify(model)}
        </output>
      </details>
    </section>
  );
}

const canvasHeight = "30rem";
// Stable, because GraphCanvas rebuilds its geometry and spatial index when layout callbacks change.
const getComparisonNodeWidth = () => comparisonNodeWidth;

function GraphCanvasPane({
  graph,
  initialViewport,
  workCounters,
}: {
  graph: ComparisonGraph;
  initialViewport: GraphCanvasViewport;
  workCounters: GraphCanvasWorkCounters;
}) {
  const [nodes, setNodes] = React.useState(graph.nodes);
  const [edges, setEdges] = React.useState(graph.edges);
  const [viewport, setViewport] = React.useState<GraphCanvasViewport>(initialViewport);
  const [selection, setSelection] = React.useState({
    nodeIds: [] as string[],
    edgeIds: [] as string[],
    groupIds: [] as string[],
  });
  const model = React.useMemo(
    () =>
      createComparisonModel({
        nodes,
        edges,
        selectedNodeIds: selection.nodeIds,
        selectedEdgeIds: selection.edgeIds,
        selectedGroupIds: selection.groupIds,
        viewport,
      }),
    [edges, nodes, selection, viewport],
  );

  return (
    <ComparisonPane label="GraphCanvas" model={model}>
      <GraphCanvas
        nodes={nodes}
        edges={edges}
        groups={graph.groups}
        onNodesChange={setNodes}
        onNodesChangeEnd={setNodes}
        onEdgesChange={setEdges}
        viewport={viewport}
        onViewportChange={setViewport}
        selectedNodeIds={selection.nodeIds}
        selectedEdgeIds={selection.edgeIds}
        selectedGroupIds={selection.groupIds}
        onSelectionStateChange={(next) =>
          setSelection({
            nodeIds: [...next.nodeIds],
            edgeIds: [...next.edgeIds],
            groupIds: [...(next.groupIds ?? [])],
          })
        }
        minZoom={0.1}
        maxZoom={2}
        showMiniMap={false}
        showToolbar={false}
        surfaceHeight={canvasHeight}
        getNodeWidth={getComparisonNodeWidth}
        workCounters={workCounters}
      />
    </ComparisonPane>
  );
}

type PortNodeData = { node: GraphCanvasNodeData };
type GroupNodeData = { label: string };
type ComparisonFlowNode = Node<PortNodeData, "port"> | Node<GroupNodeData, "label-group">;

/** A React Flow node with GraphCanvas's geometry: same size and port anchor offsets. */
function PortNode({ data }: NodeProps<Node<PortNodeData, "port">>) {
  const { node } = data;
  const ports = [
    ...(node.inputs ?? []).map((port, index) => ({ port, index, direction: "input" as const })),
    ...(node.outputs ?? []).map((port, index) => ({ port, index, direction: "output" as const })),
  ];
  return (
    <div className="relative size-full rounded-md border bg-card text-xs shadow-sm">
      <div data-comparison-node-header className="truncate border-b px-3 py-2 font-medium">
        {node.label}
      </div>
      {ports.map(({ port, index, direction }) => {
        const top = getGraphNodePortCenterOffset(node, index, comparisonLayoutOptions, direction);
        return (
          <React.Fragment key={`${direction}-${port.id}`}>
            <span
              className="absolute -translate-y-1/2 px-3 text-muted-foreground"
              style={{ top, [direction === "input" ? "left" : "right"]: 0 }}
            >
              {port.label}
            </span>
            <Handle
              id={port.id}
              type={direction === "input" ? "target" : "source"}
              position={direction === "input" ? Position.Left : Position.Right}
              aria-label={
                direction === "input"
                  ? `Connect to ${node.label} ${port.label}`
                  : `Start ${node.label} ${port.label}`
              }
              style={{ top }}
            />
          </React.Fragment>
        );
      })}
    </div>
  );
}

function LabelGroupNode({ data }: NodeProps<Node<GroupNodeData, "label-group">>) {
  return (
    <div className="size-full rounded-md border border-dashed bg-background/30 text-xs text-muted-foreground">
      <span className="absolute -top-5 left-2 rounded bg-background px-1.5 py-0.5">
        {data.label}
      </span>
    </div>
  );
}

const reactFlowNodeTypes: NodeTypes = { port: PortNode, "label-group": LabelGroupNode };

/**
 * Converts the shared graph to React Flow's model: a group becomes a parent node sized like
 * GraphCanvas's derived group bounds, and member positions become relative to it.
 */
function toReactFlowGraph(graph: ComparisonGraph) {
  const parentByNodeId = new Map<string, { id: string; x: number; y: number }>();
  const groupNodes: ComparisonFlowNode[] = graph.groups.map((group) => {
    const members = graph.nodes.filter((node) => group.nodeIds.includes(node.id));
    const left = Math.min(...members.map((node) => node.x)) - comparisonGroupPadding;
    const top = Math.min(...members.map((node) => node.y)) - comparisonGroupPadding;
    const right = Math.max(
      ...members.map((node) => node.x + getGraphNodeSize(node, comparisonLayoutOptions).width),
    );
    const bottom = Math.max(
      ...members.map((node) => node.y + getGraphNodeSize(node, comparisonLayoutOptions).height),
    );
    for (const member of members) {
      parentByNodeId.set(member.id, { id: group.id, x: left, y: top });
    }
    return {
      id: group.id,
      type: "label-group",
      position: { x: left, y: top },
      width: right + comparisonGroupPadding - left,
      height: bottom + comparisonGroupPadding - top,
      data: { label: group.label },
    };
  });
  const portNodes: ComparisonFlowNode[] = graph.nodes.map((node) => {
    const parent = parentByNodeId.get(node.id);
    const size = getGraphNodeSize(node, comparisonLayoutOptions);
    return {
      id: node.id,
      type: "port",
      position: parent ? { x: node.x - parent.x, y: node.y - parent.y } : { x: node.x, y: node.y },
      width: size.width,
      height: size.height,
      data: { node },
      ...(parent ? { parentId: parent.id } : {}),
    };
  });
  const edges: Edge[] = graph.edges.map((edge) => ({
    id: edge.id,
    source: edge.sourceNodeId,
    sourceHandle: edge.sourcePortId,
    target: edge.targetNodeId,
    targetHandle: edge.targetPortId,
  }));
  return { nodes: [...groupNodes, ...portNodes], edges };
}

function ReactFlowPane({
  graph,
  initialViewport,
}: {
  graph: ComparisonGraph;
  initialViewport: GraphCanvasViewport;
}) {
  const [initial] = React.useState(() => toReactFlowGraph(graph));
  const [nodes, setNodes] = React.useState(initial.nodes);
  const [edges, setEdges] = React.useState(initial.edges);
  const [viewport, setViewport] = React.useState<Viewport>(initialViewport);
  const model = React.useMemo(() => {
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const absolute = (node: ComparisonFlowNode): { x: number; y: number } => {
      const parent = node.parentId ? nodeById.get(node.parentId) : undefined;
      const origin = parent ? absolute(parent) : { x: 0, y: 0 };
      return { x: origin.x + node.position.x, y: origin.y + node.position.y };
    };
    return createComparisonModel({
      nodes: nodes
        .filter((node) => node.type === "port")
        .map((node) => {
          const { x, y } = absolute(node);
          return { id: node.id, x, y };
        }),
      edges: edges.map((edge) => ({
        id: edge.id,
        sourceNodeId: edge.source,
        sourcePortId: edge.sourceHandle ?? "",
        targetNodeId: edge.target,
        targetPortId: edge.targetHandle ?? "",
      })),
      selectedNodeIds: nodes
        .filter((node) => node.selected && node.type === "port")
        .map((node) => node.id),
      selectedEdgeIds: edges.filter((edge) => edge.selected).map((edge) => edge.id),
      selectedGroupIds: nodes
        .filter((node) => node.selected && node.type === "label-group")
        .map((node) => node.id),
      viewport,
    });
  }, [edges, nodes, viewport]);

  return (
    <ComparisonPane label="React Flow" model={model}>
      <div className="rounded-md border bg-muted/20" style={{ height: canvasHeight }}>
        <ReactFlow<ComparisonFlowNode, Edge>
          nodes={nodes}
          edges={edges}
          nodeTypes={reactFlowNodeTypes}
          onNodesChange={(changes) => setNodes((current) => changes.applyTo(current))}
          onEdgesChange={(changes) => setEdges((current) => changes.applyTo(current))}
          onConnect={(connection: Connection) =>
            setEdges((current) => addEdge(connection, current))
          }
          onReconnect={(edge, connection) =>
            setEdges((current) => reconnectEdge(edge, connection, current))
          }
          onMove={(_, next) => setViewport(next)}
          defaultViewport={initialViewport}
          minZoom={0.1}
          maxZoom={2}
          // Drags start on press, like GraphCanvas, so equal gestures move nodes equally; the
          // default threshold drops the first pointer step from the drag delta.
          nodeDragThreshold={0}
          // GraphCanvas has no edge auto-pan; timer-driven panning would also make the journey
          // depend on wall-clock time.
          autoPanOnNodeDrag={false}
          autoPanOnConnect={false}
          autoPanOnSelection={false}
        />
      </div>
    </ComparisonPane>
  );
}
