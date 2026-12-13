import type { GraphEditorNode, GraphEditorPort } from "./core";

export type GraphEditorNodeSize = {
  width: number;
  height: number;
};

export type GraphEditorNodeLayoutOptions = {
  showPortColumnHeaders?: boolean;
  /**
   * Height in pixels of consumer-composed body content between a node's header and its ports
   * (see `GraphCanvas` `renderNodeBody`). Called with the full node; minimized and compact nodes
   * have no body. Keeps every geometry consumer (ports, edges, snapping, bounds) on one model.
   */
  nodeBodyHeight?: (node: GraphEditorNodeBodyMetricsInput) => number;
  /**
   * Width in pixels for a node, for example to fit a long label or an inline editor. Applies to
   * every presentation. Return `undefined` (or a non-positive value) for the default width of the
   * node's presentation.
   */
  nodeWidth?: (node: GraphEditorNodeBodyMetricsInput) => number | undefined;
  /**
   * @deprecated Since #48 a minimized node is always one line with its port anchors on the left
   * and right edges (the former `inline` layout). The option is accepted and ignored.
   */
  minimizedLayout?: GraphEditorNodeMinimizedLayout;
};

/** @deprecated Minimized nodes have one layout since #48; see `minimizedLayout`. */
export type GraphEditorNodeMinimizedLayout = "stacked" | "inline";

/**
 * How a node is presented, which decides its geometry (#48):
 *
 * - `default`: header, optional composed body and one row per port.
 * - `compact`: an intrinsically small node (`variant: "compact"`). It is one fixed-size line with
 *   its label and a one-line port summary, and no description, body, category chip, menu or
 *   minimize control. Every port is an edge anchor; each side spreads its anchors evenly over the
 *   node height. A compact node is already minimal, so `minimized` has no effect on it.
 * - `minimized`: a temporary collapsed representation of a normal node (`minimized: true`). It is
 *   one stable line: header label, optional minimized content and controls, with every port as an
 *   edge anchor spread evenly per side, exactly like a compact node. Restoring returns the node to
 *   its `default` geometry; no full-body geometry is kept or assumed while minimized.
 */
export type GraphEditorNodePresentation = "default" | "compact" | "minimized";

/** Width of a compact node. */
export const graphEditorNodeCompactWidth = 240;
/** Height of a compact node: one line. */
export const graphEditorNodeCompactHeight = 48;
/** Default width of a minimized node (`nodeWidth` may override it). */
export const graphEditorNodeMinimizedWidth = 230;
/** Height of a minimized node: one line. */
export const graphEditorNodeMinimizedHeight = 36;
/** @deprecated Use `graphEditorNodeMinimizedHeight`; minimized nodes are always one line. */
export const graphEditorNodeMinimizedInlineHeight = graphEditorNodeMinimizedHeight;

/** One port's anchor: where its connection dot is centred, relative to the node's top-left. */
export type GraphEditorNodePortAnchor = {
  portId: string;
  direction: "input" | "output";
  /** Index of the port within its side. */
  index: number;
  x: number;
  y: number;
};

/**
 * The deterministic geometry of one node. Rendering, port anchors, edges, snapping, hit testing,
 * selection bounds and the minimap all derive from it (through `getGraphEditorNodeSize` and
 * `getGraphEditorNodePortCenterOffset`, which return the same numbers).
 */
export type GraphEditorNodeGeometry = {
  presentation: GraphEditorNodePresentation;
  width: number;
  height: number;
  /** Height of the header band. Equals `height` for the one-line presentations. */
  headerHeight: number;
  /** Height of composed body content; 0 unless `default` with a body. */
  bodyHeight: number;
  inputs: GraphEditorNodePortAnchor[];
  outputs: GraphEditorNodePortAnchor[];
};

export type GraphEditorNodeBodyMetricsInput = GraphEditorNodeMetricsInput & {
  id?: string;
  kind?: string;
  data?: unknown;
};

export type GraphEditorNodeMetricsInput<TNodeData = Record<string, unknown>> = Pick<
  GraphEditorNode<TNodeData>,
  "description" | "minimized" | "packageLabel" | "variant"
> & {
  inputs?: readonly GraphEditorPort[];
  outputs?: readonly GraphEditorPort[];
};

const graphEditorNodeDefaultWidth = 310;
/**
 * Height in pixels of one expanded port row (#47). The rendered row and every geometry consumer
 * (port centers, node height, edges, snapping, bounds) read this one value, so they agree.
 */
export const graphEditorNodePortRowHeight = 30;
/** Vertical gap in pixels between two expanded port rows. */
export const graphEditorNodePortRowGap = 2;
/** Vertical padding in pixels around an expanded node's port columns (half above, half below). */
export const graphEditorNodePortColumnsPaddingY = 24;
/** Height in pixels of an expanded node's "Inputs"/"Outputs" column header, when shown. */
export const graphEditorNodePortColumnLabelHeight = 21;
const graphEditorNodeHeaderBaseHeight = 72;
const graphEditorNodeDescriptionLineHeight = 20;
const graphEditorNodeDescriptionMaxRows = 4;

/** The presentation that decides a node's geometry; see `GraphEditorNodePresentation`. */
export function getGraphEditorNodePresentation(
  node: Pick<GraphEditorNodeMetricsInput, "minimized" | "variant">,
): GraphEditorNodePresentation {
  if (node.variant === "compact") {
    return "compact";
  }
  return node.minimized === true ? "minimized" : "default";
}

