import { createGraphEditorDocumentContext } from "./context";
import type {
  GraphEditorConnectionInput,
  GraphEditorDocument,
  GraphEditorEdge,
  GraphEditorNode,
} from "./types";

export type GraphEditorIndexedNode<TData = Record<string, unknown>, TPortType = unknown> = {
  id: string;
  index: number;
  label: string;
  properties: GraphEditorNode<TData, TPortType>;
};

export type GraphEditorIndexedEdge<TData = Record<string, unknown>> = {
  directed: true;
  id: string;
  index: number;
  source: string;
  target: string;
  properties: GraphEditorEdge<TData>;
};

export type GraphEditorSubgraph<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = unknown,
> = {
  nodes: Array<GraphEditorIndexedNode<TNodeData, TPortType>>;
  edges: Array<GraphEditorIndexedEdge<TEdgeData>>;
  summary: {
    edgeCount: number;
    offset: number;
    selectedNodeCount: number;
    totalCount: number;
  };
};

export type GraphEditorGraphIndex<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = unknown,
> = {
  getEdgeById(edgeId: string): GraphEditorIndexedEdge<TEdgeData> | null;
  getNodeById(nodeId: string): GraphEditorIndexedNode<TNodeData, TPortType> | null;
  getSubgraph(query: {
    offset?: number;
    limit?: number;
  }): GraphEditorSubgraph<TNodeData, TEdgeData, TPortType>;
};

export function createGraphEditorGraphIndex<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = unknown,
>(document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>) {
  const nodes: Array<GraphEditorIndexedNode<TNodeData, TPortType>> = [];
  const nodeLookup = new Map<string, GraphEditorIndexedNode<TNodeData, TPortType>>();

  for (let index = 0; index < document.nodes.length; index += 1) {
    const node = document.nodes[index]!;
    const indexedNode: GraphEditorIndexedNode<TNodeData, TPortType> = {
      id: node.id,
      index,
      label: node.label,
      properties: node,
    };
    nodes.push(indexedNode);
    nodeLookup.set(indexedNode.id, indexedNode);
  }

  const edges: Array<GraphEditorIndexedEdge<TEdgeData>> = [];
  const edgeLookup = new Map<string, GraphEditorIndexedEdge<TEdgeData>>();

  for (let index = 0; index < document.edges.length; index += 1) {
    const edge = document.edges[index]!;
    if (!nodeLookup.has(edge.sourceNodeId) || !nodeLookup.has(edge.targetNodeId)) {
      continue;
    }

    const indexedEdge: GraphEditorIndexedEdge<TEdgeData> = {
      directed: true,
      id: edge.id,
      index,
      source: edge.sourceNodeId,
      target: edge.targetNodeId,
      properties: edge,
    };
    edges.push(indexedEdge);
    edgeLookup.set(indexedEdge.id, indexedEdge);
  }

  return {
    getEdgeById(edgeId: string) {
      return edgeLookup.get(edgeId) ?? null;
    },
    getNodeById(nodeId: string) {
      return nodeLookup.get(nodeId) ?? null;
    },
    getSubgraph(query: { offset?: number; limit?: number }) {
      const offset = Math.max(0, Math.trunc(query.offset ?? 0));
      const limit = Math.max(0, Math.trunc(query.limit ?? nodes.length));
      const selectedNodes = nodes.slice(offset, offset + limit);
      const selectedNodeIds = new Set(selectedNodes.map((node) => node.id));
      const selectedEdges = edges.filter(
        (edge) => selectedNodeIds.has(edge.source) && selectedNodeIds.has(edge.target),
      );
      return {
        edges: selectedEdges,
        nodes: selectedNodes,
        summary: {
          edgeCount: selectedEdges.length,
          offset,
          selectedNodeCount: selectedNodes.length,
          totalCount: nodes.length,
        },
      };
    },
  } satisfies GraphEditorGraphIndex<TNodeData, TEdgeData, TPortType>;
}

export function detectGraphEditorCycles<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = unknown,
>(document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>) {
  const context = createGraphEditorDocumentContext(document);
  const cycles: string[][] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const path: string[] = [];
  // Iterative depth-first search: long chains must not exhaust the call stack.
  const stack: Array<{ nodeId: string; next: readonly string[]; index: number }> = [];
  const enter = (nodeId: string) => {
    visiting.add(nodeId);
    path.push(nodeId);
    stack.push({ nodeId, next: context.adjacencyByNodeId.get(nodeId) ?? [], index: 0 });
  };
  for (const node of document.nodes) {
    if (visited.has(node.id)) {
      continue;
    }
    enter(node.id);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      if (frame.index >= frame.next.length) {
        stack.pop();
        path.pop();
        visiting.delete(frame.nodeId);
        visited.add(frame.nodeId);
        continue;
      }
      const nextNodeId = frame.next[frame.index]!;
      frame.index += 1;
      if (visiting.has(nextNodeId)) {
        cycles.push([...path.slice(path.indexOf(nextNodeId)), nextNodeId]);
      } else if (!visited.has(nextNodeId)) {
        enter(nextNodeId);
      }
    }
  }
  return cycles;
}

export function wouldCreateGraphEditorCycle<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = unknown,
>(
  document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>,
  connection: GraphEditorConnectionInput,
  context = createGraphEditorDocumentContext(document),
) {
  if (connection.sourceNodeId === connection.targetNodeId) {
    return true;
  }
  return context.canReach(connection.targetNodeId, connection.sourceNodeId);
}

export function isGraphEditorDirectedAcyclicGraph<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = unknown,
>(document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>) {
  return detectGraphEditorCycles(document).length === 0;
}

export function topologicallySortGraphEditorNodes<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = unknown,
>(document: GraphEditorDocument<TNodeData, TEdgeData, TPortType>) {
  const context = createGraphEditorDocumentContext(document);
  const visited = new Set<string>();
  const sorted: Array<GraphEditorNode<TNodeData, TPortType>> = [];
  const visit = (node: GraphEditorNode<TNodeData, TPortType>) => {
    if (visited.has(node.id)) {
      return;
    }
    visited.add(node.id);
    for (const sourceEdge of context.incomingEdgesByNodeId.get(node.id) ?? []) {
      const sourceNode = context.nodeById.get(sourceEdge.sourceNodeId);
      if (sourceNode) {
        visit(sourceNode);
      }
    }
    sorted.push(node);
  };
  for (const node of document.nodes) {
    visit(node);
  }
  return sorted;
}