export function getGraphEditorNodeSize<TNodeData = Record<string, unknown>>(
  node: GraphEditorNodeMetricsInput<TNodeData>,
  options: GraphEditorNodeLayoutOptions = {},
): GraphEditorNodeSize {
  const presentation = getGraphEditorNodePresentation(node);
  const width = options.nodeWidth?.(node as GraphEditorNodeBodyMetricsInput);
  return {
    width:
      typeof width === "number" && Number.isFinite(width) && width > 0
        ? Math.ceil(width)
        : presentation === "compact"
          ? graphEditorNodeCompactWidth
          : presentation === "minimized"
            ? graphEditorNodeMinimizedWidth
            : graphEditorNodeDefaultWidth,
    height: getGraphEditorNodeHeight(node, presentation, options),
  };
}

function getGraphEditorNodeHeight(
  node: GraphEditorNodeMetricsInput,
  presentation: GraphEditorNodePresentation,
  options: GraphEditorNodeLayoutOptions,
) {
  if (presentation === "compact") {
    return graphEditorNodeCompactHeight;
  }
  if (presentation === "minimized") {
    return graphEditorNodeMinimizedHeight;
  }

  const rows = Math.max(node.inputs?.length ?? 0, node.outputs?.length ?? 0, 1);
  const portsHeight =
    graphEditorNodePortColumnsPaddingY +
    getGraphEditorNodePortColumnLabelHeight(options) +
    rows * graphEditorNodePortRowHeight +
    Math.max(rows - 1, 0) * graphEditorNodePortRowGap;

  return (
    getGraphEditorNodeHeaderHeight(node) + getGraphEditorNodeBodyHeight(node, options) + portsHeight
  );
}

/**
 * Vertical offset of a port's anchor from the node's top. One-line presentations (compact and
 * minimized) spread each side's anchors evenly over the node height, so pass the port's
 * `direction`; without it both sides are spread over the larger port count.
 */
export function getGraphEditorNodePortCenterOffset<TNodeData = Record<string, unknown>>(
  node: GraphEditorNodeMetricsInput<TNodeData>,
  portIndex: number,
  options: GraphEditorNodeLayoutOptions = {},
  direction?: "input" | "output",
) {
  const presentation = getGraphEditorNodePresentation(node);

  if (presentation !== "default") {
    const ports = Math.max(
      direction === "input"
        ? (node.inputs?.length ?? 0)
        : direction === "output"
          ? (node.outputs?.length ?? 0)
          : Math.max(node.inputs?.length ?? 0, node.outputs?.length ?? 0),
      1,
    );
    const height =
      presentation === "compact" ? graphEditorNodeCompactHeight : graphEditorNodeMinimizedHeight;
    return ((portIndex + 1) / (ports + 1)) * height;
  }

  return (
    getGraphEditorNodeHeaderHeight(node) +
    getGraphEditorNodeBodyHeight(node, options) +
    graphEditorNodePortColumnsPaddingY / 2 +
    getGraphEditorNodePortColumnLabelHeight(options) +
    portIndex * (graphEditorNodePortRowHeight + graphEditorNodePortRowGap) +
    graphEditorNodePortRowHeight / 2
  );
}

/**
 * The full deterministic geometry of a node: presentation, size, header and body heights, and an
 * anchor for every port. Inputs anchor on the left edge (`x: 0`), outputs on the right edge
 * (`x: width`). Equal inputs always give equal geometry, and every port keeps an anchor in every
 * presentation, so minimizing or restoring a node never loses a connection.
 */
export function getGraphEditorNodeGeometry<TNodeData = Record<string, unknown>>(
  node: GraphEditorNodeMetricsInput<TNodeData>,
  options: GraphEditorNodeLayoutOptions = {},
): GraphEditorNodeGeometry {
  const presentation = getGraphEditorNodePresentation(node);
  const { width, height } = getGraphEditorNodeSize(node, options);
  const anchors = (direction: "input" | "output") =>
    (direction === "input" ? (node.inputs ?? []) : (node.outputs ?? [])).map((port, index) => ({
      portId: port.id,
      direction,
      index,
      x: direction === "input" ? 0 : width,
      y: getGraphEditorNodePortCenterOffset(node, index, options, direction),
    }));

  return {
    presentation,
    width,
    height,
    headerHeight: presentation === "default" ? getGraphEditorNodeHeaderHeight(node) : height,
    bodyHeight: getGraphEditorNodeBodyHeight(node, options),
    inputs: anchors("input"),
    outputs: anchors("output"),
  };
}

/** Height of composed body content for a `default` node (0 without a body). */
export function getGraphEditorNodeBodyHeight<TNodeData = Record<string, unknown>>(
  node: GraphEditorNodeMetricsInput<TNodeData>,
  options: GraphEditorNodeLayoutOptions = {},
) {
  if (!options.nodeBodyHeight || getGraphEditorNodePresentation(node) !== "default") {
    return 0;
  }
  const height = options.nodeBodyHeight(node as GraphEditorNodeBodyMetricsInput);
  return Number.isFinite(height) && height > 0 ? Math.ceil(height) : 0;
}

function getGraphEditorNodePortColumnLabelHeight(options: GraphEditorNodeLayoutOptions) {
  return options.showPortColumnHeaders === false ? 0 : graphEditorNodePortColumnLabelHeight;
}

function getGraphEditorNodeDescriptionRows(node: GraphEditorNodeMetricsInput) {
  if (!node.description) {
    return 0;
  }

  return Math.max(
    1,
    Math.min(graphEditorNodeDescriptionMaxRows, Math.ceil(node.description.length / 58)),
  );
}

/** Header height of a `default` node (title, package label and description rows). */
export function getGraphEditorNodeHeaderHeight(node: GraphEditorNodeMetricsInput) {
  return (
    graphEditorNodeHeaderBaseHeight +
    getGraphEditorNodeDescriptionRows(node) * graphEditorNodeDescriptionLineHeight
  );
}
